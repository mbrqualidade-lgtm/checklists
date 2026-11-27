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

  /* ================= preenchimento ================= */
  App.registrar('visita', async (id, pagParam) => {
    const v = await Dados.obter('visitas', id);
    if (!v) throw new Error('Avaliação não encontrada neste aparelho.');
    if (!podeEditar(v)) { setTimeout(() => App.ir(`#/resultado/${id}`)); return h('div'); }

    const nSecoes = v.modelo.secoes.length;      // última página = observações gerais
    const chavePag = 'pag:' + v.id;
    let pag = Math.min(Number(pagParam ?? sessionStorage.getItem(chavePag) ?? 0) || 0, nSecoes);
    let pendentes = [];

    const gravar = U.debounce(() => Dados.salvar('visitas', v), 400);
    const gravarJa = () => Dados.salvar('visitas', v);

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
            h('div', { class: 'cab-modelo' }, `${v.modelo.nome}${v.variante_nome ? ' — ' + v.variante_nome : ''} · ${U.data(v.data)}`)),
          h('button', { class: 'btn secundario pequeno', onclick: async () => { await gravarJa(); U.aviso('Avaliação salva. Continue quando quiser.'); App.ir('#/inicio'); } }, 'Salvar e sair')),
        Telas.barra(p.pct, `${p.feitos} de ${p.total} respondidas`));
    }

    function contagemSecao(sec) {
      const feitos = sec.itens.filter((it) => v.respostas[it.n] && v.respostas[it.n].r).length;
      return `${feitos}/${sec.itens.length}`;
    }

    function desenharRodape() {
      const sel = h('select', { class: 'sel-secao', 'aria-label': 'Ir para a seção', onchange: (e) => irPara(Number(e.target.value)) },
        v.modelo.secoes.map((s, i) => h('option', { value: i, selected: i === pag }, `${s.n}. ${s.nome} (${contagemSecao(s)})`)),
        h('option', { value: nSecoes, selected: pag === nSecoes }, `Observações gerais (${v.observacoes.length})`));
      rodape.replaceChildren(
        h('button', { class: 'btn secundario', disabled: pag === 0, onclick: () => irPara(pag - 1) }, '◀ Anterior'),
        sel,
        pag < nSecoes
          ? h('button', { class: 'btn primario', onclick: () => irPara(pag + 1) }, 'Próxima ▶')
          : h('button', { class: 'btn ouro', onclick: fechar }, 'Fechar avaliação'));
    }

    function irPara(i) {
      pag = Math.max(0, Math.min(nSecoes, i));
      sessionStorage.setItem(chavePag, pag);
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
      const sec = v.modelo.secoes[pag];
      corpo.replaceChildren(
        caixaPendencias() || '',
        h('h2', { class: 'titulo-secao' }, h('span', { class: 'num-secao' }, sec.n), sec.nome,
          h('small', null, `Seção ${pag + 1} de ${nSecoes}`)),
        pag === 0 && v.modelo.orientacao ? h('p', { class: 'dica' }, v.modelo.orientacao) : '',
        h('div', { class: 'botoes-secao' },
          h('button', { class: 'btn secundario pequeno', onclick: () => marcarRestantes('C') }, 'Marcar restantes como Conforme'),
          h('button', { class: 'btn secundario pequeno', onclick: () => marcarRestantes('NA') }, 'Restantes: Não aplicável')),
        ...sec.itens.map((it) => cartaoItem(it)));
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
          v.usa_peso ? h('span', { class: `peso p${it.peso}`, title: 'Peso ' + it.peso }, ROTULO_PESO[it.peso] || 'Peso ' + it.peso) : null),
        h('div', { class: 'respostas', role: 'radiogroup', 'aria-label': 'Resposta do item ' + it.n },
          BOTOES.map((b) => h('button', {
            class: `resp resp-${b.r}${x.r === b.r ? ' marcada' : ''}`, role: 'radio', 'aria-checked': String(x.r === b.r), title: b.rotulo,
            onclick: () => responder(it, b.r),
          }, h('span', { class: 'resp-longo' }, b.rotulo), h('span', { class: 'resp-curto' }, b.curto)))),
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
      return h('div', { class: 'bloco-nc' },
        h('label', { class: 'campo' },
          h('span', null, 'Descrição da não conformidade', h('span', { class: 'obrig' }, ' *')),
          h('textarea', { rows: 3, placeholder: 'O que foi visto e onde. Ex.: pia de mãos sem papel toalha na área de manipulação.',
            oninput: (e) => { r().descricao = e.target.value; gravar(); if (e.target.value.trim()) { e.target.closest('.item').classList.remove('pendente'); atualizarPendencias(); } } }, x.descricao || '')),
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
      await gravarJa();
      if (pendentes.length) pendentes = Nota.pendenciasParaFechar(v.modelo, v.respostas, v.observacoes);
      const antigo = document.getElementById(idItem(it.n));
      const novo = cartaoItem(it);
      antigo.replaceWith(novo);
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
        } }, '＋ Adicionar observação'));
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
        h('div', { class: 'obs-cab' }, h('strong', null, `Observação ${k + 1}`),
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
      const res = Nota.calcular(v.modelo, v.usa_peso, v.respostas);
      const t = res.total;
      const texto = `Nota ${U.pct(t.nota)}${t.classificacao ? ' (' + t.classificacao + (t.travada ? ', limitada por item grave' : '') + ')' : ''}. ` +
        `${t.c} conformes, ${t.nc} não conformes, ${t.na} não aplicáveis` +
        (t.nav ? `, ${t.nav} não avaliados (aparecem no relatório)` : '') + '. Depois de fechada, a avaliação não pode mais ser editada.';
      if (!(await U.confirmar('Fechar a avaliação?', texto, 'Fechar avaliação'))) return;
      v.resultado = res;
      v.status = 'FECHADA';
      await gravarJa();
      sessionStorage.removeItem(chavePag);
      App.ir(`#/resultado/${v.id}`);
    }

    desenharCabecalho();
    desenharCorpo();
    desenharRodape();
    return raiz;
  });

  /* ================= resultado ================= */
  App.registrar('resultado', async (id) => {
    const v = await Dados.obter('visitas', id);
    if (!v) throw new Error('Avaliação não encontrada neste aparelho.');
    const res = v.resultado || Nota.calcular(v.modelo, v.usa_peso, v.respostas);
    const t = res.total;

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
              h('p', null, x.descricao),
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
          h('div', { class: 'cab-modelo' }, `${v.modelo.nome}${v.variante_nome ? ' — ' + v.variante_nome : ''}`),
          h('div', { class: 'cab-modelo' }, `Visita de ${U.data(v.data)} · avaliador: ${v.usuario}`),
          v.status !== 'FECHADA' ? h('span', { class: 'etiqueta' }, 'Em andamento') : null),
        h('div', { class: 'placar-nota ' + U.corClassificacao(t.classificacao) },
          h('strong', null, U.pct(t.nota)),
          h('span', null, t.classificacao || 'Sem itens avaliados'),
          t.travada ? h('div', { class: 'trava' }, `Limitada a ${t.classificacao}: ${t.graves} ${t.graves === 1 ? 'item grave não conforme' : 'itens graves não conformes'}`) : null)),
      h('section', { class: 'cartao' },
        h('h2', null, 'Nota por seção'),
        h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' },
          h('thead', null, h('tr', null, ['Seção', 'C', 'NC', 'N/A', 'N/Av', 'Nota'].map((c) => h('th', null, c)))),
          h('tbody', null, res.secoes.map((s) => h('tr', null,
            h('td', null, `${s.n}. ${s.nome}`), h('td', null, s.c), h('td', null, s.nc), h('td', null, s.na), h('td', null, s.nav),
            h('td', { class: 'nota-cel ' + U.corClassificacao(s.classificacao) }, U.pct(s.nota))))),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, t.c), h('td', null, t.nc), h('td', null, t.na), h('td', null, t.nav),
            h('td', { class: 'nota-cel ' + U.corClassificacao(t.classificacao) }, U.pct(t.nota)))))),
        h('p', { class: 'dica' }, v.usa_peso
          ? 'Nota = soma dos pesos dos itens conformes ÷ soma dos pesos dos itens avaliados. Não aplicável e não avaliado ficam fora da conta.'
          : 'Nota = itens conformes ÷ itens avaliados. Não aplicável e não avaliado ficam fora da conta.',
          v.modelo.trava ? ` Com item grave não conforme, a classificação fica no máximo em ${v.modelo.trava.classificacao_maxima} (a nota em % não muda).` : '')),
      blocoPorArea(ncs, 'Não conformidades por área', 'Nenhuma não conformidade.'),
      blocoPorArea(obs, 'Observações gerais por área', 'Nenhuma observação geral.'),
      naoAvaliados.length ? h('section', { class: 'cartao' },
        h('h2', null, `Itens não avaliados (${naoAvaliados.length})`),
        h('ul', { class: 'nao-avaliados' }, naoAvaliados.map((it) => h('li', null, `${it.n} — ${it.texto}`)))) : null,
      h('div', { class: 'botoes' },
        h('button', { class: 'btn secundario', onclick: () => App.ir('#/inicio') }, 'Voltar ao início'),
        podeEditar(v) ? h('button', { class: 'btn primario', onclick: () => App.ir(`#/visita/${v.id}`) }, 'Continuar preenchendo') : null,
        h('button', { class: 'btn secundario', disabled: true, title: 'Entra na próxima etapa' }, 'Relatório em PDF (próxima etapa)')));
  });
})();
