/* Fotos das não conformidades e observações.
 *
 * A foto é reduzida no aparelho (lado maior até 1600 px, JPEG) e guardada na tabela "fotos" do banco
 * do aparelho. A avaliação guarda só os IDs das fotos. Com servidor, as fotos não enviadas sobem uma a
 * uma para o Google Drive (pasta "Checklists - fotos"); em outro aparelho, são baixadas quando aparecem.
 */
(function (raiz) {
  'use strict';
  const { h } = U;

  const LADO_MAX = 1600;
  const QUALIDADE = 0.72;
  const urls = new Map(); // id -> endereço temporário da imagem (para não criar de novo a cada tela)

  /* ---------- reduzir ---------- */
  async function carregarImagem(arquivo) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(arquivo, { imageOrientation: 'from-image' }); } catch (e) { /* tenta do outro jeito */ }
    }
    return new Promise((ok, erro) => {
      const img = new Image();
      const url = URL.createObjectURL(arquivo);
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não foi possível abrir a imagem.')); };
      img.src = url;
    });
  }

  async function reduzir(arquivo) {
    const img = await carregarImagem(arquivo);
    const w = img.width, alt = img.height;
    const f = Math.min(1, LADO_MAX / Math.max(w, alt));
    const c = document.createElement('canvas');
    c.width = Math.round(w * f);
    c.height = Math.round(alt * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return new Promise((ok, erro) => c.toBlob((b) => (b ? ok(b) : erro(new Error('Não foi possível reduzir a foto.'))), 'image/jpeg', QUALIDADE));
  }

  /* ---------- guardar ---------- */
  async function adicionar(visitaId, arquivo) {
    const blob = await reduzir(arquivo);
    const s = Dados.sessao();
    const foto = { id: U.uuid(), visita_id: visitaId, blob, tipo: 'image/jpeg', enviada: false, erro: null, login: (s && s.login) || '', criada: new Date().toISOString() };
    await DB.gravar('fotos', foto);
    if (Servidor.ativo()) Sinc.agendar();
    return foto.id;
  }

  async function remover(id) {
    const f = await DB.obter('fotos', id);
    // Já enviada: fica guardada no Drive (só sai da avaliação). Não enviada: apaga do aparelho.
    if (f && !f.enviada) await DB.apagar('fotos', id);
    if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  }

  function deBase64(b64, tipo) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: tipo });
  }

  function paraBase64(blob) {
    return new Promise((ok, erro) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1]);
      r.onerror = () => erro(r.error);
      r.readAsDataURL(blob);
    });
  }

  /* Endereço para mostrar a foto. Se não está neste aparelho, tenta baixar do servidor. */
  async function endereco(id) {
    if (urls.has(id)) return urls.get(id);
    let f = await DB.obter('fotos', id);
    if (!f) {
      const s = Dados.sessao();
      if (!Servidor.ativo() || !s || !s.token || !navigator.onLine) return null;
      try {
        const r = await Servidor.chamar('baixarFoto', { token: s.token, id });
        f = { id, blob: deBase64(r.base64, r.tipo), tipo: r.tipo, enviada: true, baixada: true };
        await DB.gravar('fotos', f);
      } catch (e) { return null; }
    }
    const url = URL.createObjectURL(f.blob);
    urls.set(id, url);
    return url;
  }

  /* ---------- envio (chamado pela sincronização) ---------- */
  async function pendentes(s) {
    return (await DB.listar('fotos')).filter((f) => !f.enviada && (s.perfil === 'ADMIN' || f.login === s.login));
  }

  /* Envia as fotos que faltam, uma por vez. Devolve quantas ainda faltam. */
  async function enviarPendentes(s) {
    for (const f of await pendentes(s)) {
      if (f.erro) continue;
      try {
        await Servidor.chamar('foto', { token: s.token, id: f.id, visita_id: f.visita_id, tipo: f.tipo, base64: await paraBase64(f.blob) });
        f.enviada = true;
        await DB.gravar('fotos', f);
      } catch (e) {
        if (e.rede || e.codigo === 'sessao') throw e;
        // Recusa definitiva só por permissão; o resto (servidor ainda sem fotos, avaliação ainda não chegou) tenta depois.
        if (e.codigo === 'permissao') { f.erro = e.message; await DB.gravar('fotos', f); continue; }
        break;
      }
    }
    return (await pendentes(s)).length;
  }

  /* ---------- tela ---------- */
  function ver(id) {
    const img = h('img', { class: 'foto-grande', alt: 'Foto' });
    const fundo = h('div', { class: 'modal-fundo foto-fundo', onclick: () => fundo.remove() }, img,
      h('button', { class: 'btn secundario fechar-foto', onclick: () => fundo.remove() }, 'Fechar'));
    document.body.appendChild(fundo);
    endereco(id).then((u) => { if (u) img.src = u; else img.replaceWith(h('p', { class: 'foto-falta' }, 'Foto ainda não disponível neste aparelho.')); });
  }

  function miniatura(id, aoRemover) {
    const img = h('img', { alt: 'Foto', loading: 'lazy' });
    const caixa = h('div', { class: 'foto-mini' },
      h('button', { class: 'foto-abrir', type: 'button', title: 'Ver foto', onclick: () => ver(id) }, img),
      aoRemover ? h('button', { class: 'foto-remover', type: 'button', title: 'Remover foto', 'aria-label': 'Remover foto', onclick: async () => {
        if (!(await U.confirmar('Remover esta foto?', null, 'Remover', true))) return;
        await remover(id);
        aoRemover(id);
      } }, '×') : null);
    endereco(id).then((u) => { if (u) img.src = u; else caixa.classList.add('sem-foto'); });
    return caixa;
  }

  /* Galeria de um item. lista = array de IDs (alterado aqui); aoMudar() grava a avaliação. */
  function galeria(visitaId, lista, editavel, aoMudar) {
    const caixa = h('div', { class: 'fotos' });
    // Dois campos: com "capture" o celular abre a câmera direto; sem ele, abre a galeria.
    const aoEscolher = async (e) => {
      const arquivos = [...e.target.files];
      e.target.value = '';
      for (const a of arquivos) {
        try { lista.push(await adicionar(visitaId, a)); }
        catch (ex) { U.aviso(ex.message, 'erro'); }
      }
      await aoMudar();
      desenhar();
    };
    const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: aoEscolher });
    const galeriaArq = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: aoEscolher });
    function desenhar() {
      caixa.replaceChildren(
        ...lista.map((id) => miniatura(id, editavel ? (x) => { lista.splice(lista.indexOf(x), 1); aoMudar(); desenhar(); } : null)),
        editavel ? h('button', { class: 'btn secundario pequeno foto-add', type: 'button', onclick: () => camera.click() }, '📷 Câmera') : null,
        editavel ? h('button', { class: 'btn secundario pequeno foto-add', type: 'button', onclick: () => galeriaArq.click() }, '🖼 Galeria') : null,
        camera, galeriaArq);
    }
    desenhar();
    return caixa;
  }

  raiz.Fotos = { adicionar, remover, endereco, enviarPendentes, pendentes, galeria, miniatura, reduzir };
})(this);
