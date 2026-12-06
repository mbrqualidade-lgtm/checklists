/* Guarda os arquivos do app no aparelho para ele abrir sem internet.
 * TROCAR a VERSAO sempre que publicar uma mudança, para os aparelhos pegarem a nova. */
const VERSAO = 'checklists-2026-12-05-3';
const ARQUIVOS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/relatorio.css',
  'js/config.js', 'js/util.js', 'js/nota.js', 'js/db.js', 'js/servidor.js', 'js/dados.js', 'js/sinc.js', 'js/fotos.js', 'js/historico.js', 'js/app.js',
  'js/telas.js', 'js/visita.js', 'js/qrcode.js', 'js/cadastros.js', 'js/editor-modelo.js', 'js/evolucao.js', 'js/copia.js', 'js/pdf.js', 'js/relatorio.js', 'js/ajuda.js', 'js/iniciar.js',
  'icones/icone-192.png', 'icones/icone-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = busca no site, nunca na cópia que o navegador guardou (senão a versão nova levava arquivos velhos).
  e.waitUntil(caches.open(VERSAO)
    .then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

/* Arquivos do app: primeiro o que está guardado (abre na hora, até sem rede).
 * Outros endereços (Google, modelos de exemplo): sempre pela rede. */
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const caminho = url.pathname.replace(new URL(self.registration.scope).pathname, '') || './';
  if (!ARQUIVOS.includes(caminho) && caminho !== '') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
