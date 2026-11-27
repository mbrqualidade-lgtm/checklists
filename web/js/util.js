/* Ajudantes gerais da tela. Todo texto entra por textContent (nunca innerHTML com dado do usuário). */
(function (raiz) {
  'use strict';

  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    adicionar(el, filhos);
    return el;
  }

  function adicionar(el, filhos) {
    for (const f of filhos) {
      if (f === null || f === undefined || f === false) continue;
      if (Array.isArray(f)) adicionar(el, f);
      else if (f instanceof Node) el.appendChild(f);
      else el.appendChild(document.createTextNode(String(f)));
    }
  }

  /* ID único gerado no aparelho (não usa crypto.randomUUID, que só existe em HTTPS/localhost). */
  function uuid() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const x = [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  }

  function hoje() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function data(iso) {
    if (!iso) return '';
    const [a, m, d] = String(iso).slice(0, 10).split('-');
    return d && m && a ? `${d}/${m}/${a}` : iso;
  }

  function pct(n, casas = 1) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return n.toFixed(casas).replace('.', ',') + '%';
  }

  function corClassificacao(nome) {
    return { 'Crítico': 'critico', 'Baixo': 'baixo', 'Médio': 'medio', 'Alto': 'alto' }[nome] || 'neutro';
  }

  let tempoAviso;
  function aviso(msg, tipo = 'ok') {
    let el = document.getElementById('aviso');
    if (!el) { el = h('div', { id: 'aviso', role: 'status' }); document.body.appendChild(el); }
    el.textContent = msg;
    el.className = 'aviso ' + tipo + ' visivel';
    clearTimeout(tempoAviso);
    tempoAviso = setTimeout(() => el.classList.remove('visivel'), 3500);
  }

  /* Janela de confirmação própria (sem confirm() do navegador). Devolve Promise<boolean>. */
  function confirmar(titulo, texto, botaoSim = 'Confirmar', perigo = false) {
    return new Promise((ok) => {
      const fechar = (v) => { fundo.remove(); ok(v); };
      const fundo = h('div', { class: 'modal-fundo', onclick: (e) => { if (e.target === fundo) fechar(false); } },
        h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
          h('h3', null, titulo),
          texto ? h('p', null, texto) : null,
          h('div', { class: 'modal-botoes' },
            h('button', { class: 'btn secundario', onclick: () => fechar(false) }, 'Cancelar'),
            h('button', { class: 'btn ' + (perigo ? 'perigo' : 'primario'), onclick: () => fechar(true) }, botaoSim))));
      document.body.appendChild(fundo);
    });
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  function ordenar(lista, campo) {
    return [...lista].sort((a, b) => String(a[campo] || '').localeCompare(String(b[campo] || ''), 'pt-BR', { numeric: true }));
  }

  raiz.U = { h, uuid, hoje, data, pct, corClassificacao, aviso, confirmar, debounce, ordenar };
})(this);
