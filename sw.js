// Funciona sem internet: tenta a rede primeiro e usa a cópia guardada se falhar.
// Só os caches com este prefixo são do painel: outras páginas do mesmo endereço não são tocadas.
const PREFIXO = 'painel-';
const CACHE = `${PREFIXO}v7`;
const ESPERA = 4000; // depois disso, com internet fraca, usa a cópia guardada
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'app.js', 'calculos.js', 'regras.js', 'carteira-ficticia.js', 'importacao.js', 'textos.js', 'armazenamento.js', 'PEDIDO-IMPORTACAO.md',
  'dados/indices.json', 'dados/precos.json', 'manifest.webmanifest', 'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith(PREFIXO) && n !== CACHE).map((n) => caches.delete(n))))
  .then(() => self.clients.claim())));

// Página de erro, ou a tela de entrada de um Wi-Fi no lugar de um arquivo, não vale.
const boa = (pedido, resposta) => resposta.ok && (pedido.mode === 'navigate' || /(\/|\.html)$/.test(pedido.url.split(/[?#]/)[0])
  || !String(resposta.headers.get('content-type')).includes('text/html'));

// Depois que um pedido estoura o tempo, os seguintes usam a cópia direto por um tempo.
const LENTA_POR = 30000;
let lentaAte = 0;

self.addEventListener('fetch', (e) => {
  const pedido = e.request;
  if (pedido.method !== 'GET' || !pedido.url.startsWith(self.location.origin)) return;
  const guardada = () => caches.open(CACHE).then((c) => c.match(pedido, { ignoreSearch: true }));
  const rede = fetch(pedido).then(async (resposta) => {
    if (boa(pedido, resposta)) {
      const copia = resposta.clone();
      await (await caches.open(CACHE)).put(pedido, copia);
    }
    return resposta;
  });
  e.waitUntil(rede.catch(() => {})); // mesmo atrasada, a resposta atualiza a cópia
  const conferida = rede.then(async (r) => (boa(pedido, r) ? r : (await guardada()) ?? r), guardada);
  let relogio;
  const esperar = () => new Promise((ok) => { relogio = setTimeout(ok, ESPERA); })
    .then(async () => { lentaAte = Date.now() + LENTA_POR; return (await guardada()) ?? conferida; });
  const responder = async () => (Date.now() < lentaAte && await guardada()) || Promise.race([conferida, esperar()]);
  e.respondWith(responder().finally(() => clearTimeout(relogio)));
});
