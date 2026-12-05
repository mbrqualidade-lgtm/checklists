/* Relatório da avaliação em páginas A4, no layout do relatório de auditoria do Marcelo
 * (capa com faixa, cabeçalho com logo e "Página X de Y", pontos numerados por área com fotos).
 * O PDF é montado pelo próprio app (web/js/pdf.js): cada página vira uma imagem numa página A4.
 * Nada é enviado a outro serviço; as fotos vêm do aparelho (ou são baixadas do servidor, se faltarem). */
(function () {
  'use strict';
  const { h } = U;

  const LARG = 794, ALT = 1123; // A4 em pixels de tela (96 por polegada)
  const ROTULO_PESO = { 1: 'Leve', 2: 'Moderado', 4: 'Grave', 8: 'Gravíssimo' };

  function dataLonga(iso) {
    const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
    return isNaN(d) ? U.data(iso) : d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  function nomeArquivo(v) {
    const [a, m, d] = String(v.data || '').split('-');
    const data = d ? `${d}.${m}.${String(a).slice(2)}` : '';
    return `Relatório ${data} ${v.estabelecimento_nome || ''} ${v.unidade_nome || ''}`.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  }

  async function nomeAvaliador(v) {
    if (v.usuario_nome) return v.usuario_nome;
    const s = Dados.sessao();
    if (s && s.login === v.usuario && s.nome) return s.nome;
    try {
      const u = (await Dados.listar('usuarios')).find((x) => x.login === v.usuario);
      if (u && u.nome) return u.nome;
    } catch (e) { /* sem a lista de usuários: fica o login */ }
    return v.usuario || '';
  }

  /* Pontos (NC ou observação) agrupados por área, na ordem das áreas da unidade. */
  function porArea(v, lista) {
    const ordem = [...(v.areas || [])];
    for (const x of lista) if (x.area && !ordem.includes(x.area)) ordem.push(x.area);
    if (lista.some((x) => !x.area)) ordem.push('');
    return ordem.filter((a) => lista.some((x) => (x.area || '') === a))
      .map((a) => ({ area: a, itens: lista.filter((x) => (x.area || '') === a) }));
  }

  /* Botões "Salvar PDF" e "Enviar" (comuns ao relatório da avaliação e ao relatório de evolução).
   * Enviar (pedido do Marcelo em 27/11/2026): no celular abre a lista do aparelho (WhatsApp, e-mail, Drive...)
   * já com o PDF anexado. O PDF fica pronto antes do toque: o aparelho só aceita compartilhar logo depois do toque.
   * Sem compartilhar (alguns computadores): salva o PDF e abre o e-mail ou o WhatsApp para anexar à mão. */
  function botoesEnvio({ info, obterPdf, nome, textoMsg, email }) {
    let botoes = [];
    async function acao(fn) {
      const antes = info.textContent;
      botoes.forEach((b) => { b.disabled = true; });
      try { await fn(); info.textContent = antes; }
      catch (e) { if (e && e.name === 'AbortError') info.textContent = antes; else { console.error(e); info.textContent = 'Não foi possível: ' + (e.message || e); } }
      finally { botoes.forEach((b) => { b.disabled = false; }); }
    }
    const salvar = async () => {
      const blob = await obterPdf();
      Pdf.baixar(blob, nome + '.pdf');
      return blob;
    };
    const botaoPdf = h('button', { class: 'btn ouro', disabled: true, onclick: () => acao(async () => {
      const blob = await salvar();
      U.aviso(`PDF salvo (${Math.round(blob.size / 1024)} KB). Está na pasta Downloads.`);
    }) }, 'Salvar PDF');
    const podeCompartilhar = !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }));
    const botaoComp = podeCompartilhar ? h('button', { class: 'btn primario', disabled: true, onclick: () => acao(async () => {
      const blob = await obterPdf();
      try {
        await navigator.share({ files: [new File([blob], nome + '.pdf', { type: 'application/pdf' })], title: nome });
      } catch (e) {
        if (e && e.name === 'NotAllowedError') throw new Error('o aparelho não abriu o envio. Toque de novo em "Enviar".');
        throw e;
      }
    }) }, 'Enviar por WhatsApp ou e-mail') : null;
    const botaoEmail = podeCompartilhar ? null : h('button', { class: 'btn primario', disabled: true, onclick: () => acao(async () => {
      await salvar();
      const corpo = `${textoMsg}\n\n(Anexe o arquivo "${nome}.pdf", que está na pasta Downloads.)`;
      location.href = `mailto:${encodeURIComponent(email || '')}?subject=${encodeURIComponent(nome)}&body=${encodeURIComponent(corpo)}`;
      U.aviso('PDF salvo em Downloads. Anexe o arquivo no e-mail que abriu.');
    }) }, 'Enviar por e-mail');
    const botaoZap = podeCompartilhar ? null : h('button', { class: 'btn primario', disabled: true, onclick: () => acao(async () => {
      await salvar();
      window.open(`https://wa.me/?text=${encodeURIComponent(textoMsg)}`, '_blank', 'noopener');
      U.aviso('PDF salvo em Downloads. No WhatsApp, escolha a conversa e anexe o arquivo.');
    }) }, 'Enviar por WhatsApp');
    botoes = [botaoPdf, botaoComp, botaoEmail, botaoZap].filter(Boolean);
    return { botoes, podeCompartilhar };
  }

  /* Põe a tela no modo relatório (fundo cinza, páginas em escala, título = nome do PDF) até sair da rota. */
  function modoRelatorio(paginas, titulo) {
    const tituloAntes = document.title;
    document.title = titulo; // vira o nome sugerido do PDF
    document.body.classList.add('modo-relatorio');
    // clientWidth e não innerWidth: no celular o innerWidth cresce quando a página passa da tela, a escala
    // saía grande demais e o relatório ficava cortado de um lado (05/12/2026).
    const ajustar = () => { paginas.style.zoom = Math.min(1, (document.documentElement.clientWidth - 16) / LARG); };
    const sair = () => {
      document.body.classList.remove('modo-relatorio');
      document.title = tituloAntes;
      window.removeEventListener('resize', ajustar);
      window.removeEventListener('hashchange', sair);
    };
    window.addEventListener('hashchange', sair);
    window.addEventListener('resize', ajustar);
    return ajustar;
  }

  /* Números das páginas ("Página X de Y" no cabeçalho). */
  function numerarPaginas(paginas) {
    const todas = [...paginas.querySelectorAll('.rel-pag')];
    todas.forEach((p, k) => {
      p.querySelectorAll('.pg').forEach((e) => { e.textContent = k + 1; });
      p.querySelectorAll('.tot').forEach((e) => { e.textContent = todas.length; });
    });
    return todas;
  }

  window.Rel = { botoesEnvio, modoRelatorio, numerarPaginas, dataLonga };

  App.registrar('relatorio', async (id) => {
    let v = await Dados.obter('visitas', id);
    if (!v && Servidor.ativo() && Dados.sessao() && Dados.sessao().token) { await Sinc.agora(); v = await Dados.obter('visitas', id); }
    if (!v) throw new Error('Avaliação não encontrada neste aparelho.');
    if (v.ativo === false) throw new Error('Esta avaliação foi excluída.');

    const est = v.estabelecimento_id ? await Dados.obter('estabelecimentos', v.estabelecimento_id) : null;
    const logo = (est && est.logo) || '';
    const avaliador = await nomeAvaliador(v);
    const ambas = Nota.ambas(v.modelo, v.respostas);
    const com = ambas.com, sem = ambas.sem;

    const ncs = [];
    for (const sec of v.modelo.secoes) for (const it of sec.itens) {
      const x = v.respostas[it.n];
      if (x && x.r === 'NC') ncs.push({ tipo: 'nc', area: x.area || '', item: it, secao: sec, ...x });
    }
    const obs = (v.observacoes || []).filter((o) => String(o.descricao || '').trim()).map((o) => ({ tipo: 'obs', ...o }));

    /* ---------- barra (some na impressão) ---------- */
    const info = h('span', { class: 'rel-info' }, 'Preparando as fotos…');
    // O app monta o PDF sozinho (a impressão do navegador gerou PDF vazio no celular em 27/11/2026).
    let pdfPronto = null; // guardado para "Enviar" não montar de novo
    async function obterPdf() {
      if (pdfPronto) return pdfPronto;
      const lista = [...paginas.querySelectorAll('.rel-pag')];
      pdfPronto = await Pdf.gerar(lista, nomeArquivo(v), (i, t) => { info.textContent = `Montando o PDF: página ${i + 1} de ${t}…`; });
      return pdfPronto;
    }
    const uni = v.unidade_id ? await Dados.obter('unidades', v.unidade_id) : null;
    const envio = botoesEnvio({ info, obterPdf, nome: nomeArquivo(v), email: (uni && uni.email) || '',
      textoMsg: `Relatório da avaliação de ${U.data(v.data)} – ${v.estabelecimento_nome} · ${v.unidade_nome}.` });
    const botoesPdf = envio.botoes, podeCompartilhar = envio.podeCompartilhar;
    const barra = h('div', { class: 'rel-barra' },
      h('button', { class: 'btn secundario', onclick: () => App.ir(`#/resultado/${v.id}`) }, '◀ Voltar'),
      ...botoesPdf, info);
    const paginas = h('div', { class: 'rel-paginas' });
    const raiz = h('div', { class: 'rel' }, barra, paginas);
    // Para medir a altura do que cabe em cada página, a montagem precisa estar na tela (fora da vista).
    const medir = h('div', { class: 'rel-medir', 'aria-hidden': 'true' }, raiz);
    document.body.append(medir);

    /* ---------- peças ---------- */
    const imagens = []; // para esperar carregar antes de liberar o PDF

    function foto(idFoto) {
      const caixa = h('div', { class: 'rel-foto' });
      Fotos.endereco(idFoto).then((u) => {
        if (!u) { caixa.classList.add('falta'); caixa.append(h('span', null, 'Foto ainda não disponível neste aparelho')); return; }
        const fundo = h('img', { class: 'fundo', src: u, alt: '' });
        const img = h('img', { class: 'inteira', src: u, alt: 'Foto' });
        caixa.append(fundo, img);
        imagens.push(img.decode ? img.decode().catch(() => {}) : Promise.resolve());
      });
      return caixa;
    }

    function cabecalho() {
      return h('header', { class: 'rel-cab' },
        h('div', { class: 'rel-cab-e' }, logo ? h('img', { src: logo, alt: '' }) : null,
          h('span', null, `${v.estabelecimento_nome} · ${v.unidade_nome}`)),
        h('div', { class: 'rel-cab-d' }, `${U.data(v.data)} · Página `, h('span', { class: 'pg' }), ' de ', h('span', { class: 'tot' })));
    }

    function placar(x, rotulo) {
      return h('div', { class: 'rel-placar ' + U.corClassificacao(x.classificacao) },
        rotulo ? h('small', null, rotulo) : null,
        h('strong', null, U.pct(x.nota)),
        h('span', { class: 'classe' }, x.classificacao || 'Sem itens avaliados'),
        x.travada ? h('em', null, `Limitada a ${x.classificacao}: ${x.graves} ${x.graves === 1 ? 'item grave não conforme' : 'itens graves não conformes'}`) : null);
    }

    function capa() {
      const t = com.total;
      const tam = (v.estabelecimento_nome || '').length > 18 ? 'menor' : '';
      return h('section', { class: 'rel-pag rel-capa' },
        h('div', { class: 'rel-faixa' },
          logo ? h('div', { class: 'rel-logo' }, h('img', { src: logo, alt: '' })) : h('div'),
          h('div', null,
            h('div', { class: 'rel-rotulo' }, v.modelo.nome),
            h('div', { class: 'rel-empresa ' + tam }, v.estabelecimento_nome),
            h('div', { class: 'rel-unidade' }, v.unidade_nome),
            h('div', { class: 'rel-data' }, dataLonga(v.data)))),
        h('div', { class: 'rel-capa-corpo' },
          v.status !== 'FECHADA' ? h('div', { class: 'rel-previa' }, 'Prévia: avaliação ainda em andamento') : null,
          h('div', { class: 'rel-placares' }, placar(com.total, ambas.temPeso ? 'Nota com peso' : 'Nota'), ambas.temPeso ? placar(sem.total, 'Nota sem peso') : null),
          h('div', { class: 'rel-contagem' },
            [['Conformes', t.c], ['Não conformes', t.nc], ['Não aplicáveis', t.na], ['Observações gerais', obs.length]]
              .map(([r, n]) => h('div', null, h('strong', null, n), h('span', null, r)))),
          h('div', { class: 'rel-meta' },
            h('div', { class: 'k' }, 'AVALIAÇÃO REALIZADA POR'),
            h('div', { class: 'v' }, avaliador),
            h('div', { class: 's' }, `Visita de ${U.data(v.data)}`))));
    }

    function tabelaSecoes() {
      const cel = (x) => h('td', { class: 'nota ' + U.corClassificacao(x.classificacao) }, U.pct(x.nota),
        x.travada ? h('sup', null, '*') : null);
      const algumaTravada = com.secoes.concat([com.total], sem.secoes, [sem.total]).some((x) => x.travada);
      return h('div', { class: 'rel-bloco' },
        h('h2', { class: 'rel-t' }, 'Nota por seção'),
        h('table', { class: 'rel-tabela' },
          h('thead', null, h('tr', null, ['Seção', 'C', 'NC', 'N/A', ...(ambas.temPeso ? ['Com peso', 'Sem peso'] : ['Nota'])].map((c) => h('th', null, c)))),
          h('tbody', null, com.secoes.map((s, i) => h('tr', null,
            h('td', null, `${s.n}. ${s.nome}`), h('td', null, s.c), h('td', null, s.nc), h('td', null, s.na),
            cel(s), ambas.temPeso ? cel(sem.secoes[i]) : null))),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, com.total.c), h('td', null, com.total.nc),
            h('td', null, com.total.na), cel(com.total), ambas.temPeso ? cel(sem.total) : null))),
        h('p', { class: 'rel-nota-rodape' },
          ambas.temPeso
            ? 'Com peso: soma dos pesos dos itens conformes ÷ soma dos pesos dos itens avaliados (Leve 1, Moderado 2, Grave 4, Gravíssimo 8). Sem peso: itens conformes ÷ itens avaliados. '
            : 'Nota: itens conformes ÷ itens avaliados. ',
          'Não aplicável (N/A) fica fora da conta. Classificação: até 49,99% Crítico; até 69,99% Baixo; até 89,99% Médio; 90% ou mais Alto.',
          v.modelo.trava ? ` Com item grave não conforme, a classificação fica no máximo em ${v.modelo.trava.classificacao_maxima} (a nota em % não muda)${algumaTravada ? '; marcado com *' : ''}.` : ''));
    }

    /* Um ponto vira várias peças (texto + fileiras de fotos) para a página poder quebrar entre elas. */
    function pecasDoPonto(x, numero) {
      const linhas = [];
      if (x.reincidente) linhas.push(h('div', { class: 'rel-reinc' }, Historico.textoReincidente(x.reincidente)));
      if (x.tipo === 'nc') {
        const peso = Nota.temPeso(v.modelo) && ROTULO_PESO[x.item.peso] ? ` · ${ROTULO_PESO[x.item.peso]}` : '';
        linhas.push(h('div', { class: 'rel-ref' }, `Pergunta ${x.item.n} · ${x.secao.nome}${peso}`),
          h('div', { class: 'rel-pergunta' }, x.item.texto));
      }
      if (x.acao) linhas.push(h('div', { class: 'rel-extra' }, h('strong', null, x.tipo === 'nc' ? 'Ação corretiva: ' : 'Recomendação: '), x.acao));
      if (x.plano) linhas.push(h('div', { class: 'rel-extra' }, h('strong', null, 'Plano de ação: '),
        [x.plano.responsavel ? 'responsável ' + x.plano.responsavel : null, x.plano.prazo ? 'prazo ' + U.data(x.plano.prazo) : null].filter(Boolean).join(', ') || 'aberto'));
      if (x.comentario) linhas.push(h('div', { class: 'rel-extra' }, h('strong', null, 'Comentário: '), x.comentario));
      const texto = h('div', { class: 'rel-ponto' },
        h('div', { class: 'rel-num' }, String(numero).padStart(2, '0')),
        h('div', { class: 'rel-tx' }, h('div', { class: 'rel-desc' }, x.descricao), ...linhas));
      const fotos = x.fotos || [];
      const fileiras = [];
      const porFileira = Math.min(fotos.length, 3);
      for (let i = 0; i < fotos.length; i += porFileira)
        fileiras.push(h('div', { class: `rel-fotos n${porFileira}` }, fotos.slice(i, i + porFileira).map(foto)));
      return [texto, ...fileiras];
    }

    /* ---------- montagem das páginas ---------- */
    paginas.append(capa());
    let pag, caixa;
    function novaPagina() {
      caixa = h('div', { class: 'rel-conteudo' });
      pag = h('section', { class: 'rel-pag' }, cabecalho(), caixa);
      paginas.append(pag);
    }
    // Acrescenta um bloco; se não couber, passa para a página seguinte.
    function add(...nos) {
      const bloco = h('div', { class: 'rel-unid' }, ...nos);
      caixa.append(bloco);
      if (caixa.scrollHeight > caixa.clientHeight + 1 && caixa.children.length > 1) {
        bloco.remove();
        novaPagina();
        caixa.append(bloco);
      }
    }

    function secaoPontos(titulo, lista, vazio, numeroInicial) {
      let numero = numeroInicial;
      const tit = h('h2', { class: 'rel-t' }, titulo);
      if (!lista.length) { add(tit, h('p', { class: 'rel-vazio' }, vazio)); return numero; }
      let primeiro = true;
      for (const g of porArea(v, lista)) {
        const area = h('h3', { class: 'rel-area' }, g.area ? g.area.toUpperCase() : 'SEM ÁREA INDICADA');
        g.itens.forEach((x, k) => {
          numero++;
          const [texto, ...fileiras] = pecasDoPonto(x, numero);
          // Título (da seção e da área) nunca fica sozinho no fim da página: vai junto com o 1º ponto e a 1ª foto.
          const cabeca = [];
          if (primeiro) { cabeca.push(tit); primeiro = false; }
          if (k === 0) cabeca.push(area);
          add(...cabeca, texto, ...(fileiras.length ? [fileiras[0]] : []));
          fileiras.slice(1).forEach((f) => add(f));
        });
      }
      return numero;
    }

    /* Pontos da visita anterior: situação de cada um (persiste aponta para o número do ponto neste relatório). */
    function numeracao() {
      const mapa = new Map();
      let k = 0;
      for (const g of porArea(v, ncs)) for (const x of g.itens) mapa.set('nc:' + x.item.n, ++k);
      for (const g of porArea(v, obs)) for (const x of g.itens) mapa.set('obs:' + x.id, ++k);
      return mapa;
    }
    function secaoAnteriores() {
      const lista = Historico.pontos(v);
      if (!lista.length) return;
      const nums = numeracao();
      const cont = (s) => lista.filter((p) => (p.situacao || 'nao_verificada') === s).length;
      const tit = [h('h2', { class: 'rel-t' }, 'Acompanhamento da visita anterior'),
        h('p', { class: 'rel-nota-rodape' }, `Pontos da avaliação de ${U.data(v.anteriores.data)}: ` +
          [[cont('resolvida'), 'resolvido', 'resolvidos'], [cont('persiste'), 'persiste', 'persistem'], [cont('nao_verificada'), 'não verificado', 'não verificados']]
            .filter(([n]) => n).map(([n, um, varios]) => `${n} ${n === 1 ? um : varios}`).join(', ') + '.')];
      const ordem = { persiste: 0, nao_verificada: 1, resolvida: 2 };
      [...lista].sort((a, b) => ordem[a.situacao || 'nao_verificada'] - ordem[b.situacao || 'nao_verificada']).forEach((p, i) => {
        const sit = p.situacao || 'nao_verificada';
        let ref = '';
        if (sit === 'persiste') {
          const o = p.tipo === 'obs' ? obs.find((x) => x.reincidente && x.reincidente.chave === p.chave) : null;
          const n = p.tipo === 'nc' ? nums.get('nc:' + p.n) : o ? nums.get('obs:' + o.id) : null;
          if (n) ref = ` (ver nº ${String(n).padStart(2, '0')})`;
        }
        const linha = h('div', { class: 'rel-ant s-' + sit },
          h('div', { class: 'rel-ant-sit' }, Historico.NOME_SITUACAO[sit] + ref),
          h('div', null,
            h('div', { class: 'rel-ref' }, `${Historico.referencia(p)}${p.area ? ' · ' + p.area : ''}`),
            h('div', null, p.descricao),
            (() => {
              // Prazo do plano de ação combinado na visita anterior (vencido = já tinha passado nesta visita).
              const pz = Historico.prazo(p, v.data);
              return pz ? h('div', { class: 'rel-prazo' + (pz.vencido && sit !== 'resolvida' ? ' vencido' : '') }, pz.vencido && sit === 'resolvida' ? pz.texto.replace(' (vencido)', '') : pz.texto) : null;
            })()));
        if (i === 0) add(...tit, linha); else add(linha);
      });
    }

    /* Resumo só em texto antes das assinaturas (pedido do Marcelo em 05/12/2026): área como título e uma linha
     * por problema, com a descrição escrita. NC leva o número da pergunta; observação geral leva marcador. */
    function secaoDescritiva() {
      let tit = h('h2', { class: 'rel-t' }, 'Relatório descritivo');
      for (const g of porArea(v, ncs.concat(obs))) {
        const area = h('h3', { class: 'rel-area' }, g.area ? g.area.toUpperCase() : 'SEM ÁREA INDICADA');
        g.itens.forEach((x, k) => {
          const linha = h('div', { class: 'rel-descritivo' },
            h('b', null, x.tipo === 'nc' ? x.item.n : '•'), h('span', null, String(x.descricao || '').trim(),
              x.reincidente ? [h('br'), h('em', { class: 'rel-reinc' }, Historico.textoReincidente(x.reincidente))] : null));
          add(...(tit ? [tit] : []), ...(k === 0 ? [area] : []), linha);
          tit = null;
        });
      }
    }

    novaPagina();
    add(tabelaSecoes());
    secaoAnteriores();
    let n = secaoPontos('Não conformidades', ncs, 'Nenhuma não conformidade.', 0);
    secaoPontos('Observações gerais', obs, 'Nenhuma observação geral.', n);
    secaoDescritiva();
    // Itens não avaliados NÃO saem no relatório (pedido do Marcelo em 27/11/2026); continuam na tela de resultado.
    const ass = v.assinatura || {};
    const temResp = !!(ass.imagem || String(ass.nome || '').trim());
    add(h('div', { class: 'rel-assinaturas' },
      h('div', { class: 'rel-assin' },
        h('div', { class: 'img' }, v.assinatura_avaliador && v.assinatura_avaliador.imagem ? h('img', { src: v.assinatura_avaliador.imagem, alt: 'Assinatura' }) : null),
        h('div', { class: 'lin' }),
        h('div', { class: 'nome' }, avaliador),
        h('div', { class: 'cargo' }, 'AVALIADOR(A)')),
      temResp ? h('div', { class: 'rel-assin' },
        h('div', { class: 'img' }, ass.imagem ? h('img', { src: ass.imagem, alt: 'Assinatura' }) : null),
        h('div', { class: 'lin' }),
        h('div', { class: 'nome' }, ass.nome || ''),
        h('div', { class: 'cargo' }, ('Responsável pelo estabelecimento' + (ass.cargo ? ' · ' + ass.cargo : '')).toUpperCase())) : null));

    /* ---------- números das páginas, escala na tela, nome do arquivo ---------- */
    const todas = numerarPaginas(paginas);

    medir.remove(); // o app põe a montagem no lugar dela ao terminar
    const ajustar = modoRelatorio(paginas, nomeArquivo(v));

    // A montagem mede alturas sem escala; a escala da tela entra depois, quando a tela já está no lugar.
    setTimeout(async () => {
      ajustar();
      const totalFotos = ncs.concat(obs).reduce((a, x) => a + (x.fotos || []).length, 0);
      // As fotos chegam aos poucos (algumas podem vir do servidor): espera todas antes de liberar o PDF.
      for (let i = 0; i < 60 && imagens.length + paginas.querySelectorAll('.rel-foto.falta').length < totalFotos; i++)
        await new Promise((ok) => setTimeout(ok, 250));
      await Promise.all(imagens);
      const faltam = paginas.querySelectorAll('.rel-foto.falta').length;
      try { await obterPdf(); } catch (e) { console.error(e); pdfPronto = null; } // deixa pronto para o envio sair na hora
      botoesPdf.forEach((b) => { b.disabled = false; });
      info.textContent = `PDF pronto: ${todas.length} ${todas.length === 1 ? 'página' : 'páginas'}` +
        (faltam ? ` · ${faltam} ${faltam === 1 ? 'foto não disponível' : 'fotos não disponíveis'} neste aparelho` : '') +
        (podeCompartilhar ? ' · "Enviar" abre WhatsApp, e-mail, Drive…' : '');
    });

    return raiz;
  });
})();
