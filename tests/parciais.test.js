// Dados FALSOS. Título com dados faltando: aparece com o que dá para saber; o resto fica vazio, com o motivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carteira, parcial, linhaParcial } from '../calculos.js';

const indices = { cdi: 0.1, selic: 0.1, ipca: 0.04, data: '2026-12-30', ipcaData: '2026-11-01', precos: { data: '2026-12-30', titulos: { 'Tesouro IPCA+|2035-05-15': 2000 } } };
const hoje = '2026-12-31';
const base = { nome: 'X', tipo: 'CDB', instituicao: 'Banco Exemplo', aplicado: 1000, inicio: '2025-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, incompleto: true };
const sem = (...campos) => Object.fromEntries(Object.entries(base).filter(([k]) => !campos.includes(k)));

test('só o valor do extrato: bruto aparece; imposto e líquido vazios, com o motivo', () => {
  const p = parcial({ ...sem('inicio', 'taxa'), valorExtrato: 1200, dataExtrato: '2026-11-30' }, hoje, indices);
  assert.equal(p.aplicado, 1000);
  assert.equal(p.bruto, 1200);
  assert.equal(p.fonte, 'extrato de 30/11/2026');
  assert.equal(p.liquido, null);
  assert.equal(p.noVencimento, null);
  assert.match(p.motivos.liquido, /data da aplicação/);
  assert.match(p.motivos.noVencimento, /data da aplicação.*taxa/);
});

test('com extrato e data da aplicação, mas sem taxa: calcula imposto e líquido', () => {
  const p = parcial({ ...sem('taxa'), valorExtrato: 1200, dataExtrato: '2026-11-30' }, hoje, indices);
  assert.equal(p.imposto, 30); // 15% sobre R$ 200 (728 dias)
  assert.equal(p.liquido, 1170);
  assert.equal(p.ganho, 170);
  assert.equal(p.noVencimento, null);
});

test('sem vencimento, mas com o resto: calcula hoje e não projeta', () => {
  const p = parcial(sem('vencimento'), hoje, indices);
  assert.ok(p.bruto > 1000 && p.liquido < p.bruto);
  assert.equal(p.fonte, 'estimativa');
  assert.equal(p.noVencimento, null);
  assert.match(p.motivos.noVencimento, /vencimento/);
});

test('sem nada além do aplicado: nenhum valor inventado', () => {
  const p = parcial({ nome: 'Y', instituicao: 'Não informada', aplicado: 500, incompleto: true }, hoje, indices);
  assert.equal(p.aplicado, 500);
  assert.deepEqual([p.bruto, p.imposto, p.liquido, p.ganho, p.noVencimento, p.venc], [null, null, null, null, null, null]);
  assert.match(p.motivos.bruto, /valor no extrato/);
});

test('juros semestrais sem resposta: não estima pela taxa nem usa o preço oficial', () => {
  const t = { ...base, tipo: 'Tesouro IPCA+', indexador: 'ipca', taxa: 0.07, vencimento: '2035-05-15', quantidade: 1 };
  assert.equal(parcial(t, hoje, indices).bruto, null);
  assert.equal(parcial({ ...t, juros: false, liquidez: undefined }, hoje, indices).bruto, 2000);
});

test('totais: entram os incompletos com líquido; os outros são contados à parte', () => {
  const completo = { id: 't1', ...sem('incompleto') };
  const so = carteira([completo], hoje, indices);
  const comLiquido = { ...sem('taxa'), valorExtrato: 1200, dataExtrato: '2026-11-30' };
  const semLiquido = { ...sem('inicio'), aplicado: 300, valorExtrato: 400, dataExtrato: '2026-11-30' };
  const d = carteira([completo], hoje, indices, [comLiquido, semLiquido]);
  assert.equal(d.parciais.length, 2);
  assert.equal(d.totais.liquido, Math.round((so.totais.liquido + 1170) * 100) / 100);
  assert.equal(d.totais.aplicado, 2000);
  assert.deepEqual(d.foraDoTotal, { quantos: 1, aplicado: 300, bruto: 400 });
});

test('FGC conta também o que está incompleto', () => {
  const d = carteira([], hoje, indices, [{ ...sem('inicio', 'aplicado'), valorExtrato: 260000, dataExtrato: '2026-11-30' }]);
  assert.deepEqual(d.fgc.acimaDoLimite, ['Banco Exemplo']);
});

test('total investido soma todos os importados, mesmo sem cálculo; vencido fica fora', () => {
  const d = carteira([{ id: 't1', ...sem('incompleto') }], hoje, indices, [
    { ...sem('inicio'), nome: 'VW', aplicado: 300 }, { ...sem('taxa', 'vencimento'), nome: 'C6', aplicado: 200 },
    { ...sem('aplicado', 'inicio'), valorExtrato: 900, dataExtrato: '2026-11-30' }, { ...sem('inicio'), aplicado: 5000, vencimento: '2026-01-05' }]);
  assert.deepEqual(d.investido, { total: 2400, titulos: 4, doExtrato: { quantos: 1, valor: 900 }, semValor: 0 });
});

test('linha do gráfico: com data da aplicação há linha; sem ela, nenhuma', () => {
  assert.equal(linhaParcial(parcial(sem('inicio'), hoje, indices), hoje, indices), null);
  const comExtrato = parcial({ ...sem('taxa'), valorExtrato: 1200, dataExtrato: '2026-11-30' }, hoje, indices);
  assert.deepEqual(linhaParcial(comExtrato, hoje, indices), [['2025-01-02', 0], [hoje, 17]]);
  const estimado = linhaParcial(parcial(sem('vencimento'), hoje, indices), hoje, indices);
  assert.ok(estimado.length > 12 && estimado.at(-1)[1] > 0);
});

test('sem aplicado nem valor no extrato: conta o título, mas não soma nada', () => {
  const d = carteira([], hoje, indices, [sem('aplicado', 'inicio')]);
  assert.deepEqual(d.investido, { total: 0, titulos: 1, doExtrato: { quantos: 0, valor: 0 }, semValor: 1 });
});
