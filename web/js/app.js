/* Navegação entre telas (pelo endereço #/...) e barra do topo. */
(function (raiz) {
  'use strict';
  const { h } = U;

  const rotas = {}; // nome -> função(params) que devolve um elemento (ou Promise)

  function registrar(nome, fn, { publica = false, admin = false, geral = false } = {}) {
    rotas[nome] = { fn, publica, admin, geral };
  }

  function ir(caminho) {
    if (location.hash === caminho) mostrar();
    else location.hash = caminho;
  }

  async function mostrar() {
    const partes = (location.hash.replace(/^#\/?/, '') || 'inicio').split('/');
    let nome = partes[0];
    const params = partes.slice(1).map(decodeURIComponent);
    let rota = rotas[nome];
    const s = Dados.sessao();
    if (!rota) { nome = 'inicio'; rota = rotas.inicio; }
    if (!rota.publica && !s) {
      // Guarda para onde ia (ex.: QR code da unidade), para seguir depois do login.
      if (nome !== 'inicio' && location.hash) sessionStorage.setItem('destino', location.hash);
      nome = 'login'; rota = rotas.login;
    }
    if ((rota.admin && !Dados.ehAdmin()) || (rota.geral && !Dados.veTudo())) { nome = 'inicio'; rota = rotas.inicio; }
    document.body.dataset.tela = nome;
    topo(s && nome !== 'login');
    const area = document.getElementById('conteudo');
    try {
      const el = await rota.fn(...params);
      area.replaceChildren(el);
      window.scrollTo(0, 0);
    } catch (e) {
      console.error(e);
      area.replaceChildren(h('div', { class: 'cartao erro' }, h('h2', null, 'Algo deu errado'), h('p', null, e.message || String(e)),
        h('button', { class: 'btn primario', onclick: () => ir('#/inicio') }, 'Voltar ao início')));
    }
  }

  function topo(logado) {
    const el = document.getElementById('topo');
    const s = Dados.sessao();
    el.replaceChildren();
    el.append(...[
      h('a', { class: 'marca', href: '#/inicio' }, h('span', { class: 'marca-icone', 'aria-hidden': 'true' }, '✓'), 'Checklists'),
      logado ? h('nav', null,
        h('a', { href: '#/inicio' }, 'Início'),
        h('a', { href: '#/evolucao' }, 'Evolução'),
        h('a', { href: '#/ajuda' }, 'Ajuda'),
        Dados.ehAdmin() ? h('a', { href: '#/cadastros' }, 'Cadastros') : null,
        h('span', { id: 'sinc', class: 'sinc', hidden: true, 'aria-live': 'polite' }),
        h('span', { class: 'usuario', title: 'Usuário' }, s.nome),
        h('button', { class: 'link', onclick: async () => {
          const pend = Servidor.ativo() ? await Sinc.pendentesDoUsuario() : 0;
          const texto = 'As avaliações em andamento continuam salvas neste aparelho.' +
            (pend ? ` Há ${pend} alteração(ões) ainda não enviada(s) ao servidor: elas serão enviadas quando você entrar de novo com internet.` : '');
          if (await U.confirmar('Sair do app?', texto, 'Sair')) { Dados.sair(); ir('#/login'); }
        } }, 'Sair')) : null].filter(Boolean));
    if (logado) Sinc.desenhar();
  }

  function iniciar() {
    // A faixa fixa da avaliação fica logo abaixo do topo, que muda de altura no celular.
    const topoEl = document.getElementById('topo');
    const medir = () => document.documentElement.style.setProperty('--altura-topo', topoEl.offsetHeight + 'px');
    if (window.ResizeObserver) new ResizeObserver(medir).observe(topoEl);
    medir();
    window.addEventListener('hashchange', mostrar);
    window.addEventListener('online', () => document.body.classList.remove('sem-rede'));
    window.addEventListener('offline', () => document.body.classList.add('sem-rede'));
    if (!navigator.onLine) document.body.classList.add('sem-rede');
    // No computador de desenvolvimento (localhost) o modo offline fica desligado,
    // para cada mudança no código aparecer na hora. No endereço publicado ele liga.
    const local = ['localhost', '127.0.0.1'].includes(location.hostname) && !/[?&]offline=1/.test(location.search);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      if (local) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
      else {
        // Versão nova publicada: o app troca sozinho e recarrega uma vez (menos no meio de uma digitação).
        const tinhaVersao = !!navigator.serviceWorker.controller;
        let recarregou = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!tinhaVersao || recarregou) return;
          recarregou = true;
          if (document.activeElement && document.activeElement.matches('textarea, input')) {
            U.aviso('Há uma versão nova do app. Ela entra na próxima vez que você abrir.');
          } else location.reload();
        });
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
          .then((r) => r.update())
          .catch((e) => console.warn('Sem modo offline:', e));
      }
    }
    (async () => {
      // Sessão de um usuário antigo (criado só no aparelho, antes do servidor): pede login de novo.
      const s = Dados.sessao();
      if (Servidor.ativo() && s && !s.token) {
        const u = await DB.obter('usuarios', s.id);
        if (!u || !u.servidor_em) Dados.sair();
      }
      mostrar();
      if (Servidor.ativo()) Sinc.iniciar();
    })();
  }

  raiz.App = { registrar, ir, mostrar, iniciar };
})(this);
