// Todos os valores aqui são FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calculos.js';
import { CARTEIRA_FICTICIA } from '../carteira-ficticia.js';

const indices = { cdi: 0.10, selic: 0.10, ipca: 0.05 };
const titulo = (extra) => ({ id: 'x', nome: 'T', tipo: 'CDB', instituicao: 'Banco Alfa', aplicado: 1000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'pre', taxa: 0.10, liquidez: true, ...extra });
const c2 = (v) => Math.round(v * 100) / 100;
// Valor médio de um título que cresce em ritmo constante (a custódia é acumulada no tempo).
const media = (a, b) => (b - a) / Math.log(b / a);

test('bruto segue o indexador do título', () => {
  const du = c.diasUteis('2026-01-02', '2026-07-01');
  const casos = [
    ['pre', 0.10, c.brutoPrefixado(1000, 0.10, du)],
    ['cdi', 0.92, c.brutoPosFixado(1000, 0.10, 0.92, du)],
    ['selic', 1, c.brutoPosFixado(1000, 0.10, 1, du)],
    ['ipca', 0.07, c.brutoIPCA(1000, 0.05, 0.07, du)],
  ];
  for (const [indexador, taxa, esperado] of casos) {
    assert.equal(c.brutoEm(titulo({ indexador, taxa }), '2026-07-01', indices), esperado);
  }
});

test('rendimento ao ano', () => {
  assert.equal(c2(c.rendimentoAoAno(1000, 1210, 730) * 100), 10.00);
  assert.equal(c.rendimentoAoAno(1000, 1000, 0), 0);
});

test('depois do vencimento o valor para de crescer', () => {
  const t = titulo({ vencimento: '2026-07-01' });
  const [p] = c.carteira([t], '2026-12-01', indices).linhas;
  assert.equal(p.hoje.bruto, c2(c.brutoEm(t, '2026-07-01', indices)));
  assert.equal(p.venc.situacao, 'vencido');
});

test('custódia do Tesouro IPCA+ sai do líquido, proporcional aos dias', () => {
  const t = titulo({ tipo: 'Tesouro IPCA+', instituicao: 'Tesouro', indexador: 'ipca', taxa: 0.07, aplicado: 100000 });
  const [p] = c.carteira([t], '2027-01-02', indices).linhas;
  assert.equal(p.hoje.custodia, c2(media(100000, p.hoje.bruto) * 0.002));
  assert.equal(p.hoje.liquido, c2(p.hoje.bruto - p.hoje.iof - p.hoje.ir - p.hoje.custodia));
});

test('custódia do Selic só sobre o que passa de R$ 10 mil, somando os títulos Selic', () => {
  const selic = (id) => titulo({ id, tipo: 'Tesouro Selic', instituicao: 'Tesouro', indexador: 'selic', taxa: 1, aplicado: 8000, inicio: '2027-01-02', vencimento: '2031-01-02' });
  const linhas = c.carteira([selic('a'), selic('b')], '2028-01-02', indices).linhas;
  const soma = media(8000, linhas[0].hoje.bruto) + media(8000, linhas[1].hoje.bruto);
  const total = linhas[0].hoje.custodia + linhas[1].hoje.custodia;
  assert.ok(Math.abs(total - (soma - 10000) * 0.002) < 0.02);
});

test('CDB não paga custódia', () => {
  const [p] = c.carteira([titulo()], '2027-01-02', indices).linhas;
  assert.equal(p.hoje.custodia, 0);
});

test('totais somam as linhas e o FGC usa o valor bruto de hoje', () => {
  const r = c.carteira(CARTEIRA_FICTICIA, '2026-12-31', indices);
  assert.equal(r.totais.aplicado, 316000);
  assert.equal(c2(r.totais.liquido), c2(r.linhas.reduce((s, l) => s + l.hoje.liquido, 0)));
  assert.equal(r.linhas[0].id, 'f1'); // ordem de vencimento
  assert.deepEqual(r.fgc.acimaDoLimite, ['Banco Beta']);
});

test('série para o gráfico começa em zero e termina no líquido de hoje', () => {
  const t = titulo();
  const s = c.serie(t, '2026-04-15', indices);
  assert.deepEqual(s[0], ['2026-01-02', 0]);
  assert.deepEqual(s.map((p) => p[0]), ['2026-01-02', '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-15']);
  const [p] = c.carteira([t], '2026-04-15', indices).linhas;
  assert.equal(s.at(-1)[1], (p.hoje.liquido / 1000 - 1) * 100);
});

const oferta = { tipo: 'CDB', instituicao: 'Banco Delta', indexador: 'cdi', taxa: 1.15, vencimento: '2028-01-03' };
const comparar = (t, o = oferta, hoje = '2026-12-31') => c.compararOferta(c.carteira([t], hoje, indices).linhas, o, hoje, indices);

test('oferta melhor aparece com diferença positiva', () => {
  const [r] = comparar(titulo({ indexador: 'cdi', taxa: 1 }));
  assert.ok(r.diferenca > 0);
  assert.equal(r.diferenca, c2(r.trocar - r.manter));
  assert.deepEqual(r.avisos, []);
});

test('avisos: sem resgate antecipado, prazo diferente, FGC e prazo mínimo', () => {
  assert.match(comparar(titulo({ liquidez: false }))[0].avisos.join(), /resgate antecipado/);
  assert.match(comparar(titulo(), { ...oferta, vencimento: '2030-01-02' })[0].avisos.join(), /prazo/);
  assert.match(comparar(titulo({ aplicado: 260000 }))[0].avisos.join(), /FGC/);
  assert.match(comparar(titulo({ vencimento: '2027-03-01' }), { ...oferta, tipo: 'LCI', vencimento: '2027-03-01' })[0].avisos.join(), /mínimo/);
  assert.match(comparar(titulo({ tipo: 'Tesouro IPCA+', indexador: 'ipca', taxa: 0.07 }))[0].avisos.join(), /preço de venda/);
});

test('título vencido não entra na comparação', () => {
  assert.deepEqual(comparar(titulo({ vencimento: '2026-06-01' })), []);
});

test('cópia de segurança: aceita a carteira e recusa dados errados', () => {
  assert.deepEqual(c.validarTitulos(CARTEIRA_FICTICIA), CARTEIRA_FICTICIA);
  for (const ruim of [null, {}, [{}], [titulo({ aplicado: '10' })], [titulo({ aplicado: -1 })],
    [titulo({ inicio: '02/01/2026' })], [titulo({ tipo: 'Ação' })], [titulo({ vencimento: '2025-01-01' })],
    [titulo({ id: 'a' }), titulo({ id: 'a' })]]) {
    assert.throws(() => c.validarTitulos(ruim), undefined, JSON.stringify(ruim));
  }
});
