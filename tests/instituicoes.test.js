// Dados FALSOS. Cartões por instituição, comparação com o CDI e histórico dos extratos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carteira, contraCDI, serie, serieCDI, porInstituicao, brutoEm, resultado, evolucaoCDI, acimaDoCDI, parecer, equivalenteIsento, parcial, evolucaoPatrimonio } from '../calculos.js';
import { lerImportacao, mesclar, completarComGuardado } from '../importacao.js';
import { abrir, apagarIncompletos, CHAVES } from '../armazenamento.js';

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

const titulo = (extra) => ({ id: extra.nome, nome: 'A', tipo: 'CDB', instituicao: 'Banco Um', emissor: 'Banco Um', aplicado: 1000,
  inicio: '2026-08-03', vencimento: '2028-08-03', vence: 579, liquidez: true, bruto: 1050, liquido: 1038.75, imposto: 11.25, cdi: 90, acima: -4, ...extra });

test('parecer: a ação de cada título depende do rendimento, do resgate e do prazo', () => {
  const p = parecer([titulo({ nome: 'ruim' }), titulo({ nome: 'presa', liquidez: false }), titulo({ nome: 'curta', vencimento: '2027-02-10' }),
    titulo({ nome: 'tesouro', tipo: 'Tesouro Selic' }), titulo({ nome: 'boa', cdi: 103, acima: 2 }), titulo({ nome: 'boa curta', cdi: 103, acima: 2, vencimento: '2027-02-10' }),
    titulo({ nome: 'sem', cdi: null, acima: null })], hoje);
  assert.deepEqual(Object.fromEntries(p.titulos.map((t) => [t.item.nome, t.acao])),
    { ruim: 'substituir', presa: 'naoRenovar', curta: 'naoRenovar', tesouro: 'reserva', boa: 'manter', 'boa curta': 'reaplicar', sem: 'semDados' });
  assert.equal(p.titulos[0].item.nome, 'ruim'); // o que pede decisão vem primeiro
  assert.equal(p.titulos.at(-1).acao, 'semDados');
});

test('parecer: avisa quando o IR vai cair em até 60 dias e quanto isso vale', () => {
  const [t] = parecer([titulo({ inicio: '2026-07-10' })], hoje).titulos; // 174 dias; 181 em 7
  assert.deepEqual(t.ir, { dias: 7, aliquota: 0.2, economia: 1.25 });
  assert.equal(parecer([titulo({ inicio: '2026-10-01' })], hoje).titulos[0].ir, null);
  assert.equal(parecer([titulo({ inicio: '2026-07-10', tipo: 'LCA', imposto: 0 })], hoje).titulos[0].ir, null);
});

test('parecer: visão geral da carteira contra o CDI, liquidez, prazos e concentração', () => {
  const p = parecer([titulo({ nome: 'a', cdi: 90, acima: -4 }), titulo({ nome: 'b', emissor: 'Banco Dois', bruto: 3150, aplicado: 3000, liquido: 3120, acima: 10, cdi: 110, liquidez: false, vencimento: '2027-02-10' })], hoje);
  assert.equal(p.geral.aplicado, 4000);
  assert.equal(p.geral.liquido, 4158.75);
  assert.equal(p.geral.acima, 6);
  assert.ok(Math.abs(p.geral.cdi - (158.75 / 152.75) * 100) < 1e-9);
  assert.equal(p.geral.desde, '2026-08-03');
  assert.equal(p.geral.diario, 0.25);
  assert.deepEqual(p.geral.vencendo, { quantos: 1, fracao: 0.75 });
  assert.deepEqual(p.geral.maiorEmissor, { nome: 'Banco Dois', fracao: 0.75 });
});

test('o que uma aplicação nova precisa render para empatar com um CDB de 100% do CDI', () => {
  // De 361 a 720 dias: CDB paga 17,5%; LCI/LCA nova paga 5%.
  assert.ok(Math.abs(equivalenteIsento(1, 361) - 0.825 / 0.95) < 1e-9);
});

test('parecer: sem aviso de IR para quem não pode resgatar antes', () => {
  assert.equal(parecer([titulo({ inicio: '2026-07-10', liquidez: false })], hoje).titulos[0].ir, null);
});

test('dias depois do extrato, o percentual do CDI não cai sozinho: valor e CDI na mesma data', () => {
  const t = { id: 't1', ...base, inicio: '2026-07-10', valorExtrato: 1060, dataExtrato: '2026-12-30' };
  const ver = (dia) => porInstituicao(carteira([t], dia, indices), indices, dia)[0].itens[0];
  const antes = ver('2026-12-30');
  // Um mês depois o IR já mudou de faixa, mas o valor e o CDI continuam sendo os da data do extrato.
  const depois = ver('2027-02-01');
  assert.equal(depois.data, '2026-12-30');
  assert.ok(Math.abs(depois.cdi - antes.cdi) < 1e-9);
  assert.ok(Math.abs(depois.acima - antes.acima) < 1e-9);
  const linha = evolucaoCDI(serie(t, '2027-02-01', indices), t.aplicado, t.inicio, indices, depois.data);
  assert.equal(linha.at(-1)[0], '2026-12-30');
  assert.ok(Math.abs(linha.at(-1)[1] - depois.cdi) < 0.01);
});

test('valor de extrato sem data não é comparado com o CDI', () => {
  const p = parcial({ ...base, id: 't9', vencimento: undefined, valorExtrato: 1030 }, hoje, indices);
  const d = carteira([], hoje, indices, [p]);
  const [i] = porInstituicao(d, indices, hoje)[0].itens;
  assert.deepEqual([i.cdi, i.acima, i.semData], [null, null, true]);
});

test('apagar os incompletos não mexe nos títulos completos nem nos guardados com problema', () => {
  const itens = new Map();
  const loja = { getItem: (k) => itens.get(k) ?? null, setItem: (k, v) => itens.set(k, v), removeItem: (k) => itens.delete(k) };
  const bom = { id: 't1', ...base };
  itens.set(CHAVES.titulos, JSON.stringify([bom]));
  itens.set(CHAVES.separados, JSON.stringify([{ nome: 'velho', incompleto: true }, { nome: 'com problema' }, { nome: 'velho 2', incompleto: true }]));
  assert.equal(apagarIncompletos(loja, abrir(loja)), 2);
  assert.deepEqual(abrir(loja).titulos, [bom]);
  assert.deepEqual(abrir(loja).separados.map((s) => s.titulo.nome), ['com problema']);
});

test('patrimônio mês a mês: soma o que existia em cada fim de mês', () => {
  const dois = [{ id: 't1', ...base, inicio: '2026-10-10' }, { id: 't2', ...base, nome: 'B', aplicado: 2000, inicio: '2026-11-20' }];
  const meses = evolucaoPatrimonio(dois, hoje, indices);
  assert.deepEqual(meses.map((m) => [m.data, m.aplicado, m.titulos]), [['2026-10-31', 1000, 1], ['2026-11-30', 3000, 2], ['2026-12-31', 3000, 2]]);
  assert.ok(meses[1].bruto > 3000 && meses[1].ganho === Math.round((meses[1].bruto - 3000) * 100) / 100);
  assert.equal(meses[0].doExtrato, 0);
});

test('patrimônio mês a mês: usa o extrato do mês e termina igual ao total de hoje', () => {
  const t = { id: 't1', ...base, inicio: '2026-10-10', historico: [{ data: '2026-11-28', valor: 1500 }], valorExtrato: 1600, dataExtrato: '2026-12-30' };
  const meses = evolucaoPatrimonio([t], hoje, indices);
  assert.deepEqual(meses.map((m) => [m.data.slice(0, 7), m.doExtrato]), [['2026-10', 0], ['2026-11', 1], ['2026-12', 1]]);
  assert.equal(meses[1].bruto, 1500);
  assert.equal(meses.at(-1).bruto, carteira([t], hoje, indices).totais.bruto);
});

test('patrimônio mês a mês: título resgatado ou vencido sai da soma', () => {
  const t = [{ id: 't1', ...base, inicio: '2026-10-10', resgatado: '2026-12-05' }, { id: 't2', ...base, nome: 'B', inicio: '2026-10-10', vencimento: '2026-11-16' }];
  assert.deepEqual(evolucaoPatrimonio(t, hoje, indices).map((m) => m.titulos), [2, 1, 0]);
  assert.deepEqual(evolucaoPatrimonio([], hoje, indices), []);
});
