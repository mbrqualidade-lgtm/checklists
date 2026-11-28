/* Evolução da unidade (pedido do Marcelo em 27/11/2026): nota de cada visita, nota por seção ao longo
 * do tempo, problemas que mais se repetem e planos de ação da última visita.
 * Usa só avaliações FECHADAS (não excluídas) que estão neste aparelho (com servidor, todas descem para todos).
 * As visitas são agrupadas por unidade + nome do checklist; a mesma pergunta é reconhecida pela
 * identidade fixa (Nota.chaveItem), mesmo que o número tenha mudado no editor de checklist. */
(function () {
  'use strict';
  const { h } = U;

  const ordemData = (a, b) => String(a.data).localeCompare(String(b.data)) || String(a.alterado || '').localeCompare(String(b.alterado || ''));

  function grupos(visitas) {
    const m = new Map();
    for (const v of visitas) {
      if (v.ativo === false || v.status !== 'FECHADA' || !v.modelo) continue;
      const k = v.unidade_id + '|' + v.modelo.nome;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(v);
    }
    for (const l of m.values()) l.sort(ordemData); // mais antiga primeiro
    return m;
  }

  function num(n) { return n.toFixed(1).replace('.', ','); }

  function variacao(atual, anterior) {
    if (atual === null || atual === undefined || anterior === null || anterior === undefined) return null;
    const d = atual - anterior;
    if (Math.abs(d) < 0.05) return h('span', { class: 'variacao igual', title: 'Igual à visita anterior' }, '= igual');
    return h('span', { class: 'variacao ' + (d > 0 ? 'sobe' : 'desce'), title: 'Comparado com a visita anterior' },
      `${d > 0 ? '▲' : '▼'} ${num(Math.abs(d))} ${num(Math.abs(d)) === '1,0' ? 'ponto' : 'pontos'}`);
  }

  function chip(t, rotulo) {
    return h('span', { class: 'nota-curta' },
      rotulo ? h('small', null, rotulo) : null,
      h('span', { class: 'nota ' + U.corClassificacao(t.classificacao) }, U.pct(t.nota)),
      h('span', null, (t.classificacao || '') + (t.travada ? ' (limitada)' : '')));
  }

  function dias(iso) {
    const a = Date.parse(iso + 'T12:00:00'), b = Date.parse(U.hoje() + 'T12:00:00');
    return Math.round((a - b) / 86400000);
  }

  /* ---------------- lista de unidades ---------------- */
  App.registrar('evolucao', async (unidadeId, nomeModelo) => {
    const [visitas, unidades, ests] = await Promise.all([Dados.listar('visitas'), Dados.listar('unidades'), Dados.listar('estabelecimentos')]);
    const g = grupos(visitas);
    if (unidadeId) return detalhe(g.get(unidadeId + '|' + nomeModelo) || [], unidades, ests);

    const nomeEst = (id) => (ests.find((e) => e.id === id) || {}).nome || '';
    const cartoes = [...g.values()]
      .map((l) => ({ l, ult: l[l.length - 1] }))
      .sort((a, b) => `${a.ult.estabelecimento_nome} ${a.ult.unidade_nome} ${a.ult.modelo.nome}`.localeCompare(`${b.ult.estabelecimento_nome} ${b.ult.unidade_nome} ${b.ult.modelo.nome}`, 'pt-BR', { numeric: true }))
      .map(({ l, ult }) => {
        const a = Nota.ambas(ult.modelo, ult.respostas);
        const ant = l.length > 1 ? Nota.ambas(l[l.length - 2].modelo, l[l.length - 2].respostas) : null;
        return h('a', { class: 'cartao visita', href: `#/evolucao/${encodeURIComponent(ult.unidade_id)}/${encodeURIComponent(ult.modelo.nome)}` },
          h('div', { class: 'visita-topo' },
            h('strong', null, `${ult.estabelecimento_nome || nomeEst(ult.estabelecimento_id)} · ${ult.unidade_nome}`),
            h('span', { class: 'data' }, `${l.length} ${l.length === 1 ? 'visita' : 'visitas'}`)),
          h('div', { class: 'visita-modelo' }, `${ult.modelo.nome} · última em ${U.data(ult.data)}`),
          h('div', { class: 'visita-nota' },
            chip(a.com.total, a.temPeso ? 'com peso' : ''),
            a.temPeso ? chip(a.sem.total, 'sem peso') : null,
            ant ? variacao(a.com.total.nota, ant.com.total.nota) : null));
      });
    return h('div', { class: 'pagina' },
      h('h1', null, 'Evolução'),
      h('p', { class: 'dica' }, 'Como cada unidade está indo de uma visita para outra. Toque numa unidade para ver as notas de cada visita, a nota por seção, os problemas que mais se repetem e os planos de ação.'),
      cartoes.length ? h('div', { class: 'lista' }, cartoes) : h('p', { class: 'vazio' }, 'Ainda não há avaliações fechadas.'));
  });

  /* ---------------- uma unidade ---------------- */
  function detalhe(lista) {
    if (!lista.length) return h('div', { class: 'pagina' }, h('p', { class: 'vazio' }, 'Nenhuma avaliação fechada para esta unidade.'),
      h('button', { class: 'btn secundario', onclick: () => App.ir('#/evolucao') }, 'Voltar'));
    const ult = lista[lista.length - 1];
    const calc = lista.map((v) => ({ v, a: Nota.ambas(v.modelo, v.respostas) }));
    const temPeso = calc.some((c) => c.a.temPeso);

    // 1. Nota de cada visita (mais recente primeiro)
    const linhasVisitas = calc.map((c, i) => {
      const t = c.a.com.total;
      const ant = i > 0 ? calc[i - 1].a.com.total.nota : null;
      return h('a', { class: 'evol-visita', href: `#/resultado/${c.v.id}` },
        h('div', { class: 'evol-data' }, U.data(c.v.data), h('small', null, c.v.usuario_nome || c.v.usuario || '')),
        h('div', { class: 'evol-barra' },
          h('div', { class: 'evol-trilho' }, h('div', { class: 'evol-preench ' + U.corClassificacao(t.classificacao), style: { width: Math.max(2, t.nota || 0) + '%' } })),
          h('div', { class: 'evol-legenda' },
            chip(t, temPeso ? 'com peso' : ''),
            temPeso ? chip(c.a.sem.total, 'sem peso') : null,
            h('span', { class: 'dica' }, `${t.nc} NC`),
            variacao(t.nota, ant))));
    }).reverse();

    // 2. Nota por seção nas últimas 5 visitas (seções pelo nome, da mais recente)
    const ultimas = calc.slice(-5);
    const secoes = ult.modelo.secoes.map((s) => s.nome);
    const tabela = h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela evol-tabela' },
      h('thead', null, h('tr', null, h('th', null, 'Seção'), ultimas.map((c) => h('th', null, U.data(c.v.data).slice(0, 5) + '/' + String(c.v.data).slice(2, 4))))),
      h('tbody', null, secoes.map((nome) => h('tr', null, h('td', null, nome), ultimas.map((c) => {
        const s = c.a.com.secoes.find((x) => x.nome === nome);
        return s && s.nota !== null ? h('td', { class: 'nota-cel ' + U.corClassificacao(s.classificacao) }, U.pct(s.nota, 0)) : h('td', { class: 'dica' }, '—');
      })))),
      h('tfoot', null, h('tr', null, h('td', null, 'Total'), ultimas.map((c) => h('td', { class: 'nota-cel ' + U.corClassificacao(c.a.com.total.classificacao) }, U.pct(c.a.com.total.nota, 0)))))));

    // 3. Problemas que mais se repetem (mesma pergunta NC em mais de uma visita)
    const cont = new Map();
    for (const { v } of calc) {
      for (const sec of v.modelo.secoes) for (const it of sec.itens) {
        const x = (v.respostas || {})[it.n];
        if (!x || x.r !== 'NC') continue;
        const k = Nota.chaveItem(it);
        const c = cont.get(k) || { vezes: 0 };
        Object.assign(c, { vezes: c.vezes + 1, n: it.n, texto: it.texto, secao: sec.nome, ultima: v.data, descricao: x.descricao || '', naUltima: v.id === ult.id });
        cont.set(k, c);
      }
    }
    const repetidos = [...cont.values()].filter((c) => c.vezes > 1)
      .sort((a, b) => b.vezes - a.vezes || Number(b.naUltima) - Number(a.naUltima) || String(a.n).localeCompare(String(b.n), 'pt-BR', { numeric: true }))
      .slice(0, 15);

    // 4. Planos de ação da última visita
    const planos = [];
    for (const sec of ult.modelo.secoes) for (const it of sec.itens) {
      const x = (ult.respostas || {})[it.n];
      if (x && x.r === 'NC' && x.plano) planos.push({ ref: `Pergunta ${it.n} · ${sec.nome}`, area: x.area, descricao: x.descricao, plano: x.plano });
    }
    for (const o of ult.observacoes || []) if (o.plano) planos.push({ ref: 'Observação geral', area: o.area, descricao: o.descricao, plano: o.plano });
    planos.sort((a, b) => String(a.plano.prazo || '9999').localeCompare(String(b.plano.prazo || '9999')));
    const situacaoPrazo = (p) => {
      if (!p.prazo) return h('span', { class: 'etiqueta' }, 'sem prazo');
      const d = dias(p.prazo);
      if (d < 0) return h('span', { class: 'etiqueta reinc' }, `vencido há ${-d} ${d === -1 ? 'dia' : 'dias'}`);
      if (d === 0) return h('span', { class: 'etiqueta aviso-prazo' }, 'vence hoje');
      return h('span', { class: 'etiqueta' + (d <= 7 ? ' aviso-prazo' : '') }, `faltam ${d} ${d === 1 ? 'dia' : 'dias'}`);
    };

    return h('div', { class: 'pagina evolucao' },
      h('div', { class: 'cartao' },
        h('div', { class: 'cab-unidade' }, `${ult.estabelecimento_nome} · ${ult.unidade_nome}`),
        h('div', { class: 'cab-modelo' }, ult.modelo.nome),
        h('div', { class: 'cab-modelo' }, lista.length === 1 ? `1 visita, em ${U.data(ult.data)}` : `${lista.length} visitas, de ${U.data(lista[0].data)} a ${U.data(ult.data)}`)),
      h('section', { class: 'cartao' },
        h('h2', null, 'Nota de cada visita'),
        h('p', { class: 'dica' }, 'Da mais recente para a mais antiga. ▲▼ = diferença para a visita anterior (com peso). Toque numa visita para abrir.'),
        h('div', { class: 'evol-lista' }, linhasVisitas)),
      h('section', { class: 'cartao' },
        h('h2', null, 'Nota por seção'),
        h('p', { class: 'dica' }, `${ultimas.length === 1 ? 'Última visita' : `Últimas ${ultimas.length} visitas`}${temPeso ? ', nota com peso' : ''}. "—" = seção sem itens avaliados (ou que não existia).`),
        tabela),
      h('section', { class: 'cartao' },
        h('h2', null, 'Problemas que mais se repetem'),
        repetidos.length ? h('ol', { class: 'pontos' }, repetidos.map((c) => h('li', null,
          h('span', { class: 'ref' }, `Pergunta ${c.n} · ${c.secao}`),
          c.naUltima ? h('span', { class: 'etiqueta reinc' }, 'também na última visita') : null,
          h('p', null, c.texto),
          h('small', { class: 'dica' }, `Não conforme em ${c.vezes} de ${lista.length} visitas · última vez em ${U.data(c.ultima)}${c.descricao ? ': ' + c.descricao : ''}`))))
          : h('p', { class: 'vazio' }, lista.length > 1 ? 'Nenhuma pergunta foi não conforme em mais de uma visita.' : 'Aparece a partir da segunda visita.')),
      h('section', { class: 'cartao' },
        h('h2', null, `Planos de ação da última visita (${U.data(ult.data)})`),
        planos.length ? h('ul', { class: 'lista-planos' }, planos.map((p) => h('li', null,
          h('div', null, h('span', { class: 'ref' }, p.ref + (p.area ? ' · ' + p.area : '')), situacaoPrazo(p.plano)),
          h('p', null, p.descricao || ''),
          h('small', { class: 'dica' }, [p.plano.responsavel ? 'Responsável: ' + p.plano.responsavel : 'Sem responsável indicado', p.plano.prazo ? 'prazo ' + U.data(p.plano.prazo) : null].filter(Boolean).join(' · ')))))
          : h('p', { class: 'vazio' }, 'A última visita não tem plano de ação.'),
        h('p', { class: 'dica' }, 'Na próxima visita, cada ponto volta na página "Visita anterior", com o aviso de prazo vencido.')),
      h('div', { class: 'botoes' },
        h('button', { class: 'btn secundario', onclick: () => App.ir('#/evolucao') }, 'Voltar'),
        h('button', { class: 'btn primario', onclick: () => App.ir(`#/resultado/${ult.id}`) }, 'Abrir a última avaliação')));
  }
})();
