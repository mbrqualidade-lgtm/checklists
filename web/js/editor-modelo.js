/* Editor de checklist dentro do app (pedido do Marcelo em 27/11/2026). Só administrador.
 * O administrador de empresa cria e edita só os checklists da própria empresa (pedido de 17/12/2026).
 * Rota #/modelo/<id> (editar) ou #/modelo/novo.
 *
 * - Muda nome, orientação, trava, seções (nome, ordem) e perguntas (texto, peso, ajuda, obrigatória, ordem, seção).
 * - Os NÚMEROS são refeitos pela ordem ao salvar (seção 1, 2...; pergunta 1.01, 1.02...).
 * - Cada pergunta tem identidade fixa (campo id). Pergunta antiga recebe id "q" + número original
 *   (Nota.chaveItem), assim o histórico entre visitas e a evolução continuam ligando a mesma pergunta
 *   mesmo depois de reordenar.
 * - Avaliações já começadas não mudam (guardam a versão com que foram abertas).
 * - Rascunho: cada mudança fica guardada no aparelho (tabela config, não vai ao servidor) até Salvar;
 *   se sair sem salvar, ao voltar o app oferece continuar de onde parou. */
(function () {
  'use strict';
  const { h } = U;

  const PESOS = [[1, 'Leve (1)'], [2, 'Moderado (2)'], [4, 'Grave (4)'], [8, 'Gravíssimo (8)']];
  const NOMES_PESO = { 1: 'Leve', 2: 'Moderado', 4: 'Grave', 8: 'Gravíssimo' };
  const CLASSIFICACAO = [{ ate: 49.99, nome: 'Crítico' }, { ate: 69.99, nome: 'Baixo' }, { ate: 89.99, nome: 'Médio' }, { ate: 100, nome: 'Alto' }];
  const TRAVA = { peso_minimo: 4, classificacao_maxima: 'Médio', motivo: 'item grave não conforme' };

  const copia = (x) => JSON.parse(JSON.stringify(x));
  const novoId = () => 'p' + U.uuid().slice(0, 8);

  /* Rascunho separado por empresa: num aparelho dividido, uma não vê o que a outra deixou sem salvar. */
  const chaveDe = (id) => 'rascunho-modelo:' + (Dados.limitado() ? Dados.sessao().empresa_id + ':' : '') + id;

  function prepararIds(m) {
    for (const s of m.secoes) for (const it of s.itens) if (!it.id) it.id = Nota.chaveItem(it);
  }

  function renumerar(m) {
    m.secoes.forEach((s, i) => {
      s.n = i + 1;
      s.itens.forEach((it, j) => { it.n = `${i + 1}.${String(j + 1).padStart(2, '0')}`; });
    });
  }

  function vazio() {
    return { id: U.uuid(), nome: '', versao: '', referencias: '', pesos: { ...NOMES_PESO }, classificacao: copia(CLASSIFICACAO), trava: { ...TRAVA },
      orientacao: '', secoes: [{ n: 1, nome: '', itens: [{ id: novoId(), n: '1.01', texto: '', peso: 2, ajuda: '' }] }], ativo: true };
  }

  App.registrar('modelo', async (id) => {
    const novo = id === 'novo';
    const salvo = novo ? null : await Dados.obter('modelos', id);
    if (!novo && !salvo) throw new Error('Checklist não encontrado.');
    if (!(novo ? Dados.podeCriarModelo() : Dados.podeEditarModelo(salvo))) throw new Error('Você não pode alterar este checklist.');
    const chaveRascunho = chaveDe(novo ? 'novo' : id);
    const rascunho = await DB.obter('config', chaveRascunho);
    let m = rascunho ? rascunho.valor : (novo ? vazio() : copia(salvo));
    prepararIds(m);
    const abertas = (await Dados.listar('visitas')).filter((v) => v.ativo !== false && v.status === 'ABERTA' && v.modelo_id === m.id).length;
    const abertos = new Set(); // seções expandidas (índices)
    if (novo) abertos.add(0);
    let alterado = !!rascunho;

    const guardar = U.debounce(() => DB.gravar('config', { id: chaveRascunho, valor: m, quando: new Date().toISOString() }), 400);
    const mudou = () => { alterado = true; guardar(); marcarAlterado(); };
    const raiz = h('div', { class: 'pagina editor-modelo' });
    const estadoEl = h('span', { class: 'dica' });
    function marcarAlterado() { estadoEl.textContent = alterado ? 'Alterações ainda não salvas' : ''; }

    function desenhar() {
      const y = window.scrollY;
      renumerar(m);
      raiz.replaceChildren(...[
        h('h1', null, novo ? 'Novo checklist' : 'Editar checklist'),
        rascunho && alterado ? h('div', { class: 'cartao destaque' },
          h('p', null, rascunho.copia_de ? `Cópia de "${rascunho.copia_de}". Mude o nome e o que precisar, e toque em Salvar checklist.`
            : `Esta é a edição que ficou sem salvar (${new Date(rascunho.quando).toLocaleString('pt-BR')}).`),
          h('button', { class: 'link perigo', onclick: async () => {
            if (!(await U.confirmar('Descartar as alterações não salvas?', 'Volta ao checklist como está salvo.', 'Descartar', true))) return;
            await DB.apagar('config', chaveRascunho);
            App.mostrar();
          } }, 'Descartar e voltar ao que está salvo')) : null,
        h('div', { class: 'cartao' },
          Telas.campo('Nome do checklist', h('input', { value: m.nome || '', oninput: (e) => { m.nome = e.target.value; mudou(); } })),
          Telas.campo('Orientação (aparece no início da avaliação)', h('textarea', { rows: 3, oninput: (e) => { m.orientacao = e.target.value; mudou(); } }, m.orientacao || '')),
          Telas.campo('Referências (opcional)', h('input', { value: m.referencias || '', oninput: (e) => { m.referencias = e.target.value; mudou(); } })),
          h('label', { class: 'opcao' }, h('input', { type: 'checkbox', checked: !!m.trava, onchange: (e) => { m.trava = e.target.checked ? { ...TRAVA } : null; mudou(); } }),
            'Item grave ou gravíssimo não conforme limita a classificação a Médio')),
        h('p', { class: 'dica' }, 'Os números das perguntas são refeitos pela ordem. A reincidência continua ligada à mesma pergunta, mesmo se o número mudar. ',
          'Se algum texto de ajuda cita o número de outra pergunta (ex.: "vai no 4.03"), confira depois de mudar a ordem. ',
          abertas ? `${abertas} ${abertas === 1 ? 'avaliação em andamento continua' : 'avaliações em andamento continuam'} com a versão antiga; as novas usam esta.` : 'Avaliações já começadas continuam com a versão antiga.'),
        ...m.secoes.map((s, i) => cartaoSecao(s, i)),
        h('div', { class: 'botoes' }, h('button', { class: 'btn secundario', onclick: () => {
          m.secoes.push({ n: m.secoes.length + 1, nome: '', itens: [{ id: novoId(), n: '', texto: '', peso: 2, ajuda: '' }] });
          abertos.add(m.secoes.length - 1);
          mudou(); desenhar();
          const ult = raiz.querySelectorAll('.ed-secao input.ed-nome-secao');
          if (ult.length) ult[ult.length - 1].focus();
        } }, '＋ Seção')),
        h('div', { class: 'rodape-editor' },
          estadoEl,
          h('button', { class: 'btn secundario', onclick: sair }, 'Voltar'),
          h('button', { class: 'btn primario', onclick: salvar }, 'Salvar checklist'))].filter(Boolean));
      marcarAlterado();
      window.scrollTo(0, y);
    }

    function mover(lista, i, d) {
      const j = i + d;
      if (j < 0 || j >= lista.length) return false;
      [lista[i], lista[j]] = [lista[j], lista[i]];
      return true;
    }

    function cartaoSecao(s, i) {
      const aberto = abertos.has(i);
      return h('section', { class: 'cartao ed-secao' },
        h('div', { class: 'ed-secao-cab' },
          h('span', { class: 'num-secao' }, i + 1),
          h('input', { class: 'ed-nome-secao', value: s.nome || '', placeholder: 'Nome da seção', 'aria-label': 'Nome da seção ' + (i + 1),
            oninput: (e) => { s.nome = e.target.value; mudou(); } }),
          h('div', { class: 'ed-botoes' },
            h('button', { class: 'btn secundario pequeno', title: 'Subir a seção', 'aria-label': 'Subir a seção', disabled: i === 0, onclick: () => { trocarAbertos(i, i - 1); mover(m.secoes, i, -1); mudou(); desenhar(); } }, '▲'),
            h('button', { class: 'btn secundario pequeno', title: 'Descer a seção', 'aria-label': 'Descer a seção', disabled: i === m.secoes.length - 1, onclick: () => { trocarAbertos(i, i + 1); mover(m.secoes, i, 1); mudou(); desenhar(); } }, '▼'),
            h('button', { class: 'link perigo', onclick: async () => {
              if (m.secoes.length === 1) { U.aviso('O checklist precisa de pelo menos uma seção.', 'erro'); return; }
              if (!(await U.confirmar(`Remover a seção ${i + 1}?`, `"${s.nome || 'sem nome'}" e suas ${s.itens.length} perguntas saem do checklist. Avaliações já feitas não mudam.`, 'Remover', true))) return;
              m.secoes.splice(i, 1);
              const novos = [...abertos].filter((k) => k !== i).map((k) => (k > i ? k - 1 : k));
              abertos.clear(); novos.forEach((k) => abertos.add(k));
              mudou(); desenhar();
            } }, 'Remover'))),
        h('button', { class: 'link', onclick: () => { if (aberto) abertos.delete(i); else abertos.add(i); desenhar(); } },
          aberto ? `▾ Esconder as perguntas (${s.itens.length})` : `▸ Ver e editar as perguntas (${s.itens.length})`),
        aberto ? h('div', { class: 'ed-itens' },
          s.itens.map((it, j) => cartaoItem(s, i, it, j)),
          h('button', { class: 'btn secundario pequeno', onclick: () => {
            s.itens.push({ id: novoId(), n: '', texto: '', peso: 2, ajuda: '' });
            mudou(); desenhar();
            const ts = raiz.querySelectorAll('.ed-secao')[i].querySelectorAll('textarea.ed-texto');
            if (ts.length) ts[ts.length - 1].focus();
          } }, '＋ Pergunta nesta seção')) : null);
    }

    function trocarAbertos(a, b) {
      const ta = abertos.has(a), tb = abertos.has(b);
      abertos.delete(a); abertos.delete(b);
      if (ta) abertos.add(b);
      if (tb) abertos.add(a);
    }

    function cartaoItem(s, i, it, j) {
      const ajudaAberta = !!(it.ajuda && it.ajuda.trim());
      const caixaAjuda = Telas.campo('Ajuda (aparece no "? Ajuda" da pergunta)', h('textarea', { rows: 2, oninput: (e) => { it.ajuda = e.target.value; mudou(); } }, it.ajuda || ''));
      caixaAjuda.hidden = !ajudaAberta;
      return h('div', { class: 'ed-item' },
        h('div', { class: 'ed-item-cab' },
          h('span', { class: 'item-num' }, it.n),
          h('textarea', { class: 'ed-texto', rows: 2, placeholder: 'Texto da pergunta', 'aria-label': 'Texto da pergunta ' + it.n,
            oninput: (e) => { it.texto = e.target.value; mudou(); } }, it.texto || '')),
        h('div', { class: 'ed-item-opcoes' },
          h('label', { class: 'ed-peso' }, 'Peso ', h('select', { onchange: (e) => { it.peso = Number(e.target.value); mudou(); } },
            PESOS.map(([p, nome]) => h('option', { value: p, selected: Number(it.peso || 1) === p }, nome)))),
          h('label', { class: 'opcao' }, h('input', { type: 'checkbox', checked: !!it.obrigatoria, onchange: (e) => { if (e.target.checked) it.obrigatoria = true; else delete it.obrigatoria; mudou(); } }), 'Obrigatória'),
          ajudaAberta ? null : h('button', { class: 'link', onclick: (e) => { caixaAjuda.hidden = false; e.target.remove(); caixaAjuda.querySelector('textarea').focus(); } }, '＋ Ajuda'),
          m.secoes.length > 1 ? h('label', { class: 'ed-mover' }, 'Seção ', h('select', { 'aria-label': 'Mover para outra seção', onchange: (e) => {
            const destino = Number(e.target.value);
            s.itens.splice(j, 1);
            m.secoes[destino].itens.push(it);
            abertos.add(destino);
            mudou(); desenhar();
            U.aviso(`Pergunta movida para o fim da seção ${destino + 1}.`);
          } }, m.secoes.map((x, k) => h('option', { value: k, selected: k === i }, `${k + 1}. ${(x.nome || 'sem nome').slice(0, 30)}`)))) : null),
        caixaAjuda,
        h('div', { class: 'ed-botoes' },
          h('button', { class: 'btn secundario pequeno', 'aria-label': 'Subir a pergunta', title: 'Subir', disabled: j === 0, onclick: () => { mover(s.itens, j, -1); mudou(); desenhar(); } }, '▲'),
          h('button', { class: 'btn secundario pequeno', 'aria-label': 'Descer a pergunta', title: 'Descer', disabled: j === s.itens.length - 1, onclick: () => { mover(s.itens, j, 1); mudou(); desenhar(); } }, '▼'),
          h('button', { class: 'link perigo', onclick: async () => {
            if (s.itens.length === 1) { U.aviso('A seção precisa de pelo menos uma pergunta. Para tirar tudo, remova a seção.', 'erro'); return; }
            if (!(await U.confirmar(`Remover a pergunta ${it.n}?`, it.texto ? `"${it.texto.slice(0, 120)}"` : null, 'Remover', true))) return;
            s.itens.splice(j, 1);
            mudou(); desenhar();
          } }, 'Remover')));
    }

    async function sair() {
      if (alterado && !(await U.confirmar('Sair sem salvar?', 'As alterações ficam guardadas neste aparelho; ao voltar a editar este checklist, você continua de onde parou.', 'Sair'))) return;
      App.ir('#/cadastros/modelos');
    }

    async function salvar() {
      renumerar(m);
      m.nome = String(m.nome || '').trim();
      for (const s of m.secoes) {
        s.nome = String(s.nome || '').trim();
        for (const it of s.itens) { it.texto = String(it.texto || '').trim(); it.ajuda = String(it.ajuda || '').trim(); it.peso = Number(it.peso) || 1; }
      }
      const vazioS = m.secoes.findIndex((s) => !s.nome);
      if (vazioS >= 0) { U.aviso(`A seção ${vazioS + 1} está sem nome.`, 'erro'); abertos.add(vazioS); desenhar(); return; }
      for (const s of m.secoes) {
        const it = s.itens.find((x) => !x.texto);
        if (it) { U.aviso(`A pergunta ${it.n} está sem texto.`, 'erro'); abertos.add(s.n - 1); desenhar(); return; }
      }
      // Outro checklist com o mesmo nome confundiria o histórico (que também liga visitas pelo nome).
      const outros = (await Dados.listar('modelos')).filter((x) => x.id !== m.id);
      if (outros.some((x) => String(x.nome).trim().toLowerCase() === m.nome.toLowerCase())) { U.aviso('Já existe outro checklist com esse nome.', 'erro'); return; }
      try { Cadastros.validarModelo(m); } catch (e) { U.aviso(e.message, 'erro'); return; }
      m.pesos = { ...NOMES_PESO, ...(m.pesos || {}) };
      m.classificacao = m.classificacao || copia(CLASSIFICACAO);
      m.variantes = m.variantes || [{ id: 'padrao', nome: '', usa_peso: true }];
      m.versao = `editado no app em ${U.data(U.hoje())}`;
      if (m.ativo === undefined) m.ativo = true;
      await Dados.salvar('modelos', m);
      await DB.apagar('config', chaveRascunho);
      alterado = false;
      U.aviso(`Checklist salvo: ${m.nome}.`);
      App.ir('#/cadastros/modelos');
    }

    desenhar();
    return raiz;
  }, { admin: true });

  /* Cópia de um checklist (outro nome; as perguntas mantêm a identidade, mas o histórico só liga
   * avaliações do mesmo checklist). */
  async function duplicar(m) {
    const c = copia(m);
    delete c.servidor_em;
    delete c.empresa_id; // a cópia é de quem copiou
    prepararIds(c);
    c.id = U.uuid();
    const nomes = (await Dados.listar('modelos')).map((x) => x.nome);
    let nome = m.nome + ' (cópia)', k = 2;
    while (nomes.includes(nome)) nome = `${m.nome} (cópia ${k++})`;
    c.nome = nome;
    if (await DB.obter('config', chaveDe('novo')) &&
      !(await U.confirmar('Há um checklist novo sem salvar', 'Ele será substituído por esta cópia.', 'Substituir', true))) return;
    // Ainda não existe como cadastro: o editor abre como "novo" a partir do rascunho; só vira cadastro ao Salvar.
    await DB.gravar('config', { id: chaveDe('novo'), valor: c, quando: new Date().toISOString(), copia_de: m.nome });
    App.ir('#/modelo/novo');
  }

  /* Arquivo .json do checklist (para guardar ou importar em outro lugar). */
  function baixar(m) {
    const c = copia(m);
    delete c.servidor_em; delete c.autor; delete c.alterado;
    Pdf.baixar(new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' }), `Checklist ${m.nome.replace(/[\\/:*?"<>|]/g, '-')}.json`);
  }

  window.EditorModelo = { duplicar, baixar };
})();
