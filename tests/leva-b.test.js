// Todos os arquivos e valores aqui são FALSOS (menos os de dados/, que são índices e preços públicos).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import vm from 'node:vm';
import { motivo, comandoProibido, enviosProibidos } from '../scripts/bloqueio.mjs';
import { lerSerie, lerTesouro, montarIndices, conferirNovos } from '../scripts/atualizar-dados.mjs';

const raiz = new URL('..', import.meta.url).pathname;
const ler = (arquivo) => readFileSync(join(raiz, arquivo), 'utf8');
const b = (texto) => Buffer.from(texto);
const real = (arquivo) => JSON.parse(ler(arquivo));

test('52: a trava pega o git escondido em outro programa ou em apelido', () => {
  for (const comando of [
    'echo "git push --no-verify" | sudo bash', 'echo "git commit -n" | sudo -E sh', 'echo "git commit -n" | env A=1 bash',
    'echo "git commit -n" | nohup bash', 'echo "git commit -n" | sudo -s', 'cat <<EOF | sudo bash\ngit commit -n\nEOF',
    "git config alias.p 'push --no-verify'", 'git config --global alias.c "commit -n"', 'git -c alias.p="push --no-verify" p',
    "git config alias.x '!git add -f .'", 'git submodule foreach "git push --no-verify"', "git submodule foreach --recursive 'git commit -n'",
    'git submodule --quiet foreach "git add -f ."',
  ]) assert.ok(comandoProibido(comando), comando);
});

test('52: buscas e apelidos simples continuam liberados', () => {
  for (const comando of [
    'grep -rn "git push --no-verify" .', 'echo "git commit -n" | grep bash', 'echo "git commit -n" | sudo tee notas.txt',
    'git config --get alias.p', 'git config alias.st status', "git config alias.l 'log --oneline -n 3'", 'git submodule foreach "git status"',
    'git submodule foreach "grep -rn \'git commit -n\' ."', 'git log --grep=alias', 'ls | sudo wc -l',
  ]) assert.equal(comandoProibido(comando), null, comando);
});

test('85: os JSON de dados só aceitam o formato da tarefa', () => {
  for (const arquivo of ['dados/indices.json', 'dados/precos.json']) assert.equal(motivo(arquivo, readFileSync(join(raiz, arquivo))), null, arquivo);
  const precos = real('dados/precos.json');
  const ruins = [
    ['dados/precos.json', 'Extrato FICTICIO: CDB R$ 10.000,00'],
    ['dados/precos.json', JSON.stringify({ ...precos, titular: 'x' })],
    ['dados/precos.json', JSON.stringify({ ...precos, fonte: 'Banco X, conta 123' })],
    ['dados/precos.json', JSON.stringify({ ...precos, titulos: { 'CDB Banco X|2028-01-01': 1000 } })],
    ['dados/precos.json', JSON.stringify({ ...precos, titulos: { 'Tesouro Selic|2028-03-01': 'R$ 1.000' } })],
    ['dados/precos.json', '{"data":"saldo R$ 10.000","data":"2026-12-30"}'],
    ['dados/indices.json', JSON.stringify({ cdiDiario: { 'CDB Banco X': 1 } })],
    ['dados/indices.json', JSON.stringify([{ nome: 'CDB' }])],
  ];
  for (const [arquivo, conteudo] of ruins) assert.ok(motivo(arquivo, b(conteudo)), conteudo.slice(0, 60));
});

test('85: ícone tem de ser o PNG quadrado, do tamanho do nome, sem nada a mais', () => {
  const bom = readFileSync(join(raiz, 'icones/icone-180.png'));
  assert.equal(motivo('icones/icone-180.png', bom), null);
  assert.ok(motivo('icones/icone-192.png', bom), 'tamanho do outro ícone');
  assert.ok(motivo('icones/icone-180.png', b('CDB R$ 10.000')), 'texto no lugar');
  assert.ok(motivo('icones/icone-180.png', Buffer.concat([bom, b('extrato')])), 'sobra depois do fim');
  assert.ok(motivo('icones/icone-180.png', Buffer.concat([bom.subarray(0, -12), Buffer.alloc(70000), bom.subarray(-12)])), 'grande demais');
  const comTexto = Buffer.concat([bom.subarray(0, 33), Buffer.from([0, 0, 0, 1]), b('tEXtx'), Buffer.alloc(4), bom.subarray(33)]);
  assert.ok(motivo('icones/icone-180.png', comTexto), 'texto escondido no PNG');
});

test('85: o envio pelas ferramentas do GitHub também é conferido', () => {
  const push = { files: [{ path: 'README.md', content: '# ok' }, { path: 'extrato.txt', content: 'x' }] };
  assert.match(enviosProibidos(push)[0].join(' '), /extrato\.txt/);
  assert.match(enviosProibidos({ path: 'notas.md', content: 'x' })[0].join(' '), /lista/);
  assert.deepEqual(enviosProibidos({ path: 'README.md', content: '# ok' }), []);
  const rodar = (entrada) => spawnSync('node', ['scripts/bloqueio.mjs', 'claude'], { cwd: raiz, input: JSON.stringify(entrada) }).status;
  assert.equal(rodar({ tool_name: 'mcp__github__push_files', tool_input: push }), 2);
  assert.equal(rodar({ tool_name: 'mcp__github__create_or_update_file', tool_input: { path: 'README.md', content: '# ok' } }), 0);
  assert.equal(rodar({ tool_name: 'mcp__github__push_files', tool_input: {} }), 2, 'formato desconhecido é barrado');
  const [bash, github] = JSON.parse(ler('.claude/settings.json')).hooks.PreToolUse;
  assert.equal(bash.matcher, 'Bash');
  const vigia = new RegExp(`^(?:${github.matcher})$`);
  for (const nome of ['mcp__github__push_files', 'mcp__github__create_or_update_file', 'mcp__Github_MCP__push_files']) assert.match(nome, vigia);
  assert.match(github.hooks[0].command, /bloqueio\.mjs claude \|\| exit 2/);
});

// Séries falsas e válidas, para mexer em uma de cada vez.
const series = () => ({ cdiDiario: [['2026-12-29', 0.0005], ['2026-12-30', 0.0005]], selicDiario: [['2026-12-30', 0.0005]],
  cdi: [['2026-12-30', 0.12]], selic: [['2026-12-30', 0.121]], ipcaMensal: [['2026-10-01', -0.001], ['2026-11-01', 0]], ipca: [['2026-11-01', 0.05]] });
const AGORA = new Date('2026-12-31T12:00:00Z');

test('62: valores vazios ou absurdos são recusados; IPCA mensal negativo ou zero vale', () => {
  for (const valor of [null, '', ' ', undefined, 0]) assert.throws(() => lerSerie([{ data: '30/12/2026', valor }]), /dado inválido/, String(valor));
  assert.equal(montarIndices(series(), AGORA).ipcaMensal['2026-10'], -0.001);
  for (const [nome, valor] of [['cdi', 0], ['selic', 0], ['cdi', 12], ['cdiDiario', 0], ['selicDiario', 0.05], ['ipcaMensal', 50], ['ipcaMensal', -0.5], ['ipca', 3], ['ipca', -0.9]]) {
    const s = series();
    s[nome][0] = [s[nome][0][0], valor];
    assert.throws(() => montarIndices(s, AGORA), /fora do esperado/, `${nome} ${valor}`);
  }
});

const csv = (...linhas) => ['Tipo Titulo;Data Vencimento;Data Base;PU Venda Manha', ...linhas].join('\n');
const linha = (preco, base = '30/12/2026', venc = '01/03/2031') => `Tesouro Selic;${venc};${base};${preco}`;

test('62 e 83: preço absurdo ou ilegível do dia derruba a tarefa', () => {
  for (const preco of ['0,01', '999999999,00', '20.515,39', '', 'x']) assert.throws(() => lerTesouro(csv(linha('100,00', undefined, '01/03/2029'), linha(preco))), /preço/, preco);
  // Dia antigo com preço ruim não importa; zero continua sendo "sem preço".
  const r = lerTesouro(csv(linha('x', '29/12/2026'), linha('100,00'), linha('0,00', undefined, '01/03/2029')));
  assert.deepEqual(r.titulos, { 'Tesouro Selic|2031-03-01': 100 });
});

test('63: data futura em qualquer série é recusada', () => {
  for (const nome of ['cdiDiario', 'selic', 'ipcaMensal']) {
    const s = series();
    s[nome].push(['2999-12-31', s[nome][0][1]]);
    assert.throws(() => montarIndices(s, AGORA), /data do futuro/, nome);
  }
  const s = series();
  s.cdi = [['2020-01-02', 0.04]];
  assert.throws(() => montarIndices(s, AGORA), /atrasada/);
});

const novos = () => ({ indices: montarIndices(series(), AGORA), precos: { data: '2026-12-30', titulos: { 'Tesouro Selic|2031-03-01': 20000, 'Tesouro Prefixado|2029-01-01': 700 } } });
const conferir = (mudar, antes = novos()) => { const n = novos(); mudar(n); return conferirNovos(n, antes, '2017-01-01'); };

test('62 e 63: não grava por cima com dado mais antigo, histórico menor ou preço que muda demais', () => {
  assert.doesNotThrow(() => conferir(() => {}));
  assert.doesNotThrow(() => conferirNovos(novos(), {}, '2017-01-01'), 'primeira vez, sem arquivo anterior');
  for (const [mudar, erro] of [
    [(n) => { n.indices.data = '2026-12-29'; }, /mais antig/],
    [(n) => { n.indices.ipcaData = '2026-10-01'; }, /mais antig/],
    [(n) => { n.precos.data = '2026-12-29'; }, /mais antig/],
    [(n) => { delete n.indices.cdiDiario['2026-12-29']; }, /histórico/],
    [(n) => { delete n.indices.ipcaMensal['2026-10']; }, /histórico/],
    [(n) => { n.precos.titulos['Tesouro Selic|2031-03-01'] = 2000; }, /mudou demais/],
    [(n) => { n.precos.titulos['Tesouro Selic|2031-03-01'] = 99000; }, /mudou demais/],
  ]) assert.throws(() => conferir(mudar), erro, String(mudar));
});

test('63: o histórico mais velho que a janela de 10 anos é mantido', () => {
  const antes = novos();
  antes.indices.cdiDiario['2016-12-30'] = 0.0005;
  const r = conferir(() => {}, antes);
  assert.equal(r.indices.cdiDiario['2016-12-30'], 0.0005);
});

test('83: muitos títulos sumindo derruba a tarefa; os vencidos podem sair', () => {
  const muitos = (n, venc) => Object.fromEntries(Array.from({ length: n }, (_, k) => [`Tesouro IPCA+|${venc + k}-05-15`, 1000]));
  const antes = novos();
  Object.assign(antes.precos.titulos, muitos(30, 2030));
  assert.throws(() => conferir((n) => Object.assign(n.precos.titulos, muitos(20, 2030)), antes), /sumiram/);
  assert.doesNotThrow(() => conferir((n) => Object.assign(n.precos.titulos, muitos(29, 2030)), antes));
  Object.assign(antes.precos.titulos, muitos(10, 2000));
  assert.doesNotThrow(() => conferir((n) => Object.assign(n.precos.titulos, muitos(30, 2030)), antes));
});

test('62: os dados reais atuais passam em todas as conferências', () => {
  const indices = real('dados/indices.json'), precos = real('dados/precos.json');
  const br = (iso) => iso.split('-').reverse().join('/');
  // Refaz a resposta do Banco Central e o CSV do Tesouro a partir do que está guardado.
  const s = Object.fromEntries(['cdiDiario', 'selicDiario'].map((n) => [n, Object.entries(indices[n])]));
  s.ipcaMensal = Object.entries(indices.ipcaMensal).map(([m, v]) => [`${m}-01`, v]);
  s.cdi = [[indices.data, indices.cdi]];
  s.selic = [[indices.data, indices.selic]];
  s.ipca = [[indices.ipcaData, indices.ipca]];
  const p = lerTesouro(csv(...Object.entries(precos.titulos).map(([k, v]) => {
    const [tipo, venc] = k.split('|');
    return `${tipo};${br(venc)};${br(precos.data)};${v.toFixed(2).replace('.', ',')}`;
  })));
  assert.deepEqual(p.titulos, precos.titulos);
  assert.doesNotThrow(() => conferirNovos({ indices: montarIndices(s), precos: p }, { indices, precos }, `${new Date().getUTCFullYear() - 9}-01-01`));
});

// Simula o service worker com rede e cache falsos.
function trabalhador({ rede, guardado = {} }) {
  const ouvintes = {}, pedidos = [], cache = new Map(Object.entries(guardado));
  const loja = { match: async (r) => cache.get(r.url), put: async (r, v) => { cache.set(r.url, v); }, addAll: async (l) => { pedidos.push(...l); } };
  vm.runInNewContext(ler('sw.js'), {
    self: { addEventListener: (n, f) => { ouvintes[n] = f; }, location: { origin: 'https://x' }, skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => loja, keys: async () => [], delete: async () => {} },
    Request: class { constructor(url, opcoes) { Object.assign(this, { url }, opcoes); } },
    fetch: rede, setTimeout, clearTimeout,
  });
  const pedir = (url, mode = 'cors') => new Promise((ok, falhou) => ouvintes.fetch({
    request: { method: 'GET', url, mode }, respondWith: (p) => p.then(ok, falhou), waitUntil() {} }));
  const instalar = () => new Promise((ok) => ouvintes.install({ waitUntil: (p) => p.then(ok) }));
  return { pedir, instalar, pedidos, cache };
}
const resposta = (corpo) => ({ corpo, ok: true, headers: { get: () => 'application/javascript' }, clone() { return this; },
  json: async () => JSON.parse(corpo) });

test('67: arquivos do app vêm da cópia da mesma versão, mesmo com internet', async () => {
  const sw = trabalhador({ rede: async () => resposta('novo'), guardado: { 'https://x/app.js': resposta('guardado') } });
  assert.equal((await sw.pedir('https://x/app.js')).corpo, 'guardado');
  assert.equal(sw.cache.get('https://x/app.js').corpo, 'guardado');
});

test('67: a instalação busca tudo de novo, sem o cache do navegador', async () => {
  const sw = trabalhador({ rede: async () => resposta('x') });
  await sw.instalar();
  assert.ok(sw.pedidos.length >= 16 && sw.pedidos.every((p) => p.cache === 'reload'));
});

test('67: o index.html avisa para recarregar se o app não subir', () => {
  assert.match(ler('index.html'), /<main id="tela">Carregando…[\s\S]*Recarregue[\s\S]*<\/main>/);
});

test('70: dados cortados não substituem a cópia boa', async () => {
  const url = 'https://x/dados/precos.json', boa = '{"data":"2026-12-30","titulos":{}}';
  for (const ruim of ['{"data":"2026-12-3', '{}', 'null']) {
    const sw = trabalhador({ rede: async () => resposta(ruim), guardado: { [url]: resposta(boa) } });
    assert.equal((await sw.pedir(url)).corpo, boa, ruim);
    assert.equal(sw.cache.get(url).corpo, boa, ruim);
  }
});

const arquivosEm = (pasta) => readdirSync(pasta).flatMap((n) => (statSync(join(pasta, n)).isDirectory() ? arquivosEm(join(pasta, n)) : [join(pasta, n)]));
function publicado() {
  const destino = join(mkdtempSync(join(tmpdir(), 'site-')), 'site');
  const r = spawnSync('node', ['scripts/publicar.mjs', destino], { cwd: raiz, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { destino, lista: arquivosEm(destino).map((a) => relative(destino, a)).sort() };
}

test('84: o publicado tem tudo o que o painel referencia e nada do resto', () => {
  const { destino, lista } = publicado();
  const sw = ler('sw.js').match(/const ARQUIVOS = \[([\s\S]*?)\];/)[1].match(/'[^']+'/g).map((a) => a.slice(1, -1)).filter((a) => a !== './');
  const html = [...ler('index.html').matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]).filter((a) => a !== './');
  const manifesto = real('manifest.webmanifest').icons.map((i) => i.src);
  const imports = lista.filter((a) => a.endsWith('.js')).flatMap((a) => [...ler(a).matchAll(/from '\.\/([^']+)'/g)].map((m) => m[1]));
  for (const arquivo of [...sw, ...html, ...manifesto, ...imports, 'sw.js', 'PEDIDO-IMPORTACAO.md']) assert.ok(lista.includes(arquivo), arquivo);
  assert.deepEqual(lista, [...new Set([...sw, 'sw.js'])].sort(), 'nada além do que o painel usa');
  assert.ok(!lista.some((a) => /^(tests|scripts|\.claude|\.github|\.githooks)\/|CLAUDE\.md|README|package\.json/.test(a)));
  // Cada mudança no app muda a versão da cópia guardada; só os dados mudando, não.
  const versao = (texto) => texto.match(/const CACHE = `\$\{PREFIXO\}([^`]+)`/)[1];
  assert.match(versao(readFileSync(join(destino, 'sw.js'), 'utf8')), /^v\d+-[0-9a-f]{10}$/);
});

test('58: a publicação roda por workflow, na main e depois dos dados, só se as conferências passarem', () => {
  const y = ler('.github/workflows/publicar.yml');
  assert.match(y, /push:\n\s+branches: \[main\]/);
  assert.match(y, /workflow_run:\n\s+workflows: \['Atualizar índices e preços'\]\n\s+types: \[completed\]\n\s+branches: \[main\]/);
  assert.match(ler('.github/workflows/dados.yml'), /^name: Atualizar índices e preços$/m);
  for (const acao of ['configure-pages', 'upload-pages-artifact', 'deploy-pages']) assert.match(y, new RegExp(`actions/${acao}@v\\d`));
  const ordem = ['bloqueio.mjs ci', 'npm test', 'publicar.mjs', 'upload-pages-artifact', 'deploy-pages'].map((t) => y.indexOf(t));
  assert.deepEqual(ordem, [...ordem].sort((a, c) => a - c));
  assert.ok(ordem[0] > 0);
  assert.match(y, /^permissions:\n  contents: read\n/m);
  assert.equal(y.match(/pages: write/g).length, 1);
  assert.equal(y.match(/id-token: write/g).length, 1);
  assert.doesNotMatch(y, /contents: write|continue-on-error/);
});

test('botão de arquivo em português: o campo do aparelho ("Choose File") fica escondido', () => {
  const app = readFileSync(join(raiz, 'app.js'), 'utf8');
  const css = readFileSync(join(raiz, 'estilo.css'), 'utf8');
  assert.equal(app.match(/type="file"/g).length, 1); // um só molde para os dois campos
  assert.match(app, /Escolher arquivo/);
  assert.match(css, /\.arquivo input\{[^}]*opacity:0/);
});
