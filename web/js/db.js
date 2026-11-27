/* Banco do aparelho (IndexedDB). O app sempre lê e grava aqui, com ou sem internet.
 * A sincronização com a planilha do Google (sinc.js) lê e grava nestas mesmas tabelas;
 * a tabela "fila" guarda o que ainda falta enviar. */
(function (raiz) {
  'use strict';

  const NOME = 'checklists';
  const VERSAO = 3; // 2: tabela 'fila' (o que falta enviar ao servidor); 3: 'fotos'
  const TABELAS = ['config', 'usuarios', 'estabelecimentos', 'unidades', 'modelos', 'visitas', 'fila', 'fotos'];
  let conexao;

  function abrir() {
    if (conexao) return conexao;
    conexao = new Promise((ok, erro) => {
      const req = indexedDB.open(NOME, VERSAO);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const t of TABELAS) if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        // Se outra aba abrir uma versão nova do app, esta fecha o banco e recarrega (senão a outra trava).
        req.result.onversionchange = () => { req.result.close(); location.reload(); };
        ok(req.result);
      };
      req.onblocked = () => console.warn('Banco do aparelho esperando outra aba do app fechar.');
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
