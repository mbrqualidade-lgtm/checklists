/* Gerador de QR code (pedido do Marcelo em 28/11/2026: QR da unidade que abre a avaliação já com a unidade).
 * Escrito aqui, sem biblioteca nem serviço externo. Segue a norma do QR code (ISO/IEC 18004):
 * modo byte (UTF-8), correção de erro nível M (aguenta ~15% do código sujo ou riscado), versões 1 a 10
 * (até 213 caracteres, sobra para o endereço do app + ID da unidade) e a melhor das 8 máscaras.
 * QR.matriz(texto) -> lista de linhas de true/false (true = quadradinho escuro).
 * QR.desenhar(texto, canvas, tamanhoModulo, margem) desenha no canvas. */
(function (raiz) {
  'use strict';

  // Nível M, versões 1 a 10: [total de bytes, bytes de correção por bloco, nº de blocos]
  const TABELA = [null, [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2],
    [172, 16, 4], [196, 18, 4], [242, 22, 4], [292, 22, 5], [346, 26, 5]];
  const ALINHAMENTO = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const NIVEL_M = 0; // bits do nível M no formato

  /* ----- aritmética do campo de Galois GF(256), usada pela correção de erros (Reed-Solomon) ----- */
  function mult(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function divisor(grau) {
    const r = new Array(grau).fill(0);
    r[grau - 1] = 1;
    let raizAtual = 1;
    for (let i = 0; i < grau; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = mult(r[j], raizAtual);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raizAtual = mult(raizAtual, 0x02);
    }
    return r;
  }
  function correcao(dados, div) {
    const r = new Array(div.length).fill(0);
    for (const b of dados) {
      const fator = b ^ r.shift();
      r.push(0);
      for (let i = 0; i < div.length; i++) r[i] ^= mult(div[i], fator);
    }
    return r;
  }

  /* ----- texto -> bytes de dados + correção, já intercalados ----- */
  function codificar(texto) {
    const bytes = Array.from(new TextEncoder().encode(texto));
    let versao = 0;
    for (let ver = 1; ver <= 10; ver++) {
      const [total, ec, blocos] = TABELA[ver];
      const capacidade = (total - ec * blocos) * 8;
      const usados = 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;
      if (usados <= capacidade) { versao = ver; break; }
    }
    if (!versao) throw new Error('Texto grande demais para o QR code.');
    const [total, ec, nBlocos] = TABELA[versao];
    const nDados = total - ec * nBlocos;

    const bits = [];
    const poe = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
    poe(0b0100, 4);                                  // modo byte
    poe(bytes.length, versao < 10 ? 8 : 16);         // quantidade de bytes
    bytes.forEach((b) => poe(b, 8));
    poe(0, Math.min(4, nDados * 8 - bits.length));   // terminador
    while (bits.length % 8) bits.push(0);
    const dados = [];
    for (let i = 0; i < bits.length; i += 8) dados.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    for (let pad = 0xEC; dados.length < nDados; pad ^= 0xEC ^ 0x11) dados.push(pad);

    // Divide em blocos (os curtos primeiro), calcula a correção de cada um e intercala.
    const curtos = nBlocos - (nDados % nBlocos);
    const tamCurto = Math.floor(nDados / nBlocos);
    const div = divisor(ec);
    const blocos = [];
    for (let i = 0, k = 0; i < nBlocos; i++) {
      const tam = tamCurto + (i < curtos ? 0 : 1);
      const d = dados.slice(k, k + tam);
      k += tam;
      blocos.push({ d, e: correcao(d, div) });
    }
    const saida = [];
    for (let i = 0; i <= tamCurto; i++) for (const b of blocos) if (i < b.d.length) saida.push(b.d[i]);
    for (let i = 0; i < ec; i++) for (const b of blocos) saida.push(b.e[i]);
    return { versao, palavras: saida };
  }

  /* ----- desenho da matriz ----- */
  function matriz(texto) {
    const { versao, palavras } = codificar(texto);
    const n = versao * 4 + 17;
    const mod = Array.from({ length: n }, () => new Array(n).fill(false));
    const fixo = Array.from({ length: n }, () => new Array(n).fill(false));
    const marca = (x, y, escuro) => { mod[y][x] = escuro; fixo[y][x] = true; };

    // Linhas de sincronismo
    for (let i = 0; i < n; i++) { marca(6, i, i % 2 === 0); marca(i, 6, i % 2 === 0); }
    // Três quadrados de posição (com a borda clara em volta)
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        marca(x, y, d !== 2 && d !== 4);
      }
    }
    // Quadradinhos de alinhamento
    const pos = ALINHAMENTO[versao], ult = pos.length - 1;
    for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === ult) || (i === ult && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        marca(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    // Reserva o lugar do formato (preenchido depois de escolher a máscara)
    desenharFormato(mod, fixo, n, 0, marca);
    // Informação de versão (só da 7 em diante)
    if (versao >= 7) {
      let r = versao;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      const v = (versao << 12) | r;
      for (let i = 0; i < 18; i++) {
        const b = ((v >>> i) & 1) === 1, a = n - 11 + (i % 3), c = Math.floor(i / 3);
        marca(a, c, b);
        marca(c, a, b);
      }
    }
    // Dados em zigue-zague, de baixo para cima, duas colunas por vez
    let i = 0;
    const totalBits = palavras.length * 8;
    for (let dir = n - 1; dir >= 1; dir -= 2) {
      if (dir === 6) dir = 5;
      for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
        const x = dir - j;
        const subindo = ((dir + 1) & 2) === 0;
        const y = subindo ? n - 1 - k : k;
        if (fixo[y][x]) continue;
        if (i < totalBits) { mod[y][x] = ((palavras[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
      }
    }
    // Escolhe a máscara com menos penalidade (o QR fica mais fácil de ler)
    let melhor = null, menor = Infinity;
    for (let m = 0; m < 8; m++) {
      const t = mod.map((l) => l.slice());
      aplicarMascara(t, fixo, n, m);
      desenharFormato(t, fixo, n, m, (x, y, e) => { t[y][x] = e; });
      const p = penalidade(t, n);
      if (p < menor) { menor = p; melhor = t; }
    }
    return melhor;
  }

  function desenharFormato(mod, fixo, n, mascara, marca) {
    const dados = (NIVEL_M << 3) | mascara;
    let r = dados;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((dados << 10) | r) ^ 0x5412;
    const b = (i) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) marca(8, i, b(i));
    marca(8, 7, b(6));
    marca(8, 8, b(7));
    marca(7, 8, b(8));
    for (let i = 9; i < 15; i++) marca(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) marca(n - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) marca(8, n - 15 + i, b(i));
    marca(8, n - 8, true); // módulo sempre escuro
  }

  function aplicarMascara(mod, fixo, n, m) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (fixo[y][x]) continue;
      let inv;
      switch (m) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      }
      if (inv) mod[y][x] = !mod[y][x];
    }
  }

  function penalidade(mod, n) {
    let p = 0, escuros = 0;
    const linha = (get) => {
      // sequências de 5+ iguais
      let run = 1;
      for (let i = 1; i < n; i++) {
        if (get(i) === get(i - 1)) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
      // padrão parecido com o quadrado de posição: 1011101 com 4 claros de um lado
      for (let i = 0; i + 6 < n; i++) {
        if (get(i) && !get(i + 1) && get(i + 2) && get(i + 3) && get(i + 4) && !get(i + 5) && get(i + 6)) {
          const claroAntes = [1, 2, 3, 4].every((k) => i - k < 0 || !get(i - k));
          const claroDepois = [7, 8, 9, 10].every((k) => i + k >= n || !get(i + k));
          if (claroAntes || claroDepois) p += 40;
        }
      }
    };
    for (let y = 0; y < n; y++) linha((x) => mod[y][x]);
    for (let x = 0; x < n; x++) linha((y) => mod[y][x]);
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
      const c = mod[y][x];
      if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
    }
    for (const l of mod) for (const c of l) if (c) escuros++;
    p += Math.floor(Math.abs(escuros * 100 / (n * n) - 50) / 5) * 10;
    return p;
  }

  /* Desenha num canvas: tamanhoModulo px por quadradinho, margem em quadradinhos (a norma pede 4). */
  function desenhar(texto, canvas, tamanhoModulo = 8, margem = 4) {
    const m = matriz(texto);
    const n = m.length, lado = (n + margem * 2) * tamanhoModulo;
    canvas.width = canvas.height = lado;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lado, lado);
    ctx.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
      if (m[y][x]) ctx.fillRect((x + margem) * tamanhoModulo, (y + margem) * tamanhoModulo, tamanhoModulo, tamanhoModulo);
    return canvas;
  }

  raiz.QR = { matriz, desenhar };
})(this);
