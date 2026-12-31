// Monta a pasta que vai para o GitHub Pages: só os arquivos que o painel usa.
// Uso: node scripts/publicar.mjs <pasta-de-saída>
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const APP = ['index.html', 'estilo.css', 'app.js', 'calculos.js', 'regras.js', 'carteira-ficticia.js', 'importacao.js', 'textos.js', 'armazenamento.js',
  'PEDIDO-IMPORTACAO.md', 'manifest.webmanifest', 'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png'];
const DADOS = ['dados/indices.json', 'dados/precos.json'];

const destino = process.argv[2];
if (!destino) throw new Error('diga a pasta de saída');
const raiz = new URL('..', import.meta.url).pathname;
const marca = createHash('sha256');
for (const arquivo of [...APP, ...DADOS]) {
  mkdirSync(dirname(join(destino, arquivo)), { recursive: true });
  copyFileSync(join(raiz, arquivo), join(destino, arquivo));
  if (APP.includes(arquivo)) marca.update(arquivo).update(readFileSync(join(raiz, arquivo)));
}
// Qualquer mudança no app dá um nome novo à cópia guardada no aparelho; só os dados mudando, não.
const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
const marcado = sw.replace(/(const CACHE = `\$\{PREFIXO\}v\d+)`/, `$1-${marca.update(sw).digest('hex').slice(0, 10)}\``);
if (marcado === sw) throw new Error('não achei a versão no sw.js');
writeFileSync(join(destino, 'sw.js'), marcado);
