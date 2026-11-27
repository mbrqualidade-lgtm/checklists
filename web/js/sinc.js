/* Sincronização com o servidor (fila offline).
 *
 * Toda gravação vai primeiro para o aparelho e entra na fila (uma entrada por registro: só a versão
 * mais nova é enviada). Quando há internet, a fila é enviada e, na mesma conversa, o aparelho recebe
 * o que mudou no servidor desde a última vez. Cada envio leva uma chave única (fila_id): se a resposta
 * se perder e o aparelho reenviar, o servidor reconhece e não grava de novo.
 * O que o servidor recusar fica marcado na fila com o motivo (não some e não é reenviado sem mudança).
 */
(function (raiz) {
  'use strict';
  const { h } = U;

  const LOTE = 25;
  let rodando = null;
  let deNovo = false;
  let timer = null;
  let estado = { tipo: 'ok', pendentes: 0, recusados: [] };

  async function enfileirar(tabela, id) {
    const s = Dados.sessao();
    await DB.gravar('fila', { id: `${tabela}:${id}`, tabela, reg_id: id, fila_id: U.uuid(), login: (s && s.login) || '', erro: null });
  }

  function agendar(ms = 3000) {
    clearTimeout(timer);
    timer = setTimeout(sincronizar, ms);
  }

  function sincronizar() {
    if (rodando) { deNovo = true; return rodando; }
    rodando = rodar()
      .catch((e) => console.warn('Sincronização:', e))
      .finally(() => {
        rodando = null;
        if (deNovo) { deNovo = false; agendar(500); }
      });
    return rodando;
  }

  /* Sincroniza agora e espera terminar (inclusive o que foi gravado depois de começar). */
  async function agora() {
    while (rodando) await rodando;
    return sincronizar();
  }

  function minhaFila(fila, s) {
    return fila.filter((x) => s.perfil === 'ADMIN' || x.login === s.login);
  }

  async function rodar() {
    if (!Servidor.ativo()) return;
    const s = Dados.sessao();
    if (!s) return;
    let fila = await DB.listar('fila');
    const atualizar = async (tipo) => {
      fila = await DB.listar('fila');
      const minha = minhaFila(fila, s);
      const fotos = await Fotos.pendentes(s);
      mudarEstado({ tipo, pendentes: minha.filter((x) => !x.erro).length + fotos.filter((f) => !f.erro).length, recusados: minha.filter((x) => x.erro) });
    };
    if (!s.token) return atualizar('entrar');
    if (!navigator.onLine) return atualizar('offline');
    await atualizar('enviando');

    let mudou = false;
    for (let volta = 0; volta < 20; volta++) {
      const lote = minhaFila(fila, s).filter((x) => !x.erro).slice(0, LOTE);
      const mudancas = [];
      for (const x of lote) {
        const reg = await DB.obter(x.tabela, x.reg_id);
        if (!reg) { await DB.apagar('fila', x.id); continue; }
        mudancas.push({ fila_id: x.fila_id, tabela: x.tabela, reg });
      }
      const chaveDesde = 'desde:' + s.login;
      const desde = ((await DB.obter('config', chaveDesde)) || {}).valor || 0;
      let r;
      try {
        r = await Servidor.chamar('sincronizar', { token: s.token, mudancas, desde });
      } catch (e) {
        if (e.codigo === 'sessao') {
          const atual = Dados.sessao();
          if (atual && atual.id === s.id) { delete atual.token; Dados.gravarSessao(atual); }
          return atualizar('entrar');
        }
        await atualizar(e.rede ? 'offline' : 'erro');
        if (e.rede) agendar(60000);
        return;
      }

      // Resultado de cada envio. Só tira da fila se não houve mudança nova enquanto enviava.
      for (const res of r.resultados || []) {
        const m = mudancas.find((x) => x.fila_id === res.fila_id);
        if (!m) continue;
        const item = await DB.obter('fila', `${m.tabela}:${m.reg.id}`);
        if (!item || item.fila_id !== res.fila_id) continue;
        if (res.ok) await DB.apagar('fila', item.id);
        else if (res.codigo === 'antigo') { await DB.apagar('fila', item.id); if (res.reg) { await DB.gravar(m.tabela, res.reg); mudou = true; } }
        else { item.erro = res.erro || 'Recusado pelo servidor.'; await DB.gravar('fila', item); }
      }

      // O que veio do servidor. Registro com mudança local ainda na fila não é sobrescrito.
      for (const [tabela, regs] of Object.entries(r.registros || {})) {
        for (const reg of regs) {
          if (!(await DB.obter('fila', `${tabela}:${reg.id}`))) {
            if (tabela === 'usuarios') {
              const local = await DB.obter('usuarios', reg.id);
              if (local && !reg.verificador && local.verificador) { reg.sal = local.sal; reg.verificador = local.verificador; }
            }
            await DB.gravar(tabela, reg);
            mudou = true;
          }
          // Avisa a tela aberta (ex.: a avaliação sendo preenchida junta respostas vindas de outro aparelho).
          window.dispatchEvent(new CustomEvent('checklists:recebido', { detail: { tabela, reg } }));
        }
      }
      await DB.gravar('config', { id: chaveDesde, valor: r.ate || desde });

      // Mudanças no próprio usuário (nome, perfil, desativado).
      if (r.usuario) {
        const atual = Dados.sessao();
        if (r.usuario.ativo === false) { Dados.sair(); App.ir('#/login'); return; }
        if (atual && atual.id === r.usuario.id && (atual.perfil !== r.usuario.perfil || atual.nome !== r.usuario.nome)) {
          Dados.gravarSessao({ ...atual, perfil: r.usuario.perfil, nome: r.usuario.nome });
          mudou = true;
        }
      }

      fila = await DB.listar('fila');
      if (!minhaFila(fila, s).some((x) => !x.erro)) break;
    }
    // Fotos: depois das avaliações (o servidor precisa conhecer a avaliação de cada foto).
    try { await Fotos.enviarPendentes(s); }
    catch (e) {
      if (e.codigo === 'sessao') return atualizar('entrar');
      await atualizar('offline'); agendar(60000); return;
    }
    await atualizar('ok');
    // Atualiza a tela se chegou algo novo (menos durante o preenchimento, para não atrapalhar).
    if (mudou && ['inicio', 'cadastros', 'nova'].includes(document.body.dataset.tela) && !document.querySelector('.modal-fundo')) App.mostrar();
  }

  /* ---------- indicador no topo ---------- */
  function mudarEstado(e) {
    estado = e;
    desenhar();
  }

  function desenhar() {
    const el = document.getElementById('sinc');
    if (!el) return;
    el.replaceChildren();
    if (!Servidor.ativo() || !Dados.sessao()) { el.hidden = true; return; }
    el.hidden = false;
    const p = estado.pendentes;
    const a = p ? ` · ${p} a enviar` : '';
    let texto, classe = estado.tipo, acao = null;
    if (estado.tipo === 'entrar') { texto = 'Entre de novo para enviar' + a; acao = entrarDeNovo; }
    else if (estado.tipo === 'offline') texto = 'Sem conexão' + a;
    else if (estado.tipo === 'enviando') texto = 'Sincronizando…';
    else if (estado.tipo === 'erro') { texto = 'Falha ao sincronizar' + a; acao = () => sincronizar(); }
    else texto = p ? `${p} a enviar` : 'Sincronizado';
    const n = estado.recusados.length;
    if (n && estado.tipo !== 'entrar') {
      texto = (estado.tipo === 'ok' && !p ? '' : texto + ' · ') + `${n} não enviado${n > 1 ? 's' : ''}`;
      classe = 'erro'; acao = mostrarRecusados;
    }
    el.className = 'sinc ' + classe;
    el.append(acao ? h('button', { class: 'link', onclick: acao }, texto) : h('span', null, texto));
  }

  async function entrarDeNovo() {
    if (!(await U.confirmar('Entrar de novo', 'Para enviar ao servidor, entre de novo com seu usuário e senha (precisa de internet). Nada do que está neste aparelho é perdido.', 'Entrar'))) return;
    Dados.sair();
    App.ir('#/login');
  }

  async function mostrarRecusados() {
    const nomes = { visitas: 'Avaliação', usuarios: 'Usuário', estabelecimentos: 'Estabelecimento', unidades: 'Unidade', modelos: 'Checklist' };
    const linhas = [];
    for (const x of estado.recusados) {
      const reg = await DB.obter(x.tabela, x.reg_id) || {};
      const desc = reg.nome || reg.login || [reg.unidade_nome, U.data(reg.data)].filter(Boolean).join(' · ') || x.reg_id;
      linhas.push(`${nomes[x.tabela] || x.tabela} "${desc}": ${x.erro}`);
    }
    const ok = await U.confirmar('O servidor recusou', linhas.join('\n') +
      '\n\nEssas alterações ficaram só neste aparelho. Descartar e voltar ao que está no servidor?', 'Descartar', true);
    if (!ok) return;
    for (const x of estado.recusados) await DB.apagar('fila', x.id);
    const s = Dados.sessao();
    if (s) await DB.apagar('config', 'desde:' + s.login); // baixa tudo de novo do servidor
    sincronizar();
  }

  async function pendentesDoUsuario() {
    const s = Dados.sessao();
    if (!s) return 0;
    return (await DB.listar('fila')).filter((x) => x.login === s.login).length;
  }

  function iniciar() {
    window.addEventListener('online', () => agendar(500));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') agendar(500); });
    setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 120000);
    agendar(500);
  }

  raiz.Sinc = { enfileirar, agendar, sincronizar, agora, desenhar, iniciar, pendentesDoUsuario };
})(this);
