// Todos os valores aqui são FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calculos.js';
import { REGRAS } from '../regras.js';

const indices = { cdi: 0.10, selic: 0.10, ipca: 0.05 };
const titulo = (extra) => ({ id: 'x', nome: 'T', tipo: 'CDB', instituicao: 'Banco Alfa', aplicado: 1000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'pre', taxa: 0.10, liquidez: true, ...extra });
const c2 = (v) => Math.round(v * 100) / 100;
const media = (a, b) => (b - a) / Math.log(b / a);
const oferta = { tipo: 'CDB', instituicao: 'Banco Delta', indexador: 'cdi', taxa: 1.15, vencimento: '2028-01-03' };
const comparar = (t, o = oferta, hoje = '2026-12-31') => c.compararOferta(c.carteira([t], hoje, indices).linhas, o, hoje, indices);

test('1: vencido e resgatado saem dos totais, do FGC e da comparação', () => {
  const ativo = titulo({ id: 'a', aplicado: 200000 });
  const vencido = titulo({ id: 'v', aplicado: 200000, inicio: '2025-01-02', vencimento: '2026-01-05' });
  const resgatado = titulo({ id: 'r', aplicado: 200000, resgatado: '2026-06-01' });
  const r = c.carteira([ativo, vencido, resgatado], '2026-12-31', indices);
  assert.deepEqual(r.abertas.map((l) => l.id), ['a']);
  assert.deepEqual(r.encerradas.map((l) => l.id).sort(), ['r', 'v']);
  assert.equal(r.totais.aplicado, 200000);
  assert.equal(r.totais.liquido, r.abertas[0].hoje.liquido);
  assert.deepEqual(r.fgc.acimaDoLimite, []);
  assert.deepEqual(c.compararOferta(r.linhas, oferta, '2026-12-31', indices).map((l) => l.id), ['a']);
});

test('1: no dia do vencimento o título ainda está aberto; marca de resgate é validada', () => {
  assert.equal(c.carteira([titulo({ vencimento: '2026-12-31' })], '2026-12-31', indices).abertas.length, 1);
  assert.ok(c.validarTitulos([titulo({ resgatado: '2026-06-01' })]));
  assert.throws(() => c.validarTitulos([titulo({ resgatado: 'ontem' })]), /resgate/);
});

test('3: Tesouro com juros semestrais, Renda+ e Educa+ não recebem preço de outro título', () => {
  for (const nome of ['Tesouro IPCA+ com Juros Semestrais 2035', 'Tesouro Renda+ 2035', 'Tesouro RendA+ 2035', 'Tesouro Educa+ 2035', 'Tesouro Prefixado c/ juros semestrais']) {
    assert.match(c.naoSuportado({ tipo: 'Tesouro IPCA+', nome }), /não/, nome);
  }
  assert.equal(c.naoSuportado({ tipo: 'Tesouro IPCA+', nome: 'Tesouro IPCA+ 2035' }), null);
  assert.equal(c.naoSuportado({ tipo: 'CDB', nome: 'CDB com juros semestrais' }), null);
  const t = titulo({ tipo: 'Tesouro IPCA+', nome: 'Tesouro IPCA+ com Juros Semestrais', indexador: 'ipca', taxa: 0.07, quantidade: 1 });
  const precos = { data: '2026-12-30', titulos: { 'Tesouro IPCA+|2028-01-03': 2000 } };
  const [l] = c.carteira([t], '2026-12-31', { ...indices, precos }).abertas;
  assert.equal(l.hoje.fonte, null);
  assert.ok(l.problema);
});

test('4: oferta que acaba antes do título não é comparada direto', () => {
  const [r] = comparar(titulo({ vencimento: '2035-05-15' }), { ...oferta, vencimento: '2027-06-30' });
  assert.equal(r.comparavel, false);
  assert.equal(r.diferenca, null);
  assert.equal(r.trocar, null);
  assert.match(r.avisos.join(), /não dá para comparar/);
  assert.equal(comparar(titulo())[0].comparavel, true);
});

test('5: o mesmo banco escrito de formas diferentes soma no FGC', () => {
  const r = c.fgc(['Banco Beta', 'BANCO BETA', 'Banco Béta S.A.', 'banco beta s/a', 'Banco Beta SA']
    .map((instituicao) => ({ tipo: 'CDB', instituicao, valor: 60000 })));
  assert.deepEqual(r.porInstituicao, { 'Banco Beta': 300000 });
  assert.deepEqual(r.acimaDoLimite, ['Banco Beta']);
  assert.notEqual(c.chaveBanco('Banco Beta'), c.chaveBanco('Banco Beta Sul'));
  assert.notEqual(c.chaveBanco('Banco Sá'), c.chaveBanco('Banco'));
  const t = titulo({ id: 'a', instituicao: 'BANCO DELTA S.A.', aplicado: 200000 });
  const u = titulo({ id: 'b', aplicado: 100000, liquidez: true });
  const linhas = c.carteira([t, u], '2026-12-31', indices).linhas;
  assert.match(c.compararOferta(linhas, oferta, '2026-12-31', indices).find((l) => l.id === 'b').avisos.join(), /FGC/);
});

test('6: datas fora de uma faixa razoável são recusadas', () => {
  for (const extra of [{ inicio: '1026-01-02' }, { vencimento: '9999-01-01' }, { emissao: '0202-01-01' }, { valorExtrato: 1, dataExtrato: '1026-01-01' }]) {
    assert.throws(() => c.validarTitulos([titulo(extra)]), undefined, JSON.stringify(extra));
  }
});

test('10: oferta com taxa absurda ou dados inválidos é recusada', () => {
  assert.ok(c.validarOferta(oferta));
  assert.ok(c.validarOferta({ ...oferta, indexador: 'pre', taxa: 0.12 }));
  for (const extra of [{ indexador: 'pre', taxa: 1.10 }, { taxa: 110 }, { taxa: 0.01 }, { indexador: 'ipca', taxa: 0.5 }, { taxa: NaN },
    { taxa: '1' }, { indexador: 'x' }, { indexador: 'toString' }, { tipo: 'Ação' }, { instituicao: '' }, { vencimento: 'x' }, { digitadaEm: 'x' }]) {
    assert.throws(() => c.validarOferta({ ...oferta, ...extra }), undefined, JSON.stringify(extra));
  }
  assert.throws(() => c.validarOferta(null));
});

test('13: LCI/LCA comprada no dia útil depois de 31/12/2026 paga 5%', () => {
  assert.equal(c.proximoDiaUtil('2026-12-31'), '2027-01-04');
  const t = titulo({ vencimento: '2028-01-03' });
  const [r] = comparar(t, { ...oferta, tipo: 'LCI' });
  assert.equal(r.dataCompra, '2027-01-04');
  assert.equal(r.aliquota, 0.05);
  assert.match(r.avisos.join(), /5%/);
  const [antes] = comparar(t, { ...oferta, tipo: 'LCA' }, '2026-06-01');
  assert.equal(antes.aliquota, 0);
});

test('14: índice mais taxa extra ao ano', () => {
  const t = titulo({ indexador: 'selic', taxa: 1, adicional: 0.0005 });
  const du = c.diasUteis('2026-01-02', '2027-01-04');
  assert.equal(c2(c.brutoEm(t, '2027-01-04', indices)), c2(c.brutoPosFixado(1000, 0.10, 1, du) * 1.0005 ** (du / 252)));
  assert.ok(c.validarTitulos([t]));
  assert.throws(() => c.validarTitulos([titulo({ indexador: 'selic', taxa: 1, adicional: 3 })]), /extra/);
});

test('15: custódia acumulada ao longo do tempo, não sobre o valor final', () => {
  const t = titulo({ tipo: 'Tesouro IPCA+', indexador: 'ipca', taxa: 0.07, aplicado: 12000, inicio: '2025-08-20', vencimento: '2035-05-15' });
  const [l] = c.carteira([t], '2026-12-31', indices).abertas;
  const anos = c.diasCorridos(t.inicio, t.vencimento) / 365;
  assert.equal(l.fim.custodia, c2(media(12000, c.brutoEm(t, t.vencimento, indices)) * 0.002 * anos));
  assert.ok(l.fim.custodia < l.fim.bruto * 0.002 * anos * 0.8);
});

test('16: projeta o FGC no vencimento, sem somar título que já terá sido pago', () => {
  const t = titulo({ aplicado: 200000, vencimento: '2031-01-02' });
  const r = c.carteira([t], '2026-12-31', indices);
  assert.deepEqual(r.fgc.acimaDoLimite, []);
  assert.equal(r.fgcVencimento.length, 1);
  assert.equal(r.fgcVencimento[0].instituicao, 'Banco Alfa');
  assert.ok(r.fgcVencimento[0].valor > 250000);
  const curto = titulo({ id: 'c', aplicado: 120000, inicio: '2026-01-02', vencimento: '2027-02-01' });
  const longo = titulo({ id: 'l', aplicado: 120000, inicio: '2027-03-01', vencimento: '2028-03-01' });
  assert.deepEqual(c.carteira([curto, longo], '2026-12-31', indices).fgcVencimento, []);
});

test('29: 20 de novembro é feriado nacional só a partir de 2024', () => {
  assert.equal(c.diasUteis('2023-11-20', '2023-11-21'), 1);
  assert.equal(c.diasUteis('2024-11-20', '2024-11-21'), 0);
  assert.match(REGRAS.calendario.feriadosDesde.fonte, /14\.759/);
});

test('30: prazo mínimo de LCI/LCA contado em meses', () => {
  assert.equal(c.somarMeses('2027-01-04', 6), '2027-07-04');
  assert.equal(c.somarMeses('2026-08-31', 6), '2027-02-28');
  const t = titulo({ vencimento: '2027-09-01' });
  const com = (vencimento, hoje) => comparar(t, { ...oferta, tipo: 'LCI', vencimento }, hoje)[0].avisos.join();
  // 180 dias corridos depois da compra, mas antes de completar 6 meses.
  assert.match(com('2027-07-03', '2026-12-31'), /mínimo/);
  assert.doesNotMatch(com('2027-07-04', '2026-12-31'), /mínimo/);
});

test('31: 50 títulos longos são calculados rápido', () => {
  const muitos = Array.from({ length: 50 }, (_, k) => titulo({ id: `p${k}`, inicio: `20${17 + (k % 9)}-03-10`, vencimento: '2035-05-15',
    indexador: ['cdi', 'ipca', 'pre', 'selic'][k % 4], taxa: k % 4 === 1 || k % 4 === 2 ? 0.06 : 1, aplicado: 1000 + k }));
  const historico = { ...indices, ipcaMensal: {}, cdiDiario: {}, selicDiario: {} };
  const inicio = Date.now();
  c.carteira(muitos, '2026-12-31', historico);
  for (const t of muitos) c.serie(t, '2026-12-31', historico);
  assert.ok(Date.now() - inicio < 2000, `${Date.now() - inicio} ms`);
});
