/* Conversa com o servidor (Google Apps Script).
 * Pedido POST com texto simples (sem cabeçalhos especiais) para o navegador não bloquear o envio ao Google. */
(function (raiz) {
  'use strict';

  function url() {
    // No computador de testes dá para apontar para outro servidor sem mexer no config.js.
    const local = ['localhost', '127.0.0.1'].includes(location.hostname) && localStorage.getItem('checklists.servidor');
    return local || (raiz.CONFIG && raiz.CONFIG.SERVIDOR) || '';
  }

  function ativo() { return !!(raiz.ServidorFalso || url()); }

  function erroRede(msg) {
    const e = new Error(msg || 'Sem conexão com o servidor.');
    e.rede = true;
    return e;
  }

  async function chamar(acao, dados = {}) {
    const corpo = JSON.stringify({ acao, ...dados });
    let texto;
    if (raiz.ServidorFalso) {
      try { texto = await raiz.ServidorFalso.post(corpo); } // só nos testes (testes/app-teste.html)
      catch (e) { throw erroRede(); }
    } else {
      if (!navigator.onLine) throw erroRede();
      const ctrl = new AbortController();
      const tempo = setTimeout(() => ctrl.abort(), 60000);
      let r;
      try {
        r = await fetch(url(), {
          method: 'POST', body: corpo, redirect: 'follow', credentials: 'omit', cache: 'no-store',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal,
        });
      } catch (e) {
        throw erroRede();
      } finally {
        clearTimeout(tempo);
      }
      if (!r.ok) throw erroRede('O servidor não respondeu (erro ' + r.status + ').');
      texto = await r.text();
    }
    let j;
    try { j = JSON.parse(texto); } catch (e) { throw erroRede('Resposta inesperada do servidor. Confira se o script foi implantado com acesso "Qualquer pessoa".'); }
    if (!j.ok) {
      const e = new Error(j.erro || 'Erro no servidor.');
      e.codigo = j.codigo || '';
      throw e;
    }
    return j;
  }

  raiz.Servidor = { ativo, chamar, url };
})(this);
