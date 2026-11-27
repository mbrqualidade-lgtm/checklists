/* Regras de gravação, login e sessão.
 *
 * Login com usuário e senha próprios (não usa conta Google das pessoas).
 * Senha guardada só como "hash" PBKDF2-SHA256 com sal; nunca a senha em si.
 * Autoria: cada registro guarda só QUEM fez (login), sem data e hora junto na tela.
 */
(function (raiz) {
  'use strict';

  const ITERACOES = 150000;
  const SENHA_MIN = 8;
  const FRACAS = ['12345678', '123456789', 'senha123', 'password', 'qwerty123', '11111111', 'abcdefgh'];

  function hex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
  function deHex(s) { return new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16))); }

  async function hashSenha(senha, salHex) {
    if (!crypto.subtle) throw new Error('Este endereço não permite login seguro. Abra o app pelo endereço https.');
    const sal = salHex ? deHex(salHex) : crypto.getRandomValues(new Uint8Array(16));
    const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: ITERACOES }, chave, 256);
    return { sal: hex(sal), hash: hex(bits) };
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
  function sair() { localStorage.removeItem(CHAVE_SESSAO); }
  function ehAdmin() { const s = sessao(); return !!(s && s.perfil === 'ADMIN'); }

  /* ---------- aparelho ---------- */
  function aparelho() {
    let id = localStorage.getItem('checklists.aparelho');
    if (!id) { id = U.uuid(); localStorage.setItem('checklists.aparelho', id); }
    return id;
  }

  /* ---------- usuários ---------- */
  async function temUsuarios() { return (await DB.listar('usuarios')).length > 0; }

  async function criarUsuario({ nome, login, perfil, senha }, porQuem) {
    login = normalizarLogin(login);
    nome = String(nome || '').trim();
    if (!nome) throw new Error('Informe o nome.');
    if (!/^[a-z0-9._@-]{3,40}$/.test(login)) throw new Error('Usuário: 3 a 40 letras, números, ponto, hífen ou @, sem espaço.');
    const e = erroSenha(senha, login);
    if (e) throw new Error(e);
    const lista = await DB.listar('usuarios');
    if (lista.some((u) => u.login === login)) throw new Error('Já existe um usuário com esse login.');
    const { sal, hash } = await hashSenha(senha);
    const u = { id: U.uuid(), nome, login, perfil: perfil === 'ADMIN' ? 'ADMIN' : 'AVALIADOR', sal, hash, ativo: true, autor: porQuem || login };
    await DB.gravar('usuarios', u);
    return u;
  }

  async function primeiroAdmin(dados) {
    if (await temUsuarios()) throw new Error('O administrador já foi criado.');
    return criarUsuario({ ...dados, perfil: 'ADMIN' });
  }

  async function entrar(login, senha) {
    login = normalizarLogin(login);
    const u = (await DB.listar('usuarios')).find((x) => x.login === login);
    // Mesma mensagem para usuário inexistente e senha errada.
    const erro = new Error('Usuário ou senha incorretos.');
    if (!u || !u.ativo) { await hashSenha(senha || 'x'); throw erro; }
    const { hash } = await hashSenha(senha || '', u.sal);
    if (hash !== u.hash) throw erro;
    const s = { id: u.id, login: u.login, nome: u.nome, perfil: u.perfil };
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s));
    return s;
  }

  async function trocarSenha(idUsuario, novaSenha) {
    const u = await DB.obter('usuarios', idUsuario);
    if (!u) throw new Error('Usuário não encontrado.');
    const e = erroSenha(novaSenha, u.login);
    if (e) throw new Error(e);
    Object.assign(u, await hashSenha(novaSenha));
    u.autor = (sessao() || {}).login;
    await DB.gravar('usuarios', u);
  }

  /* ---------- gravação genérica ---------- */
  async function salvar(tabela, reg) {
    if (!reg.id) reg.id = U.uuid();
    reg.autor = (sessao() || {}).login || reg.autor || '';
    reg.alterado = new Date().toISOString(); // uso interno (sincronização); a tela não mostra data/hora da autoria
    await DB.gravar(tabela, reg);
    return reg;
  }

  raiz.Dados = {
    SENHA_MIN, erroSenha, sessao, sair, ehAdmin, aparelho,
    temUsuarios, criarUsuario, primeiroAdmin, entrar, trocarSenha, salvar,
    listar: DB.listar, obter: DB.obter,
  };
})(this);
