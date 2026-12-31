// Todos os valores aqui são FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calculos.js';

const centavos = (v) => Math.round(v * 100) / 100;

test('gabarito: CDB prefixado, 504 dias úteis e 730 dias corridos', () => {
  const bruto = c.brutoPrefixado(10000, 0.12, 504);
  assert.equal(centavos(bruto), 12544.00);
  const r = c.resultado({ tipo: 'CDB', aplicado: 10000, bruto, inicio: '2025-01-02', data: '2027-01-02' });
  assert.equal(r.ir, 381.60);
  assert.equal(r.liquido, 12162.40);
});

test('gabarito: custódia do Tesouro Selic sobre o que passa de R$ 10 mil', () => {
  assert.equal(centavos(c.custodiaAnual({ tesouroSelic: 16000 })), 12.00);
  assert.equal(c.custodiaAnual({ tesouroSelic: 10000 }), 0);
});

test('custódia dos outros títulos do Tesouro não tem isenção', () => {
  assert.equal(centavos(c.custodiaAnual({ outros: 12000 })), 24.00);
});

test('gabarito: FGC avisa quando o mesmo banco passa de R$ 250 mil', () => {
  const r = c.fgc([
    { tipo: 'CDB', instituicao: 'Banco Beta', valor: 240000 },
    { tipo: 'LCI', instituicao: 'Banco Beta', valor: 30000 },
    { tipo: 'LCA', instituicao: 'Banco Gama', valor: 8000 },
    { tipo: 'Tesouro Selic', instituicao: 'Tesouro', valor: 900000 },
  ]);
  assert.deepEqual(r.porInstituicao, { 'Banco Beta': 270000, 'Banco Gama': 8000 });
  assert.deepEqual(r.acimaDoLimite, ['Banco Beta']);
  assert.equal(r.acimaDoTetoGlobal, false);
});

test('gabarito: LCA e LCI emitidas até 31/12/2026 não pagam IR', () => {
  for (const tipo of ['LCA', 'LCI']) {
    const r = c.resultado({ tipo, aplicado: 1000, bruto: 1100, inicio: '2026-12-31', data: '2027-03-01' });
    assert.equal(r.ir, 0);
  }
});

test('LCA e LCI emitidas a partir de 2027 pagam 5% sobre o ganho', () => {
  for (const tipo of ['LCA', 'LCI']) {
    const r = c.resultado({ tipo, aplicado: 1000, bruto: 1100, inicio: '2027-01-01', data: '2029-06-01' });
    assert.equal(r.ir, 5.00);
  }
});

test('vale a data de emissão, mesmo que a compra seja depois', () => {
  const r = c.resultado({ tipo: 'LCI', aplicado: 1000, bruto: 1100, emissao: '2026-10-01', inicio: '2027-02-01', data: '2027-09-01' });
  assert.equal(r.ir, 0);
});

test('faixas de IR nos limites de 180, 360 e 720 dias', () => {
  assert.deepEqual([180, 181, 360, 361, 720, 721].map(c.aliquotaIR), [0.225, 0.20, 0.20, 0.175, 0.175, 0.15]);
});

test('IOF diminui até zerar no 30º dia', () => {
  assert.deepEqual([1, 15, 29, 30, 400].map(c.aliquotaIOF), [0.96, 0.50, 0.03, 0, 0]);
});

test('IOF é cobrado antes e o IR incide sobre o que sobra', () => {
  const r = c.resultado({ tipo: 'CDB', aplicado: 1000, bruto: 1100, inicio: '2026-03-02', data: '2026-03-12' });
  assert.equal(r.iof, 66.00);
  assert.equal(r.ir, 7.65);
  assert.equal(r.liquido, 1026.35);
});

test('LCA não paga IOF', () => {
  const r = c.resultado({ tipo: 'LCA', aplicado: 1000, bruto: 1100, inicio: '2026-03-02', data: '2026-03-12' });
  assert.equal(r.iof, 0);
});

test('sem ganho não há imposto', () => {
  const r = c.resultado({ tipo: 'CDB', aplicado: 1000, bruto: 950, inicio: '2026-01-02', data: '2026-12-01' });
  assert.equal(r.ir, 0);
  assert.equal(r.liquido, 950);
});

test('dias corridos', () => {
  assert.equal(c.diasCorridos('2025-01-02', '2027-01-02'), 730);
});

test('dias úteis pulam fim de semana e feriados nacionais', () => {
  assert.equal(c.diasUteis('2026-11-16', '2026-11-23'), 4); // 20/11
  assert.equal(c.diasUteis('2026-02-16', '2026-02-23'), 3); // Carnaval
  assert.equal(c.diasUteis('2026-03-30', '2026-04-06'), 4); // Sexta-feira Santa
  assert.equal(c.diasUteis('2026-06-01', '2026-06-08'), 4); // Corpus Christi
});

test('100% e 92% do CDI em um ano de 252 dias úteis', () => {
  assert.equal(centavos(c.brutoPosFixado(10000, 0.10, 1.00, 252)), 11000.00);
  assert.equal(centavos(c.brutoPosFixado(10000, 0.10, 0.92, 252)), 10916.46);
});

test('IPCA mais taxa fixa', () => {
  assert.equal(centavos(c.brutoIPCA(1000, 0.05, 0.07, 252)), 1123.50);
});

test('vencimento: logo (até 30 dias), depois ou vencido', () => {
  assert.deepEqual(c.situacaoVencimento('2027-01-04', '2026-12-31'), { dias: 4, situacao: 'vence logo' });
  assert.equal(c.situacaoVencimento('2027-01-30', '2026-12-31').situacao, 'vence logo');
  assert.equal(c.situacaoVencimento('2027-01-31', '2026-12-31').situacao, 'em dia');
  assert.equal(c.situacaoVencimento('2026-12-30', '2026-12-31').situacao, 'vencido');
});

test('manter ou trocar, comparando na mesma data', () => {
  const r = c.manterOuTrocar({
    hoje: '2026-01-02',
    vencimento: '2028-01-03',
    liquidoNoVencimento: 12000,
    liquidoHoje: 10000,
    oferta: { tipo: 'CDB', brutoAte: (valor) => valor * 1.3 },
  });
  assert.equal(r.manter, 12000);
  assert.equal(r.trocar, 12550.00); // 13000 menos 15% de 3000
  assert.equal(r.diferenca, 550.00);
});
