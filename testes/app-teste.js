/* Carrega o Codigo.gs (servidor) e depois o app, na ordem do web/index.html. */
(async function () {
  const carregar = (src) => new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = erro;
    document.body.appendChild(s);
  });
  const gs = await (await fetch('../servidor/Codigo.gs', { cache: 'no-store' })).text();
  await carregar(URL.createObjectURL(new Blob([gs], { type: 'text/javascript' })));
  for (const f of ['config', 'nota', 'db', 'servidor', 'dados', 'sinc', 'fotos', 'historico', 'app', 'telas', 'visita', 'qrcode', 'cadastros', 'editor-modelo', 'evolucao', 'copia', 'pdf', 'relatorio', 'ajuda', 'iniciar']) {
    await carregar(`../web/js/${f}.js?t=${Date.now()}`);
  }

  async function apagarAparelho() {
    const chaves = Object.keys(localStorage).filter((k) => k.startsWith('checklists.'));
    chaves.forEach((k) => localStorage.removeItem(k));
    await new Promise((ok) => { const r = indexedDB.deleteDatabase('checklists'); r.onsuccess = r.onerror = r.onblocked = ok; });
  }
  /* Guardar e trocar de "aparelho" (dados do navegador), para simular celular x computador. */
  const TABELAS = ['config', 'usuarios', 'estabelecimentos', 'unidades', 'modelos', 'visitas', 'fila'];  // fotos não entram (são imagens)
  window.TesteAparelho = {
    async guardar(nome) {
      const dados = { ls: {}, db: {} };
      for (const k of Object.keys(localStorage)) if (k.startsWith('checklists.')) dados.ls[k] = localStorage.getItem(k);
      for (const t of TABELAS) dados.db[t] = await DB.listar(t);
      localStorage.setItem('teste.aparelho.' + nome, JSON.stringify(dados));
    },
    async usar(nome) {
      const dados = JSON.parse(localStorage.getItem('teste.aparelho.' + nome));
      for (const t of TABELAS) { for (const r of await DB.listar(t)) await DB.apagar(t, r.id); for (const r of dados.db[t]) await DB.gravar(t, r); }
      for (const r of await DB.listar('fotos')) await DB.apagar('fotos', r.id); // o outro aparelho começa sem as fotos
      for (const k of Object.keys(localStorage)) if (k.startsWith('checklists.')) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(dados.ls)) localStorage.setItem(k, v);
    },
  };

  document.getElementById('t-aparelho').onclick = async () => { await apagarAparelho(); location.reload(); };
  document.getElementById('t-zerar').onclick = async () => { await apagarAparelho(); ServidorFalso.zerar(); location.reload(); };
  const bRede = document.getElementById('t-rede');
  bRede.onclick = () => {
    ServidorFalso.semRede = !ServidorFalso.semRede;
    bRede.textContent = 'Rede: ' + (ServidorFalso.semRede ? 'DESLIGADA' : 'ligada');
    if (!ServidorFalso.semRede) Sinc.agendar(100);
  };
})();
