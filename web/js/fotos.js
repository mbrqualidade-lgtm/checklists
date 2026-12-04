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

  /* Desenha a imagem (ou o quadro da câmera) já no tamanho final e devolve o JPEG. */
  function paraJpeg(origem, w, alt) {
    const f = Math.min(1, LADO_MAX / Math.max(w, alt));
    const c = document.createElement('canvas');
    c.width = Math.round(w * f);
    c.height = Math.round(alt * f);
    c.getContext('2d').drawImage(origem, 0, 0, c.width, c.height);
    return new Promise((ok, erro) => c.toBlob((b) => {
      c.width = c.height = 1; // libera memória no celular
      if (b) ok(b); else erro(new Error('Não foi possível reduzir a foto.'));
    }, 'image/jpeg', QUALIDADE));
  }

  async function reduzir(arquivo) {
    const img = await carregarImagem(arquivo);
    try { return await paraJpeg(img, img.width, img.height); }
    finally { if (img.close) img.close(); }
  }

  /* ---------- guardar ---------- */
  async function adicionar(visitaId, arquivo) {
    return guardar(visitaId, await reduzir(arquivo));
  }

  async function guardar(visitaId, blob) {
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

  /* ---------- marcação na foto (círculo, retângulo, seta) ----------
   * Mesmo jeito do editor do relatório de auditoria do Marcelo: traço vermelho com contorno branco.
   * Ao aplicar, nasce uma CÓPIA marcada (ID novo, enviada como foto nova); a original fica guardada
   * (também vai ao Drive) e as marcas ficam na avaliação (`marcas_fotos`), para poder corrigir depois. */
  function desenharMarcas(cx, img, marcas, W, H) {
    cx.drawImage(img, 0, 0, W, H);
    const lw = Math.max(4, W / 200);
    for (const m of marcas) {
      const x0 = m.x0 * W, y0 = m.y0 * H, x1 = m.x1 * W, y1 = m.y1 * H;
      for (const [cor, larg] of [['#fff', lw * 2.2], ['#e01e1e', lw]]) {
        cx.strokeStyle = cor; cx.fillStyle = cor; cx.lineWidth = larg; cx.lineJoin = 'round'; cx.lineCap = 'round';
        cx.beginPath();
        if (m.t === 'elipse') { cx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2 || 1, Math.abs(y1 - y0) / 2 || 1, 0, 0, Math.PI * 2); cx.stroke(); }
        else if (m.t === 'ret') cx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        else {
          const a = Math.atan2(y1 - y0, x1 - x0), pt = lw * 5;
          cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke();
          cx.beginPath(); cx.moveTo(x1, y1);
          cx.lineTo(x1 - pt * Math.cos(a - 0.45), y1 - pt * Math.sin(a - 0.45));
          cx.lineTo(x1 - pt * Math.cos(a + 0.45), y1 - pt * Math.sin(a + 0.45));
          cx.closePath(); cx.fill(); cx.stroke();
        }
      }
    }
  }

  /* Abre o editor. Devolve { marcas, blob } ao aplicar (blob null = sem marcas) ou null ao cancelar. */
  function editor(urlOriginal, marcasIniciais) {
    return new Promise((fim) => {
      const img = new Image();
      const tela = h('canvas', { class: 'marcar-tela', 'aria-label': 'Foto: arraste para marcar' });
      const cx = tela.getContext('2d');
      let marcas = JSON.parse(JSON.stringify(marcasIniciais || []));
      let atual = null, ferramenta = 'elipse';
      const redesenhar = () => desenharMarcas(cx, img, atual ? [...marcas, atual] : marcas, tela.width, tela.height);
      const pos = (e) => { const r = tela.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
      tela.addEventListener('pointerdown', (e) => { tela.setPointerCapture(e.pointerId); const [x, y] = pos(e); atual = { t: ferramenta, x0: x, y0: y, x1: x, y1: y }; e.preventDefault(); });
      tela.addEventListener('pointermove', (e) => { if (!atual) return; const [x, y] = pos(e); atual.x1 = x; atual.y1 = y; redesenhar(); });
      const soltar = () => { if (!atual) return; const m = atual; atual = null; if (Math.hypot(m.x1 - m.x0, m.y1 - m.y0) > 0.02) marcas.push(m); redesenhar(); };
      tela.addEventListener('pointerup', soltar);
      tela.addEventListener('pointercancel', soltar);
      const ferramentas = [['elipse', '\u25EF Círculo'], ['ret', '\u25AD Retângulo'], ['seta', '\u2192 Seta']].map(([t, rotulo]) =>
        h('button', { type: 'button', class: 'marcar-btn' + (t === ferramenta ? ' sel' : ''), onclick: (e) => {
          ferramenta = t; barra.querySelectorAll('.marcar-btn').forEach((b) => b.classList.toggle('sel', b === e.currentTarget));
        } }, rotulo));
      const fechar = (r) => { fundo.remove(); document.removeEventListener('keydown', tecla); fim(r); };
      const tecla = (e) => { if (e.key === 'Escape') fechar(null); };
      const barra = h('div', { class: 'marcar-barra' }, ...ferramentas,
        h('button', { type: 'button', class: 'marcar-acao', onclick: () => { marcas.pop(); redesenhar(); } }, 'Desfazer'),
        h('button', { type: 'button', class: 'marcar-acao', onclick: () => { marcas = []; redesenhar(); } }, 'Limpar'));
      const fundo = h('div', { class: 'marcar-fundo' }, barra, tela,
        h('div', { class: 'marcar-dica' }, 'Escolha a forma e arraste o dedo sobre a foto para destacar o problema.'),
        h('div', { class: 'marcar-rodape' },
          h('button', { type: 'button', class: 'btn secundario', onclick: () => fechar(null) }, 'Cancelar'),
          h('button', { type: 'button', class: 'btn ouro', onclick: () => {
            if (!marcas.length) { fechar({ marcas: [], blob: null }); return; }
            atual = null; redesenhar();
            tela.toBlob((b) => fechar({ marcas, blob: b || 'erro' }), 'image/jpeg', 0.8);
          } }, 'Aplicar')));
      document.addEventListener('keydown', tecla);
      img.onload = () => { tela.width = img.naturalWidth; tela.height = img.naturalHeight; document.body.appendChild(fundo); redesenhar(); };
      img.onerror = () => { U.aviso('Não foi possível abrir a foto para marcar.', 'erro'); fim(null); };
      img.src = urlOriginal;
    });
  }

  /* Marca a foto `id` da lista. mapa = avaliação.marcas_fotos (id da cópia -> { orig, marcas }). Devolve true se mudou. */
  async function marcar(visitaId, lista, id, mapa) {
    const info = mapa[id] || null;
    const orig = info ? info.orig : id;
    const u = await endereco(orig);
    if (!u) { U.aviso('A foto original ainda não está disponível neste aparelho.', 'erro'); return false; }
    const r = await editor(u, info ? info.marcas : []);
    if (!r) return false;
    if (r.blob === 'erro') throw new Error('Não foi possível salvar a foto marcada.');
    const k = lista.indexOf(id);
    if (k < 0) return false;
    if (!r.blob) { // sem marcas: volta a foto original
      if (!info) return false;
      lista[k] = orig;
    } else {
      const s = Dados.sessao();
      const nova = { id: U.uuid(), visita_id: visitaId, blob: r.blob, tipo: 'image/jpeg', enviada: false, erro: null,
        login: (s && s.login) || '', criada: new Date().toISOString(), marcada_de: orig };
      await DB.gravar('fotos', nova);
      lista[k] = nova.id;
      mapa[nova.id] = { orig, marcas: r.marcas };
      if (Servidor.ativo()) Sinc.agendar();
    }
    if (info) { delete mapa[id]; await remover(id); } // a cópia marcada anterior não serve mais
    return true;
  }

  /* ---------- câmera dentro do app ----------
   * Abrir o aplicativo de câmera do celular fazia o Android ficar sem memória e a foto se perdia
   * ("Devido à insuficiência de memória...", Galaxy M35, 04/12/2026). Aqui a imagem vem direto da
   * câmera para a página, sem sair do navegador. aoTirar(blob) guarda cada foto na hora.
   * peloCelular() é a saída de emergência: o aplicativo de câmera do aparelho. */
  const temCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  function camera(aoTirar, peloCelular) {
    let fluxo = null, fechada = false, tiradas = 0;
    const video = h('video', { class: 'camera-video' });
    video.muted = true;
    video.playsInline = true;
    const estado = h('div', { class: 'camera-estado', role: 'status' }, 'Abrindo a câmera…');
    const parar = () => { if (fluxo) fluxo.getTracks().forEach((t) => t.stop()); fluxo = null; video.srcObject = null; };
    const fechar = () => {
      fechada = true;
      parar();
      fundo.remove();
      window.removeEventListener('hashchange', fechar);
      document.removeEventListener('visibilitychange', aoEsconder);
      document.removeEventListener('keydown', tecla);
    };
    // Trocou de aplicativo ou bloqueou a tela: desliga a câmera.
    const aoEsconder = () => { if (document.hidden) fechar(); };
    const tecla = (e) => { if (e.key === 'Escape') fechar(); };
    const disparo = h('button', { class: 'btn ouro camera-disparo', type: 'button', disabled: true, onclick: async () => {
      disparo.disabled = true;
      try {
        await aoTirar(await paraJpeg(video, video.videoWidth, video.videoHeight));
        tiradas++;
        estado.textContent = `✓ ${tiradas} ${tiradas === 1 ? 'foto guardada' : 'fotos guardadas'}`;
        video.classList.add('piscar');
        setTimeout(() => video.classList.remove('piscar'), 200);
      } catch (e) { estado.textContent = 'Não foi possível guardar a foto: ' + e.message; }
      disparo.disabled = !fluxo;
    } }, '📷 Tirar foto');
    const outra = h('button', { class: 'camera-outra', type: 'button', onclick: () => { fechar(); peloCelular(); } }, 'Usar a câmera do celular');
    const fundo = h('div', { class: 'camera-fundo', role: 'dialog', 'aria-label': 'Câmera' }, video, estado,
      h('div', { class: 'camera-botoes' }, h('button', { class: 'btn secundario', type: 'button', onclick: fechar }, 'Concluir'), disparo),
      outra);
    document.body.appendChild(fundo);
    window.addEventListener('hashchange', fechar);
    document.addEventListener('visibilitychange', aoEsconder);
    document.addEventListener('keydown', tecla);

    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      .then(async (s) => {
        fluxo = s;
        if (fechada) { parar(); return; } // fechou antes de a câmera responder
        video.srcObject = s;
        await video.play();
        estado.textContent = '';
        disparo.disabled = false;
      })
      .catch((e) => {
        if (fechada) { parar(); return; }
        console.error(e);
        parar();
        estado.textContent = e && e.name === 'NotAllowedError'
          ? 'A câmera está bloqueada para este app. Libere em: cadeado ou ícone ao lado do endereço > Permissões > Câmera.'
          : 'Não foi possível abrir a câmera aqui. Toque em "Usar a câmera do celular".';
      });
  }

  /* ---------- tela ---------- */
  function ver(id, aoMarcar) {
    const img = h('img', { class: 'foto-grande', alt: 'Foto' });
    const fundo = h('div', { class: 'modal-fundo foto-fundo', onclick: () => fundo.remove() }, img,
      h('div', { class: 'botoes' },
        aoMarcar ? h('button', { class: 'btn ouro', onclick: (e) => { e.stopPropagation(); fundo.remove(); aoMarcar(id); } }, '\u270E Marcar na foto') : null,
        h('button', { class: 'btn secundario fechar-foto', onclick: () => fundo.remove() }, 'Fechar')));
    document.body.appendChild(fundo);
    endereco(id).then((u) => { if (u) img.src = u; else img.replaceWith(h('p', { class: 'foto-falta' }, 'Foto ainda não disponível neste aparelho.')); });
  }

  function miniatura(id, aoRemover, aoMarcar, marcada) {
    const img = h('img', { alt: 'Foto', loading: 'lazy' });
    const caixa = h('div', { class: 'foto-mini' },
      h('button', { class: 'foto-abrir', type: 'button', title: 'Ver foto', onclick: () => ver(id, aoMarcar) }, img),
      aoMarcar ? h('button', { class: 'foto-marcar' + (marcada ? ' marcada' : ''), type: 'button', title: 'Marcar na foto', 'aria-label': 'Marcar na foto', onclick: () => aoMarcar(id) }, '\u270E') : null,
      aoRemover ? h('button', { class: 'foto-remover', type: 'button', title: 'Remover foto', 'aria-label': 'Remover foto', onclick: async () => {
        if (!(await U.confirmar('Remover esta foto?', null, 'Remover', true))) return;
        await remover(id);
        aoRemover(id);
      } }, '×') : null);
    endereco(id).then((u) => { if (u) img.src = u; else caixa.classList.add('sem-foto'); });
    return caixa;
  }

  /* Galeria de um item. lista = array de IDs (alterado aqui); aoMudar() grava a avaliação. */
  function galeria(visitaId, lista, editavel, aoMudar, mapaMarcas) {
    const aoMarcar = editavel && mapaMarcas ? async (id) => {
      try { if (await marcar(visitaId, lista, id, mapaMarcas)) { await aoMudar(); desenhar(); } }
      catch (e) { U.aviso(e.message, 'erro'); }
    } : null;
    const caixa = h('div', { class: 'fotos' });
    // "Câmera" abre a câmera dentro do app; o campo com "capture" (câmera do celular) fica de reserva.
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
    const cameraArq = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: aoEscolher });
    const abrirCamera = () => {
      if (!temCamera()) { cameraArq.click(); return; }
      camera(async (blob) => {
        lista.push(await guardar(visitaId, blob));
        await aoMudar();
        desenhar();
      }, () => cameraArq.click());
    };
    const galeriaArq = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: aoEscolher });
    function desenhar() {
      caixa.replaceChildren(
        ...lista.map((id) => miniatura(id, editavel ? (x) => { lista.splice(lista.indexOf(x), 1); if (mapaMarcas) delete mapaMarcas[x]; aoMudar(); desenhar(); } : null,
          aoMarcar, !!(mapaMarcas && mapaMarcas[id]))),
        editavel ? h('button', { class: 'btn secundario pequeno foto-add', type: 'button', onclick: abrirCamera }, '📷 Câmera') : null,
        editavel ? h('button', { class: 'btn secundario pequeno foto-add', type: 'button', onclick: () => galeriaArq.click() }, '🖼 Galeria') : null,
        cameraArq, galeriaArq);
    }
    desenhar();
    return caixa;
  }

  raiz.Fotos = { adicionar, remover, endereco, enviarPendentes, pendentes, galeria, miniatura, reduzir, marcar };
})(this);
