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
    return fila.filter((x) => Dados.veTudo(s) || x.login === s.login);
  }

  /* O que o usuário pode ver mudou (empresa, perfil, checklists liberados, outro usuário neste aparelho):
   * apaga do aparelho o que não veio na lista completa do servidor. O que ainda falta enviar fica. */
  async function limparForaDoAlcance(registros, meuId) {
    const visitasQueFicam = new Set();
    for (const t of ['usuarios', 'estabelecimentos', 'unidades', 'modelos', 'visitas']) {
      const vieram = new Set((registros[t] || []).map((x) => x.id));
      for (const reg of await DB.listar(t)) {
        // Cadastro de quem já entrou neste aparelho (tem verificador) fica, para continuar entrando sem internet.
        const fica = vieram.has(reg.id) || (t === 'usuarios' && (reg.id === meuId || !!reg.verificador)) || !!(await DB.obter('fila', `${t}:${reg.id}`));
        if (!fica) await DB.apagar(t, reg.id);
        else if (t === 'visitas') visitasQueFicam.add(reg.id);
      }
    }
    // Fotos já enviadas (ou baixadas) de avaliações que saíram: são baixadas de novo se couberem.
    for (const f of await DB.listar('fotos')) if (f.enviada && !visitasQueFicam.has(f.visita_id)) await DB.apagar('fotos', f.id);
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
        const escopo = ((await DB.obter('config', 'escopo')) || {}).valor || '';
        r = await Servidor.chamar('sincronizar', { token: s.token, mudancas, desde, escopo });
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

      if (r.completo) { await limparForaDoAlcance(r.registros || {}, s.id); mudou = true; }
      // Usuários que saíram da empresa somem da lista (menos o que falta enviar).
      if (r.usuarios_visiveis) {
        for (const u of await DB.listar('usuarios')) {
          if (!r.usuarios_visiveis.includes(u.id) && !u.verificador && !(await DB.obter('fila', 'usuarios:' + u.id))) await DB.apagar('usuarios', u.id);
        }
      }

      // O que veio do servidor. Registro com mudança local ainda na fila não é sobrescrito.
      for (const [tabela, regs] of Object.entries(r.registros || {})) {
        for (const reg of regs) {
          if (!(await DB.obter('fila', `${tabela}:${reg.id}`))) {
            if (tabela === 'usuarios') {
              const local = await DB.obter('usuarios', reg.id);
              if (local && !reg.verificador && local.verificador) { reg.sal = local.sal; reg.verificador = local.verificador; reg.separado = local.separado; }
            }
            await DB.gravar(tabela, reg);
            mudou = true;
          }
          // Avisa a tela aberta (ex.: a avaliação sendo preenchida junta respostas vindas de outro aparelho).
          window.dispatchEvent(new CustomEvent('checklists:recebido', { detail: { tabela, reg } }));
        }
      }
      await DB.gravar('config', { id: chaveDesde, valor: r.ate || desde });
      if (r.escopo !== undefined) await DB.gravar('config', { id: 'escopo', valor: r.escopo });

      // Mudanças no próprio usuário (nome, perfil, desativado).
      if (r.usuario) {
        const atual = Dados.sessao();
        if (r.usuario.ativo === false) { Dados.sair(); App.ir('#/login'); return; }
        if (atual && atual.id === r.usuario.id) {
          const novo = { ...atual, ...Dados.dadosSessao(r.usuario) };
          if (['nome', 'perfil', 'empresa_id', 'separado'].some((k) => (atual[k] || '') !== (novo[k] || ''))) {
            Dados.gravarSessao(novo);
            if (!(await DB.obter('fila', 'usuarios:' + r.usuario.id))) await DB.gravar('usuarios', r.usuario);
            mudou = true;
          }
        }
      }
      // Usuário sem empresa: o servidor não processa nada; o que há para enviar espera.
      if (r.sem_empresa) break;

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
    window.dispatchEvent(new CustomEvent('checklists:sinc'));
  }

  /* ---------- aviso de "falta enviar" (pedido do Marcelo em 27/11/2026) ---------- */
  async function pendentesDaVisita(id) {
    const f = await DB.obter('fila', 'visitas:' + id);
    const fotos = (await DB.listar('fotos')).filter((x) => x.visita_id === id && !x.enviada);
    return { registro: !!f, recusado: (f && f.erro) || '', fotos: fotos.length };
  }

  async function contarPendentes() {
    const s = Dados.sessao();
    if (!s) return { registros: 0, fotos: 0 };
    const fila = minhaFila(await DB.listar('fila'), s).filter((x) => !x.erro);
    const fotos = (await Fotos.pendentes(s)).filter((x) => !x.erro);
    return { registros: fila.length, fotos: fotos.length };
  }

  function motivo() {
    if (estado.tipo === 'offline' || !navigator.onLine) return ' (sem internet agora)';
    if (estado.tipo === 'entrar' || Dados.semToken()) return ' (é preciso Sair e Entrar de novo, com internet)';
    if (estado.tipo === 'erro') return ' (falha ao falar com o servidor)';
    return '';
  }

  function partesTexto(registro, fotos) {
    return [registro ? 'as respostas' : null, fotos ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'}` : null].filter(Boolean).join(' e ');
  }

  /* Elemento que se atualiza sozinho a cada sincronização. */
  function vivo(classe, desenharEm) {
    const el = h('div', { class: classe });
    let visto = false; // só larga de ouvir depois de ter estado na tela e saído dela
    const atualizar = async () => {
      if (el.isConnected) visto = true;
      else if (visto) { window.removeEventListener('checklists:sinc', atualizar); return; }
      await desenharEm(el);
    };
    window.addEventListener('checklists:sinc', atualizar);
    setTimeout(atualizar);
    return el;
  }

  /* Situação do envio de UMA avaliação. compacto = linha curta no alto da avaliação. */
  function avisoVisita(id, compacto) {
    if (!Servidor.ativo()) return null;
    return vivo('envio' + (compacto ? ' compacto' : ''), async (el) => {
      const p = await pendentesDaVisita(id);
      if (p.recusado) {
        el.className = 'envio erro' + (compacto ? ' compacto' : '');
        el.replaceChildren(h('span', null, '⚠ O servidor recusou esta avaliação: ' + p.recusado));
        return;
      }
      const falta = p.registro || p.fotos;
      el.className = 'envio ' + (falta ? 'falta' : 'ok') + (compacto ? ' compacto' : '');
      if (!falta) { el.replaceChildren(h('span', null, '✓ Tudo enviado ao servidor')); return; }
      const texto = `Falta enviar ${partesTexto(p.registro, p.fotos)}${motivo()}`;
      if (compacto) { el.replaceChildren(h('span', null, '↑ ' + texto)); return; }
      el.replaceChildren(
        h('span', null, `⚠ ${texto}. Está guardado neste aparelho e sobe sozinho quando houver internet, com o app aberto. Se for continuar ou ver em outro aparelho, espere aparecer "Tudo enviado".`),
        navigator.onLine && !Dados.semToken() ? h('button', { class: 'btn secundario pequeno', onclick: () => agora() }, 'Enviar agora') : null);
    });
  }

  /* Aviso no Início: tudo o que este usuário ainda tem para enviar. */
  function avisoGeral() {
    if (!Servidor.ativo()) return null;
    return vivo('envio-geral', async (el) => {
      const c = await contarPendentes();
      if (!c.registros && !c.fotos || estado.tipo === 'enviando') { el.replaceChildren(); el.className = 'envio-geral'; return; }
      el.className = 'envio-geral cartao alerta';
      const itens = [c.registros ? `${c.registros} ${c.registros === 1 ? 'alteração' : 'alterações'}` : null, c.fotos ? `${c.fotos} ${c.fotos === 1 ? 'foto' : 'fotos'}` : null].filter(Boolean).join(' e ');
      el.replaceChildren(
        h('strong', null, `Ainda não enviado ao servidor: ${itens}${motivo()}.`),
        h('p', null, 'Está guardado neste aparelho e sobe sozinho quando houver internet, com o app aberto. Não apague os dados do navegador nem desinstale o app antes disso.'),
        Dados.semToken()
          ? h('button', { class: 'btn secundario pequeno', onclick: entrarDeNovo }, 'Entrar de novo')
          : navigator.onLine ? h('button', { class: 'btn secundario pequeno', onclick: () => agora() }, 'Enviar agora') : null);
    });
  }

  /* "Salvar e sair": tenta enviar agora; se ainda faltar, pergunta. Devolve true para sair. */
  async function conferirAntesDeSair(id) {
    if (!Servidor.ativo()) return true;
    const s = Dados.sessao();
    if (navigator.onLine && s && s.token) {
      U.aviso('Enviando ao servidor…');
      await Promise.race([agora(), new Promise((ok) => setTimeout(ok, 10000))]);
    }
    const p = await pendentesDaVisita(id);
    if (!p.registro && !p.fotos) return true;
    return U.confirmar('Ainda falta enviar',
      `${partesTexto(p.registro, p.fotos).replace(/^./, (c) => c.toUpperCase())} desta avaliação ainda ${p.registro || p.fotos > 1 ? 'estão' : 'está'} só neste aparelho${motivo()}. ` +
      'Fica guardado e sobe sozinho quando houver internet, com o app aberto. Se for continuar em outro aparelho, espere aparecer "Tudo enviado" no alto da avaliação.',
      'Sair mesmo assim');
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

  raiz.Sinc = { enfileirar, agendar, sincronizar, agora, desenhar, iniciar, pendentesDoUsuario, pendentesDaVisita, contarPendentes, avisoVisita, avisoGeral, conferirAntesDeSair };
})(this);
