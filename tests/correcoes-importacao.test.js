// Todos os valores aqui são FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lerImportacao, faltando, avisosImportacao, mesclar } from '../importacao.js';

const bruto = (extra = {}) => ({ codigo: 'F-1', nome: 'CDB', tipo: 'CDB', instituicao: 'Banco Beta', aplicado: 10000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, ...extra });
const arquivo = (titulos, extrato = { instituicao: 'Banco Beta', data: '2026-12-31' }) =>
  ({ formato: 'painel-importacao', versao: 1, extrato, titulos });
const ler = (titulos, extrato) => lerImportacao(arquivo(titulos, extrato));

test('2: nova compra com o mesmo código e outra data não apaga a antiga', () => {
  const um = mesclar([], ler([bruto()]).linhas);
  const dois = mesclar(um.titulos, ler([bruto({ aplicado: 5000, inicio: '2026-12-01' })]).linhas);
  assert.equal(dois.novos, 1);
  assert.deepEqual(dois.titulos.map((t) => t.aplicado), [10000, 5000]);
  assert.equal(dois.detalhes[0].acao, 'novo');
  assert.equal(dois.detalhes[0].codigoRepetido, true);
});

test('2: atualização mostra antes e depois; banco escrito diferente é o mesmo', () => {
  const um = mesclar([], ler([bruto()]).linhas);
  const dois = mesclar(um.titulos, ler([bruto({ aplicado: 8000, instituicao: 'BANCO BETA S.A.' })]).linhas);
  assert.equal(dois.atualizados, 1);
  assert.equal(dois.detalhes[0].antes.aplicado, 10000);
  assert.equal(dois.detalhes[0].depois.aplicado, 8000);
});

test('2: duas compras no mesmo dia com o mesmo código não trocam de lugar', () => {
  const um = mesclar([], ler([bruto(), bruto({ aplicado: 5000 })]).linhas);
  const dois = mesclar(um.titulos, ler([bruto({ aplicado: 5000 }), bruto()]).linhas);
  assert.deepEqual(dois.titulos.map((t) => t.aplicado), [10000, 5000]);
  assert.equal(dois.novos, 0);
});

test('1: importar de novo não desfaz a marca de resgate', () => {
  const um = mesclar([], ler([bruto()]).linhas);
  const dois = mesclar([{ ...um.titulos[0], resgatado: '2026-06-01' }], ler([bruto()]).linhas);
  assert.equal(dois.titulos[0].resgatado, '2026-06-01');
});

test('3: importação recusa Tesouro com juros semestrais, Renda+ e Educa+', () => {
  const nomes = ['Tesouro IPCA+ com Juros Semestrais 2035', 'Tesouro Renda+ Aposentadoria Extra 2040', 'Tesouro Educa+ 2030'];
  const r = ler([bruto(), ...nomes.map((nome) => bruto({ nome, tipo: 'Tesouro IPCA+' })),
    bruto({ nome: 'NTN-F', tipo: 'Tesouro Prefixado com Juros Semestrais' })]);
  assert.equal(r.linhas.length, 1);
  assert.equal(r.recusados.length, 4);
  assert.match(r.recusados[0].motivo, /não calcula/);
  assert.throws(() => mesclar([], [{ ...r.linhas[0], tipo: 'Tesouro IPCA+', nome: nomes[0] }]), /não calcula/);
});

test('3: o pedido manda não converter esses títulos', () => {
  const pedido = readFileSync(new URL('../PEDIDO-IMPORTACAO.md', import.meta.url), 'utf8');
  const texto = pedido.split('```text')[1].split('```')[0];
  assert.match(texto, /juros semestrais, Renda\+ e Educa\+/);
  assert.match(texto, /não (os )?converta/i);
});

test('14 e 18: taxa extra e data de emissão são lidas e guardadas', () => {
  const [l] = ler([bruto({ tipo: 'LCI', adicional: 0.0005, indexador: 'selic', emissao: '2025-12-01' })]).linhas;
  assert.equal(l.adicional, 0.0005);
  assert.equal(l.emissao, '2025-12-01');
  assert.equal(mesclar([], [l]).titulos[0].emissao, '2025-12-01');
  assert.equal(ler([bruto({ adicional: 0.01, indexador: 'pre', taxa: 0.1 })]).linhas[0].adicional, undefined);
});

test('18: avisa emissão depois da aplicação', () => {
  const r = ler([bruto({ tipo: 'LCI', emissao: '2026-02-01' })]);
  assert.match(avisosImportacao(r.extrato, r.linhas).join(), /emissão/);
});

test('19: extrato sem data pede a data do valor, sem travar', () => {
  const r = ler([bruto({ valorExtrato: 11000 })], { instituicao: 'Banco Beta' });
  assert.deepEqual(faltando(r.linhas[0]), ['dataExtrato']);
  r.linhas[0].dataExtrato = '2026-12-30';
  assert.deepEqual(faltando(r.linhas[0]), []);
  assert.equal(mesclar([], r.linhas).titulos[0].dataExtrato, '2026-12-30');
});

test('19: erro de gravação diz o campo com o nome da tela', () => {
  const [l] = ler([bruto({ vencimento: '2025-01-02' })]).linhas;
  assert.throws(() => mesclar([], [l]), /Título 1: confira o campo "vencimento"/);
});

test('6: data absurda conta como não lida', () => {
  assert.deepEqual(faltando(ler([bruto({ inicio: '1026-01-02' })]).linhas[0]), ['inicio']);
});
