/* Servidor do app de checklists (Google Apps Script ligado a uma planilha do Google).
 *
 * O que faz:
 *  - Login com usuário e senha próprios do app (não usa a conta Google das pessoas).
 *    A senha nunca chega aqui: o aparelho calcula uma chave (PBKDF2, 150 mil voltas) e o servidor
 *    guarda só o "verificador" (SHA-256 da chave). Quem lê a planilha não consegue entrar no app.
 *  - Cadastros (usuários, estabelecimentos, unidades, checklists) e avaliações: cada registro é uma
 *    linha, com o ID gerado no aparelho. Reenviar o mesmo registro nunca duplica.
 *  - Sincronização: o aparelho manda o que mudou nele e recebe o que mudou no servidor desde a última vez.
 *
 * Separação por empresa (empresa = estabelecimento). Liga quando existe um usuário GERAL
 * (menu Checklists > Definir o usuário Geral). A partir daí:
 *  - GERAL vê e faz tudo; só ele altera estabelecimentos e os checklists dele (o ADMIN de empresa cria os próprios), e liga cada usuário a uma empresa;
 *  - ADMIN cuida dos usuários e das unidades da própria empresa, e avalia;
 *  - AVALIADOR só avalia, na própria empresa;
 *  - usuário sem empresa não recebe dados.
 * Todo o bloqueio é feito aqui, não só na tela do app. Sem GERAL, vale o funcionamento anterior.
 *
 * Como instalar: ver servidor/PASSO_A_PASSO.md.
 * Depois de mudar este código: Implantar > Gerenciar implantações > editar (lápis) > Versão: Nova versão.
 */

const VERSAO_SERVIDOR = '2026-12-17-checklists-da-empresa';
const ABAS = {
  usuarios: 'Usuarios',
  estabelecimentos: 'Estabelecimentos',
  unidades: 'Unidades',
  modelos: 'Modelos',
  visitas: 'Visitas',
};
// Colunas de cada aba de dados. "dados" (e as colunas à direita dela) guardam o registro inteiro em JSON.
const CAB = ['id', 'versao', 'alterado', 'autor', 'ativo', 'envio', 'resumo', 'dados'];
const COL_DADOS = 8;
const PEDACO = 40000;             // uma célula aceita até 50 mil caracteres
const SESSAO_DIAS = 30;           // depois disso o aparelho pede a senha de novo para sincronizar
const MAX_TENTATIVAS = 5;         // senha errada: bloqueia o usuário por 15 minutos
const MAX_MUDANCAS = 50;
const MAX_FOTO = 6 * 1024 * 1024;  // tamanho máximo do texto da foto (o app já manda reduzida, ~300 KB)
const PASTA_FOTOS = 'Checklists - fotos';

/* ======================= menu na planilha ======================= */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Checklists')
    .addItem('Instalar / mostrar código de instalação', 'instalar')
    .addItem('Definir o usuário Geral', 'definirGeral')
    .addToUi();
}

/* Cria as abas e gera o código de instalação (pedido no primeiro acesso do app).
 * Pode ser rodada mais de uma vez: não apaga nada. */
function instalar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  for (const nome of Object.values(ABAS)) criarAba_(ss, nome, CAB);
  criarAba_(ss, 'Sessoes', ['token_hash', 'usuario_id', 'login', 'criada', 'validade']);
  criarAba_(ss, 'Fotos', ['id', 'visita_id', 'arquivo_drive', 'autor', 'quando']);
  pastaFotos_(); // cria a pasta no Drive e pede a autorização do Drive na primeira vez
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('SEGREDO')) p.setProperty('SEGREDO', Utilities.getUuid() + Utilities.getUuid());
  let msg;
  if (temUsuarios_()) {
    p.deleteProperty('CODIGO_INSTALACAO');
    msg = 'Tudo certo: abas e pasta de fotos conferidas. O administrador já existe, então não há código de instalação.';
  } else {
    let codigo = p.getProperty('CODIGO_INSTALACAO');
    if (!codigo) {
      codigo = Utilities.getUuid().replace(/[^0-9a-f]/gi, '').slice(0, 8).toUpperCase();
      p.setProperty('CODIGO_INSTALACAO', codigo);
    }
    msg = 'Abas criadas. CÓDIGO DE INSTALAÇÃO: ' + codigo +
      '\n\nNo primeiro acesso do app ele vai pedir este código para criar o administrador.';
  }
  console.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* rodado pelo editor: a mensagem fica no registro de execução */ }
  return msg;
}

/* Menu: escolhe quem é o usuário GERAL (um só). É o que liga a separação por empresa.
 * Só pela planilha: o app nunca consegue criar nem promover um GERAL. */
function definirGeral(login) {
  const ui = typeof login === 'string' ? null : SpreadsheetApp.getUi();
  if (ui) {
    const r = ui.prompt('Definir o usuário Geral',
      'Digite o usuário (o mesmo que usa para entrar no app) de quem vai ver e administrar TODAS as empresas.\n\n' +
      'Depois disso, cada outro usuário só vê a empresa a que estiver ligado.', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    login = r.getResponseText();
  }
  const msg = definirGeral_(normalizarLogin_(login));
  console.log(msg);
  if (ui) ui.alert(msg);
  return msg;
}

function definirGeral_(login) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const linhas = lerTabela_('usuarios');
    const alvo = linhas.find((l) => l.reg.login === login && l.reg.ativo !== false);
    if (!alvo) return 'Não existe usuário ativo "' + login + '". Nada foi mudado.';
    const sh = aba_('usuarios');
    let versao = proximaVersao_();
    for (const l of linhas) {
      const era = l.reg.perfil === 'GERAL';
      if (l !== alvo && !era) continue;
      const reg = Object.assign({}, l.reg, { perfil: l === alvo ? 'GERAL' : 'ADMIN', alterado: new Date().toISOString() });
      if (l === alvo) reg.empresa_id = '';
      gravarLinha_(sh, l.linha, 'usuarios', reg, versao, '', 'planilha');
      salvarVersao_(versao++);
    }
    return 'Pronto: ' + alvo.reg.nome + ' (' + login + ') é o usuário Geral. A separação por empresa está ligada.\n\n' +
      'No app, em Cadastros: ligue cada usuário à sua empresa e marque os checklists que cada estabelecimento usa.';
  } finally {
    lock.releaseLock();
  }
}

function criarAba_(ss, nome, cab) {
  let sh = ss.getSheetByName(nome);
  if (sh) return sh;
  sh = ss.insertSheet(nome);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@'); // tudo como texto
  sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/* ======================= entrada ======================= */

function doGet() {
  return json_({ ok: true, app: 'checklists', versao: VERSAO_SERVIDOR });
}

function doPost(e) {
  let r;
  try {
    const p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    r = tratar_(p);
  } catch (err) {
    if (err && err.publico) r = { ok: false, erro: err.message, codigo: err.codigo || '' };
    else { console.error(err && err.stack || err); r = { ok: false, erro: 'Erro no servidor. Tente de novo em instantes.', codigo: 'interno' }; }
  }
  return json_(r);
}

function tratar_(p) {
  switch (p.acao) {
    case 'estado': return { ok: true, instalado: temUsuarios_(), versao: VERSAO_SERVIDOR };
    case 'sal': return { ok: true, sal: salDe_(p.login) };
    case 'entrar': return entrar_(p);
    case 'instalar': return instalarAdmin_(p);
    case 'sincronizar': return sincronizar_(usuarioDaSessao_(p.token), p);
    case 'sair': encerrarSessao_(p.token); return { ok: true };
    case 'foto': return receberFoto_(usuarioDaSessao_(p.token), p);
    case 'baixarFoto': return devolverFoto_(usuarioDaSessao_(p.token), p);
  }
  falha_('Ação desconhecida.');
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function falha_(msg, codigo) {
  const e = new Error(msg);
  e.publico = true;
  e.codigo = codigo || '';
  throw e;
}

/* ======================= login ======================= */

function normalizarLogin_(l) { return String(l || '').trim().toLowerCase(); }

function sha256_(texto) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(texto), Utilities.Charset.UTF_8)
    .map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

function acharUsuario_(login) {
  login = normalizarLogin_(login);
  return lerTabela_('usuarios').map((l) => l.reg).find((u) => u.login === login) || null;
}

function temUsuarios_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABAS.usuarios);
  return !!sh && sh.getLastRow() > 1;
}

/* Sal do usuário. Para login inexistente devolve um sal falso, sempre o mesmo,
 * para não revelar quais usuários existem. */
function salDe_(login) {
  login = normalizarLogin_(login);
  const u = login ? acharUsuario_(login) : null;
  if (u && u.ativo !== false) return u.sal;
  const segredo = PropertiesService.getScriptProperties().getProperty('SEGREDO') || 'x';
  return Utilities.computeHmacSha256Signature(login, segredo)
    .slice(0, 16).map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

function entrar_(p) {
  const login = normalizarLogin_(p.login);
  const cache = CacheService.getScriptCache();
  const chaveFalhas = 'falhas:' + login;
  const falhas = Number(cache.get(chaveFalhas) || 0);
  if (falhas >= MAX_TENTATIVAS) falha_('Muitas tentativas erradas. Espere 15 minutos e tente de novo.', 'bloqueado');
  const u = acharUsuario_(login);
  if (!u || u.ativo === false || !/^[0-9a-f]{64}$/.test(String(p.chave || '')) || sha256_(p.chave) !== u.verificador) {
    cache.put(chaveFalhas, String(falhas + 1), 900);
    falha_('Usuário ou senha incorretos.', 'senha');
  }
  cache.remove(chaveFalhas);
  return { ok: true, token: novaSessao_(u), usuario: usuarioParaAparelho_(u, true, haSeparacao_(lerTabela_('usuarios'))) };
}

/* Primeiro acesso: cria o administrador, com o código gerado por instalar(). */
function instalarAdmin_(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (temUsuarios_()) falha_('O app já foi instalado. Entre com seu usuário e senha.', 'instalado');
    const props = PropertiesService.getScriptProperties();
    const cache = CacheService.getScriptCache();
    const tentativas = Number(cache.get('falhas:instalar') || 0);
    if (tentativas >= MAX_TENTATIVAS) falha_('Muitas tentativas erradas. Espere 15 minutos.', 'bloqueado');
    const codigo = props.getProperty('CODIGO_INSTALACAO');
    if (!codigo) falha_('Rode "Instalar" na planilha (menu Checklists) para gerar o código de instalação.', 'sem_codigo');
    if (String(p.codigo || '').trim().toUpperCase() !== codigo) {
      cache.put('falhas:instalar', String(tentativas + 1), 900);
      falha_('Código de instalação incorreto.', 'codigo');
    }
    const u = Object.assign({}, p.usuario || {}, { perfil: 'ADMIN', ativo: true });
    u.autor = normalizarLogin_(u.login);
    validarUsuario_(u, []);
    const sh = aba_('usuarios');
    const versao = proximaVersao_();
    gravarLinha_(sh, sh.getLastRow() + 1, 'usuarios', u, versao, String(p.fila_id || ''), u.login);
    salvarVersao_(versao);
    props.deleteProperty('CODIGO_INSTALACAO');
    u.servidor_em = versao;
    return { ok: true, token: novaSessao_(u), usuario: usuarioParaAparelho_(u, true) };
  } finally {
    lock.releaseLock();
  }
}

function novaSessao_(u) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sessoes');
  const agora = Date.now();
  limparSessoes_(sh, agora);
  sh.appendRow([sha256_(token), u.id, u.login, new Date(agora).toISOString(), String(agora + SESSAO_DIAS * 864e5)]);
  return token;
}

function limparSessoes_(sh, agora) {
  const n = sh.getLastRow();
  if (n < 2) return;
  const vals = sh.getRange(2, 5, n - 1, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (Number(vals[i][0]) < agora) sh.deleteRow(i + 2);
}

function usuarioDaSessao_(token) {
  if (!token) falha_('Entre de novo para sincronizar.', 'sessao');
  const hash = sha256_(token);
  const cache = CacheService.getScriptCache();
  let uid = cache.get('sessao:' + hash);
  if (!uid) {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sessoes');
    const n = sh.getLastRow();
    const linhas = n > 1 ? sh.getRange(2, 1, n - 1, 5).getValues() : [];
    const l = linhas.find((x) => x[0] === hash && Number(x[4]) > Date.now());
    if (!l) falha_('Sua sessão expirou. Entre de novo para sincronizar.', 'sessao');
    uid = String(l[1]);
    cache.put('sessao:' + hash, uid, 600);
  }
  const u = lerTabela_('usuarios').map((l) => l.reg).find((x) => x.id === uid);
  if (!u || u.ativo === false) falha_('Usuário desativado.', 'sessao');
  return u;
}

function encerrarSessao_(token) {
  if (!token) return;
  const hash = sha256_(token);
  CacheService.getScriptCache().remove('sessao:' + hash);
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sessoes');
  const n = sh.getLastRow();
  if (n < 2) return;
  const vals = sh.getRange(2, 1, n - 1, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i][0] === hash) sh.deleteRow(i + 2);
}

/* O que o aparelho recebe de um usuário. Sal e verificador só do próprio usuário
 * (servem para ele entrar sem internet naquele aparelho). */
function usuarioParaAparelho_(u, proprio, separado) {
  const x = { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, empresa_id: u.empresa_id || '', ativo: u.ativo !== false, autor: u.autor || '', alterado: u.alterado || '', servidor_em: u.servidor_em || 0 };
  if (proprio) { x.sal = u.sal; x.verificador = u.verificador; x.separado = !!separado; }
  return x;
}

function validarUsuario_(u, outros) {
  if (!/^[0-9a-f-]{36}$/.test(String(u.id || ''))) falha_('Usuário com ID inválido.');
  u.login = normalizarLogin_(u.login);
  u.nome = String(u.nome || '').trim();
  if (!u.nome) falha_('Informe o nome do usuário.');
  if (!/^[a-z0-9._@-]{3,40}$/.test(u.login)) falha_('Usuário: 3 a 40 letras, números, ponto, hífen ou @, sem espaço.');
  if (u.perfil !== 'GERAL' && u.perfil !== 'ADMIN' && u.perfil !== 'AVALIADOR') falha_('Perfil inválido.');
  if (!/^[0-9a-f]{32}$/.test(String(u.sal || '')) || !/^[0-9a-f]{64}$/.test(String(u.verificador || ''))) falha_('Senha do usuário em formato inválido.');
  if (outros.some((o) => o.login === u.login && o.id !== u.id)) falha_('Já existe um usuário com o login ' + u.login + '.');
  delete u.hash; // formato antigo (só no aparelho)
}

/* ======================= quem pode o quê ======================= */

function ehAdmin_(u) { return u.perfil === 'ADMIN' || u.perfil === 'GERAL'; }
function haSeparacao_(linhasUsuarios) { return linhasUsuarios.some((l) => l.reg.perfil === 'GERAL'); }

/* Até onde o usuário enxerga. tudo = sem separação ou usuário GERAL.
 * Senão: só a empresa dele (vazia = não recebe nada), os checklists liberados para ela e os criados por ela. */
function alcance_(u, ler) {
  const separado = haSeparacao_(ler('usuarios'));
  if (!separado || u.perfil === 'GERAL') return { separado, tudo: true, empresa: '', modelos: [] };
  const est = ler('estabelecimentos').map((l) => l.reg).find((e) => e.id === u.empresa_id);
  if (!est) return { separado, tudo: false, empresa: '', modelos: [] };
  const liberados = Array.isArray(est.modelos) ? est.modelos.map(String) : [];
  const proprios = ler('modelos').map((l) => l.reg).filter((m) => m.empresa_id === est.id).map((m) => String(m.id));
  return { separado, tudo: false, empresa: est.id, modelos: [...new Set(liberados.concat(proprios))] };
}

/* O usuário pode receber este registro? */
function visivel_(u, a, tabela, reg) {
  if (tabela === 'usuarios') {
    if (reg.id === u.id) return true;
    if (a.tudo) return ehAdmin_(u);
    return !!a.empresa && u.perfil === 'ADMIN' && reg.perfil !== 'GERAL' && reg.empresa_id === a.empresa;
  }
  if (a.tudo) return true;
  if (!a.empresa) return false;
  if (tabela === 'estabelecimentos') return reg.id === a.empresa;
  if (tabela === 'modelos') return a.modelos.indexOf(String(reg.id)) >= 0;
  return reg.estabelecimento_id === a.empresa; // unidades e avaliações
}

/* Marca do que o usuário enxerga. Quando muda, o aparelho recebe tudo de novo e apaga o resto. */
function marcaAlcance_(u, a) {
  return a.separado ? JSON.stringify([u.id, u.perfil, a.tudo ? '*' : a.empresa, a.modelos.slice().sort()]) : '';
}

/* ======================= dados ======================= */

function aba_(tabela) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABAS[tabela]);
  if (!sh) falha_('A planilha não tem a aba ' + ABAS[tabela] + '. Rode "Instalar" no menu Checklists.');
  return sh;
}

/* Lê a aba inteira: [{linha, versao, envio, reg}] */
function lerTabela_(tabela) {
  const sh = aba_(tabela);
  const n = sh.getLastRow();
  if (n < 2) return [];
  const larg = Math.max(sh.getLastColumn(), COL_DADOS);
  return sh.getRange(2, 1, n - 1, larg).getValues().map((l, i) => {
    let reg = null;
    try { reg = JSON.parse(l.slice(COL_DADOS - 1).join('')); } catch (e) { /* linha estragada: ignora */ }
    if (reg) reg.servidor_em = Number(l[1]) || 0;
    return { linha: i + 2, id: String(l[0]), versao: Number(l[1]) || 0, envio: String(l[5]), reg };
  }).filter((x) => x.reg);
}

function resumo_(tabela, r) {
  switch (tabela) {
    case 'usuarios': return `${r.nome} (${r.login}) · ${r.perfil === 'GERAL' ? 'geral' : r.perfil === 'ADMIN' ? 'administrador' : 'avaliador'}`;
    case 'estabelecimentos': return r.nome || '';
    case 'unidades': return `${r.nome || ''} · ${(r.areas || []).length} áreas`;
    case 'modelos': return `${r.nome || ''}${r.versao ? ' · ' + r.versao : ''}`;
    case 'visitas': {
      const t = r.resultado && r.resultado.total;
      const nota = t && t.nota !== null && t.nota !== undefined ? ` · ${Number(t.nota).toFixed(1)}% ${t.classificacao || ''}` : '';
      return `${r.data || ''} · ${r.estabelecimento_nome || ''} · ${r.unidade_nome || ''} · ${r.usuario || ''} · ${r.status || ''}${nota}`;
    }
  }
  return '';
}

function gravarLinha_(sh, linha, tabela, reg, versao, envio, autor) {
  const copia = Object.assign({}, reg);
  delete copia.servidor_em;
  const texto = JSON.stringify(copia);
  const pedacos = [];
  for (let i = 0; i < texto.length; i += PEDACO) pedacos.push(texto.slice(i, i + PEDACO));
  const vals = [copia.id, String(versao), String(copia.alterado || ''), autor, copia.ativo === false ? 'não' : 'sim', envio, resumo_(tabela, copia)].concat(pedacos);
  const larg = Math.max(sh.getLastColumn(), vals.length);
  while (vals.length < larg) vals.push('');
  if (sh.getMaxColumns() < larg) sh.insertColumnsAfter(sh.getMaxColumns(), larg - sh.getMaxColumns());
  // Formato texto: impede a planilha de transformar datas, números ou "=..." em outra coisa.
  sh.getRange(linha, 1, 1, larg).setNumberFormat('@').setValues([vals]);
}

function proximaVersao_() {
  const ult = Number(PropertiesService.getScriptProperties().getProperty('ULTIMA_VERSAO') || 0);
  return Math.max(Date.now(), ult + 1);
}
function salvarVersao_(v) { PropertiesService.getScriptProperties().setProperty('ULTIMA_VERSAO', String(v)); }

/* ======================= sincronização ======================= */

/* p.mudancas: [{fila_id, tabela, reg}]  p.desde: última versão que o aparelho já tem.
 * p.escopo: marca do que o aparelho tinha direito de ver na última vez.
 * Devolve: resultados de cada mudança + o que mudou no servidor depois de "desde" (só o que o usuário pode ver). */
function sincronizar_(u, p) {
  const mudancas = Array.isArray(p.mudancas) ? p.mudancas.slice(0, MAX_MUDANCAS) : [];
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const tabelas = {};
    const ler = (t) => tabelas[t] || (tabelas[t] = lerTabela_(t));
    let versao = proximaVersao_() - 1;
    const antes = alcance_(u, ler);
    // Usuário sem empresa: nada é conferido nem recusado; o que está no aparelho fica na fila até ele ser ligado a uma.
    const resultados = !antes.tudo && !antes.empresa ? [] : mudancas.map((m) => {
      try {
        if (!m || !ABAS[m.tabela] || !m.reg || typeof m.reg !== 'object') falha_('Mudança inválida.');
        const linhas = ler(m.tabela);
        const atual = linhas.find((l) => l.id === String(m.reg.id));
        if (atual && m.fila_id && atual.envio === String(m.fila_id)) return { fila_id: m.fila_id, ok: true, repetido: true };
        // Antes de qualquer resposta que devolva o registro: ele é de outra empresa?
        if (atual && !antes.tudo && !visivel_(u, antes, m.tabela, atual.reg)) falha_('Este registro é de outra empresa ou não está liberado para você.', 'permissao');
        const trocaDeAparelho = m.tabela === 'visitas' && atual && atual.reg.aparelho !== m.reg.aparelho; // essas são juntadas
        if (atual && !trocaDeAparelho && String(m.reg.alterado || '') < String(atual.reg.alterado || '') && m.tabela !== 'usuarios') {
          return { fila_id: m.fila_id, ok: false, codigo: 'antigo', erro: 'Já existe uma versão mais nova no servidor.', reg: atual.reg };
        }
        const reg = conferir_(u, m.tabela, m.reg, atual && atual.reg, linhas, antes, ler);
        versao = Math.max(Date.now(), versao + 1);
        const sh = aba_(m.tabela);
        const linha = atual ? atual.linha : sh.getLastRow() + 1;
        gravarLinha_(sh, linha, m.tabela, reg, versao, String(m.fila_id || ''), u.login);
        reg.servidor_em = versao;
        if (atual) { atual.reg = reg; atual.versao = versao; atual.envio = String(m.fila_id || ''); }
        else linhas.push({ linha, id: String(reg.id), versao, envio: String(m.fila_id || ''), reg });
        return { fila_id: m.fila_id, ok: true, versao };
      } catch (err) {
        if (!err.publico) console.error(err && err.stack || err);
        return { fila_id: m && m.fila_id, ok: false, codigo: err.codigo || '', erro: err.publico ? err.message : 'Erro no servidor.' };
      }
    });
    salvarVersao_(Math.max(versao, Number(PropertiesService.getScriptProperties().getProperty('ULTIMA_VERSAO') || 0)));
    SpreadsheetApp.flush();

    const eu = ler('usuarios').map((l) => l.reg).find((x) => x.id === u.id) || u;
    const a = alcance_(eu, ler);
    const escopo = marcaAlcance_(eu, a);
    // Mudou o que ele pode ver (empresa, perfil, checklists liberados, outro usuário no aparelho): manda tudo.
    const completo = !!escopo && p.escopo !== undefined && p.escopo !== escopo;
    const desde = completo ? 0 : Number(p.desde) || 0;
    const registros = {};
    for (const t of Object.keys(ABAS)) {
      let lista = ler(t).filter((l) => l.versao > desde).map((l) => l.reg).filter((x) => visivel_(eu, a, t, x));
      if (t === 'usuarios') lista = lista.map((x) => usuarioParaAparelho_(x, x.id === eu.id, a.separado));
      registros[t] = lista;
    }
    const r = { ok: true, resultados, registros, ate: Number(PropertiesService.getScriptProperties().getProperty('ULTIMA_VERSAO') || 0), usuario: usuarioParaAparelho_(eu, true, a.separado) };
    if (a.separado) {
      r.escopo = escopo;
      r.completo = completo;
      r.sem_empresa = !a.tudo && !a.empresa;
      // Quem saiu da empresa some da lista de usuários do aparelho.
      r.usuarios_visiveis = ler('usuarios').map((l) => l.reg).filter((x) => visivel_(eu, a, 'usuarios', x)).map((x) => x.id);
    }
    return r;
  } finally {
    lock.releaseLock();
  }
}

/* Junta duas versões da mesma avaliação. "base" vence quando as duas responderam a mesma pergunta;
 * perguntas que só a "outra" respondeu e observações que só ela tem são acrescentadas. */
function juntarVisitas_(base, outra) {
  const r = JSON.parse(JSON.stringify(base));
  r.respostas = r.respostas || {};
  const deOutra = outra.respostas || {};
  for (const n of Object.keys(deOutra)) {
    if ((!r.respostas[n] || !r.respostas[n].r) && deOutra[n] && deOutra[n].r) r.respostas[n] = deOutra[n];
  }
  r.observacoes = Array.isArray(r.observacoes) ? r.observacoes : [];
  const ids = r.observacoes.map((o) => o.id);
  for (const o of outra.observacoes || []) if (o && o.id && ids.indexOf(o.id) < 0) r.observacoes.push(o);
  return r;
}

/* Confere permissão e conteúdo antes de gravar. Devolve o registro a gravar.
 * "a" é o alcance do usuário (alcance_); o registro atual já foi conferido como visível para ele. */
function conferir_(u, tabela, reg, atual, linhas, a, ler) {
  reg = Object.assign({}, reg);
  delete reg.servidor_em;
  delete reg.separado;
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(String(reg.id || ''))) falha_('Registro com ID inválido.');
  const admin = ehAdmin_(u);

  if (tabela === 'usuarios') {
    if (!admin) {
      // Avaliador só troca a própria senha.
      if (!atual || reg.id !== u.id) falha_('Só o administrador cadastra usuários.', 'permissao');
      reg = Object.assign({}, atual, { sal: reg.sal, verificador: reg.verificador, alterado: reg.alterado });
    } else {
      if (reg.empresa_id === undefined && atual) reg.empresa_id = atual.empresa_id; // app antigo não manda a empresa
      if (atual && atual.perfil === 'GERAL') {
        if (atual.id !== u.id) falha_('Só o próprio usuário Geral altera o cadastro dele.', 'permissao');
        if (reg.ativo === false) falha_('O usuário Geral não pode ser desativado.', 'permissao');
        reg.perfil = 'GERAL';
      } else if (reg.perfil === 'GERAL') {
        falha_('O usuário Geral só é definido pela planilha.', 'permissao');
      } else if (reg.id === u.id && (reg.ativo === false || reg.perfil !== 'ADMIN')) {
        falha_('Você não pode desativar nem tirar o perfil de administrador de si mesmo.', 'permissao');
      }
      if (!a.tudo) reg.empresa_id = a.empresa; // administrador de empresa só cria e mexe na própria
    }
    if (atual && (!reg.sal || !reg.verificador)) { reg.sal = atual.sal; reg.verificador = atual.verificador; }
    validarUsuario_(reg, linhas.map((l) => l.reg));
    reg.autor = u.login;
    return reg;
  }

  if (tabela === 'visitas') {
    if (!a.tudo) {
      if (reg.estabelecimento_id !== a.empresa) falha_('A avaliação é de outra empresa.', 'permissao');
      const uni = ler('unidades').map((l) => l.reg).find((x) => x.id === reg.unidade_id);
      if (uni && uni.estabelecimento_id !== a.empresa) falha_('A unidade é de outra empresa.', 'permissao');
      // Checklist criado pela empresa neste mesmo envio ainda não está em a.modelos.
      const proprio = () => ler('modelos').some((l) => l.id === String(reg.modelo_id) && l.reg.empresa_id === a.empresa);
      if (!atual && a.modelos.indexOf(String(reg.modelo_id)) < 0 && !proprio()) falha_('Este checklist não está liberado para a sua empresa.', 'permissao');
    }
    if (!admin) {
      if (reg.usuario !== u.login) falha_('A avaliação é de outro usuário.', 'permissao');
      if (atual && atual.usuario !== u.login) falha_('A avaliação é de outro usuário.', 'permissao');
    }
    if (reg.status !== 'ABERTA' && reg.status !== 'FECHADA') falha_('Situação da avaliação inválida.');
    if (atual && atual.aparelho !== reg.aparelho) {
      // "posse" aumenta 1 a cada "Continuar neste aparelho".
      const posse = (x) => Number(x.posse) || 0;
      if (posse(reg) < posse(atual)) {
        // Veio do aparelho ANTIGO (que ainda não sabia da troca): vale o que está no servidor,
        // e as respostas que só o aparelho antigo tem são acrescentadas.
        if (atual.status === 'FECHADA') falha_('A avaliação foi continuada e fechada em outro aparelho; o que foi respondido aqui depois disso não entrou.', 'permissao');
        reg = juntarVisitas_(atual, reg);
      } else if (posse(reg) > posse(atual)) {
        // Troca de aparelho: vale o aparelho novo, sem perder respostas que o antigo tinha mandado.
        if (atual.status === 'FECHADA' && !admin) falha_('A avaliação já está fechada no servidor e não pode ser alterada.', 'permissao');
        reg = juntarVisitas_(reg, atual);
      } else if (!admin) {
        falha_('A avaliação está aberta em outro aparelho.', 'permissao');
      }
    } else if (!admin && atual && atual.status === 'FECHADA') {
      falha_('A avaliação já está fechada no servidor e não pode ser alterada.', 'permissao');
    }
    reg.autor = u.login;
    return reg;
  }

  if (!admin) falha_('Só o administrador altera cadastros.', 'permissao');
  if (!a.tudo) {
    // Administrador de empresa: as unidades (e áreas) e os checklists criados pela própria empresa.
    if (tabela === 'modelos') {
      if (atual && atual.empresa_id !== a.empresa) falha_('Este checklist é do consultor. Use "Duplicar" para ter o da sua empresa.', 'permissao');
      reg.empresa_id = a.empresa;
    } else {
      if (tabela !== 'unidades') falha_('Estabelecimentos só o usuário Geral altera.', 'permissao');
      if (reg.estabelecimento_id !== a.empresa) falha_('A unidade é de outra empresa.', 'permissao');
    }
  } else if (tabela === 'modelos' && atual && atual.empresa_id) {
    reg.empresa_id = atual.empresa_id; // o Geral edita, mas o checklist continua sendo da empresa
  }
  if (!String(reg.nome || '').trim()) falha_('Cadastro sem nome.');
  reg.autor = u.login;
  return reg;
}

/* ======================= fotos (Google Drive) ======================= */
/* Pasta "Checklists - fotos" no Drive do Marcelo, com uma subpasta por avaliação.
 * Cada foto tem o ID gerado no aparelho; a aba Fotos liga o ID ao arquivo no Drive.
 * Reenviar a mesma foto não duplica. */

function pastaFotos_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PASTA_FOTOS');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* apagada: cria de novo */ } }
  const pasta = DriveApp.createFolder(PASTA_FOTOS);
  props.setProperty('PASTA_FOTOS', pasta.getId());
  return pasta;
}

function pastaDaVisita_(v) {
  const nome = [v.data || '', v.estabelecimento_nome || '', v.unidade_nome || '', String(v.id).slice(0, 8)].join(' ').trim();
  const raiz = pastaFotos_();
  const it = raiz.getFoldersByName(nome);
  return it.hasNext() ? it.next() : raiz.createFolder(nome);
}

function abaFotos_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName('Fotos') || criarAba_(ss, 'Fotos', ['id', 'visita_id', 'arquivo_drive', 'autor', 'quando']);
}

function acharFoto_(sh, id) {
  const n = sh.getLastRow();
  if (n < 2) return null;
  const vals = sh.getRange(2, 1, n - 1, 3).getValues();
  const l = vals.find((x) => x[0] === id);
  return l ? { id: l[0], visita_id: l[1], arquivo: l[2] } : null;
}

function receberFoto_(u, p) {
  const id = String(p.id || '');
  if (!/^[0-9a-f-]{36}$/.test(id)) falha_('Foto com ID inválido.');
  if (p.tipo !== 'image/jpeg') falha_('Formato de foto não aceito.');
  const b64 = String(p.base64 || '');
  if (!b64 || b64.length > MAX_FOTO) falha_('Foto vazia ou grande demais.');
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const a = alcance_(u, lerTabela_);
    if (!a.tudo && !a.empresa) falha_('Seu usuário ainda não está ligado a uma empresa.', 'sem_empresa');
    const sh = abaFotos_();
    const ja = acharFoto_(sh, id);
    if (ja) return { ok: true, id, repetido: true };
    const v = lerTabela_('visitas').map((l) => l.reg).find((x) => x.id === String(p.visita_id || ''));
    if (!v) falha_('A avaliação desta foto ainda não chegou ao servidor. Tenta de novo depois.', 'aguarde');
    if (!visivel_(u, a, 'visitas', v)) falha_('A avaliação é de outra empresa.', 'permissao');
    if (!ehAdmin_(u) && v.usuario !== u.login) falha_('A avaliação é de outro usuário.', 'permissao');
    const blob = Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', id + '.jpg');
    const arquivo = pastaDaVisita_(v).createFile(blob);
    sh.appendRow([id, v.id, arquivo.getId(), u.login, new Date().toISOString()]);
    return { ok: true, id };
  } finally {
    lock.releaseLock();
  }
}

function devolverFoto_(u, p) {
  const f = acharFoto_(abaFotos_(), String(p.id || ''));
  if (!f) falha_('Foto ainda não enviada pelo aparelho que a tirou.', 'aguarde');
  const a = alcance_(u, lerTabela_);
  if (!a.tudo) {
    const v = lerTabela_('visitas').map((l) => l.reg).find((x) => x.id === f.visita_id);
    if (!v || !visivel_(u, a, 'visitas', v)) falha_('Esta foto é de outra empresa.', 'permissao');
  }
  const blob = DriveApp.getFileById(f.arquivo).getBlob();
  return { ok: true, id: f.id, tipo: 'image/jpeg', base64: Utilities.base64Encode(blob.getBytes()) };
}

