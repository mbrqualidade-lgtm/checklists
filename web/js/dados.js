/* Regras de gravação, login e sessão.
 *
 * Login com usuário e senha próprios (não usa conta Google das pessoas).
 * A senha nunca é guardada nem enviada: o aparelho calcula uma chave PBKDF2-SHA256 (com sal) e
 * guarda/envia só o "verificador" (SHA-256 da chave). O servidor confere a chave contra o verificador.
 * Com servidor: o login vale em todos os aparelhos; sem internet, entra quem já entrou antes neste aparelho.
 * Autoria: cada registro guarda só QUEM fez (login), sem data e hora junto na tela.
 */
(function (raiz) {
  'use strict';

  const ITERACOES = 150000;
  const SENHA_MIN = 8;
  const FRACAS = ['12345678', '123456789', 'senha123', 'password', 'qwerty123', '11111111', 'abcdefgh'];

  function hex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
  function deHex(s) { return new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16))); }

  /* Devolve { sal, hash } — "hash" é a chave PBKDF2 (só existe na memória, nunca é gravada). */
  async function hashSenha(senha, salHex) {
    if (!crypto.subtle) throw new Error('Este endereço não permite login seguro. Abra o app pelo endereço https.');
    const sal = salHex ? deHex(salHex) : crypto.getRandomValues(new Uint8Array(16));
    const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: ITERACOES }, chave, 256);
    return { sal: hex(sal), hash: hex(bits) };
  }

  async function sha256(texto) {
    return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
  }

  /* Sal novo + verificador para gravar no cadastro do usuário. */
  async function credencial(senha) {
    const { sal, hash } = await hashSenha(senha);
    return { sal, verificador: await sha256(hash) };
  }

  /* Confere a senha com o que está guardado neste aparelho. */
  async function senhaConfere(u, senha) {
    const { hash } = await hashSenha(senha || '', u.sal);
    if (u.verificador) return (await sha256(hash)) === u.verificador;
    return !!u.hash && hash === u.hash; // formato antigo (antes do servidor)
  }

  function erroSenha(senha, login) {
    if (!senha || senha.length < SENHA_MIN) return `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`;
    if (FRACAS.includes(senha.toLowerCase())) return 'Senha muito fácil. Escolha outra.';
    if (new Set(senha).size < 3) return 'Senha muito repetitiva. Escolha outra.';
    if (login && senha.toLowerCase() === String(login).toLowerCase()) return 'A senha não pode ser igual ao usuário.';
    return null;
  }

  function normalizarLogin(l) { return String(l || '').trim().toLowerCase(); }

  /* ---------- sessão ---------- */
  const CHAVE_SESSAO = 'checklists.sessao';
  function sessao() {
    try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO)); } catch (e) { return null; }
  }
  function gravarSessao(s) { localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s)); return s; }
  function sair() {
    const s = sessao();
    localStorage.removeItem(CHAVE_SESSAO);
    if (s && s.token && Servidor.ativo()) Servidor.chamar('sair', { token: s.token }).catch(() => {});
  }

  /* ---------- perfis e separação por empresa ----------
   * "separado" vem do servidor (existe um usuário GERAL). Enquanto não vier, o ADMIN vê e faz tudo, como antes.
   * Quem bloqueia de verdade é o servidor (Codigo.gs); aqui é para a tela mostrar só o que cabe. */
  function separado(u) { return !!(u && (u.separado || u.empresa_id || u.perfil === 'GERAL')); }
  function dadosSessao(u) { return { id: u.id, login: u.login, nome: u.nome, perfil: u.perfil, empresa_id: u.empresa_id || '', separado: separado(u) }; }
  /* Vê tudo: o usuário Geral (ou o administrador, enquanto não há separação). */
  function veTudo(s = sessao()) { return !!s && (s.perfil === 'GERAL' || (!s.separado && s.perfil === 'ADMIN')); }
  /* Preso a uma empresa (separação ligada e não é o Geral). */
  function limitado(s = sessao()) { return !!s && !!s.separado && s.perfil !== 'GERAL'; }
  function ehAdmin() { const s = sessao(); return !!(s && (s.perfil === 'ADMIN' || s.perfil === 'GERAL')); }

  /* Criar checklist: quem vê tudo, ou o administrador de uma empresa (o dele fica só na empresa). */
  function podeCriarModelo(s = sessao()) { return veTudo(s) || (!!s && s.perfil === 'ADMIN' && !!s.empresa_id); }
  /* Alterar: quem vê tudo altera qualquer um; o administrador da empresa, só os da empresa. */
  function podeEditarModelo(m, s = sessao()) { return veTudo(s) || (podeCriarModelo(s) && m.empresa_id === s.empresa_id); }

  /* Registros que o usuário conectado pode ver (o aparelho pode ter sobra de outro usuário). */
  async function filtro(tabela) {
    const s = sessao();
    if (!limitado(s)) return null;
    const emp = s.empresa_id;
    if (tabela === 'usuarios') return (x) => x.id === s.id || (!!emp && x.empresa_id === emp && x.perfil !== 'GERAL');
    if (tabela === 'estabelecimentos') return (x) => !!emp && x.id === emp;
    if (tabela === 'unidades' || tabela === 'visitas') return (x) => !!emp && x.estabelecimento_id === emp;
    if (tabela === 'modelos') {
      const est = emp ? await DB.obter('estabelecimentos', emp) : null;
      const liberados = (est && est.modelos) || [];
      return (x) => liberados.includes(x.id) || (!!emp && x.empresa_id === emp);
    }
    return null;
  }
  async function listar(tabela) {
    const f = await filtro(tabela);
    const l = await DB.listar(tabela);
    return f ? l.filter(f) : l;
  }
  async function obter(tabela, id) {
    const x = await DB.obter(tabela, id);
    if (!x) return x;
    const f = await filtro(tabela);
    return !f || f(x) ? x : undefined;
  }
  /* Sessão aberta sem internet: funciona, mas só sincroniza depois de entrar de novo com internet. */
  function semToken() { const s = sessao(); return !!(s && Servidor.ativo() && !s.token); }

  /* ---------- aparelho ---------- */
  function aparelho() {
    let id = localStorage.getItem('checklists.aparelho');
    if (!id) { id = U.uuid(); localStorage.setItem('checklists.aparelho', id); }
    return id;
  }

  /* ---------- usuários ---------- */
  async function temUsuarios() { return (await DB.listar('usuarios')).length > 0; }

  function conferirDados(nome, login) {
    if (!String(nome || '').trim()) throw new Error('Informe o nome.');
    if (!/^[a-z0-9._@-]{3,40}$/.test(login)) throw new Error('Usuário: 3 a 40 letras, números, ponto, hífen ou @, sem espaço.');
  }

  async function criarUsuario({ nome, login, perfil, senha, empresa_id }, porQuem) {
    login = normalizarLogin(login);
    nome = String(nome || '').trim();
    conferirDados(nome, login);
    const e = erroSenha(senha, login);
    if (e) throw new Error(e);
    const lista = await DB.listar('usuarios');
    if (lista.some((u) => u.login === login)) throw new Error('Já existe um usuário com esse login.');
    const u = { id: U.uuid(), nome, login, perfil: perfil === 'ADMIN' ? 'ADMIN' : 'AVALIADOR', ...(await credencial(senha)), ativo: true, autor: porQuem || login };
    if (empresa_id) u.empresa_id = empresa_id;
    return salvar('usuarios', u);
  }

  /* Primeiro acesso. Com servidor, precisa do código de instalação (gerado na planilha). */
  async function primeiroAdmin(dados, codigo) {
    const login = normalizarLogin(dados.login);
    conferirDados(dados.nome, login);
    const e = erroSenha(dados.senha, login);
    if (e) throw new Error(e);
    if (!Servidor.ativo()) {
      if (await temUsuarios()) throw new Error('O administrador já foi criado.');
      return criarUsuario({ ...dados, perfil: 'ADMIN' });
    }
    const usuario = { id: U.uuid(), nome: String(dados.nome).trim(), login, perfil: 'ADMIN', ativo: true, alterado: new Date().toISOString(), ...(await credencial(dados.senha)) };
    const r = await Servidor.chamar('instalar', { codigo, usuario });
    await aposEntrarNoServidor(r, true);
    return r.usuario;
  }

  async function aposEntrarNoServidor(r, instalacao) {
    const u = r.usuario;
    // Usuários antigos, criados só neste aparelho antes do servidor, deixam de valer.
    for (const x of await DB.listar('usuarios')) if (!x.servidor_em && x.id !== u.id) await DB.apagar('usuarios', x.id);
    await DB.gravar('usuarios', u);
    gravarSessao({ ...dadosSessao(u), token: r.token });
    // Na instalação, os cadastros que já estavam neste aparelho sobem para o servidor.
    if (instalacao) for (const t of ['estabelecimentos', 'unidades', 'modelos']) {
      for (const reg of await DB.listar(t)) if (!reg.servidor_em) await Sinc.enfileirar(t, reg.id);
    }
    Sinc.agendar(0);
  }

  async function entrar(login, senha) {
    login = normalizarLogin(login);
    const erro = new Error('Usuário ou senha incorretos.');
    if (Servidor.ativo() && navigator.onLine) {
      try {
        const { sal } = await Servidor.chamar('sal', { login });
        const { hash } = await hashSenha(senha || '', sal);
        const r = await Servidor.chamar('entrar', { login, chave: hash });
        await aposEntrarNoServidor(r, false);
        return sessao();
      } catch (e) {
        if (!e.rede) throw e; // senha errada, bloqueio etc.: não tenta no aparelho
      }
    }
    // Sem internet (ou sem servidor): confere com o que está neste aparelho.
    const u = (await DB.listar('usuarios')).find((x) => x.login === login);
    // Mesma mensagem para usuário inexistente e senha errada.
    if (!u || !u.ativo || !u.sal) {
      await hashSenha(senha || 'x');
      throw Servidor.ativo() ? new Error('Usuário ou senha incorretos. Sem internet, só entra quem já entrou antes neste aparelho.') : erro;
    }
    if (!(await senhaConfere(u, senha))) throw erro;
    return gravarSessao(dadosSessao(u));
  }

  async function trocarSenha(idUsuario, novaSenha) {
    const u = await DB.obter('usuarios', idUsuario);
    if (!u) throw new Error('Usuário não encontrado.');
    const e = erroSenha(novaSenha, u.login);
    if (e) throw new Error(e);
    delete u.hash;
    Object.assign(u, await credencial(novaSenha));
    await salvar('usuarios', u);
  }

  /* ---------- gravação genérica ---------- */
  async function salvar(tabela, reg) {
    if (!reg.id) reg.id = U.uuid();
    if (tabela === 'modelos' && limitado()) reg.empresa_id = sessao().empresa_id;
    reg.autor = (sessao() || {}).login || reg.autor || '';
    reg.alterado = new Date().toISOString(); // uso interno (sincronização); a tela não mostra data/hora da autoria
    await DB.gravar(tabela, reg);
    if (Servidor.ativo()) {
      await Sinc.enfileirar(tabela, reg.id);
      Sinc.agendar();
    }
    return reg;
  }

  raiz.Dados = {
    SENHA_MIN, erroSenha, sessao, gravarSessao, sair, ehAdmin, semToken, aparelho,
    separado, dadosSessao, veTudo, limitado, podeCriarModelo, podeEditarModelo,
    temUsuarios, criarUsuario, primeiroAdmin, entrar, trocarSenha, salvar,
    listar, obter,
  };
})(this);
