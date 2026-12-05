/* Monta o PDF no próprio aparelho, sem a janela de impressão do navegador
 * (no celular a impressão gerou arquivo vazio em 27/11/2026).
 * Cada página do relatório (HTML) vira uma imagem JPEG e entra numa página A4 do PDF.
 * Sem biblioteca externa: o PDF é escrito à mão (formato simples, uma imagem por página). */
(function (raiz) {
  'use strict';

  const LARG = 794, ALT = 1123;   // página na tela (px)
  const ESCALA = 2;               // nitidez: imagem com o dobro dos pixels
  const QUALIDADE = 0.85;

  const FOTO_NO_PDF = 1200; // lado maior da foto dentro do PDF (px): nítida na página e leve na memória

  /* Foto (endereço blob:) -> data:, já no tamanho do PDF. Desenha a imagem em vez de usar fetch():
   * a regra de segurança da página (connect-src) não deixa buscar blob: ("Failed to fetch", 04/12/2026). */
  async function paraDataUrl(src) {
    const img = await carregarImagem(src);
    const f = Math.min(1, FOTO_NO_PDF / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * f));
    c.height = Math.max(1, Math.round(img.naturalHeight * f));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const dados = c.toDataURL('image/jpeg', QUALIDADE);
    c.width = c.height = 1; // libera memória no celular
    return dados;
  }

  /* Todo o CSS da página (dos arquivos do próprio app), para ir junto dentro da imagem. */
  function cssDaPagina() {
    let css = '';
    for (const folha of document.styleSheets) {
      try { for (const regra of folha.cssRules) css += regra.cssText + '\n'; } catch (e) { /* folha de outro endereço: ignora */ }
    }
    return css;
  }

  /* Imagens blob: não carregam dentro da imagem SVG: troca por data:. */
  async function imagensEmbutidas(no, cache) {
    for (const img of no.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      if (!src.startsWith('blob:')) continue;
      if (!cache.has(src)) cache.set(src, await paraDataUrl(src));
      img.setAttribute('src', cache.get(src));
    }
  }

  function carregarImagem(src) {
    return new Promise((ok, erro) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => erro(new Error('Não foi possível desenhar uma imagem do relatório.'));
      i.src = src;
    });
  }

  /* Uma página (elemento .rel-pag) -> bytes JPEG. */
  async function paginaParaJpeg(pag, css, cache) {
    const copia = pag.cloneNode(true);
    await imagensEmbutidas(copia, cache);
    copia.style.boxShadow = 'none';
    copia.style.margin = '0';
    const xhtml = new XMLSerializer().serializeToString(copia);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LARG}" height="${ALT}">` +
      `<foreignObject x="0" y="0" width="100%" height="100%">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" class="pdf-raiz"><style>${css.replace(/<\/style/gi, '')}</style>${xhtml}</div>` +
      `</foreignObject></svg>`;
    const img = await carregarImagem('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    const c = document.createElement('canvas');
    c.width = LARG * ESCALA;
    c.height = ALT * ESCALA;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok, erro) => c.toBlob((b) => (b ? ok(b) : erro(new Error('Não foi possível gerar a imagem da página.'))), 'image/jpeg', QUALIDADE));
    c.width = c.height = 1; // libera memória no celular
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w: LARG * ESCALA, h: ALT * ESCALA };
  }

  /* PDF com uma imagem JPEG por página A4 (595,28 x 841,89 pontos). */
  function montarPdf(paginas, titulo) {
    const enc = new TextEncoder();
    const partes = [];
    let tam = 0;
    const offsets = [];
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); tam += b.length; };
    const obj = (n, corpo) => { offsets[n] = tam; put(`${n} 0 obj\n`); corpo(); put('\nendobj\n'); };

    const n = paginas.length;
    // 1 catálogo, 2 páginas, 3 informações; depois, por página: página, imagem, conteúdo.
    const idPag = (i) => 4 + i * 3;
    put('%PDF-1.4\n');
    put(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A])); // marca de arquivo binário
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Count ${n} /Kids [${paginas.map((_, i) => idPag(i) + ' 0 R').join(' ')}] >>`));
    const tituloPdf = Array.from(titulo).map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    obj(3, () => put(`<< /Title <FEFF${tituloPdf}> /Producer (Checklists) >>`));
    paginas.forEach((p, i) => {
      const pg = idPag(i), im = pg + 1, ct = pg + 2;
      obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
      obj(im, () => {
        put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
        put(p.bytes);
        put('\nendstream');
      });
      const conteudo = `q 595.28 0 0 841.89 0 0 cm /Im${i} Do Q`;
      obj(ct, () => put(`<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`));
    });
    const total = 4 + n * 3;
    const xref = tam;
    let tabela = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let k = 1; k < total; k++) tabela += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
    put(tabela);
    put(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(partes, { type: 'application/pdf' });
  }

  /* paginas: lista de elementos .rel-pag. aoAvancar(feitas, total) mostra o andamento. */
  async function gerar(paginas, titulo, aoAvancar) {
    const css = cssDaPagina();
    const cache = new Map();
    const jpgs = [];
    for (let i = 0; i < paginas.length; i++) {
      if (aoAvancar) aoAvancar(i, paginas.length);
      jpgs.push(await paginaParaJpeg(paginas[i], css, cache));
    }
    const pdf = montarPdf(jpgs, titulo);
    if (pdf.size < 1000) throw new Error('O PDF saiu vazio. Tente de novo.');
    return pdf;
  }

  function baixar(blob, nome) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  raiz.Pdf = { gerar, baixar };
})(this);
