/* Imitação do Google Apps Script no navegador, só para testes (testes/app-teste.html).
 * Roda o servidor/Codigo.gs de verdade com uma "planilha" guardada no localStorage. */
(function () {
  'use strict';
  const CHAVE = 'gas-falso.planilha';
  let est = carregar();
  function carregar() { try { return JSON.parse(localStorage.getItem(CHAVE)) || { abas: {}, props: {} }; } catch (e) { return { abas: {}, props: {} }; } }
  function gravar() { localStorage.setItem(CHAVE, JSON.stringify(est)); }

  /* ---------- SHA-256 e HMAC síncronos ---------- */
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256(bytes) {
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const l = bytes.length;
    const n = Math.ceil((l + 9) / 64) * 64;
    const m = new Uint8Array(n);
    m.set(bytes); m[l] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(n - 4, l * 8); dv.setUint32(n - 8, Math.floor(l / 0x20000000));
    const w = new Uint32Array(64);
    const r = (x, k) => (x >>> k) | (x << (32 - k));
    for (let i = 0; i < n; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
      for (let t = 16; t < 64; t++) {
        const s0 = r(w[t - 15], 7) ^ r(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = r(w[t - 2], 17) ^ r(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, hh] = H;
      for (let t = 0; t < 64; t++) {
        const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += hh;
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    H.forEach((x, i) => ov.setUint32(i * 4, x));
    return out;
  }
  const utf8 = (s) => new TextEncoder().encode(String(s));
  function hmac(msg, chave) {
    let k = utf8(chave);
    if (k.length > 64) k = sha256(k);
    const k0 = new Uint8Array(64); k0.set(k);
    const ip = k0.map((b) => b ^ 0x36), op = k0.map((b) => b ^ 0x5c);
    const m = utf8(msg);
    const a = new Uint8Array(64 + m.length); a.set(ip); a.set(m, 64);
    const ih = sha256(a);
    const b = new Uint8Array(96); b.set(op); b.set(ih, 64);
    return sha256(b);
  }
  const comSinal = (u8) => [...u8].map((b) => (b > 127 ? b - 256 : b)); // o Apps Script devolve bytes com sinal

  /* ---------- planilha ---------- */
  class Faixa {
    constructor(aba, r, c, nr, nc) { Object.assign(this, { aba, r, c, nr, nc }); }
    getValues() {
      const L = est.abas[this.aba].linhas;
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const l = L[this.r - 1 + i] || [];
        const x = [];
        for (let j = 0; j < this.nc; j++) { const v = l[this.c - 1 + j]; x.push(v === undefined || v === null ? '' : v); }
        out.push(x);
      }
      return out;
    }
    setValues(v) {
      const a = est.abas[this.aba];
      if (v.length !== this.nr || v.some((l) => l.length !== this.nc)) throw new Error('setValues: tamanho diferente da faixa');
      if (this.c + this.nc - 1 > a.maxCols) throw new Error('setValues: passou da última coluna da aba');
      for (let i = 0; i < this.nr; i++) {
        const L = a.linhas;
        while (L.length < this.r + i) L.push([]);
        const l = L[this.r - 1 + i];
        for (let j = 0; j < this.nc; j++) {
          const s = String(v[i][j]);
          if (s.length > 50000) throw new Error('Célula com mais de 50000 caracteres');
          l[this.c - 1 + j] = s;
        }
      }
      gravar();
      return this;
    }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
  }
  class Aba {
    constructor(nome) { this.nome = nome; }
    get d() { return est.abas[this.nome]; }
    getLastRow() { const L = this.d.linhas; let n = L.length; while (n > 0 && L[n - 1].every((v) => v === '' || v == null)) n--; return n; }
    getLastColumn() { let m = 0; for (const l of this.d.linhas) for (let i = l.length; i > 0; i--) if (l[i - 1] !== '' && l[i - 1] != null) { m = Math.max(m, i); break; } return m; }
    getMaxColumns() { return this.d.maxCols; }
    getMaxRows() { return Math.max(1000, this.d.linhas.length); }
    insertColumnsAfter(c, n) { this.d.maxCols += n; gravar(); }
    getRange(r, c, nr = 1, nc = 1) { return new Faixa(this.nome, r, c, nr, nc); }
    appendRow(v) { this.getRange(this.getLastRow() + 1, 1, 1, v.length).setValues([v]); }
    deleteRow(r) { this.d.linhas.splice(r - 1, 1); gravar(); }
    setFrozenRows() {}
  }
  const planilha = {
    getSheetByName: (n) => (est.abas[n] ? new Aba(n) : null),
    insertSheet: (n) => { est.abas[n] = { linhas: [], maxCols: 26 }; gravar(); return new Aba(n); },
  };

  const cache = new Map();
  window.SpreadsheetApp = { getActiveSpreadsheet: () => planilha, flush() {}, getUi() { throw new Error('sem interface'); } };
  window.PropertiesService = { getScriptProperties: () => ({
    getProperty: (k) => (k in est.props ? est.props[k] : null),
    setProperty: (k, v) => { est.props[k] = String(v); gravar(); },
    deleteProperty: (k) => { delete est.props[k]; gravar(); },
  }) };
  window.CacheService = { getScriptCache: () => ({
    get: (k) => { const x = cache.get(k); return x && x.ate > Date.now() ? x.v : null; },
    put: (k, v, s = 600) => cache.set(k, { v: String(v), ate: Date.now() + s * 1000 }),
    remove: (k) => cache.delete(k),
  }) };
  window.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  window.Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
    getUuid: () => U.uuid(),
    computeDigest: (alg, s) => comSinal(sha256(utf8(s))),
    computeHmacSha256Signature: (v, k) => comSinal(hmac(v, k)),
  };
  /* Drive: pastas e arquivos guardados no localStorage (só fotos pequenas de teste). */
  const drive = JSON.parse(localStorage.getItem('gas-falso.drive') || '{"pastas":{},"arquivos":{},"seq":0}');
  const gravarDrive = () => localStorage.setItem('gas-falso.drive', JSON.stringify(drive));
  let seq = drive.seq || 0;
  function pasta(id) {
    const p = drive.pastas[id];
    return {
      getId: () => id,
      getFoldersByName: (n) => { const l = Object.values(drive.pastas).filter((x) => x.pai === id && x.nome === n); let i = 0; return { hasNext: () => i < l.length, next: () => pasta(l[i++].id) }; },
      createFolder: (n) => { const nid = 'pasta' + (drive.seq = ++seq); drive.pastas[nid] = { id: nid, nome: n, pai: id }; gravarDrive(); return pasta(nid); },
      createFile: (blob) => { const nid = 'arq' + (drive.seq = ++seq); drive.arquivos[nid] = { id: nid, pai: id, nome: blob.nome, bytes: blob.bytes }; gravarDrive(); return { getId: () => nid }; },
      nome: p && p.nome,
    };
  }
  window.DriveApp = {
    createFolder: (n) => { const nid = 'pasta' + (drive.seq = ++seq); drive.pastas[nid] = { id: nid, nome: n, pai: 'raiz' }; gravarDrive(); return pasta(nid); },
    getFolderById: (id) => { if (!drive.pastas[id]) throw new Error('não existe'); return pasta(id); },
    getFileById: (id) => ({ getBlob: () => ({ getBytes: () => drive.arquivos[id].bytes }) }),
  };
  window.Utilities.newBlob = (bytes, tipo, nome) => ({ bytes, tipo, nome });
  window.Utilities.base64Decode = (b64) => { const bin = atob(b64); return [...bin].map((c) => { const x = c.charCodeAt(0); return x > 127 ? x - 256 : x; }); };
  window.Utilities.base64Encode = (bytes) => btoa(bytes.map((b) => String.fromCharCode(b & 255)).join(''));
  window.ServidorFalsoDrive = drive;

  window.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType() { return this; }, getContent: () => t }) };
  window.Logger = { log: console.log };

  window.ServidorFalso = {
    semRede: false,
    pedidos: [],
    async post(corpo) {
      await new Promise((ok) => setTimeout(ok, 150));
      if (this.semRede) throw new Error('sem rede');
      const p = JSON.parse(corpo);
      this.pedidos.push(p.acao);
      return window.doPost({ postData: { contents: corpo } }).getContent();
    },
    zerar() { est = { abas: {}, props: {} }; gravar(); cache.clear(); localStorage.removeItem('gas-falso.drive'); },
    estado: () => est,
    linhas: (aba) => (est.abas[aba] ? est.abas[aba].linhas : []),
  };
})();
