/* Histórico entre visitas (pedido do Marcelo em 27/11/2026).
 * Ao abrir uma avaliação, as não conformidades e as observações gerais da última avaliação FECHADA da
 * mesma unidade (mesmo checklist) voltam como "pontos da visita anterior". Para cada um, quem avalia marca:
 *   persiste  -> o ponto é registrado de novo nesta avaliação, marcado como REINCIDENTE
 *                (NC: a pergunta vira Não conforme; observação: vira uma observação nova);
 *   resolvida -> sai da lista;
 *   não verificada -> volta de novo na próxima visita (o que ficar sem marcação vira "não verificada" ao fechar).
 * Fica na avaliação, campo `anteriores` { visita_id, data, pontos: [...] } (null = não há visita anterior). */
(function (raiz) {
  'use strict';
  const { h } = U;

  const SITUACOES = [
    { s: 'persiste', rotulo: 'Persiste' },
    { s: 'resolvida', rotulo: 'Resolvida' },
    { s: 'nao_verificada', rotulo: 'Não verificada' },
  ];
  const NOME_SITUACAO = { persiste: 'Persiste', resolvida: 'Resolvida', nao_verificada: 'Não verificada', '': 'Sem marcação' };

  function mesmoChecklist(a, b) {
    return a.modelo_id === b.modelo_id || (a.modelo && b.modelo && a.modelo.nome === b.modelo.nome);
  }

  /* Última avaliação fechada da mesma unidade e do mesmo checklist, com data até a desta. */
  function visitaAnterior(v, visitas) {
    return visitas
      .filter((x) => x.id !== v.id && x.ativo !== false && x.status === 'FECHADA' && x.unidade_id === v.unidade_id && mesmoChecklist(x, v) &&
        String(x.data || '') <= String(v.data || ''))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.alterado || '').localeCompare(String(a.alterado || '')))[0] || null;
  }

  /* Monta a lista de pontos que voltam da visita anterior. */
  function montar(v, visitas) {
    const p = visitaAnterior(v, visitas);
    if (!p) return null;
    const pontos = [];
    const origem = (x) => (x && x.reincidente) || null; // já vinha de antes: guarda desde quando e quantas vezes
    for (const sec of (p.modelo && p.modelo.secoes) || []) for (const it of sec.itens) {
      const x = (p.respostas || {})[it.n];
      if (!x || x.r !== 'NC') continue;
      const o = origem(x);
      pontos.push({ chave: `${p.id}:${it.n}`, tipo: 'nc', n: it.n, pergunta: it.texto, secao: sec.nome, area: x.area || '',
        descricao: x.descricao || '', fotos: [...(x.fotos || [])], desde: (o && o.desde) || p.data,
        vezes: o ? o.vezes || 2 : 1, // nº de visitas seguidas em que apareceu
        situacao: '' });
    }
    for (const ob of p.observacoes || []) {
      if (!String(ob.descricao || '').trim()) continue;
      const o = origem(ob);
      pontos.push({ chave: `${p.id}:obs:${ob.id}`, tipo: 'obs', area: ob.area || '', descricao: ob.descricao, fotos: [...(ob.fotos || [])],
        desde: (o && o.desde) || p.data, vezes: o ? o.vezes || 2 : 1, situacao: '' });
    }
    // O que não foi verificado na visita anterior continua aparecendo.
    for (const q of (p.anteriores && p.anteriores.pontos) || []) {
      if (q.situacao === 'nao_verificada' || !q.situacao) pontos.push({ ...q, situacao: '', nao_verificada_em: p.data });
    }
    return { visita_id: p.id, data: p.data, pontos };
  }

  /* Preenche `anteriores` na avaliação aberta, se ainda não tiver. Devolve true se mudou. */
  async function preparar(v) {
    if (v.anteriores !== undefined) return false;
    v.anteriores = montar(v, await Dados.listar('visitas'));
    return true;
  }

  function pontos(v) { return (v.anteriores && v.anteriores.pontos) || []; }

  /* Muda a situação de um ponto e ajusta a avaliação (NC reincidente / observação reincidente). */
  function marcar(v, p, situacao) {
    const antes = p.situacao || '';
    p.situacao = antes === situacao ? '' : situacao; // tocar de novo desmarca
    const marca = { chave: p.chave, desde: p.desde, vezes: (p.vezes || 1) + 1 };
    let aviso = '';
    if (p.tipo === 'nc') {
      const x = v.respostas[p.n] || {};
      if (p.situacao === 'persiste') {
        x.r = 'NC';
        if (!String(x.descricao || '').trim()) x.descricao = p.descricao;
        if (!x.area && p.area) x.area = p.area;
        x.reincidente = marca;
        v.respostas[p.n] = x;
        aviso = `Pergunta ${p.n} marcada como Não conforme (reincidente). Atualize a descrição se mudou algo.`;
      } else if (antes === 'persiste' && x.reincidente && x.reincidente.chave === p.chave) {
        delete x.reincidente;
        if (x.r === 'NC') aviso = `A pergunta ${p.n} continua como Não conforme. Mude a resposta se precisar.`;
      }
    } else {
      const k = v.observacoes.findIndex((o) => o.reincidente && o.reincidente.chave === p.chave);
      if (p.situacao === 'persiste' && k < 0) {
        v.observacoes.push({ id: U.uuid(), area: p.area || '', descricao: p.descricao, acao: '', fotos: [], reincidente: marca });
        aviso = 'Observação copiada para as observações gerais desta avaliação (reincidente).';
      } else if (p.situacao !== 'persiste' && k >= 0) {
        const o = v.observacoes[k];
        if (o.descricao === p.descricao && !(o.fotos || []).length && !o.acao && !o.plano) v.observacoes.splice(k, 1);
        else delete o.reincidente;
      }
    }
    return aviso;
  }

  /* A pergunta deixou de ser NC: o ponto que "persistia" passa a "resolvida". */
  function aoResponder(v, n) {
    const x = v.respostas[n];
    if (!x || x.r === 'NC' || !x.reincidente) return '';
    const p = pontos(v).find((q) => q.chave === x.reincidente.chave);
    delete x.reincidente;
    if (p && p.situacao === 'persiste') { p.situacao = x.r === 'C' ? 'resolvida' : ''; return x.r === 'C' ? 'O ponto da visita anterior foi marcado como resolvido.' : ''; }
    return '';
  }

  /* Ao fechar: o que ficou sem marcação vira "não verificada" (volta na próxima visita). */
  function semMarcacao(v) { return pontos(v).filter((p) => !p.situacao); }
  function fecharPendentes(v) { for (const p of semMarcacao(v)) p.situacao = 'nao_verificada'; }

  function textoReincidente(r) {
    if (!r) return '';
    return `REINCIDENTE · desde ${U.data(r.desde)}${r.vezes > 2 ? ` · ${r.vezes}ª visita seguida` : ''}`;
  }

  /* Cartão de um ponto. compacto = dentro da pergunta (sem fotos nem pergunta). */
  function cartao(v, p, aoMudar, compacto) {
    const resp = p.tipo === 'nc' ? v.respostas[p.n] : null;
    const dicaAgora = p.tipo === 'nc' && !p.situacao && resp && resp.r
      ? `Nesta visita a pergunta ${p.n} está como ${{ C: 'Conforme', NC: 'Não conforme', NA: 'Não aplicável', NAV: 'Não avaliado' }[resp.r]}.` : '';
    return h('div', { class: `anterior s-${p.situacao || 'nenhuma'}${compacto ? ' compacto' : ''}`, 'data-chave': p.chave },
      h('div', { class: 'anterior-ref' },
        compacto ? `Visita anterior (${U.data(p.desde)})` : (p.tipo === 'nc' ? `Pergunta ${p.n} · ${p.secao}` : 'Observação geral'),
        p.vezes > 1 ? h('span', { class: 'etiqueta reinc' }, `já reincidente, desde ${U.data(p.desde)}`) : null,
        p.nao_verificada_em ? h('span', { class: 'etiqueta' }, `não verificada em ${U.data(p.nao_verificada_em)}`) : null),
      h('p', { class: 'anterior-desc' }, p.descricao || '(sem descrição)', compacto && p.area ? h('small', null, ` · ${p.area}`) : null),
      !compacto && (p.fotos || []).length ? h('div', { class: 'fotos' }, p.fotos.map((id) => Fotos.miniatura(id, null))) : null,
      dicaAgora ? h('small', { class: 'dica' }, dicaAgora) : null,
      h('div', { class: 'situacoes', role: 'radiogroup', 'aria-label': 'Situação do ponto da visita anterior' },
        SITUACOES.map((b) => h('button', {
          type: 'button', class: `sit sit-${b.s}${p.situacao === b.s ? ' marcada' : ''}`, role: 'radio', 'aria-checked': String(p.situacao === b.s),
          onclick: () => { const msg = marcar(v, p, b.s); aoMudar(p); if (msg) U.aviso(msg); },
        }, b.rotulo))));
  }

  raiz.Historico = { preparar, montar, pontos, marcar, aoResponder, semMarcacao, fecharPendentes, cartao, textoReincidente, NOME_SITUACAO };
})(this);
