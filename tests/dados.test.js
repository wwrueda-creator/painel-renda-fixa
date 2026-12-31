import test from 'node:test';
import assert from 'node:assert/strict';
import { lerSerie, lerTesouro, montarIndices } from '../scripts/atualizar-dados.mjs';
import { brutoEm, carteira, dadoVelho, diasUteis, brutoPosFixado } from '../calculos.js';

const c2 = (v) => Math.round(v * 100) / 100;
const titulo = (extra) => ({ id: 'a', nome: 'T', tipo: 'CDB', instituicao: 'Banco Alfa', aplicado: 1000,
  inicio: '2026-01-05', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, ...extra });

test('lê a série do Banco Central, de porcentagem para decimal', () => {
  assert.deepEqual(lerSerie([{ data: '30/12/2026', valor: '0.05' }]), [['2026-12-30', 0.0005]]);
  assert.throws(() => lerSerie([]));
  assert.throws(() => lerSerie([{ data: '30/12/2026', valor: 'x' }]));
});

test('lê só os preços do dia mais recente do Tesouro', () => {
  const csv = ['Tipo Titulo;Data Vencimento;Data Base;Taxa Compra Manha;Taxa Venda Manha;PU Compra Manha;PU Venda Manha;PU Base Manha',
    'Tesouro Selic;01/03/2031;29/12/2026;0,1;0,1;20000,00;19999,00;19999,00',
    'Tesouro Selic;01/03/2031;30/12/2026;0,1;0,1;20520,00;20515,39;20515,39'].join('\r\n');
  assert.deepEqual(lerTesouro(csv), { data: '2026-12-30', titulos: { 'Tesouro Selic|2031-03-01': 20515.39 } });
});

test('monta o arquivo de índices e recusa números absurdos', () => {
  const series = { cdiDiario: [['2026-12-30', 0.0005]], selicDiario: [['2026-12-30', 0.0005]],
    cdi: [['2026-12-30', 0.12]], selic: [['2026-12-30', 0.121]], ipcaMensal: [['2026-11-01', 0.004]], ipca: [['2026-11-01', 0.05]] };
  const r = montarIndices(series);
  assert.equal(r.exemplo, false);
  assert.equal(r.data, '2026-12-30');
  assert.equal(r.ipcaData, '2026-11-01');
  assert.deepEqual(r.ipcaMensal, { '2026-11': 0.004 });
  assert.throws(() => montarIndices({ ...series, cdi: [['2026-12-30', 12]] }));
});

test('CDI usa a taxa de cada dia quando há histórico', () => {
  const indices = { cdi: 0.10, cdiDiario: { '2026-01-05': 0.001, '2026-01-06': 0.002 } };
  assert.equal(c2(brutoEm(titulo(), '2026-01-07', indices)), c2(1000 * 1.001 * 1.002));
  // Dia sem histórico usa a taxa atual.
  const diaria = 1.1 ** (1 / 252) - 1;
  assert.equal(brutoEm(titulo(), '2026-01-08', indices), 1000 * 1.001 * 1.002 * (1 + diaria));
  assert.equal(c2(brutoEm(titulo(), '2026-07-01', { cdi: 0.10 })),
    c2(brutoPosFixado(1000, 0.10, 1, diasUteis('2026-01-05', '2026-07-01'))));
});

test('IPCA usa a inflação de cada mês já publicado', () => {
  const t = titulo({ indexador: 'ipca', taxa: 0, inicio: '2026-03-01', vencimento: '2028-01-03' });
  assert.equal(c2(brutoEm(t, '2026-04-01', { ipca: 0.05, ipcaMensal: { '2026-03': 0.01 } })), 1010.00);
});

const tesouro = titulo({ tipo: 'Tesouro Selic', instituicao: 'Tesouro', indexador: 'selic', vencimento: '2031-03-01',
  quantidade: 0.5, valorExtrato: 1100, dataExtrato: '2026-12-01' });
const precos = { data: '2026-12-30', titulos: { 'Tesouro Selic|2031-03-01': 2400 } };
const hojeBruto = (t, p) => carteira([t], '2026-12-31', { selic: 0.1, cdi: 0.1, ipca: 0.05, precos: p }).linhas[0].hoje.bruto;

test('Tesouro: preço oficial primeiro, depois o extrato, depois a estimativa', () => {
  assert.equal(hojeBruto(tesouro, precos), 1200);
  assert.equal(hojeBruto({ ...tesouro, quantidade: undefined }, precos), 1100);
  assert.equal(hojeBruto(tesouro, undefined), 1100);
  assert.equal(hojeBruto({ ...tesouro, dataExtrato: '2026-12-31' }, precos), 1100);
  assert.notEqual(hojeBruto({ ...tesouro, quantidade: undefined, valorExtrato: undefined }, precos), 1100);
});

test('dado velho: mais de 3 dias úteis', () => {
  assert.equal(dadoVelho('2026-12-30', '2026-12-31'), false);
  assert.equal(dadoVelho('2026-12-30', '2027-01-05'), false);
  assert.equal(dadoVelho('2026-12-30', '2027-01-06'), true);
});
