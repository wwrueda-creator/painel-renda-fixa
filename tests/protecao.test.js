// Todos os arquivos e valores aqui são FALSOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { motivo, comandoProibido } from '../scripts/bloqueio.mjs';
import { lerTesouro } from '../scripts/atualizar-dados.mjs';

const b = (texto) => Buffer.from(texto);
const raiz = new URL('..', import.meta.url).pathname;
const ler = (arquivo) => readFileSync(join(raiz, arquivo), 'utf8');
const git = (...args) => execFileSync('git', args, { cwd: raiz }).toString();

test('8: só entram os arquivos conhecidos do projeto', () => {
  for (const nome of ['carteira-real.txt', 'copia-painel.bak', 'notas.md', 'dados/outro.js', '.env', 'qualquer']) {
    assert.match(motivo(nome, b('x')), /lista/, nome);
  }
  for (const nome of git('ls-files').split('\n').filter(Boolean)) {
    assert.equal(motivo(nome, readFileSync(join(raiz, nome))), null, nome);
  }
});

test('8: carteira ou CPF dentro de arquivo conhecido também são barrados', () => {
  assert.match(motivo('README.md', b('{"titulos":[{"aplicado": 1000}]}')), /carteira/);
  assert.match(motivo('README.md', b('CPF 12345678909')), /CPF/);
  assert.match(motivo('app.js', b('// 123 456 789 09')), /CPF/);
  assert.equal(motivo('README.md', b('número 12345678900 e 0.12345678909')), null);
});

test('9: recusa pular o bloqueio, mesmo em comandos encadeados', () => {
  for (const comando of ['git add -f x.pdf && git commit --no-verify && git push --no-verify', 'git commit -n -m "a"', 'git commit -anm x',
    'git add --force .', 'git -C /x add -Af', 'ls; git push "--no-verify"', 'git -c core.hooksPath=/dev/null commit -m x', 'git config core.hooksPath /tmp',
    'git add \\\n -f x', 'bash -c "git commit --no-verify"']) {
    assert.ok(comandoProibido(comando), comando);
  }
  for (const comando of ['git add .', 'git commit -m "corrige -n no texto"', 'git push -u origin ramo', 'git config core.hooksPath .githooks',
    'git log -n 3', 'rm -f x', 'git add a && rm -f b', 'npm test']) {
    assert.equal(comandoProibido(comando), null, comando);
  }
});

const rodar = (entrada, pasta = raiz) => spawnSync('node', [join(pasta, 'scripts/bloqueio.mjs'), 'claude'], { cwd: pasta, input: entrada }).status;

test('9: a trava do Claude bloqueia quando falha', () => {
  assert.equal(rodar('isto não é json'), 2);
  const semGit = mkdtempSync(join(tmpdir(), 'trava-'));
  cpSync(join(raiz, 'scripts'), join(semGit, 'scripts'), { recursive: true });
  assert.equal(rodar(JSON.stringify({ tool_input: { command: 'git commit -m x' } }), semGit), 2);
  assert.equal(rodar(JSON.stringify({ tool_input: { command: 'git add -f x' } })), 2);
  assert.equal(rodar(JSON.stringify({ tool_input: { command: 'ls' } })), 0);
  assert.match(ler('.claude/settings.json'), /bloqueio\.mjs claude \|\| exit 2/);
});

test('27: o bloqueio roda no GitHub e o push só dispara os dados na main', () => {
  const trava = ler('.github/workflows/bloqueio.yml');
  assert.match(trava, /pull_request/);
  assert.match(trava, /contents: read/);
  assert.match(trava, /bloqueio\.mjs ci/);
  assert.match(ler('.github/workflows/dados.yml'), /push:\n\s+branches: \[main\]/);
  assert.equal(spawnSync('node', ['scripts/bloqueio.mjs', 'ci'], { cwd: raiz }).status, 0);
});

test('33: .gitignore, política da página e data do Tesouro', () => {
  const ignorados = ['x.txt', 'x.webp', 'x.docx', 'x.gif', 'x.7z', '.env', 'copia-painel-2026.bak'];
  assert.equal(git('check-ignore', '--no-index', ...ignorados).trim().split('\n').length, ignorados.length);
  assert.equal(spawnSync('git', ['check-ignore', '--no-index', 'carteira-ficticia.js', 'dados/precos.json', '.nojekyll'], { cwd: raiz }).status, 1);
  assert.match(ler('index.html'), /object-src 'none'; base-uri 'none'; form-action 'self'/);
  const csv = (base) => `Tipo Titulo;Data Vencimento;Data Base;PU Venda Manha\nTesouro Selic;01/03/2031;${base};100,00`;
  assert.throws(() => lerTesouro(csv('<img>')), /data/);
  assert.throws(() => lerTesouro(csv('01/01/2099')), /data/);
});

// Simula o service worker: rede e cache falsos.
function trabalhador({ rede, guardado = {}, nomes = [], esperas = [] }) {
  const ouvintes = {}, apagados = [], cache = new Map(Object.entries(guardado));
  const loja = { match: async (r) => cache.get(r.url), put: async (r, resposta) => { cache.set(r.url, resposta); }, addAll: async () => {} };
  const contexto = {
    self: { addEventListener: (n, f) => { ouvintes[n] = f; }, location: { origin: 'https://x' }, skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => loja, keys: async () => nomes, delete: async (n) => { apagados.push(n); } },
    fetch: rede, setTimeout: (f) => { esperas.push(1); return setTimeout(f, 20); }, clearTimeout,
  };
  vm.runInNewContext(ler('sw.js'), contexto);
  const pedir = (url = 'https://x/dados/precos.json') => new Promise((ok, falhou) => ouvintes.fetch({
    request: { method: 'GET', url, mode: 'cors' }, respondWith: (p) => p.then(ok, falhou), waitUntil() {},
  }));
  const ativar = () => new Promise((ok) => ouvintes.activate({ waitUntil: (p) => p.then(ok) }));
  return { pedir, ativar, apagados, cache };
}
const resposta = (corpo, ok = true, tipo = 'application/json') => ({ corpo, ok, headers: { get: () => tipo }, clone() { return this; }, json: async () => ({ data: '2026-12-30', cdi: 0.1 }) });
const url = 'https://x/dados/precos.json';

test('21: internet lenta usa a cópia guardada', async () => {
  const sw = trabalhador({ rede: () => new Promise(() => {}), guardado: { [url]: resposta('velha') } });
  assert.equal((await sw.pedir()).corpo, 'velha');
});

test('21: página de erro não substitui a cópia boa', async () => {
  for (const ruim of [resposta('erro', false), resposta('portal do wi-fi', true, 'text/html')]) {
    const sw = trabalhador({ rede: async () => ruim, guardado: { [url]: resposta('boa') } });
    assert.equal((await sw.pedir()).corpo, 'boa');
    assert.equal(sw.cache.get(url).corpo, 'boa');
  }
});

test('21: rede boa atualiza a cópia; sem cópia, espera a rede', async () => {
  const sw = trabalhador({ rede: () => new Promise((ok) => setTimeout(ok, 60, resposta('nova'))) });
  assert.equal((await sw.pedir()).corpo, 'nova');
  assert.equal(sw.cache.get(url).corpo, 'nova');
});

test('28: só apaga caches antigos do próprio painel', async () => {
  const sw = trabalhador({ nomes: ['painel-v8', 'painel-v9', 'outro-app-v1'] });
  await sw.ativar();
  assert.deepEqual(sw.apagados, ['painel-v8']);
});

test('sw.js guarda todos os arquivos que o painel usa sem internet', () => {
  for (const arquivo of ['app.js', 'calculos.js', 'regras.js', 'importacao.js', 'textos.js', 'armazenamento.js', 'PEDIDO-IMPORTACAO.md']) {
    assert.ok(ler('sw.js').includes(`'${arquivo}'`), arquivo);
  }
});

test('46: depois de estourar o tempo, os pedidos seguintes usam a cópia direto', async () => {
  const esperas = [], outro = 'https://x/dados/indices.json';
  const sw = trabalhador({ rede: () => new Promise(() => {}), guardado: { [url]: resposta('velha'), [outro]: resposta('velha 2') }, esperas });
  assert.equal((await sw.pedir()).corpo, 'velha');
  assert.equal((await sw.pedir(outro)).corpo, 'velha 2');
  assert.equal(esperas.length, 1);
});
