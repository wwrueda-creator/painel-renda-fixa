// Funciona sem internet: tenta a rede primeiro e usa a cópia guardada se falhar.
const CACHE = 'painel-v4';
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'app.js', 'calculos.js', 'regras.js', 'carteira-ficticia.js', 'importacao.js',
  'dados/indices.json', 'dados/precos.json', 'manifest.webmanifest', 'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(fetch(e.request).then((resposta) => {
    if (resposta.ok) { const copia = resposta.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
    return resposta;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
