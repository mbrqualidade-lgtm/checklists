/* Banco do aparelho (IndexedDB). O app sempre lê e grava aqui, com ou sem internet.
 * A sincronização com a planilha do Google (Apps Script) entra numa etapa seguinte
 * e vai ler/gravar nestas mesmas tabelas. */
(function (raiz) {
  'use strict';

  const NOME = 'checklists';
  const VERSAO = 1;
  const TABELAS = ['config', 'usuarios', 'estabelecimentos', 'unidades', 'modelos', 'visitas'];
  let conexao;

  function abrir() {
    if (conexao) return conexao;
    conexao = new Promise((ok, erro) => {
      const req = indexedDB.open(NOME, VERSAO);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const t of TABELAS) if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' });
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => erro(req.error);
    });
    return conexao;
  }

  async function operar(tabela, modo, fn) {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const tx = db.transaction(tabela, modo);
      const req = fn(tx.objectStore(tabela));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = () => erro(tx.error);
      tx.onabort = () => erro(tx.error);
    });
  }

  const DB = {
    listar: (t) => operar(t, 'readonly', (s) => s.getAll()),
    obter: (t, id) => operar(t, 'readonly', (s) => s.get(id)),
    gravar: (t, reg) => operar(t, 'readwrite', (s) => s.put(reg)),
    apagar: (t, id) => operar(t, 'readwrite', (s) => s.delete(id)),
  };

  raiz.DB = DB;
})(this);
