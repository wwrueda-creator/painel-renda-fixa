// Todos os arquivos aqui são FALSOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { motivo } from '../scripts/bloqueio.mjs';

const b = (texto) => Buffer.from(texto);

test('bloqueia PDF, imagens, planilhas e extratos pelo nome', () => {
  for (const nome of ['extrato-FICTICIO.pdf', 'foto.PNG', 'tela.jpg', 'x.heic', 'carteira.csv', 'a/b.xlsx',
    'c.ofx', 'tudo.zip', 'copia.json', 'dados/minha-carteira.json', 'meu-extrato.txt', 'icones/extrato.png']) {
    assert.ok(motivo(nome, b('x')), nome);
  }
});

test('bloqueia PDF ou imagem disfarçados de outro arquivo', () => {
  assert.ok(motivo('nota.txt', b('%PDF-1.7 ...')));
  assert.ok(motivo('nota.md', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])));
  assert.ok(motivo('nota.js', Buffer.from([0xff, 0xd8, 0xff, 0xe0])));
});

test('bloqueia texto com CPF', () => {
  assert.match(motivo('nota.md', b('CPF 123.456.789-09')), /CPF/);
});

test('libera os arquivos do painel', () => {
  for (const nome of ['index.html', 'calculos.js', 'CLAUDE.md', 'package.json', 'dados/indices.json',
    '.claude/settings.json', 'manifest.webmanifest']) {
    assert.equal(motivo(nome, b('{}')), null, nome);
  }
  assert.equal(motivo('icones/icone-180.png', readFileSync(new URL('../icones/icone-180.png', import.meta.url))), null);
});
