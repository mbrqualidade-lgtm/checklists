/* Preenchimento da avaliação, fechamento e tela de resultado. */
(function () {
  'use strict';
  const { h } = U;

  const BOTOES = [
    { r: 'C', rotulo: 'Conforme', curto: 'C' },
    { r: 'NC', rotulo: 'Não conforme', curto: 'NC' },
    { r: 'NA', rotulo: 'Não aplicável', curto: 'N/A' },
    { r: 'NAV', rotulo: 'Não avaliado', curto: 'N/Av' },
  ];
  const ROTULO_PESO = { 1: 'Leve', 2: 'Moderado', 4: 'Grave', 8: 'Gravíssimo' };

  function podeEditar(v) {
    const s = Dados.sessao();
    return v.status === 'ABERTA' && s && v.usuario === s.login && v.aparelho === Dados.aparelho();
  }

  /* Busca no aparelho; se não estiver, tenta trazer do servidor antes de desistir. */
  async function obterVisita(id) {
    let v = await Dados.obter('visitas', id);
    if (!v && Servidor.ativo() && Dados.sessao() && Dados.sessao().token) { await Sinc.agora(); v = await Dados.obter('visitas', id); }
    if (!v) throw new Error('Avaliação não encontrada neste aparelho.');
    if (v.ativo === false) throw new Error('Esta avaliação foi excluída.');
    return v;
  }

  /* Excluir avaliação EM ANDAMENTO (pedido do Marcelo em 27/11/2026). Não apaga a linha da planilha:
   * marca ativo=false (coluna "ativo" = não), some do app em todos os aparelhos. Fechada não se exclui. */
  async function excluir(v) {
    const p = Nota.progresso(v.modelo, v.respostas);
    const nFotos = Object.values(v.respostas || {}).concat(v.observacoes || []).reduce((a, x) => a + ((x && x.fotos) || []).length, 0);
    const ok = await U.confirmar('Excluir esta avaliação?',
      `${v.estabelecimento_nome} · ${v.unidade_nome} · ${U.data(v.data)}\n${p.feitos} de ${p.total} perguntas respondidas, ` +
      `${(v.observacoes || []).length} observações, ${nFotos} fotos.\n\nEla some do app em todos os aparelhos. Use só para avaliação começada por engano ou repetida.`,
      'Excluir', true);
    if (!ok) return false;
    v.ativo = false;
    v.excluida_em = new Date().toISOString();
    await Dados.salvar('visitas', v);
    sessionStorage.removeItem('pag:' + v.id);
    U.aviso('Avaliação excluída.');
    App.ir('#/inicio');
    return true;
  }

  /* Avaliação minha, aberta, mas que está em outro aparelho (celular x computador). */
  function emOutroAparelho(v) {
    const s = Dados.sessao();
    return Servidor.ativo() && v.status === 'ABERTA' && s && v.usuario === s.login && v.aparelho !== Dados.aparelho();
  }

  function telaOutroAparelho(v) {
    const erro = h('p', { class: 'msg-erro', role: 'alert' });
    const botao = h('button', { class: 'btn primario grande', onclick: async () => {
      erro.textContent = '';
      botao.disabled = true;
      try { await continuarAqui(v.id); } catch (e) { erro.textContent = e.message; botao.disabled = false; }
    } }, 'Continuar neste aparelho');
    const p = Nota.progresso(v.modelo, v.respostas);
    return h('div', { class: 'pagina estreita' }, h('div', { class: 'cartao' },
      h('h1', null, 'Avaliação aberta em outro aparelho'),
      h('p', null, `${v.estabelecimento_nome} · ${v.unidade_nome} · ${U.data(v.data)}`),
      Telas.barra(p.pct, `${p.feitos} de ${p.total} respondidas (até a última sincronização)`),
      h('p', { class: 'dica' }, 'Antes, se puder, confira no outro aparelho: no alto da avaliação deve aparecer "Tudo enviado". Se estiver "Falta enviar", deixe aquele aparelho com internet por um instante.'),
      h('p', null, 'Você pode continuar aqui. O outro aparelho passa a só visualizar. Se ele tiver respostas que ainda não enviou (por estar sem internet), elas são juntadas quando ele sincronizar; numa pergunta respondida nos dois, vale a deste aparelho.'),
      erro,
      h('div', { class: 'botoes' },
        h('button', { class: 'btn secundario', onclick: () => App.ir('#/inicio') }, 'Voltar'),
        h('button', { class: 'btn secundario', onclick: () => App.ir(`#/resultado/${v.id}`) }, 'Só ver'),
        botao),
      h('p', { class: 'dica' }, 'Começou por engano? ', h('button', { class: 'link perigo', onclick: () => excluir(v) }, 'Excluir esta avaliação'))));
  }

  async function continuarAqui(id) {
    if (Dados.semToken()) throw new Error('Entre de novo com internet (Sair e Entrar) para continuar a avaliação neste aparelho.');
    if (!navigator.onLine) throw new Error('Precisa de internet para trazer as últimas respostas do outro aparelho.');
    await Sinc.agora(); // traz a versão mais nova
    const v = await Dados.obter('visitas', id);
    if (v.status !== 'ABERTA') { U.aviso('Essa avaliação já foi fechada.'); App.ir(`#/resultado/${id}`); return; }
    v.posse = (Number(v.posse) || 0) + 1; // o servidor usa para saber qual aparelho vale
    v.aparelho = Dados.aparelho();
    await Dados.salvar('visitas', v);
    await Sinc.agora();
    const f = await DB.obter('fila', 'visitas:' + id);
    if (f && f.erro) throw new Error(f.erro);
    if (f) throw new Error('Não foi possível falar com o servidor. Tente de novo.');
    U.aviso('A avaliação agora está neste aparelho.');
    App.mostrar();
  }

  /* Frases prontas na NC (pedido do Marcelo em 28/11/2026): descrições já usadas na MESMA pergunta
   * (identidade fixa, Nota.chaveItem) em outras avaliações do mesmo checklist que estão neste aparelho.
   * Devolve uma função: pergunta -> até 5 frases, as mais usadas primeiro (empate: a mais recente). */
  async function frasesUsadas(v) {
    const mapa = new Map(); // chave da pergunta -> Map(texto sem diferença de maiúsculas/espaços -> {texto, vezes, data})
    for (const o of await Dados.listar('visitas')) {
      if (o.id === v.id || o.ativo === false || !o.modelo || o.modelo.nome !== v.modelo.nome) continue;
      for (const sec of o.modelo.secoes) for (const it of sec.itens) {
        const x = (o.respostas || {})[it.n];
        const t = x && x.r === 'NC' ? String(x.descricao || '').trim() : '';
        if (!t) continue;
        const k = Nota.chaveItem(it);
        if (!mapa.has(k)) mapa.set(k, new Map());
        const m = mapa.get(k), igual = t.toLowerCase().replace(/\s+/g, ' ');
        const f = m.get(igual) || { texto: t, vezes: 0, data: '' };
        f.vezes++;
        if (String(o.data) >= f.data) { f.data = String(o.data); f.texto = t; }
        m.set(igual, f);
      }
    }
    return (it) => [...(mapa.get(Nota.chaveItem(it)) || new Map()).values()]
      .sort((a, b) => b.vezes - a.vezes || b.data.localeCompare(a.data)).slice(0, 5);
  }

  /* ================= preenchimento ================= */
  App.registrar('visita', async (id, pagParam) => {
    const v = await obterVisita(id);
    if (emOutroAparelho(v)) return telaOutroAparelho(v);
    if (!podeEditar(v)) { setTimeout(() => App.ir(`#/resultado/${id}`)); return h('div'); }
    // Área acrescentada no cadastro da unidade depois de a avaliação começar: passa a aparecer nela também.
    const uni = v.unidade_id ? await Dados.obter('unidades', v.unidade_id) : null;
    const novas = ((uni && uni.areas) || []).filter((a) => !(v.areas || []).includes(a));
    if (novas.length) { v.areas = [...(v.areas || []), ...novas]; await Dados.salvar('visitas', v); }
    // Pontos (NC e observações) da última avaliação fechada desta unidade voltam para conferir.
    if (await Historico.preparar(v)) await Dados.salvar('visitas', v);
    const frases = await frasesUsadas(v);

    const nSecoes = v.modelo.secoes.length;      // última página = observações gerais
    const chavePag = 'pag:' + v.id;
    const minPag = Historico.pontos(v).length ? -1 : 0; // página -1 = pontos da visita anterior
    const nada = !Object.keys(v.respostas || {}).length;
    let pag = Math.max(minPag, Math.min(Number(pagParam ?? sessionStorage.getItem(chavePag) ?? (nada ? minPag : 0)) || 0, nSecoes));
    let pendentes = [];

    let transferida = false; // passou para outro aparelho (ou foi fechada lá): para de gravar daqui
    const gravar = U.debounce(() => { if (!transferida) Dados.salvar('visitas', v); }, 400);
    const gravarJa = async () => { if (!transferida) await Dados.salvar('visitas', v); };

    const raiz = h('div', { class: 'preencher' });
    const cabecalho = h('div', { class: 'cabecalho-visita' });
    const corpo = h('div', { class: 'corpo-visita' });
    const rodape = h('div', { class: 'rodape-visita' });
    raiz.append(cabecalho, corpo, rodape);

    function desenharCabecalho() {
      const p = Nota.progresso(v.modelo, v.respostas);
      cabecalho.replaceChildren(
        h('div', { class: 'cab-linha' },
          h('div', null,
            h('div', { class: 'cab-unidade' }, `${v.estabelecimento_nome} · ${v.unidade_nome}`),
            h('div', { class: 'cab-modelo' }, `${v.modelo.nome} · ${U.data(v.data)}`)),
          h('div', { class: 'cab-botoes' },
            h('button', { class: 'btn secundario pequeno', onclick: async (e) => {
              e.currentTarget.disabled = true;
              await gravarJa();
              // Avisa se ainda falta enviar (importante antes de continuar em outro aparelho).
              if (!(await Sinc.conferirAntesDeSair(v.id))) { e.target.closest('button').disabled = false; return; }
              U.aviso('Avaliação salva. Continue quando quiser.'); App.ir('#/inicio');
            } }, 'Salvar e sair'),
            h('button', { class: 'link perigo pequeno', onclick: async () => {
              await gravarJa();
              transferida = true; // para de gravar daqui enquanto pergunta
              if (!(await excluir(v))) transferida = false;
            } }, 'Excluir'))),
        Telas.barra(p.pct, `${p.feitos} de ${p.total} respondidas`),
        notaAoVivo(),
        Sinc.avisoVisita(v.id, true),
        // Fica fixo no alto junto com o progresso (pedido do Marcelo em 27/11/2026).
        pag >= 0 && pag < nSecoes ? h('div', { class: 'botoes-secao' },
          h('button', { class: 'btn secundario pequeno', onclick: () => marcarRestantes('C') }, 'Restantes: Conforme'),
          h('button', { class: 'btn secundario pequeno', onclick: () => marcarRestantes('NA') },
            h('span', { class: 'longo' }, 'Restantes: Não aplicável'), h('span', { class: 'curto' }, 'Restantes: N/A'))) : '');
    }

    /* Nota parcial, recalculada a cada resposta (pedido do Marcelo em 27/11/2026). */
    function notaAoVivo() {
      const a = Nota.ambas(v.modelo, v.respostas);
      const chip = (x, rotulo) => h('span', { class: 'nota-viva ' + U.corClassificacao(x.classificacao) },
        rotulo ? h('small', null, rotulo + ' ') : null, h('strong', null, U.pct(x.nota)),
        x.classificacao ? ' ' + x.classificacao : '', x.travada ? ' (limitada)' : '');
      if (a.com.total.nota === null) return h('div', { class: 'linha-nota' }, h('span', { class: 'dica' }, 'Nota: aparece ao responder a primeira pergunta.'));
      return h('div', { class: 'linha-nota' }, h('span', { class: 'dica' }, 'Nota até agora:'),
        chip(a.com.total, a.temPeso ? 'Com peso' : ''), a.temPeso ? chip(a.sem.total, 'Sem peso') : null);
    }

    function contagemSecao(sec) {
      const feitos = sec.itens.filter((it) => v.respostas[it.n] && v.respostas[it.n].r).length;
      return `${feitos}/${sec.itens.length}`;
    }

    function desenharRodape() {
      const ant = Historico.pontos(v);
      const sel = h('select', { class: 'sel-secao', 'aria-label': 'Ir para a seção', onchange: (e) => irPara(Number(e.target.value)) },
        ant.length ? h('option', { value: -1, selected: pag === -1 }, `Visita anterior (${ant.filter((p) => p.situacao).length}/${ant.length})`) : null,
        v.modelo.secoes.map((s, i) => h('option', { value: i, selected: i === pag }, `${s.n}. ${s.nome} (${contagemSecao(s)})`)),
        h('option', { value: nSecoes, selected: pag === nSecoes }, `Observações gerais (${v.observacoes.length})`));
      rodape.replaceChildren(
        h('button', { class: 'btn secundario', disabled: pag === minPag, onclick: () => irPara(pag - 1) }, '◀ Anterior'),
        sel,
        pag < nSecoes
          ? h('button', { class: 'btn primario', onclick: () => irPara(pag + 1) }, 'Próxima ▶')
          : h('button', { class: 'btn ouro', onclick: fechar }, 'Fechar avaliação'));
    }

    function irPara(i) {
      pag = Math.max(minPag, Math.min(nSecoes, i));
      sessionStorage.setItem(chavePag, pag);
      desenharCabecalho();
      desenharCorpo();
      desenharRodape();
      window.scrollTo(0, 0);
    }

    /* Recalcula a lista de pendências (só depois da 1ª tentativa de fechar) e atualiza a caixa vermelha. */
    function atualizarPendencias() {
      if (!pendentes.length) return;
      pendentes = Nota.pendenciasParaFechar(v.modelo, v.respostas, v.observacoes);
      const velha = corpo.querySelector('.cartao.alerta');
      const nova = caixaPendencias();
      if (velha) { if (nova) velha.replaceWith(nova); else velha.remove(); }
    }

    function caixaPendencias() {
      if (!pendentes.length) return null;
      return h('div', { class: 'cartao alerta' },
        h('strong', null, `Falta resolver ${pendentes.length} ${pendentes.length === 1 ? 'ponto' : 'pontos'} para fechar:`),
        h('ul', null, pendentes.slice(0, 8).map((p) => h('li', null,
          h('button', { class: 'link', onclick: () => { irPara(p.secao); setTimeout(() => focarPendencia(p), 50); } },
            p.item ? `Item ${p.item}: ${p.motivo}` : `${p.motivo} (${(p.obs ?? 0) + 1}ª)`)))));
    }

    function focarPendencia(p) {
      const el = p.item ? document.getElementById(idItem(p.item)) : document.getElementById('obs-' + p.obs);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const t = el.querySelector('textarea'); if (t) t.focus(); }
    }

    function desenharCorpo() {
      if (pag === nSecoes) { corpo.replaceChildren(caixaPendencias() || '', paginaObservacoes()); return; }
      if (pag === -1) { corpo.replaceChildren(paginaAnteriores()); return; }
      const sec = v.modelo.secoes[pag];
      corpo.replaceChildren(
        caixaPendencias() || '',
        h('h2', { class: 'titulo-secao' }, h('span', { class: 'num-secao' }, sec.n), sec.nome,
          h('small', null, `Seção ${pag + 1} de ${nSecoes}`)),
        pag === 0 && v.modelo.orientacao ? h('p', { class: 'dica' }, v.modelo.orientacao) : '',
        pag === 0 && minPag === -1 && Historico.semMarcacao(v).length ? h('p', { class: 'dica' },
          `Há ${Historico.semMarcacao(v).length} pontos da visita anterior sem marcação. `,
          h('button', { class: 'link', onclick: () => irPara(-1) }, 'Ver pontos da visita anterior')) : '',
        ...sec.itens.map((it) => cartaoItem(it)));
    }

    /* ----- pontos da visita anterior (persiste / resolvida / não verificada) ----- */
    async function aoMarcarAnterior() {
      await gravarJa();
      if (pendentes.length) pendentes = Nota.pendenciasParaFechar(v.modelo, v.respostas, v.observacoes);
      const y = window.scrollY;
      desenharCabecalho(); desenharCorpo(); desenharRodape();
      window.scrollTo(0, y);
    }

    function paginaAnteriores() {
      const ant = v.anteriores;
      const lista = Historico.pontos(v);
      const ordem = [...(v.areas || [])];
      for (const p of lista) if (p.area && !ordem.includes(p.area)) ordem.push(p.area);
      if (lista.some((p) => !p.area)) ordem.push('');
      return h('div', null,
        h('h2', { class: 'titulo-secao' }, h('span', { class: 'num-secao' }, '↺'), 'Visita anterior',
          h('small', null, `Pontos da avaliação de ${U.data(ant.data)}`)),
        h('p', { class: 'dica' }, 'Para cada ponto, marque se persiste, se foi resolvido ou se não deu para verificar. "Persiste" já registra o ponto nesta avaliação como REINCIDENTE (a pergunta vira Não conforme, ou a observação é copiada). O que ficar sem marcação vira "não verificada" ao fechar e volta na próxima visita.'),
        Historico.vencidos(v).length ? h('div', { class: 'cartao alerta' },
          h('strong', null, `${Historico.vencidos(v).length} ${Historico.vencidos(v).length === 1 ? 'ponto tinha' : 'pontos tinham'} plano de ação com prazo já vencido nesta visita.`),
          Historico.vencidos(v).length === 1 ? ' Confira se foi corrigido.' : ' Confira se foram corrigidos.') : null,
        ...ordem.filter((a) => lista.some((p) => (p.area || '') === a)).map((a) => h('div', { class: 'grupo-area' },
          h('h3', null, a || 'Sem área indicada'),
          lista.filter((p) => (p.area || '') === a).map((p) => Historico.cartao(v, p, aoMarcarAnterior, false)))),
        h('div', { class: 'botoes' }, h('button', { class: 'btn primario', onclick: () => irPara(0) }, 'Começar o checklist ▶')));
    }

    async function marcarRestantes(r) {
      const sec = v.modelo.secoes[pag];
      const vazios = sec.itens.filter((it) => !(v.respostas[it.n] && v.respostas[it.n].r));
      if (!vazios.length) { U.aviso('Todas as perguntas desta seção já têm resposta.'); return; }
      const nome = r === 'C' ? 'Conforme' : 'Não aplicável';
      if (!(await U.confirmar(`Marcar ${vazios.length} ${vazios.length === 1 ? 'pergunta' : 'perguntas'} sem resposta como "${nome}"?`,
        'As que você já respondeu não mudam.', 'Marcar'))) return;
      for (const it of vazios) v.respostas[it.n] = { ...(v.respostas[it.n] || {}), r };
      await gravarJa();
      desenharCabecalho(); desenharCorpo(); desenharRodape();
    }

    function idItem(n) { return 'item-' + String(n).replace(/\W/g, '-'); }

    function cartaoItem(it) {
      const x = v.respostas[it.n] || {};
      const pend = pendentes.some((p) => p.item === it.n);
      const ajuda = h('div', { class: 'ajuda', hidden: true }, it.ajuda || '');
      const comentario = h('label', { class: 'campo', hidden: !x.comentario },
        h('span', null, 'Comentário'),
        h('textarea', { rows: 2, oninput: (e) => { atual().comentario = e.target.value; gravar(); } }, x.comentario || ''));

      function atual() { return (v.respostas[it.n] = v.respostas[it.n] || {}); }

      const card = h('div', { class: `item r-${x.r || 'nenhuma'}${pend ? ' pendente' : ''}`, id: idItem(it.n) },
        h('div', { class: 'item-cab' },
          h('span', { class: 'item-num' }, it.n),
          h('p', { class: 'item-texto' }, it.texto, it.obrigatoria ? h('span', { class: 'obrig', title: 'Obrigatória' }, ' *') : null),
          Nota.temPeso(v.modelo) ? h('span', { class: `peso p${it.peso}`, title: 'Peso ' + it.peso }, ROTULO_PESO[it.peso] || 'Peso ' + it.peso) : null),
        h('div', { class: 'respostas', role: 'radiogroup', 'aria-label': 'Resposta do item ' + it.n },
          BOTOES.map((b) => h('button', {
            class: `resp resp-${b.r}${x.r === b.r ? ' marcada' : ''}`, role: 'radio', 'aria-checked': String(x.r === b.r), title: b.rotulo,
            onclick: () => responder(it, b.r),
          }, h('span', { class: 'resp-longo' }, b.rotulo), h('span', { class: 'resp-curto' }, b.curto)))),
        ...Historico.pontos(v).filter((p) => p.tipo === 'nc' && p.n === it.n).map((p) => Historico.cartao(v, p, aoMarcarAnterior, true)),
        x.r === 'NC' ? blocoNC(it, x) : null,
        h('div', { class: 'item-acoes' },
          it.ajuda ? h('button', { class: 'link', onclick: () => { ajuda.hidden = !ajuda.hidden; } }, '? Ajuda') : null,
          h('button', { class: 'link', onclick: () => { comentario.hidden = !comentario.hidden; if (!comentario.hidden) comentario.querySelector('textarea').focus(); } }, '✎ Comentário')),
        ajuda, comentario);
      return card;
    }

    function blocoNC(it, x) {
      const r = () => v.respostas[it.n];
      const plano = x.plano || null;
      const caixaPlano = h('div', { class: 'plano', hidden: !plano },
        h('div', { class: 'linha2' },
          Telas.campo('Prazo', h('input', { type: 'date', value: (plano && plano.prazo) || '', onchange: (e) => { r().plano = { ...(r().plano || {}), prazo: e.target.value }; gravar(); } })),
          Telas.campo('Responsável', h('input', { value: (plano && plano.responsavel) || '', oninput: (e) => { r().plano = { ...(r().plano || {}), responsavel: e.target.value }; gravar(); } }))));
      const areas = v.areas || [];
      const descricao = h('textarea', { rows: 3, placeholder: 'O que foi visto e onde. Ex.: pia de mãos sem papel toalha na área de manipulação.',
        oninput: (e) => { r().descricao = e.target.value; gravar(); if (e.target.value.trim()) { e.target.closest('.item').classList.remove('pendente'); atualizarPendencias(); } } }, x.descricao || '');
      // Toque numa frase: campo vazio recebe a frase; com texto, a frase entra numa linha nova. Dá para ajustar depois.
      const usarFrase = (texto) => {
        const atual = descricao.value.trim();
        if (atual.toLowerCase().includes(texto.toLowerCase())) { descricao.focus(); return; }
        descricao.value = atual ? atual + '\n' + texto : texto;
        descricao.dispatchEvent(new Event('input', { bubbles: true }));
        descricao.focus();
        descricao.setSelectionRange(descricao.value.length, descricao.value.length);
      };
      const sugestoes = frases(it);
      return h('div', { class: 'bloco-nc' },
        x.reincidente ? h('div', { class: 'etiqueta reinc' }, Historico.textoReincidente(x.reincidente)) : null,
        h('label', { class: 'campo' },
          h('span', null, 'Descrição da não conformidade', h('span', { class: 'obrig' }, ' *')),
          descricao),
        sugestoes.length ? h('div', { class: 'frases' },
          h('small', null, 'Já usadas nesta pergunta (toque para usar e depois ajuste):'),
          sugestoes.map((f) => h('button', { type: 'button', class: 'frase', title: `${f.texto} (usada ${f.vezes}x, última em ${U.data(f.data)})`, onclick: () => usarFrase(f.texto) }, h('span', { class: 'frase-tx' }, f.texto)))) : null,
        Fotos.galeria(v.id, (r().fotos = r().fotos || []), true, gravarJa, (v.marcas_fotos = v.marcas_fotos || {})),
        areas.length ? Telas.campo('Área / local', h('select', { onchange: (e) => { r().area = e.target.value; gravar(); } },
          h('option', { value: '' }, '— escolha a área —'),
          areas.map((a) => h('option', { value: a, selected: x.area === a }, a)))) : null,
        h('label', { class: 'campo' }, h('span', null, 'Ação corretiva (opcional)'),
          h('textarea', { rows: 2, oninput: (e) => { r().acao = e.target.value; gravar(); } }, x.acao || '')),
        h('label', { class: 'opcao' },
          h('input', { type: 'checkbox', checked: !!plano, onchange: (e) => {
            if (e.target.checked) { r().plano = r().plano || { prazo: '', responsavel: '' }; caixaPlano.hidden = false; }
            else { delete r().plano; caixaPlano.hidden = true; }
            gravar();
          } }), 'Abrir plano de ação (opcional)'),
        caixaPlano);
    }

    async function responder(it, resp) {
      const x = v.respostas[it.n] || {};
      x.r = x.r === resp ? undefined : resp; // tocar de novo na mesma resposta desmarca
      if (!x.r) delete x.r;
      v.respostas[it.n] = x;
      const msg = Historico.aoResponder(v, it.n);
      if (msg) U.aviso(msg);
      await gravarJa();
      if (pendentes.length) pendentes = Nota.pendenciasParaFechar(v.modelo, v.respostas, v.observacoes);
      const antigo = document.getElementById(idItem(it.n));
      const novo = cartaoItem(it);
      antigo.replaceWith(novo);
      if (msg) desenharCorpo();
      if (x.r === 'NC') { const t = novo.querySelector('.bloco-nc textarea'); if (t && !t.value) t.focus(); }
      desenharCabecalho();
      desenharRodape();
    }

    /* ----- observações gerais (fora do checklist, não entram na nota) ----- */
    function paginaObservacoes() {
      const lista = h('div', { class: 'lista-obs' }, v.observacoes.map((o, k) => cartaoObs(o, k)));
      return h('div', null,
        h('h2', { class: 'titulo-secao' }, h('span', { class: 'num-secao' }, '+'), 'Observações gerais',
          h('small', null, 'Pontos não previstos no checklist. Não entram na nota; saem no relatório separados por área.')),
        lista,
        h('button', { class: 'btn secundario', onclick: async () => {
          v.observacoes.push({ id: U.uuid(), area: '', descricao: '', acao: '' });
          await gravarJa();
          desenharCorpo(); desenharRodape();
          const ult = document.getElementById('obs-' + (v.observacoes.length - 1));
          if (ult) ult.querySelector('textarea').focus();
        } }, '＋ Adicionar observação'),
        blocoAssinaturaAvaliador(),
        blocoAssinatura(),
        // Ver o relatório sem fechar (pedido do Marcelo em 05/12/2026): fica logo acima de "Fechar avaliação".
        h('div', { class: 'botoes' }, h('button', { class: 'btn secundario', onclick: async () => {
          await gravarJa();
          App.ir(`#/relatorio/${v.id}`);
        } }, 'Prévia do relatório')));
    }

    /* Quadro para assinar com o dedo. obter() devolve o objeto onde fica a imagem (cria se faltar). */
    function quadroAssinatura(atual, obter) {
      const LW = 600, LH = 200; // tamanho guardado (a tela mostra esticado na largura disponível)
      const tela = h('canvas', { class: 'assinatura-tela', width: LW, height: LH, 'aria-label': 'Espaço para assinar com o dedo' });
      const ctx = tela.getContext('2d');
      const limpar = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, LW, LH); };
      const carregar = (src) => { limpar(); if (!src) return; const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, LW, LH); img.src = src; };
      carregar(atual && atual.imagem);
      let ultimo = null, riscou = false;
      const ponto = (e) => { const r = tela.getBoundingClientRect(); return [(e.clientX - r.left) * LW / r.width, (e.clientY - r.top) * LH / r.height]; };
      tela.addEventListener('pointerdown', (e) => { tela.setPointerCapture(e.pointerId); ultimo = ponto(e); e.preventDefault(); });
      tela.addEventListener('pointermove', (e) => {
        if (!ultimo) return;
        const p = ponto(e);
        ctx.strokeStyle = '#1f1f21'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(...ultimo); ctx.lineTo(...p); ctx.stroke();
        ultimo = p; riscou = true;
      });
      const soltar = () => {
        if (!ultimo) return;
        ultimo = null;
        if (riscou) { obter().imagem = tela.toDataURL('image/png'); obter().data = new Date().toISOString(); gravar(); }
      };
      tela.addEventListener('pointerup', soltar);
      tela.addEventListener('pointercancel', soltar);
      const botaoLimpar = h('button', { class: 'btn secundario pequeno', type: 'button', onclick: () => {
        limpar(); riscou = false;
        obter().imagem = ''; gravar();
      } }, 'Limpar assinatura');
      return { tela, carregar, botaoLimpar };
    }

    /* Assinatura de quem aplicou o checklist (pedido do Marcelo em 27/11/2026), igual à do responsável. */
    function blocoAssinaturaAvaliador() {
      const obter = () => (v.assinatura_avaliador = v.assinatura_avaliador || { imagem: '' });
      const q = quadroAssinatura(v.assinatura_avaliador, obter);
      // Para não assinar toda vez: copia a assinatura da última avaliação deste usuário que tenha uma.
      const botaoUltima = h('button', { class: 'btn secundario pequeno', type: 'button', hidden: true }, 'Usar a da minha última avaliação');
      Dados.listar('visitas').then((lista) => {
        const ultima = lista.filter((x) => x.id !== v.id && x.usuario === v.usuario && x.assinatura_avaliador && x.assinatura_avaliador.imagem)
          .sort((a, b) => String(b.assinatura_avaliador.data || '').localeCompare(String(a.assinatura_avaliador.data || '')))[0];
        if (!ultima) return;
        botaoUltima.hidden = false;
        botaoUltima.onclick = () => {
          obter().imagem = ultima.assinatura_avaliador.imagem; obter().data = new Date().toISOString();
          q.carregar(obter().imagem); gravar();
        };
      });
      return h('section', { class: 'cartao assinatura' },
        h('h3', null, `Assinatura de quem avaliou (${v.usuario_nome || v.usuario})`),
        h('p', { class: 'dica' }, 'Assine com o dedo no quadro abaixo. Sai no fim do relatório, em cima do seu nome.'),
        q.tela,
        h('div', { class: 'botoes' }, botaoUltima, q.botaoLimpar));
    }

    /* Assinatura da pessoa responsável pelo estabelecimento (opcional), feita com o dedo na tela. */
    function blocoAssinatura() {
      const a = () => (v.assinatura = v.assinatura || { nome: '', cargo: '', imagem: '' });
      const q = quadroAssinatura(v.assinatura, a);
      const x = v.assinatura || {};
      return h('section', { class: 'cartao assinatura' },
        h('h3', null, 'Assinatura do responsável pelo estabelecimento (opcional)'),
        h('p', { class: 'dica' }, 'A pessoa responsável assina com o dedo no quadro abaixo. Sai no fim do relatório, ao lado de quem avaliou.'),
        h('div', { class: 'linha2' },
          Telas.campo('Nome', h('input', { value: x.nome || '', autocomplete: 'off', oninput: (e) => { a().nome = e.target.value; gravar(); } })),
          Telas.campo('Cargo (opcional)', h('input', { value: x.cargo || '', autocomplete: 'off', oninput: (e) => { a().cargo = e.target.value; gravar(); } }))),
        q.tela,
        h('div', { class: 'botoes' }, q.botaoLimpar));
    }

    function cartaoObs(o, k) {
      const pend = pendentes.some((p) => p.obs === k);
      const areas = v.areas || [];
      const plano = o.plano || null;
      const caixaPlano = h('div', { class: 'plano', hidden: !plano },
        h('div', { class: 'linha2' },
          Telas.campo('Prazo', h('input', { type: 'date', value: (plano && plano.prazo) || '', onchange: (e) => { o.plano = { ...(o.plano || {}), prazo: e.target.value }; gravar(); } })),
          Telas.campo('Responsável', h('input', { value: (plano && plano.responsavel) || '', oninput: (e) => { o.plano = { ...(o.plano || {}), responsavel: e.target.value }; gravar(); } }))));
      return h('div', { class: 'cartao obs' + (pend ? ' pendente' : ''), id: 'obs-' + k },
        h('div', { class: 'obs-cab' }, h('strong', null, `Observação ${k + 1}`,
          o.reincidente ? h('span', { class: 'etiqueta reinc' }, Historico.textoReincidente(o.reincidente)) : null),
          h('button', { class: 'link perigo', onclick: async () => {
            if (!(await U.confirmar('Remover esta observação?', o.descricao ? `"${o.descricao.slice(0, 80)}"` : null, 'Remover', true))) return;
            v.observacoes.splice(k, 1);
            await gravarJa();
            if (pendentes.length) pendentes = Nota.pendenciasParaFechar(v.modelo, v.respostas, v.observacoes);
            desenharCorpo(); desenharRodape();
          } }, 'Remover')),
        areas.length ? Telas.campo('Área / local', h('select', { onchange: (e) => { o.area = e.target.value; gravar(); } },
          h('option', { value: '' }, '— escolha a área —'),
          areas.map((a) => h('option', { value: a, selected: o.area === a }, a)))) : null,
        h('label', { class: 'campo' }, h('span', null, 'Descrição', h('span', { class: 'obrig' }, ' *')),
          h('textarea', { rows: 3, oninput: (e) => {
            o.descricao = e.target.value; gravar();
            if (e.target.value.trim()) { e.target.closest('.obs').classList.remove('pendente'); atualizarPendencias(); }
          } }, o.descricao || '')),
        Fotos.galeria(v.id, (o.fotos = o.fotos || []), true, gravarJa, (v.marcas_fotos = v.marcas_fotos || {})),
        h('label', { class: 'campo' }, h('span', null, 'Recomendação / ação (opcional)'),
          h('textarea', { rows: 2, oninput: (e) => { o.acao = e.target.value; gravar(); } }, o.acao || '')),
        h('label', { class: 'opcao' },
          h('input', { type: 'checkbox', checked: !!plano, onchange: (e) => {
            if (e.target.checked) { o.plano = o.plano || { prazo: '', responsavel: '' }; caixaPlano.hidden = false; }
            else { delete o.plano; caixaPlano.hidden = true; }
            gravar();
          } }), 'Abrir plano de ação (opcional)'),
        caixaPlano);
    }

    /* ----- fechar ----- */
    async function fechar() {
      await gravarJa();
      pendentes = Nota.pendenciasParaFechar(v.modelo, v.respostas, v.observacoes);
      if (pendentes.length) {
        U.aviso('Ainda há pontos para resolver antes de fechar.', 'erro');
        const p = pendentes[0];
        irPara(p.secao);
        setTimeout(() => focarPendencia(p), 80);
        return;
      }
      desenharCorpo(); // tira a caixa de pendências, se havia
      const ambas = Nota.ambas(v.modelo, v.respostas);
      const res = ambas.com;
      const t = res.total;
      const descr = (x) => `${U.pct(x.nota)}${x.classificacao ? ' (' + x.classificacao + (x.travada ? ', limitada por item grave' : '') + ')' : ''}`;
      const texto = (ambas.temPeso ? `Nota com peso ${descr(t)}; sem peso ${descr(ambas.sem.total)}. ` : `Nota ${descr(t)}. `) +
        `${t.c} conformes, ${t.nc} não conformes, ${t.na} não aplicáveis` +
        (t.nav ? `, ${t.nav} não avaliados` : '') + '.' +
        (Historico.semMarcacao(v).length ? ` ${Historico.semMarcacao(v).length} pontos da visita anterior sem marcação vão ficar como "não verificada" (voltam na próxima visita).` : '') +
        (v.assinatura_avaliador && v.assinatura_avaliador.imagem ? '' : ' Falta a sua assinatura (fim da página de observações gerais).') +
        (v.assinatura && v.assinatura.imagem ? '' : ' Sem assinatura do responsável pelo estabelecimento (fica no fim da página de observações gerais).') +
        ' Depois de fechada, a avaliação não pode mais ser editada.';
      if (!(await U.confirmar('Fechar a avaliação?', texto, 'Fechar avaliação'))) return;
      Historico.fecharPendentes(v);
      v.resultado = res;
      v.resultado_sem = ambas.sem;
      v.status = 'FECHADA';
      await gravarJa();
      sessionStorage.removeItem(chavePag);
      App.ir(`#/resultado/${v.id}`);
    }

    /* Chegou do servidor uma versão desta avaliação (outro aparelho). */
    function aoReceber(e) {
      if (!document.body.contains(raiz)) { window.removeEventListener('checklists:recebido', aoReceber); return; }
      const { tabela, reg } = e.detail;
      if (tabela !== 'visitas' || reg.id !== v.id) return;
      if (reg.ativo === false) {
        window.removeEventListener('checklists:recebido', aoReceber);
        transferida = true;
        U.aviso('Esta avaliação foi excluída em outro aparelho.', 'erro');
        App.ir('#/inicio');
        return;
      }
      if (reg.aparelho !== Dados.aparelho() || reg.status !== 'ABERTA') {
        window.removeEventListener('checklists:recebido', aoReceber);
        transferida = true;
        U.aviso(reg.status !== 'ABERTA' ? 'Esta avaliação foi fechada em outro aparelho.' : 'Esta avaliação passou para outro aparelho.', 'erro');
        App.ir(`#/visita/${v.id}`);
        return;
      }
      // Acrescenta respostas e observações que só a outra versão tem (nunca troca o que já está aqui).
      let mudou = false;
      for (const [n, x] of Object.entries(reg.respostas || {})) {
        if (x && x.r && !(v.respostas[n] && v.respostas[n].r)) { v.respostas[n] = x; mudou = true; }
      }
      if (reg.assinatura && reg.assinatura.imagem && !(v.assinatura && v.assinatura.imagem)) { v.assinatura = reg.assinatura; mudou = true; }
      if (reg.assinatura_avaliador && reg.assinatura_avaliador.imagem && !(v.assinatura_avaliador && v.assinatura_avaliador.imagem)) { v.assinatura_avaliador = reg.assinatura_avaliador; mudou = true; }
      if (reg.anteriores && !v.anteriores) { v.anteriores = reg.anteriores; mudou = true; }
      const ids = new Set(v.observacoes.map((o) => o.id));
      for (const o of reg.observacoes || []) if (o.id && !ids.has(o.id)) { v.observacoes.push(o); mudou = true; }
      if (mudou && !document.activeElement.matches('textarea, input')) { desenharCabecalho(); desenharCorpo(); desenharRodape(); }
      else if (mudou) desenharCabecalho();
    }
    window.addEventListener('checklists:recebido', aoReceber);

    desenharCabecalho();
    desenharCorpo();
    desenharRodape();
    return raiz;
  });

  /* ================= resultado ================= */
  App.registrar('resultado', async (id) => {
    const v = await obterVisita(id);
    const ambas = Nota.ambas(v.modelo, v.respostas);
    const res = ambas.com, sem = ambas.sem;
    const t = res.total, ts = sem.total;
    const placar = (x, rotulo) => h('div', { class: 'placar-nota ' + U.corClassificacao(x.classificacao) },
      rotulo ? h('small', null, rotulo) : null,
      h('strong', null, U.pct(x.nota)),
      h('span', null, x.classificacao || 'Sem itens avaliados'),
      x.travada ? h('div', { class: 'trava' }, `Limitada a ${x.classificacao}: ${x.graves} ${x.graves === 1 ? 'item grave não conforme' : 'itens graves não conformes'}`) : null);
    const celNota = (x) => h('td', { class: 'nota-cel ' + U.corClassificacao(x.classificacao) }, U.pct(x.nota));

    // Não conformidades e observações agrupadas por área (ordem das áreas da unidade).
    const ncs = [];
    for (const sec of v.modelo.secoes) for (const it of sec.itens) {
      const x = v.respostas[it.n];
      if (x && x.r === 'NC') ncs.push({ tipo: 'nc', area: x.area || '', item: it, secao: sec, ...x });
    }
    const obs = (v.observacoes || []).map((o) => ({ tipo: 'obs', ...o }));
    const naoAvaliados = [];
    for (const sec of v.modelo.secoes) for (const it of sec.itens) if (Nota.resposta(v.respostas, it.n) === 'NAV') naoAvaliados.push(it);

    let numero = 0; // numeração sequencial no relatório
    const blocoPorArea = (lista, titulo, vazio) => {
      const ordem = [...(v.areas || [])];
      for (const x of lista) if (x.area && !ordem.includes(x.area)) ordem.push(x.area);
      if (lista.some((x) => !x.area)) ordem.push('');
      return h('section', { class: 'cartao' },
        h('h2', null, titulo),
        lista.length ? ordem.filter((a) => lista.some((x) => x.area === a)).map((a) => h('div', { class: 'grupo-area' },
          h('h3', null, a || 'Sem área indicada'),
          h('ol', { class: 'pontos' }, lista.filter((x) => x.area === a).map((x) => {
            numero++;
            return h('li', { value: numero },
              x.tipo === 'nc' ? h('span', { class: 'ref' }, `Pergunta ${x.item.n} · ${x.secao.nome}`) : null,
              x.reincidente ? h('span', { class: 'etiqueta reinc' }, Historico.textoReincidente(x.reincidente)) : null,
              h('p', null, x.descricao),
              (x.fotos || []).length ? h('div', { class: 'fotos' }, x.fotos.map((id) => Fotos.miniatura(id, null))) : null,
              x.tipo === 'nc' ? h('small', { class: 'pergunta' }, x.item.texto) : null,
              x.acao ? h('p', { class: 'acao' }, h('strong', null, 'Ação: '), x.acao) : null,
              x.plano ? h('p', { class: 'acao' }, h('strong', null, 'Plano de ação: '),
                [x.plano.responsavel ? 'responsável ' + x.plano.responsavel : null, x.plano.prazo ? 'prazo ' + U.data(x.plano.prazo) : null].filter(Boolean).join(', ') || 'aberto') : null,
              x.comentario ? h('p', { class: 'acao' }, h('strong', null, 'Comentário: '), x.comentario) : null);
          }))))
          : h('p', { class: 'vazio' }, vazio));
    };

    return h('div', { class: 'pagina resultado' },
      h('div', { class: 'cartao placar' },
        h('div', null,
          h('div', { class: 'cab-unidade' }, `${v.estabelecimento_nome} · ${v.unidade_nome}`),
          h('div', { class: 'cab-modelo' }, v.modelo.nome),
          h('div', { class: 'cab-modelo' }, `Visita de ${U.data(v.data)} · avaliador: ${v.usuario}`),
          v.status !== 'FECHADA' ? h('span', { class: 'etiqueta' }, 'Em andamento') : null),
        h('div', { class: 'placares' }, placar(t, ambas.temPeso ? 'Com peso' : ''), ambas.temPeso ? placar(ts, 'Sem peso') : null)),
      v.usuario === (Dados.sessao() || {}).login ? Sinc.avisoVisita(v.id) : null,
      // Fim da avaliação: salvar e enviar o relatório (pedido do Marcelo em 27/11/2026).
      v.status === 'FECHADA' ? h('div', { class: 'cartao destaque enviar-rel' },
        h('p', null, 'Avaliação fechada. Salve o relatório em PDF ou envie por WhatsApp ou e-mail.'),
        h('button', { class: 'btn ouro grande', onclick: () => App.ir(`#/relatorio/${v.id}`) }, 'Salvar e enviar relatório')) : null,
      h('section', { class: 'cartao' },
        h('h2', null, 'Nota por seção'),
        h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' },
          h('thead', null, h('tr', null, ['Seção', 'C', 'NC', 'N/A', 'N/Av', ...(ambas.temPeso ? ['Com peso', 'Sem peso'] : ['Nota'])].map((c) => h('th', null, c)))),
          h('tbody', null, res.secoes.map((s, i) => h('tr', null,
            h('td', null, `${s.n}. ${s.nome}`), h('td', null, s.c), h('td', null, s.nc), h('td', null, s.na), h('td', null, s.nav),
            celNota(s), ambas.temPeso ? celNota(sem.secoes[i]) : null))),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, t.c), h('td', null, t.nc), h('td', null, t.na), h('td', null, t.nav),
            celNota(t), ambas.temPeso ? celNota(ts) : null)))),
        h('p', { class: 'dica' }, ambas.temPeso
          ? 'Com peso = soma dos pesos dos itens conformes ÷ soma dos pesos dos itens avaliados. Sem peso = itens conformes ÷ itens avaliados. Não aplicável e não avaliado ficam fora da conta.'
          : 'Nota = itens conformes ÷ itens avaliados. Não aplicável e não avaliado ficam fora da conta.',
          v.modelo.trava ? ` Com item grave não conforme, a classificação fica no máximo em ${v.modelo.trava.classificacao_maxima} (a nota em % não muda).` : '')),
      blocoPorArea(ncs, 'Não conformidades por área', 'Nenhuma não conformidade.'),
      blocoPorArea(obs, 'Observações gerais por área', 'Nenhuma observação geral.'),
      Historico.pontos(v).length ? h('section', { class: 'cartao' },
        h('h2', null, `Pontos da visita anterior (${U.data(v.anteriores.data)})`),
        h('ul', { class: 'lista-anteriores' }, Historico.pontos(v).map((p) => h('li', { class: 's-' + (p.situacao || 'nenhuma') },
          h('strong', null, Historico.NOME_SITUACAO[p.situacao || ''] + ': '),
          `${p.tipo === 'nc' ? 'Pergunta ' + p.n : 'Observação'}${p.area ? ' · ' + p.area : ''} — ${p.descricao}`,
          Historico.prazo(p, v.data) ? h('small', { class: 'anterior-prazo' + (Historico.prazo(p, v.data).vencido ? ' vencido' : '') }, ' ' + Historico.prazo(p, v.data).texto) : null)))) : null,
      naoAvaliados.length ? h('section', { class: 'cartao' },
        h('h2', null, `Itens não avaliados (${naoAvaliados.length})`),
        h('ul', { class: 'nao-avaliados' }, naoAvaliados.map((it) => h('li', null, `${it.n} — ${it.texto}`)))) : null,
      h('div', { class: 'botoes' },
        h('button', { class: 'btn secundario', onclick: () => App.ir('#/inicio') }, 'Voltar ao início'),
        podeEditar(v) || emOutroAparelho(v) ? h('button', { class: 'btn primario', onclick: () => App.ir(`#/visita/${v.id}`) }, 'Continuar preenchendo') : null,
        h('button', { class: 'btn ouro', onclick: () => App.ir(`#/relatorio/${v.id}`) }, v.status === 'FECHADA' ? 'Salvar e enviar relatório' : 'Prévia do relatório')));
  });
})();
