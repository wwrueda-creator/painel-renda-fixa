// Todos os valores aqui são FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerImportacao, faltando, avisosImportacao, mesclar } from '../importacao.js';
import { carteira, serie } from '../calculos.js';

const bruto = (extra = {}) => ({ codigo: 'F-1', nome: 'CDB', tipo: 'CDB', instituicao: 'Banco Beta', aplicado: 1000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, ...extra });
const arquivo = (titulos, extrato = { instituicao: 'Banco Beta', data: '2026-12-31', totalAplicado: 1000 }) =>
  ({ formato: 'painel-importacao', versao: 1, extrato, titulos });

test('campo não lido fica vazio, nunca inventado', () => {
  const { linhas } = lerImportacao(arquivo([bruto({ taxa: null, liquidez: undefined, vencimento: '' })]));
  assert.equal(linhas[0].taxa, undefined);
  assert.equal(linhas[0].liquidez, undefined);
  assert.equal(linhas[0].vencimento, undefined);
  assert.deepEqual(faltando(linhas[0]), ['vencimento', 'taxa', 'liquidez']);
});

test('valor com tipo errado conta como não lido', () => {
  const { linhas } = lerImportacao(arquivo([bruto({ aplicado: '1.000,00', inicio: '02/01/2026', tipo: 'Ação' })]));
  assert.deepEqual(faltando(linhas[0]), ['tipo', 'aplicado', 'inicio']);
});

test('recusa arquivo que não é de importação', () => {
  for (const ruim of [null, {}, { titulos: [bruto()] }, arquivo([])]) assert.throws(() => lerImportacao(ruim));
});

test('avisa quando a soma não bate com o total do extrato', () => {
  const { extrato, linhas } = lerImportacao(arquivo([bruto({ aplicado: 100 })]));
  assert.match(avisosImportacao(extrato, linhas).join(), /não bate/);
  linhas[0].aplicado = 1000;
  assert.deepEqual(avisosImportacao(extrato, linhas), []);
});

test('avisa datas trocadas e taxa estranha', () => {
  const { extrato, linhas } = lerImportacao(arquivo([bruto({ vencimento: '2025-01-02', taxa: 10 })]));
  assert.match(avisosImportacao(extrato, linhas).join(), /vencimento.*antes/);
  assert.match(avisosImportacao(extrato, linhas).join(), /taxa/);
});

test('importar o mesmo extrato duas vezes não duplica', () => {
  const { linhas } = lerImportacao(arquivo([bruto(), bruto({ codigo: 'F-2', aplicado: 500 })]));
  const um = mesclar([], linhas);
  const dois = mesclar(um.titulos, linhas);
  assert.equal(um.novos, 2);
  assert.equal(dois.novos, 0);
  assert.equal(dois.atualizados, 2);
  assert.deepEqual(dois.titulos.map((t) => t.id), um.titulos.map((t) => t.id));
});

test('sem código, dois títulos iguais continuam sendo dois, sem duplicar na segunda vez', () => {
  const igual = bruto({ codigo: undefined });
  const { linhas } = lerImportacao(arquivo([igual, igual]));
  const um = mesclar([], linhas);
  assert.equal(um.titulos.length, 2);
  assert.notEqual(um.titulos[0].id, um.titulos[1].id);
  assert.equal(mesclar(um.titulos, linhas).titulos.length, 2);
});

test('o mesmo código atualiza o título em vez de criar outro', () => {
  const um = mesclar([], lerImportacao(arquivo([bruto()])).linhas);
  const dois = mesclar(um.titulos, lerImportacao(arquivo([bruto({ valorExtrato: 1100, dataExtrato: '2026-12-31' })])).linhas);
  assert.equal(dois.titulos.length, 1);
  assert.equal(dois.titulos[0].valorExtrato, 1100);
});

test('Tesouro usa o valor do extrato hoje, mas não na projeção', () => {
  const t = { ...bruto({ tipo: 'Tesouro IPCA+', instituicao: 'Tesouro', indexador: 'ipca', taxa: 0.07 }), id: 'a',
    valorExtrato: 1234.56, dataExtrato: '2026-12-31' };
  const indices = { cdi: 0.1, selic: 0.1, ipca: 0.05 };
  const [l] = carteira([t], '2027-01-10', indices).linhas;
  assert.equal(l.hoje.bruto, 1234.56);
  const [sem] = carteira([{ ...t, valorExtrato: undefined }], '2027-01-10', indices).linhas;
  assert.equal(l.fim.bruto, sem.fim.bruto);
  assert.ok(serie(t, '2027-01-10', indices).at(-1)[1] > 0);
});
