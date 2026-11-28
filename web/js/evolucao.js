/* Evolução da unidade (pedido do Marcelo em 27/11/2026): nota de cada visita, nota por seção ao longo
 * do tempo, problemas que mais se repetem e planos de ação da última visita.
 * Usa só avaliações FECHADAS (não excluídas) que estão neste aparelho (com servidor, todas descem para todos).
 * As visitas são agrupadas por unidade + nome do checklist; a mesma pergunta é reconhecida pela
 * identidade fixa (Nota.chaveItem), mesmo que o número tenha mudado no editor de checklist.
 * Relatório de evolução em PDF para o cliente (pedido do Marcelo em 28/11/2026): rota #/evolucao-pdf/<unidade>/<checklist>,
 * mesmas informações da tela em páginas A4, no layout do relatório da avaliação (web/js/relatorio.js). */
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

  /* Diferença de nota em texto: "▲ 3,5 pontos", "▼ 1,0 ponto", "= igual" (null se faltar uma das notas). */
  function textoVariacao(atual, anterior) {
    if (atual === null || atual === undefined || anterior === null || anterior === undefined) return null;
    const d = atual - anterior;
    if (Math.abs(d) < 0.05) return { classe: 'igual', texto: '= igual' };
    return { classe: d > 0 ? 'sobe' : 'desce', texto: `${d > 0 ? '▲' : '▼'} ${num(Math.abs(d))} ${num(Math.abs(d)) === '1,0' ? 'ponto' : 'pontos'}` };
  }

  function variacao(atual, anterior) {
    const t = textoVariacao(atual, anterior);
    if (!t) return null;
    return h('span', { class: 'variacao ' + t.classe, title: 'Comparado com a visita anterior' }, t.texto);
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

  /* Situação do prazo de um plano de ação, contada de hoje: {texto, nivel: vencido|perto|ok|sem}. */
  function prazoHoje(p) {
    if (!p.prazo) return { texto: 'sem prazo', nivel: 'sem' };
    const d = dias(p.prazo);
    if (d < 0) return { texto: `vencido há ${-d} ${d === -1 ? 'dia' : 'dias'}`, nivel: 'vencido' };
    if (d === 0) return { texto: 'vence hoje', nivel: 'perto' };
    return { texto: `faltam ${d} ${d === 1 ? 'dia' : 'dias'}`, nivel: d <= 7 ? 'perto' : 'ok' };
  }

  /* Tudo o que a tela e o PDF mostram, calculado uma vez. lista = visitas fechadas, mais antiga primeiro. */
  function analisar(lista) {
    const ult = lista[lista.length - 1];
    const calc = lista.map((v) => ({ v, a: Nota.ambas(v.modelo, v.respostas) }));
    const temPeso = calc.some((c) => c.a.temPeso);
    const ultimas = calc.slice(-5);
    const secoes = ult.modelo.secoes.map((s) => s.nome);

    // Problemas que mais se repetem (mesma pergunta NC em mais de uma visita)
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

    // Planos de ação da última visita
    const planos = [];
    for (const sec of ult.modelo.secoes) for (const it of sec.itens) {
      const x = (ult.respostas || {})[it.n];
      if (x && x.r === 'NC' && x.plano) planos.push({ ref: `Pergunta ${it.n} · ${sec.nome}`, area: x.area, descricao: x.descricao, plano: x.plano });
    }
    for (const o of ult.observacoes || []) if (o.plano) planos.push({ ref: 'Observação geral', area: o.area, descricao: o.descricao, plano: o.plano });
    planos.sort((a, b) => String(a.plano.prazo || '9999').localeCompare(String(b.plano.prazo || '9999')));

    return { lista, ult, calc, temPeso, ultimas, secoes, repetidos, planos };
  }

  /* ---------------- lista de unidades ---------------- */
  App.registrar('evolucao', async (unidadeId, nomeModelo) => {
    const [visitas, unidades, ests] = await Promise.all([Dados.listar('visitas'), Dados.listar('unidades'), Dados.listar('estabelecimentos')]);
    const g = grupos(visitas);
    if (unidadeId) return detalhe(g.get(unidadeId + '|' + nomeModelo) || []);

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
    const { ult, calc, temPeso, ultimas, secoes, repetidos, planos } = analisar(lista);
    const rotaPdf = `#/evolucao-pdf/${encodeURIComponent(ult.unidade_id)}/${encodeURIComponent(ult.modelo.nome)}`;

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
    const tabela = h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela evol-tabela' },
      h('thead', null, h('tr', null, h('th', null, 'Seção'), ultimas.map((c) => h('th', null, U.data(c.v.data).slice(0, 5) + '/' + String(c.v.data).slice(2, 4))))),
      h('tbody', null, secoes.map((nome) => h('tr', null, h('td', null, nome), ultimas.map((c) => {
        const s = c.a.com.secoes.find((x) => x.nome === nome);
        return s && s.nota !== null ? h('td', { class: 'nota-cel ' + U.corClassificacao(s.classificacao) }, U.pct(s.nota, 0)) : h('td', { class: 'dica' }, '—');
      })))),
      h('tfoot', null, h('tr', null, h('td', null, 'Total'), ultimas.map((c) => h('td', { class: 'nota-cel ' + U.corClassificacao(c.a.com.total.classificacao) }, U.pct(c.a.com.total.nota, 0)))))));

    const situacaoPrazo = (p) => {
      const s = prazoHoje(p);
      return h('span', { class: 'etiqueta' + (s.nivel === 'vencido' ? ' reinc' : s.nivel === 'perto' ? ' aviso-prazo' : '') }, s.texto);
    };

    return h('div', { class: 'pagina evolucao' },
      h('div', { class: 'cartao' },
        h('div', { class: 'cab-unidade' }, `${ult.estabelecimento_nome} · ${ult.unidade_nome}`),
        h('div', { class: 'cab-modelo' }, ult.modelo.nome),
        h('div', { class: 'cab-modelo' }, lista.length === 1 ? `1 visita, em ${U.data(ult.data)}` : `${lista.length} visitas, de ${U.data(lista[0].data)} a ${U.data(ult.data)}`),
        h('div', { class: 'botoes' }, h('button', { class: 'btn ouro', onclick: () => App.ir(rotaPdf) }, 'Relatório de evolução (PDF para o cliente)'))),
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
        h('button', { class: 'btn ouro', onclick: () => App.ir(rotaPdf) }, 'Relatório de evolução (PDF)'),
        h('button', { class: 'btn primario', onclick: () => App.ir(`#/resultado/${ult.id}`) }, 'Abrir a última avaliação')));
  }

  /* ---------------- relatório de evolução em PDF ---------------- */
  function nomeArquivo(ult) {
    const [a, m, d] = U.hoje().split('-');
    return `Evolução ${d}.${m}.${a.slice(2)} ${ult.estabelecimento_nome || ''} ${ult.unidade_nome || ''}`.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  }

  App.registrar('evolucao-pdf', async (unidadeId, nomeModelo) => {
    const lista = grupos(await Dados.listar('visitas')).get(unidadeId + '|' + nomeModelo) || [];
    if (!lista.length) throw new Error('Nenhuma avaliação fechada para esta unidade.');
    const an = analisar(lista);
    const { ult, calc, temPeso, ultimas, secoes, repetidos, planos } = an;
    const est = ult.estabelecimento_id ? await Dados.obter('estabelecimentos', ult.estabelecimento_id) : null;
    const uni = await Dados.obter('unidades', unidadeId);
    const logo = (est && est.logo) || '';
    const nome = nomeArquivo(ult);
    const s = Dados.sessao();
    const voltar = `#/evolucao/${encodeURIComponent(unidadeId)}/${encodeURIComponent(nomeModelo)}`;

    /* ---------- barra ---------- */
    const info = h('span', { class: 'rel-info' }, 'Preparando…');
    let pdfPronto = null;
    async function obterPdf() {
      if (pdfPronto) return pdfPronto;
      pdfPronto = await Pdf.gerar([...paginas.querySelectorAll('.rel-pag')], nome, (i, t) => { info.textContent = `Montando o PDF: página ${i + 1} de ${t}…`; });
      return pdfPronto;
    }
    const envio = Rel.botoesEnvio({ info, obterPdf, nome, email: (uni && uni.email) || '',
      textoMsg: `Evolução das avaliações – ${ult.estabelecimento_nome} · ${ult.unidade_nome} (${lista.length} ${lista.length === 1 ? 'visita' : 'visitas'}, até ${U.data(ult.data)}).` });
    const barra = h('div', { class: 'rel-barra' },
      h('button', { class: 'btn secundario', onclick: () => App.ir(voltar) }, '◀ Voltar'), ...envio.botoes, info);
    const paginas = h('div', { class: 'rel-paginas' });
    const raiz = h('div', { class: 'rel' }, barra, paginas);
    const medir = h('div', { class: 'rel-medir', 'aria-hidden': 'true' }, raiz);
    document.body.append(medir);

    /* ---------- peças ---------- */
    function cabecalho() {
      return h('header', { class: 'rel-cab' },
        h('div', { class: 'rel-cab-e' }, logo ? h('img', { src: logo, alt: '' }) : null,
          h('span', null, `${ult.estabelecimento_nome} · ${ult.unidade_nome}`)),
        h('div', { class: 'rel-cab-d' }, `Evolução até ${U.data(ult.data)} · Página `, h('span', { class: 'pg' }), ' de ', h('span', { class: 'tot' })));
    }
    function placar(x, rotulo) {
      return h('div', { class: 'rel-placar ' + U.corClassificacao(x.classificacao) },
        h('small', null, rotulo),
        h('strong', null, U.pct(x.nota)),
        h('span', { class: 'classe' }, x.classificacao || 'Sem itens avaliados'),
        x.travada ? h('em', null, `Limitada a ${x.classificacao}: ${x.graves} ${x.graves === 1 ? 'item grave não conforme' : 'itens graves não conformes'}`) : null);
    }
    const ultCalc = calc[calc.length - 1];
    const vencidos = planos.filter((p) => prazoHoje(p.plano).nivel === 'vencido').length;

    function capa() {
      const tam = (ult.estabelecimento_nome || '').length > 18 ? 'menor' : '';
      const resumo = [];
      if (calc.length > 1) {
        const ant = calc[calc.length - 2];
        const vAnt = textoVariacao(ultCalc.a.com.total.nota, ant.a.com.total.nota);
        if (vAnt) resumo.push(h('div', null, 'Em relação à visita anterior (', U.data(ant.v.data), '): ', h('strong', { class: 'ev-var ' + vAnt.classe }, vAnt.texto)));
        if (calc.length > 2) {
          const vIni = textoVariacao(ultCalc.a.com.total.nota, calc[0].a.com.total.nota);
          if (vIni) resumo.push(h('div', null, 'Desde a primeira visita (', U.data(calc[0].v.data), '): ', h('strong', { class: 'ev-var ' + vIni.classe }, vIni.texto)));
        }
      }
      return h('section', { class: 'rel-pag rel-capa' },
        h('div', { class: 'rel-faixa' },
          logo ? h('div', { class: 'rel-logo' }, h('img', { src: logo, alt: '' })) : h('div'),
          h('div', null,
            h('div', { class: 'rel-rotulo' }, 'Evolução · ' + ult.modelo.nome),
            h('div', { class: 'rel-empresa ' + tam }, ult.estabelecimento_nome),
            h('div', { class: 'rel-unidade' }, ult.unidade_nome),
            h('div', { class: 'rel-data' }, lista.length === 1 ? `Visita de ${U.data(ult.data)}` : `De ${U.data(lista[0].data)} a ${U.data(ult.data)} · ${lista.length} visitas`))),
        h('div', { class: 'rel-capa-corpo' },
          h('div', { class: 'rel-placares' },
            placar(ultCalc.a.com.total, `Última visita (${U.data(ult.data)})${temPeso ? ' · com peso' : ''}`),
            temPeso ? placar(ultCalc.a.sem.total, 'Última visita · sem peso') : null),
          resumo.length ? h('div', { class: 'ev-resumo' }, resumo) : null,
          h('div', { class: 'rel-contagem' },
            [['Visitas', lista.length], ['NC na última visita', ultCalc.a.com.total.nc], ['Problemas repetidos', repetidos.length], ['Planos com prazo vencido', vencidos]]
              .map(([r, n]) => h('div', null, h('strong', null, n), h('span', null, r)))),
          h('div', { class: 'rel-meta' },
            h('div', { class: 'k' }, 'RELATÓRIO PREPARADO POR'),
            h('div', { class: 'v' }, (s && (s.nome || s.login)) || ''),
            h('div', { class: 's' }, `Emitido em ${Rel.dataLonga(U.hoje())}`))));
    }

    /* ---------- montagem das páginas (mesma regra do relatório da avaliação) ---------- */
    paginas.append(capa());
    let caixa;
    function novaPagina() {
      caixa = h('div', { class: 'rel-conteudo' });
      paginas.append(h('section', { class: 'rel-pag' }, cabecalho(), caixa));
    }
    function add(...nos) {
      const bloco = h('div', { class: 'rel-unid' }, ...nos);
      caixa.append(bloco);
      if (caixa.scrollHeight > caixa.clientHeight + 1 && caixa.children.length > 1) {
        bloco.remove();
        novaPagina();
        caixa.append(bloco);
      }
    }
    novaPagina();

    // 1. Nota de cada visita (mais antiga primeiro: a leitura vai no sentido do tempo)
    const cabVisitas = h('div', { class: 'ev-linha ev-cab' + (temPeso ? '' : ' sem-peso') },
      h('span', null, 'Visita'), h('span', null, 'Nota' + (temPeso ? ' com peso' : '')), h('span', null, ''),
      temPeso ? h('span', null, 'Sem peso') : null, h('span', null, 'NC'), h('span', null, 'Variação'));
    calc.forEach((c, i) => {
      const t = c.a.com.total;
      const v = i > 0 ? textoVariacao(t.nota, calc[i - 1].a.com.total.nota) : null;
      const linha = h('div', { class: 'ev-linha' + (temPeso ? '' : ' sem-peso') },
        h('span', null, h('strong', null, U.data(c.v.data)), h('small', null, c.v.usuario_nome || c.v.usuario || '')),
        h('span', { class: 'ev-nota ' + U.corClassificacao(t.classificacao) }, U.pct(t.nota), h('small', null, (t.classificacao || '') + (t.travada ? '*' : ''))),
        h('span', { class: 'ev-trilho' }, h('span', { class: 'ev-preench ' + U.corClassificacao(t.classificacao), style: { width: Math.max(1, t.nota || 0) + '%' } })),
        temPeso ? h('span', { class: 'ev-nota ' + U.corClassificacao(c.a.sem.total.classificacao) }, U.pct(c.a.sem.total.nota), h('small', null, (c.a.sem.total.classificacao || '') + (c.a.sem.total.travada ? '*' : ''))) : null,
        h('span', null, String(t.nc)),
        h('span', { class: 'ev-var ' + (v ? v.classe : '') }, v ? v.texto : '—'));
      if (i === 0) add(h('h2', { class: 'rel-t' }, 'Nota de cada visita'), cabVisitas, linha);
      else add(linha);
    });
    add(h('p', { class: 'rel-nota-rodape' },
      (temPeso ? 'Com peso: soma dos pesos dos itens conformes ÷ soma dos pesos dos itens avaliados (Leve 1, Moderado 2, Grave 4, Gravíssimo 8). Sem peso: itens conformes ÷ itens avaliados. ' : 'Nota: itens conformes ÷ itens avaliados. ') +
      'Variação = diferença para a visita anterior, em pontos da nota' + (temPeso ? ' com peso' : '') + '. Classificação: até 49,99% Crítico; até 69,99% Baixo; até 89,99% Médio; 90% ou mais Alto.' +
      (ult.modelo.trava ? ` * Com item grave não conforme, a classificação fica no máximo em ${ult.modelo.trava.classificacao_maxima} (a nota em % não muda).` : '')));

    // 2. Nota por seção nas últimas 5 visitas
    add(h('h2', { class: 'rel-t' }, 'Nota por seção'),
      h('table', { class: 'rel-tabela ev-secoes' },
        h('thead', null, h('tr', null, h('th', null, 'Seção'), ultimas.map((c) => h('th', null, U.data(c.v.data))))),
        h('tbody', null, secoes.map((nomeSec, k) => h('tr', null, h('td', null, `${k + 1}. ${nomeSec}`), ultimas.map((c) => {
          const x = c.a.com.secoes.find((y) => y.nome === nomeSec);
          return x && x.nota !== null ? h('td', { class: 'nota ' + U.corClassificacao(x.classificacao) }, U.pct(x.nota, 0)) : h('td', null, '—');
        })))),
        h('tfoot', null, h('tr', null, h('td', null, 'Total'), ultimas.map((c) => h('td', { class: 'nota ' + U.corClassificacao(c.a.com.total.classificacao) }, U.pct(c.a.com.total.nota, 0)))))),
      h('p', { class: 'rel-nota-rodape' }, `${ultimas.length === 1 ? 'Última visita' : `Últimas ${ultimas.length} visitas`}${temPeso ? ', nota com peso' : ''}. "—" = seção sem itens avaliados (ou que não existia no checklist daquela visita).`));

    // 3. Problemas que mais se repetem
    const titRep = h('h2', { class: 'rel-t' }, 'Problemas que mais se repetem');
    if (!repetidos.length) add(titRep, h('p', { class: 'rel-vazio' }, lista.length > 1 ? 'Nenhuma pergunta foi não conforme em mais de uma visita.' : 'Aparece a partir da segunda visita.'));
    repetidos.forEach((c, i) => {
      const ponto = h('div', { class: 'rel-ponto' },
        h('div', { class: 'rel-num' }, String(i + 1).padStart(2, '0')),
        h('div', { class: 'rel-tx' },
          h('div', { class: 'rel-desc' }, c.texto),
          c.naUltima ? h('div', { class: 'rel-reinc' }, 'TAMBÉM NA ÚLTIMA VISITA') : null,
          h('div', { class: 'rel-ref' }, `Pergunta ${c.n} · ${c.secao} · não conforme em ${c.vezes} de ${lista.length} visitas`),
          h('div', { class: 'rel-extra' }, h('strong', null, `Última vez (${U.data(c.ultima)}): `), c.descricao || '—')));
      if (i === 0) add(titRep, ponto); else add(ponto);
    });

    // 4. Planos de ação da última visita
    const titPl = [h('h2', { class: 'rel-t' }, `Planos de ação da última visita (${U.data(ult.data)})`),
      h('p', { class: 'rel-nota-rodape' }, `Situação dos prazos em ${U.data(U.hoje())}.`)];
    if (!planos.length) add(...titPl, h('p', { class: 'rel-vazio' }, 'A última visita não tem plano de ação.'));
    planos.forEach((p, i) => {
      const sp = prazoHoje(p.plano);
      const linha = h('div', { class: 'rel-ant ev-plano ' + sp.nivel },
        h('div', { class: 'rel-ant-sit' }, sp.texto),
        h('div', null,
          h('div', { class: 'rel-ref' }, p.ref + (p.area ? ' · ' + p.area : '')),
          h('div', null, p.descricao || ''),
          h('div', { class: 'rel-prazo' }, [p.plano.responsavel ? 'Responsável: ' + p.plano.responsavel : 'Sem responsável indicado', p.plano.prazo ? 'prazo ' + U.data(p.plano.prazo) : null].filter(Boolean).join(' · '))));
      if (i === 0) add(...titPl, linha); else add(linha);
    });

    const todas = Rel.numerarPaginas(paginas);
    medir.remove();
    const ajustar = Rel.modoRelatorio(paginas, nome);
    setTimeout(async () => {
      ajustar();
      try { await obterPdf(); } catch (e) { console.error(e); pdfPronto = null; }
      envio.botoes.forEach((b) => { b.disabled = false; });
      info.textContent = `PDF pronto: ${todas.length} ${todas.length === 1 ? 'página' : 'páginas'}` +
        (envio.podeCompartilhar ? ' · "Enviar" abre WhatsApp, e-mail, Drive…' : '');
    });
    return raiz;
  });
})();
