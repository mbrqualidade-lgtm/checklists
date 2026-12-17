/* Cadastros (só administrador): estabelecimentos, unidades e áreas, modelos de checklist, usuários.
 * Com a separação por empresa: estabelecimentos, checklists e cópia só para o usuário Geral;
 * o administrador da empresa cuida das unidades e dos usuários da própria. */
(function () {
  'use strict';
  const { h } = U;

  /* Janela com formulário. campos: [{nome, rotulo, tipo, valor, opcoes, dica, linhas}]
   * aoSalvar(valores) pode lançar erro (mostrado na janela). */
  function formulario(titulo, campos, aoSalvar) {
    const erro = h('p', { class: 'msg-erro', role: 'alert' });
    const inputs = {};
    const corpo = campos.map((c) => {
      let el;
      if (c.tipo === 'textarea') el = h('textarea', { rows: c.linhas || 4 }, c.valor || '');
      else if (c.tipo === 'select') el = h('select', null, c.opcoes.map(([v, t]) => h('option', { value: v, selected: v === c.valor }, t)));
      else if (c.tipo === 'checkbox') el = h('input', { type: 'checkbox', checked: !!c.valor });
      else if (c.tipo === 'logo') el = campoLogo(c.valor);
      else el = h('input', { type: c.tipo || 'text', value: c.valor || '', autocomplete: c.tipo === 'password' ? 'new-password' : 'off' });
      inputs[c.nome] = el;
      if (c.tipo === 'logo') return h('div', { class: 'campo' }, h('span', null, c.rotulo), el); // div: um label abriria a escolha de arquivo a cada toque
      return c.tipo === 'checkbox' ? h('label', { class: 'opcao' }, el, c.rotulo) : Telas.campo(c.rotulo, el, c.dica);
    });
    const fundo = h('div', { class: 'modal-fundo' });
    const fechar = () => fundo.remove();
    const salvar = h('button', { class: 'btn primario', type: 'submit' }, 'Salvar');
    fundo.appendChild(h('form', { class: 'modal', onsubmit: async (e) => {
      e.preventDefault();
      erro.textContent = '';
      salvar.disabled = true;
      const valores = {};
      for (const [k, el] of Object.entries(inputs)) valores[k] = el.type === 'checkbox' ? el.checked : el.classList.contains('campo-logo') ? el.dataset.valor || '' : el.value;
      try { await aoSalvar(valores); fechar(); App.mostrar(); }
      catch (ex) { erro.textContent = ex.message; salvar.disabled = false; }
    } },
      h('h3', null, titulo), ...corpo, erro,
      h('div', { class: 'modal-botoes' }, h('button', { class: 'btn secundario', type: 'button', onclick: fechar }, 'Cancelar'), salvar)));
    document.body.appendChild(fundo);
    const primeiro = fundo.querySelector('input:not([type=checkbox]),textarea,select');
    if (primeiro) primeiro.focus();
  }

  /* Logo do estabelecimento: reduzido no aparelho (lado maior 600 px) e guardado dentro do próprio
   * cadastro (texto data:...), assim desce para todos os aparelhos e sai no relatório sem internet. */
  const LOGO_LADO = 600;
  async function reduzirLogo(arquivo) {
    const url = URL.createObjectURL(arquivo);
    try {
      const img = await new Promise((ok, erro) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => erro(new Error('Não foi possível abrir a imagem do logo.'));
        i.src = url;
      });
      const [x0, y0, w0, h0] = recorte(img);
      const f = Math.min(1, LOGO_LADO / Math.max(w0, h0));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * f));
      c.height = Math.max(1, Math.round(h0 * f));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, x0, y0, w0, h0, 0, 0, c.width, c.height);
      let dados = c.toDataURL('image/png'); // PNG mantém o fundo transparente
      if (dados.length > 200000) { // grande demais: JPEG sobre fundo branco
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        dados = c.toDataURL('image/jpeg', 0.85);
      }
      return dados;
    } finally { URL.revokeObjectURL(url); }
  }

  /* Área útil do logo: tira as margens transparentes ou brancas (muitos logos vêm com sobra em volta). */
  function recorte(img) {
    const W = img.naturalWidth, H = img.naturalHeight;
    try {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, W, H).data;
      const vazio = (i) => d[i + 3] < 16 || (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245);
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (vazio((y * W + x) * 4)) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) return [0, 0, W, H];
      const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03); // pequena folga
      x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
      return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
    } catch (e) { return [0, 0, W, H]; }
  }

  function campoLogo(valor) {
    const caixa = h('div', { class: 'campo-logo' });
    caixa.dataset.valor = valor || '';
    const arq = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try { caixa.dataset.valor = await reduzirLogo(f); desenhar(); }
      catch (ex) { U.aviso(ex.message, 'erro'); }
    } });
    function desenhar() {
      const v = caixa.dataset.valor;
      caixa.replaceChildren(...[
        v ? h('img', { class: 'logo-previa', src: v, alt: 'Logo' }) : h('span', { class: 'dica' }, 'Sem logo'),
        h('button', { class: 'btn secundario pequeno', type: 'button', onclick: () => arq.click() }, v ? 'Trocar logo' : 'Escolher logo'),
        v ? h('button', { class: 'link perigo', type: 'button', onclick: () => { caixa.dataset.valor = ''; desenhar(); } }, 'Tirar') : null,
        arq].filter(Boolean));
    }
    desenhar();
    return caixa;
  }

  /* ---------- modelos ---------- */
  function validarModelo(m) {
    if (!m || typeof m !== 'object') throw new Error('Arquivo de modelo inválido.');
    if (!String(m.nome || '').trim()) throw new Error('O modelo não tem nome.');
    if (!Array.isArray(m.secoes) || !m.secoes.length) throw new Error('O modelo não tem seções.');
    const vistos = new Set();
    for (const s of m.secoes) {
      if (!String(s.nome || '').trim() || !Array.isArray(s.itens) || !s.itens.length) throw new Error(`Seção ${s.n || '?'} sem nome ou sem perguntas.`);
      for (const it of s.itens) {
        if (!it.n || !String(it.texto || '').trim()) throw new Error(`Pergunta sem número ou sem texto na seção ${s.nome}.`);
        if (vistos.has(String(it.n))) throw new Error(`Número de pergunta repetido: ${it.n}.`);
        vistos.add(String(it.n));
        if (it.peso !== undefined && !(Number(it.peso) > 0)) throw new Error(`Peso inválido na pergunta ${it.n}.`);
      }
    }
  }

  async function importarModelo(m) {
    validarModelo(m);
    const atual = m.id ? await Dados.obter('modelos', m.id) : null;
    const reg = {
      id: m.id || U.uuid(),
      nome: m.nome.trim(),
      versao: m.versao || '',
      referencias: m.referencias || '',
      variantes: Array.isArray(m.variantes) && m.variantes.length ? m.variantes : [{ id: 'padrao', nome: '', usa_peso: true }],
      pesos: m.pesos || { 1: 'Leve', 2: 'Moderado', 4: 'Grave' },
      classificacao: m.classificacao || [
        { ate: 49.99, nome: 'Crítico' }, { ate: 69.99, nome: 'Baixo' }, { ate: 89.99, nome: 'Médio' }, { ate: 100, nome: 'Alto' }],
      trava: m.trava || null,
      orientacao: m.orientacao || '',
      secoes: m.secoes,
      ativo: atual ? atual.ativo !== false : true,
    };
    await Dados.salvar('modelos', reg);
    return { reg, substituiu: !!atual };
  }

  /* ---------- tela ---------- */
  App.registrar('cadastros', async (aba = 'unidades') => {
    const abas = [['unidades', 'Unidades e áreas'], ['modelos', 'Checklists'], ['usuarios', 'Usuários'], ['copia', 'Cópia de segurança']]
      .filter(([id]) => Dados.veTudo() || id === 'unidades' || id === 'usuarios' || (id === 'modelos' && Dados.podeCriarModelo()));
    if (!abas.some(([id]) => id === aba)) aba = 'unidades';
    const conteudo = aba === 'modelos' ? await telaModelos() : aba === 'usuarios' ? await telaUsuarios() : aba === 'copia' ? await Copia.tela() : await telaUnidades();
    return h('div', { class: 'pagina' },
      h('h1', null, 'Cadastros'),
      h('div', { class: 'abas', role: 'tablist' }, abas.map(([id, nome]) =>
        h('a', { class: 'aba' + (id === aba ? ' ativa' : ''), href: `#/cadastros/${id}`, role: 'tab', 'aria-selected': String(id === aba) }, nome))),
      conteudo);
  }, { admin: true });

  /* QR code da unidade (pedido do Marcelo em 28/11/2026): colado na loja, abre "Nova avaliação" já com
   * o estabelecimento e a unidade escolhidos (rota #/nova/<id da unidade>). Quem não entrou no app vê o login
   * antes e depois segue para a avaliação. O QR é gerado no aparelho (web/js/qrcode.js). */
  function enderecoQr(u) {
    return location.href.split('#')[0] + '#/nova/' + encodeURIComponent(u.id);
  }

  /* Imagem para imprimir: nome do estabelecimento e da unidade, QR grande e uma linha de instrução. */
  function imagemQr(est, u) {
    const qr = QR.desenhar(enderecoQr(u), document.createElement('canvas'), 16, 4);
    const larg = Math.max(qr.width + 120, 900), alt = qr.height + 330;
    const c = document.createElement('canvas');
    c.width = larg;
    c.height = alt;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, larg, alt);
    ctx.fillStyle = '#3a3a3c';
    ctx.fillRect(0, 0, larg, 14);
    ctx.textAlign = 'center';
    const caber = (texto, max) => { // diminui a letra até o texto caber na largura
      let t = max;
      do { ctx.font = `bold ${t}px Arial, sans-serif`; t -= 2; } while (ctx.measureText(texto).width > larg - 80 && t > 16);
    };
    caber(est.nome, 56);
    ctx.fillText(est.nome, larg / 2, 100);
    ctx.fillStyle = '#a7832a';
    caber(u.nome, 44);
    ctx.fillText(u.nome, larg / 2, 160);
    ctx.drawImage(qr, (larg - qr.width) / 2, 190);
    ctx.fillStyle = '#3a3a3c';
    ctx.font = '28px Arial, sans-serif';
    ctx.fillText('Aponte a câmera do celular para começar a avaliação', larg / 2, 190 + qr.height + 60);
    ctx.fillStyle = '#6b6b70';
    ctx.font = '20px Arial, sans-serif';
    ctx.fillText('App de checklists · é preciso entrar com usuário e senha', larg / 2, 190 + qr.height + 100);
    return c;
  }

  function janelaQr(est, u) {
    let qr;
    try { qr = QR.desenhar(enderecoQr(u), document.createElement('canvas'), 6, 4); }
    catch (e) { U.aviso(e.message, 'erro'); return; }
    qr.className = 'qr-previa';
    const fundo = h('div', { class: 'modal-fundo', onclick: (ev) => { if (ev.target === fundo) fundo.remove(); } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('h3', null, `QR code: ${est.nome} · ${u.nome}`),
        h('div', { class: 'qr-caixa' }, qr),
        h('p', { class: 'dica' }, 'Imprima e cole na unidade. Ao ler com a câmera do celular, o app abre a nova avaliação já com esta unidade escolhida (quem não entrou no app faz o login antes). O QR não muda: só precisa imprimir de novo se a unidade for apagada e cadastrada outra vez.'),
        h('div', { class: 'modal-botoes' },
          h('button', { class: 'btn secundario', onclick: () => fundo.remove() }, 'Fechar'),
          h('button', { class: 'btn primario', onclick: () => {
            imagemQr(est, u).toBlob((b) => {
              if (!b) { U.aviso('Não foi possível gerar a imagem.', 'erro'); return; }
              Pdf.baixar(b, `QR ${est.nome} ${u.nome}.png`.replace(/[\\/:*?"<>|]/g, '-'));
              U.aviso('Imagem salva na pasta Downloads. Abra e imprima.');
            }, 'image/png');
          } }, 'Baixar imagem para imprimir'))));
    document.body.appendChild(fundo);
  }

  async function telaUnidades() {
    const [ests, unis, mods] = await Promise.all([Dados.listar('estabelecimentos'), Dados.listar('unidades'), Dados.listar('modelos')]);
    const geral = Dados.veTudo();
    const separado = !!Dados.sessao().separado;
    // Os criados por uma empresa já valem para ela e não são liberados para outras.
    const checklists = U.ordenar(mods.filter((m) => m.ativo !== false && !m.empresa_id), 'nome');
    const editarEst = (e = {}) => formulario(e.id ? 'Editar estabelecimento' : 'Novo estabelecimento', [
      { nome: 'nome', rotulo: 'Nome do estabelecimento', valor: e.nome },
      { nome: 'logo', rotulo: 'Logo (sai no relatório)', tipo: 'logo', valor: e.logo },
      // Quais checklists a empresa usa (só aparece com a separação ligada).
      ...(separado ? checklists.map((m) => ({ nome: 'modelo:' + m.id, rotulo: `Usa o checklist: ${m.nome}`, tipo: 'checkbox', valor: (e.modelos || []).includes(m.id) })) : []),
      { nome: 'ativo', rotulo: 'Ativo', tipo: 'checkbox', valor: e.id ? e.ativo !== false : true },
    ], async (x) => {
      if (!x.nome.trim()) throw new Error('Informe o nome.');
      const reg = { ...e, nome: x.nome.trim(), logo: x.logo || '', ativo: x.ativo };
      // Checklist desativado não aparece na lista: continua como estava.
      if (separado) reg.modelos = (e.modelos || []).filter((id) => !checklists.some((m) => m.id === id))
        .concat(checklists.filter((m) => x['modelo:' + m.id]).map((m) => m.id));
      await Dados.salvar('estabelecimentos', reg);
    });
    const liberados = (e) => checklists.filter((m) => (e.modelos || []).includes(m.id)).map((m) => m.nome).join(' · ');
    const editarUni = (est, u = {}) => formulario(u.id ? `Editar unidade (${est.nome})` : `Nova unidade (${est.nome})`, [
      { nome: 'nome', rotulo: 'Nome da unidade', valor: u.nome },
      { nome: 'codigo', rotulo: 'Código (opcional)', valor: u.codigo, dica: 'Só para sua organização (ex.: L01).' },
      { nome: 'email', rotulo: 'E-mail do cliente (opcional)', tipo: 'email', valor: u.email, dica: 'Sugerido ao enviar o relatório.' },
      { nome: 'areas', rotulo: 'Áreas (uma por linha)', tipo: 'textarea', linhas: 8, valor: (u.areas || []).join('\n'),
        dica: 'Aparecem para escolher na não conformidade e organizam o relatório.' },
      { nome: 'ativo', rotulo: 'Ativa', tipo: 'checkbox', valor: u.id ? u.ativo !== false : true },
    ], async (x) => {
      if (!x.nome.trim()) throw new Error('Informe o nome da unidade.');
      if (x.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email.trim())) throw new Error('E-mail inválido.');
      const areas = [...new Set(x.areas.split('\n').map((a) => a.trim()).filter(Boolean))];
      await Dados.salvar('unidades', { ...u, estabelecimento_id: est.id, nome: x.nome.trim(), codigo: x.codigo.trim(), email: x.email.trim(), areas, ativo: x.ativo });
    });

    return h('div', null,
      geral ? h('div', { class: 'botoes' }, h('button', { class: 'btn primario', onclick: () => editarEst() }, '＋ Novo estabelecimento')) : null,
      ests.length ? U.ordenar(ests, 'nome').map((e) => h('section', { class: 'cartao' + (e.ativo === false ? ' inativo' : '') },
        h('div', { class: 'linha-titulo' },
          h('h2', null, e.logo ? h('img', { class: 'logo-lista', src: e.logo, alt: '' }) : null, e.nome, e.ativo === false ? h('span', { class: 'etiqueta' }, 'inativo') : null),
          h('div', null,
            geral ? h('button', { class: 'link', onclick: () => editarEst(e) }, 'Editar') : null,
            h('button', { class: 'btn secundario pequeno', onclick: () => editarUni(e) }, '＋ Unidade'))),
        geral && separado ? h('p', { class: 'dica' }, liberados(e) ? 'Checklists liberados: ' + liberados(e) : 'Nenhum checklist liberado: toque em "Editar" e marque quais esta empresa usa.') : null,
        (() => {
          const minhas = U.ordenar(unis.filter((u) => u.estabelecimento_id === e.id), 'nome');
          return minhas.length ? h('div', { class: 'lista' }, minhas.map((u) => h('div', { class: 'linha-cad' + (u.ativo === false ? ' inativo' : '') },
            h('div', null,
              h('strong', null, u.nome), u.codigo ? h('span', { class: 'etiqueta' }, u.codigo) : null,
              u.ativo === false ? h('span', { class: 'etiqueta' }, 'inativa') : null,
              h('small', null, (u.areas || []).length ? `${u.areas.length} áreas: ${u.areas.join(' · ')}` : 'Sem áreas cadastradas')),
            h('div', { class: 'acoes-cad' },
              u.ativo === false ? null : h('button', { class: 'link', onclick: () => janelaQr(e, u) }, 'QR code'),
              h('button', { class: 'link', onclick: () => editarUni(e, u) }, 'Editar')))))
            : h('p', { class: 'vazio' }, 'Nenhuma unidade.');
        })()))
        : h('p', { class: 'vazio' }, 'Nenhum estabelecimento cadastrado.'));
  }

  async function telaModelos() {
    const mods = U.ordenar(await Dados.listar('modelos'), 'nome');
    const geral = Dados.veTudo();
    const empresas = geral ? await Dados.listar('estabelecimentos') : [];
    const dono = (m) => (!m.empresa_id ? (geral ? '' : 'do consultor') : geral ? 'de ' + ((empresas.find((e) => e.id === m.empresa_id) || {}).nome || 'empresa') : 'da sua empresa');
    const arquivo = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const m = JSON.parse(await f.text());
        const { reg, substituiu } = await importarModelo(m);
        U.aviso(`${substituiu ? 'Modelo atualizado' : 'Modelo importado'}: ${reg.nome}.`);
        App.mostrar();
      } catch (ex) { U.aviso('Não foi possível importar: ' + ex.message, 'erro'); }
    } });
    return h('div', null,
      h('p', { class: 'dica' }, 'Edite as perguntas, os pesos e as seções aqui mesmo ("Editar"), ou crie um checklist novo. Avaliações já começadas guardam a versão com que foram abertas.'),
      geral ? null : h('p', { class: 'dica' }, 'Os checklists que você criar valem só para a sua empresa. Os do consultor não podem ser alterados: use "Duplicar" para partir de um deles.'),
      h('div', { class: 'botoes' },
        h('button', { class: 'btn primario', onclick: () => App.ir('#/modelo/novo') }, '＋ Novo checklist'),
        geral ? h('button', { class: 'btn secundario', onclick: () => arquivo.click() }, 'Importar arquivo (.json)') : null, geral ? arquivo : null),
      mods.length ? h('div', { class: 'lista' }, mods.map((m) => {
        const itens = m.secoes.reduce((a, s) => a + s.itens.length, 0);
        return h('div', { class: 'cartao linha-cad' + (m.ativo === false ? ' inativo' : '') },
          h('div', null,
            h('strong', null, m.nome), m.ativo === false ? h('span', { class: 'etiqueta' }, 'inativo') : null,
            dono(m) ? h('span', { class: 'etiqueta' }, dono(m)) : null,
            h('small', null, `${m.secoes.length} seções · ${itens} perguntas${Nota.temPeso(m) ? ' · nota com e sem peso' : ''}${m.versao ? ' · ' + m.versao : ''}`)),
          h('div', { class: 'acoes-modelo' },
            Dados.podeEditarModelo(m) ? h('button', { class: 'btn secundario pequeno', onclick: () => App.ir(`#/modelo/${encodeURIComponent(m.id)}`) }, 'Editar') : null,
            h('button', { class: 'link', onclick: () => EditorModelo.duplicar(m) }, 'Duplicar'),
            geral ? h('button', { class: 'link', onclick: () => EditorModelo.baixar(m) }, 'Baixar') : null,
            Dados.podeEditarModelo(m) ? h('button', { class: 'link', onclick: async () => {
              m.ativo = m.ativo === false;
              await Dados.salvar('modelos', m);
              App.mostrar();
            } }, m.ativo === false ? 'Reativar' : 'Desativar') : null));
      })) : h('p', { class: 'vazio' }, 'Nenhum modelo importado.'));
  }

  async function telaUsuarios() {
    const eu = Dados.sessao();
    const [lista, ests] = await Promise.all([Dados.listar('usuarios'), Dados.listar('estabelecimentos')]);
    const usuarios = U.ordenar(lista, 'nome');
    const ligaEmpresa = !!eu.separado && eu.perfil === 'GERAL'; // só o Geral escolhe a empresa de cada um
    const PERFIS = [['AVALIADOR', 'Avaliador (preenche checklists)'], ['ADMIN', eu.separado ? 'Administrador da empresa (usuários e unidades)' : 'Administrador (também cadastra)']];
    const nomePerfil = (p) => (p === 'GERAL' ? 'geral' : p === 'ADMIN' ? 'administrador' : 'avaliador');
    const nomeEmpresa = (id) => (ests.find((e) => e.id === id) || {}).nome || '';
    const campoEmpresa = (valor) => ({ nome: 'empresa_id', rotulo: 'Empresa', tipo: 'select', valor: valor || '',
      opcoes: [['', 'Escolha…'], ...U.ordenar(ests.filter((e) => e.ativo !== false || e.id === valor), 'nome').map((e) => [e.id, e.nome])],
      dica: 'A pessoa só vê o que é desta empresa.' });
    const novo = () => formulario('Novo usuário', [
      { nome: 'nome', rotulo: 'Nome' },
      { nome: 'login', rotulo: 'Usuário (para entrar)', dica: 'Sem espaços. Ex.: ana.souza' },
      { nome: 'perfil', rotulo: 'Perfil', tipo: 'select', valor: 'AVALIADOR', opcoes: PERFIS },
      ...(ligaEmpresa ? [campoEmpresa()] : []),
      { nome: 'senha', rotulo: 'Senha inicial', tipo: 'password', dica: `Mínimo de ${Dados.SENHA_MIN} caracteres. Passe para a pessoa trocar depois.` },
    ], async (x) => {
      if (ligaEmpresa && !x.empresa_id) throw new Error('Escolha a empresa.');
      await Dados.criarUsuario({ ...x, empresa_id: ligaEmpresa ? x.empresa_id : eu.empresa_id }, eu.login);
    });
    const editar = (u) => formulario(`Editar ${u.nome}`, [
      { nome: 'nome', rotulo: 'Nome', valor: u.nome },
      { nome: 'perfil', rotulo: 'Perfil', tipo: 'select', valor: u.perfil, opcoes: PERFIS },
      campoEmpresa(u.empresa_id),
    ], async (x) => {
      if (!x.nome.trim()) throw new Error('Informe o nome.');
      if (!x.empresa_id) throw new Error('Escolha a empresa.');
      await Dados.salvar('usuarios', { ...u, nome: x.nome.trim(), perfil: x.perfil, empresa_id: x.empresa_id });
    });
    const trocar = (u) => formulario(`Nova senha para ${u.nome}`, [
      { nome: 'senha', rotulo: 'Nova senha', tipo: 'password', dica: `Mínimo de ${Dados.SENHA_MIN} caracteres.` },
      { nome: 'senha2', rotulo: 'Repita a nova senha', tipo: 'password' },
    ], async (x) => {
      if (x.senha !== x.senha2) throw new Error('As duas senhas não são iguais.');
      await Dados.trocarSenha(u.id, x.senha);
      U.aviso('Senha alterada.');
    });
    return h('div', null,
      h('div', { class: 'botoes' }, h('button', { class: 'btn primario', onclick: novo }, '＋ Novo usuário')),
      h('div', { class: 'lista' }, usuarios.map((u) => h('div', { class: 'cartao linha-cad' + (u.ativo ? '' : ' inativo') },
        h('div', null,
          h('strong', null, u.nome), h('span', { class: 'etiqueta' }, nomePerfil(u.perfil)),
          u.ativo ? null : h('span', { class: 'etiqueta' }, 'inativo'),
          ligaEmpresa && u.perfil !== 'GERAL' && !nomeEmpresa(u.empresa_id) ? h('span', { class: 'etiqueta reinc' }, 'sem empresa') : null,
          h('small', null, `usuário: ${u.login}` + (ligaEmpresa && nomeEmpresa(u.empresa_id) ? ` · empresa: ${nomeEmpresa(u.empresa_id)}` : ''))),
        h('div', null,
          ligaEmpresa && u.perfil !== 'GERAL' ? h('button', { class: 'link', onclick: () => editar(u) }, 'Editar') : null,
          h('button', { class: 'link', onclick: () => trocar(u) }, 'Trocar senha'),
          u.id === eu.id ? null : h('button', { class: 'link', onclick: async () => {
            if (u.ativo && !(await U.confirmar(`Desativar ${u.nome}?`, 'A pessoa não consegue mais entrar. Nada do que ela fez é apagado.', 'Desativar', true))) return;
            u.ativo = !u.ativo;
            await Dados.salvar('usuarios', u);
            App.mostrar();
          } }, u.ativo ? 'Desativar' : 'Reativar'))))));
  }

  window.Cadastros = { importarModelo, validarModelo, reduzirLogo };
})();
