// Dados FALSOS. Cartões por instituição, comparação com o CDI e histórico dos extratos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carteira, contraCDI, serie, serieCDI, porInstituicao, brutoEm, resultado, evolucaoCDI, acimaDoCDI } from '../calculos.js';
import { lerImportacao, mesclar, completarComGuardado } from '../importacao.js';

const indices = { cdi: 0.1, selic: 0.1, ipca: 0.04, data: '2026-12-30', ipcaData: '2026-11-01' };
const hoje = '2026-12-31';
const base = { nome: 'A', tipo: 'CDB', instituicao: 'Corretora Um', aplicado: 1000, inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true };

test('CDB com valor do extrato: o painel usa o valor do banco, não a estimativa', () => {
  const [l] = carteira([{ id: 't1', ...base, valorExtrato: 1200, dataExtrato: '2026-12-30' }], hoje, indices).linhas;
  assert.equal(l.hoje.bruto, 1200);
  assert.equal(l.hoje.fonte.origem, 'extrato');
});

test('contra o CDI: um CDB de 100% do CDI marca 100; a LCA isenta marca acima', () => {
  const bruto = brutoEm(base, hoje, indices);
  const { liquido } = resultado({ tipo: 'CDB', aplicado: 1000, bruto, inicio: base.inicio, data: hoje });
  assert.ok(Math.abs(contraCDI(1000, liquido, base.inicio, hoje, indices) - 100) < 0.1);
  assert.ok(contraCDI(1000, bruto, base.inicio, hoje, indices) > 120);
  assert.equal(contraCDI(1000, 1001, '2026-12-20', hoje, indices), null); // cedo para comparar
  assert.equal(contraCDI(1000, 1100, undefined, hoje, indices), null);
});

test('linha do título passa pelos valores de cada extrato; a do CDI começa em zero', () => {
  const t = { id: 't1', ...base, historico: [{ data: '2026-06-15', valor: 1500 }], valorExtrato: 1600, dataExtrato: '2026-12-30' };
  const pontos = serie(t, hoje, indices);
  const em = pontos.find((p) => p[0] === '2026-06-15');
  assert.ok(Math.abs(em[1] - (500 * (1 - 0.225)) / 10) < 0.01); // 164 dias: IR de 22,5%
  const cdi = serieCDI(base.inicio, hoje, indices);
  assert.deepEqual(cdi[0], [base.inicio, 0]);
  assert.equal(cdi.at(-1)[0], hoje);
  assert.ok(cdi.at(-1)[1] > 7 && cdi.at(-1)[1] < 9);
});

test('agrupa por instituição, separa o emissor e soma aplicado, bruto e líquido', () => {
  const d = carteira([{ id: 't1', ...base, emissor: 'Banco X', valorExtrato: 1100, dataExtrato: '2026-12-30' },
    { id: 't2', ...base, nome: 'B', instituicao: 'Banco Dois', aplicado: 2000 }], hoje, indices,
  [{ nome: 'C', tipo: 'CDB', instituicao: 'corretora um', aplicado: 500, valorExtrato: 550, incompleto: true }]);
  const grupos = porInstituicao(d, indices, hoje);
  assert.deepEqual(grupos.map((g) => g.nome), ['Banco Dois', 'Corretora Um']);
  const um = grupos[1];
  assert.equal(um.aplicado, 1500);
  assert.equal(um.bruto, 1650);
  assert.equal(um.itens[0].emissor, 'Banco X');
  assert.equal(um.semLiquido, 1);
  assert.ok(um.itens[0].cdi > 0);
  assert.equal(um.itens[1].cdi, null);
});

test('FGC é por quem emitiu, não pela corretora', () => {
  const grande = { ...base, aplicado: 200000, emissor: 'Banco X' };
  const d = carteira([{ id: 't1', ...grande }, { id: 't2', ...grande, nome: 'B', instituicao: 'Banco X', emissor: undefined }], hoje, indices);
  assert.deepEqual(d.fgc.acimaDoLimite, ['Banco X']);
  const e = carteira([{ id: 't1', ...grande }, { id: 't2', ...grande, nome: 'B', emissor: 'Banco Y' }], hoje, indices);
  assert.deepEqual(e.fgc.acimaDoLimite, []);
});

test('importar o mês seguinte guarda o histórico, mesmo fora de ordem', () => {
  const arquivo = (data, valor) => lerImportacao({ formato: 'painel-importacao', versao: 1, extrato: { data },
    titulos: [{ ...base, emissor: 'Banco X', valorExtrato: valor }] }).linhas;
  let r = mesclar([], arquivo('2026-10-31', 1080));
  r = mesclar(r.titulos, arquivo('2026-11-30', 1090));
  r = mesclar(r.titulos, arquivo('2026-09-30', 1070));
  const [t] = r.titulos;
  assert.equal(t.emissor, 'Banco X');
  assert.equal(t.valorExtrato, 1090);
  assert.deepEqual(t.historico, [{ data: '2026-09-30', valor: 1070 }, { data: '2026-10-31', valor: 1080 }, { data: '2026-11-30', valor: 1090 }]);
});

test('mês seguinte sem a data: aproveita a que a pessoa já preencheu, sem duplicar', () => {
  const guardado = { id: 't1', ...base, emissor: 'Banco X', valorExtrato: 1080, dataExtrato: '2026-11-30' };
  const linha = { ...base, inicio: undefined, valorExtrato: 1090, dataExtrato: '2026-12-30' };
  const cheia = completarComGuardado(linha, [guardado]);
  assert.equal(cheia.inicio, base.inicio);
  assert.deepEqual(cheia.doGuardado, ['inicio']);
  const r = mesclar([guardado], [cheia]);
  assert.deepEqual([r.titulos.length, r.titulos[0].valorExtrato, r.titulos[0].doGuardado], [1, 1090, undefined]);
  // Dois parecidos, outro valor aplicado ou outro vencimento: não adivinha.
  for (const lista of [[guardado, { ...guardado, id: 't2' }], [{ ...guardado, aplicado: 999 }], [{ ...guardado, vencimento: '2029-01-02' }]]) {
    assert.equal(completarComGuardado(linha, lista).inicio, undefined);
  }
});

test('evolução contra o CDI: porcentagem em cada data, sem os primeiros dias', () => {
  const t = { id: 't1', ...base };
  const linha = evolucaoCDI(serie(t, hoje, indices), 1000, base.inicio, indices);
  assert.ok(linha.every(([data]) => data >= '2026-02-01'));
  assert.equal(linha.at(-1)[0], hoje);
  assert.ok(linha.every(([, v]) => Math.abs(v - 100) < 0.6), 'um CDB de 100% do CDI fica nos 100%');
});

test('em reais: quanto o título fez a mais ou a menos que o CDI', () => {
  const bruto = brutoEm(base, hoje, indices);
  const { liquido } = resultado({ tipo: 'CDB', aplicado: 1000, bruto, inicio: base.inicio, data: hoje });
  assert.ok(Math.abs(acimaDoCDI(1000, liquido, base.inicio, hoje, indices)) < 0.05);
  assert.equal(Math.round((acimaDoCDI(1000, liquido + 10, base.inicio, hoje, indices)) * 100), 1000);
  assert.equal(acimaDoCDI(1000, null, base.inicio, hoje, indices), null);
});

test('cada item leva o id do título, para dois lotes iguais não dividirem a mesma linha', () => {
  const d = carteira([{ id: 't1', ...base }, { id: 't2', ...base, taxa: 1.2 }], hoje, indices);
  assert.deepEqual(porInstituicao(d, indices, hoje)[0].itens.map((i) => i.id).sort(), ['t1', 't2']);
});
