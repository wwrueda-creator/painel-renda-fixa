// Dados FALSOS. Correções do parecer, dos incompletos, do patrimônio e das telas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calculos.js';
import * as i from '../importacao.js';
import * as a from '../armazenamento.js';
import * as tx from '../textos.js';

const indices = { cdi: 0.1, selic: 0.1, ipca: 0.04, data: '2026-12-30', ipcaData: '2026-11-01' };
const hoje = '2026-12-31';
const base = { nome: 'A', tipo: 'CDB', instituicao: 'Banco Exemplo', aplicado: 1000, inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true };
const t = (x) => ({ id: 't1', ...base, ...x });
const loja = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const arquivo = (titulos, data) => ({ formato: 'painel-importacao', versao: 1, extrato: { instituicao: 'Banco Exemplo', data }, titulos });
const linhas = (titulos, data) => i.lerImportacao(arquivo(titulos, data)).linhas;

// Importa como a tela faz: completas nas contas, incompletas à parte.
function importar(estado, titulos, data) {
  const todas = linhas(titulos, data).map((l) => i.completarComGuardado(l, estado.titulos));
  const completas = todas.filter((l) => !i.faltando(l).length);
  const incompletos = todas.filter((l) => i.faltando(l).length).map(i.guardarIncompleto);
  const r = completas.length ? i.mesclar(estado.titulos, completas) : { titulos: estado.titulos, detalhes: [] };
  return i.juntarImportacao(estado.separados, r, incompletos);
}
const vazio = { titulos: [], separados: [] };
const semData = (x) => ({ ...base, inicio: undefined, ...x });

test('1: o parecer mostra o nome do banco que passa do FGC no vencimento', () => {
  assert.deepEqual(tx.nomesFGC({ acimaDoLimite: ['Banco Um'] }, [{ instituicao: 'Banco Dois', valor: 1, data: hoje }]), ['Banco Um', 'Banco Dois']);
});

test('2: o incompleto de um mês é atualizado no outro, sem repetir', () => {
  const jan = importar(vazio, [semData({ valorExtrato: 1010 })], '2026-10-30');
  const fev = importar(jan, [semData({ valorExtrato: 1020 })], '2026-11-30');
  assert.equal(fev.separados.length, 1);
  assert.equal(fev.separados[0].valorExtrato, 1020);
  assert.deepEqual(fev.separados[0].historico.map((p) => p.valor), [1010, 1020]);
  // Um extrato mais antigo não passa por cima.
  const velho = importar(fev, [semData({ valorExtrato: 1005 })], '2026-09-30');
  assert.equal(velho.separados.length, 1);
  assert.equal(velho.separados[0].valorExtrato, 1020);
});

test('2: quando o extrato traz a data, o incompleto vira o título completo', () => {
  const jan = importar(vazio, [semData({ valorExtrato: 1020 })], '2026-11-30');
  const completo = importar(jan, [{ ...base, valorExtrato: 1030 }], '2026-12-30');
  assert.equal(completo.titulos.length, 1);
  assert.equal(completo.separados.length, 0);
  assert.equal(completo.absorvidos.length, 1);
  assert.deepEqual(completo.titulos[0].historico.map((p) => p.valor), [1020, 1030]);
  // E um mês seguinte sem a data atualiza o mesmo título.
  const depois = importar(completo, [semData({ valorExtrato: 1040 })], '2026-12-31');
  assert.equal(depois.titulos.length, 1);
  assert.equal(depois.separados.length, 0);
});

test('2: duas compras iguais no mesmo extrato continuam duas; diferentes não se juntam', () => {
  const duas = importar(vazio, [semData(), semData()], '2026-11-30');
  assert.equal(duas.separados.length, 2);
  assert.equal(importar(duas, [semData(), semData()], '2026-12-30').separados.length, 2);
  for (const outro of [{ aplicado: 2000 }, { nome: 'B' }, { instituicao: 'Banco Dois' }, { vencimento: '2029-01-03' }, { taxa: 1.1 }]) {
    assert.equal(importar(importar(vazio, [semData()], '2026-11-30'), [semData(outro)], '2026-12-30').separados.length, 2, JSON.stringify(outro));
  }
});

test('2: com um título já nas contas, o incompleto parecido não some calado', () => {
  const um = { titulos: [t()], separados: importar(vazio, [semData()], '2026-11-30').separados };
  const r = importar(um, [base], '2026-12-30');
  assert.equal(r.separados.length, 1);
  assert.equal(r.absorvidos.length, 0);
  assert.equal(r.parecidos.length, 1);
});

const tesouro = t({ tipo: 'Tesouro Selic', instituicao: 'Tesouro', indexador: 'selic', quantidade: 0.1, inicio: '2026-06-01', valorExtrato: 1050, dataExtrato: '2026-09-30', vencimento: '2031-03-01' });

test('3: o ponto de hoje usa a mesma regra do Bruto do topo', () => {
  const com = { ...indices, precos: { data: '2026-12-30', titulos: { 'Tesouro Selic|2031-03-01': 10900 } } };
  const topo = c.carteira([tesouro], hoje, com).totais.bruto;
  assert.equal(topo, 1090);
  assert.equal(c.evolucaoPatrimonio([tesouro], hoje, com).at(-1).bruto, topo);
});

const semQueda = (meses) => meses.forEach((m, k) => k && assert.ok(m.bruto >= meses[k - 1].bruto, `${m.data}: ${m.bruto} < ${meses[k - 1].bruto}`));

test('4: mês sem extrato não cria queda que não existiu', () => {
  // O extrato mostra menos do que a taxa atual calcularia desde a aplicação.
  const meses = c.evolucaoPatrimonio([t({ valorExtrato: 1030, dataExtrato: '2026-07-31', historico: [{ data: '2026-04-30', valor: 1015 }] })], hoje, indices);
  semQueda(meses);
  assert.equal(meses.at(-1).bruto, 1030);
  assert.equal(meses.find((m) => m.data === '2026-11-30').bruto, 1030); // depois do último extrato, o valor fica como no topo
  assert.equal(meses.at(-1).antigo, '2026-07-31');
});

test('4: título já encerrado cresce a partir do último extrato', () => {
  const meses = c.evolucaoPatrimonio([t({ valorExtrato: 1200, dataExtrato: '2026-07-31', resgatado: '2026-12-15' })], hoje, indices);
  const nov = meses.find((m) => m.data === '2026-11-30');
  assert.ok(nov.bruto > 1200 && nov.bruto < 1250);
});

test('5 e 6: IPCA+ e Prefixado pedem avaliação; em carência não há resgate', () => {
  const item = (x) => ({ nome: 'x', tipo: 'CDB', aplicado: 1000, bruto: 1010, liquido: 1008, cdi: 80, acima: -5, liquidez: true, inicio: '2026-08-03', vencimento: '2028-08-03', ...x });
  const acao = (x) => c.parecer([item(x)], hoje).titulos[0].acao;
  assert.equal(acao({ tipo: 'Tesouro IPCA+' }), 'avaliar');
  assert.equal(acao({ tipo: 'Tesouro Prefixado' }), 'avaliar');
  assert.equal(acao({ carencia: '2027-06-01' }), 'naoRenovar');
  assert.equal(acao({ carencia: '2026-06-01' }), 'substituir');
  const p = c.parecer([item({ carencia: '2027-06-01' })], hoje);
  assert.equal(p.geral.diario, 0);
  assert.equal(p.titulos[0].item.liquidez, false);
});

test('7: corrigir um título completo é validado como os demais', () => {
  const antes = { titulos: [t({ valorExtrato: 1100, dataExtrato: '2026-12-30', historico: [{ data: '2026-11-30', valor: 1090 }, { data: '2026-12-30', valor: 1100 }] }), t({ id: 't2', nome: 'B' })], separados: [] };
  const certo = a.corrigirTitulo(antes, 't1', { aplicado: 900, valorExtrato: 1095 });
  assert.equal(certo.titulos[0].aplicado, 900);
  assert.deepEqual(certo.titulos[0].historico, [{ data: '2026-11-30', valor: 1090 }]);
  assert.deepEqual(certo.titulos[1], antes.titulos[1]);
  assert.throws(() => a.corrigirTitulo(antes, 't1', { vencimento: '2025-01-01' }), /vencimento/);
  assert.throws(() => a.corrigirTitulo(antes, 't1', { aplicado: undefined }), /aplicado/);
  assert.throws(() => a.corrigirTitulo(antes, 't1', { tipo: 'Tesouro IPCA+', indexador: 'ipca', taxa: 0.07 }), /juros semestrais/);
  assert.throws(() => a.corrigirTitulo(antes, 't1', { tipo: 'Tesouro IPCA+', indexador: 'ipca', taxa: 0.07, juros: true }), /juros semestrais/);
});

test('12: sem nenhum título com cálculo, o painel sabe que não há o que somar', () => {
  const p = i.guardarIncompleto(linhas([semData({ aplicado: undefined, taxa: undefined })], '2026-12-30')[0]);
  const d = c.carteira([], hoje, indices, [p]);
  assert.equal(d.calculados, 0);
  const [g] = c.porInstituicao(d, indices, hoje);
  assert.deepEqual([g.temAplicado, g.temBruto], [false, false]);
});

test('13: a confirmação lista o que será apagado', () => {
  const texto = tx.textoApagarIncompletos([{ nome: 'CDB A', instituicao: 'Banco Um', aplicado: 1000 }, { nome: 'LCI B', instituicao: 'Banco Dois' }]);
  assert.match(texto, /CDB A \(Banco Um, aplicado R\$\s1\.000,00\)/);
  assert.match(texto, /LCI B \(Banco Dois\)/);
  assert.match(texto, /não são só repetições/);
});

test('14: incompleto com campo estragado fica à parte como problema, sem travar', () => {
  const ruim = { nome: 'X', instituicao: 'B', tipo: 'CDB', vencimento: 20280101, incompleto: true };
  const bom = { nome: 'Y', instituicao: 'B', incompleto: true };
  const lida = a.lerCopia({ versao: 1, titulos: [], separados: [ruim, bom] });
  assert.deepEqual(lida.separados.map((s) => Boolean(s.incompleto)), [false, true]);
  const m = loja();
  m.setItem(a.CHAVES.separados, JSON.stringify([ruim, bom, { ...bom, historico: 'x' }, { ...bom, aplicado: 'mil' }]));
  const { separados } = a.abrir(m);
  assert.deepEqual(separados.map((s) => s.incompleto), [false, true, false, false]);
  assert.match(separados[0].erro, /vencimento/);
  assert.equal(a.apagarIncompletos(m, a.abrir(m)), 1);
});

test('15: mês sem nenhum título não conta como extrato', () => {
  const meses = c.evolucaoPatrimonio([t({ inicio: '2026-10-01', vencimento: '2026-10-20' }), t({ id: 't2', inicio: '2026-12-01' })], hoje, indices);
  assert.equal(meses.find((m) => m.data === '2026-11-30').titulos, 0);
  assert.equal(tx.origemDoMes({ titulos: 0, doExtrato: 0 }), 'sem títulos');
  assert.equal(tx.origemDoMes({ titulos: 2, doExtrato: 2 }), 'extrato');
  assert.equal(tx.origemDoMes({ titulos: 2, doExtrato: 1 }), '1 de 2 do extrato');
  assert.equal(tx.origemDoMes({ titulos: 1, doExtrato: 1, antigo: '2026-07-31' }), 'extrato antigo, de 31/07/2026');
  assert.equal(tx.origemDoMes({ titulos: 1, doExtrato: 0 }), 'estimado');
});

test('18: o total do parecer usa o mesmo critério do título com extrato antigo', () => {
  const d = c.carteira([t({ inicio: '2026-03-02', valorExtrato: 1040, dataExtrato: '2026-07-31' })], '2027-03-31', indices);
  const [item] = c.porInstituicao(d, indices, '2027-03-31')[0].itens;
  assert.ok(Math.abs(c.parecer([item], '2027-03-31').geral.cdi - item.cdi) < 0.01);
});

test('19: perda aparece como "perda" e não estica a escala', () => {
  assert.equal(tx.pctCDI(-337), 'perda');
  assert.equal(tx.pctCDI(98.6), '99%');
  assert.deepEqual(tx.escalaCDI([-337, 90, 110], 4), tx.escalaCDI([90, 110], 4));
  assert.deepEqual(tx.escalaCDI([-337], 4), { min: 95, max: 105 });
});

// ---------- Segunda rodada ----------
const junta = (antes, x, data, respostas) => i.juntarImportacao(antes, { titulos: [], detalhes: [] }, linhas([semData(x)], data).map(i.guardarIncompleto), respostas);

test('26: mesma data de extrato com valor diferente pergunta, sem juntar', () => {
  const um = junta([], { valorExtrato: 52000 }, '2026-11-30').separados;
  const r = junta(um, { valorExtrato: 31000 }, '2026-11-30');
  assert.equal(r.linhas[0].acao, 'perguntar');
  assert.deepEqual(r.linhas[0].opcoes, [52000]);
  assert.deepEqual(r.separados, um);
  const dois = junta(um, { valorExtrato: 31000 }, '2026-11-30', ['novo']);
  assert.deepEqual(dois.separados.map((t) => t.valorExtrato), [52000, 31000]);
  const corrigido = junta(um, { valorExtrato: 31000 }, '2026-11-30', ['52000']);
  assert.deepEqual(corrigido.separados.map((t) => t.valorExtrato), [31000]);
  // No mês seguinte, cada um segue o seu, sem perguntar.
  const dez = junta(junta(dois.separados, { valorExtrato: 31100 }, '2026-12-30').separados, { valorExtrato: 52100 }, '2026-12-30');
  assert.deepEqual(dez.separados.map((t) => t.valorExtrato), [52100, 31100]);
  // Reimportar um dos arquivos não pergunta.
  assert.notEqual(junta(dois.separados, { valorExtrato: 31000 }, '2026-11-30').linhas[0].acao, 'perguntar');
});

test('26: corrigir um mês antigo troca o valor daquele mês', () => {
  const nov = junta(junta([], { valorExtrato: 1000 }, '2026-10-30').separados, { valorExtrato: 1100 }, '2026-11-30').separados;
  assert.equal(junta(nov, { valorExtrato: 900 }, '2026-10-30').linhas[0].acao, 'perguntar');
  const r = junta(nov, { valorExtrato: 900 }, '2026-10-30', ['1100']);
  assert.deepEqual(r.separados[0].historico.map((p) => p.valor), [900, 1100]);
  assert.equal(r.separados[0].valorExtrato, 1100);
});

test('27: corrigir para outro mês guarda o ponto antigo; no mesmo mês, troca', () => {
  const com = (x) => ({ titulos: [t({ valorExtrato: 1090, dataExtrato: '2026-11-30', ...x })], separados: [] });
  const pontos = (antes, campos) => a.corrigirTitulo(antes, 't1', campos).titulos[0].historico?.map((p) => p.data);
  const historico = [{ data: '2026-10-30', valor: 1080 }, { data: '2026-11-30', valor: 1090 }];
  assert.deepEqual(pontos(com({ historico }), { valorExtrato: 1100, dataExtrato: '2026-12-30' }), ['2026-10-30', '2026-11-30']);
  assert.deepEqual(pontos(com({}), { valorExtrato: 1100, dataExtrato: '2026-12-30' }), ['2026-11-30']);
  assert.deepEqual(pontos(com({ historico }), { valorExtrato: 1100 }), ['2026-10-30']);
  assert.deepEqual(pontos(com({ historico }), { dataExtrato: '2026-11-27' }), ['2026-10-30']);
});

test('29: mês que só repete o último extrato diz isso, sem mudar o valor', () => {
  const meses = c.evolucaoPatrimonio([t({ valorExtrato: 1030, dataExtrato: '2026-07-31' })], hoje, indices);
  const nov = meses.find((m) => m.data === '2026-11-30');
  assert.deepEqual([nov.bruto, nov.repetidos, nov.repetidoDe], [1030, 1, '2026-07-31']);
  assert.equal(tx.origemDoMes(nov), 'repete o extrato de jul/26');
  assert.equal(meses.find((m) => m.data === '2026-03-31').repetidos, 0);
  assert.equal(tx.origemDoMes({ titulos: 2, doExtrato: 0, repetidos: 1, repetidoDe: '2026-07-31' }), 'estimado');
});

test('30: dá para dizer que o título completo e o incompleto são dois', () => {
  const um = importar(vazio, [semData({ valorExtrato: 1020 })], '2026-11-30');
  const completo = linhas([{ ...base, valorExtrato: 1030 }], '2026-12-30');
  const r = i.mesclar([], completo);
  const dois = i.juntarImportacao(um.separados, r, [], [], [true]);
  assert.deepEqual([dois.titulos.length, dois.separados.length, dois.absorvidos.length], [1, 1, 0]);
  assert.equal(dois.titulos[0].historico, undefined);
  assert.ok(!('respostaIncompleto' in i.mesclar([], [{ ...completo[0], respostaIncompleto: 'dois' }]).titulos[0]));
});

test('31: o rendimento ao ano usa a mesma data e o mesmo líquido do parecer', () => {
  const d = c.carteira([t({ inicio: '2026-03-02', valorExtrato: 600, dataExtrato: '2026-07-31' })], '2027-03-31', indices);
  const [item] = c.porInstituicao(d, indices, '2027-03-31')[0].itens;
  const p = c.doPeriodo(item);
  assert.equal(p.ganho, Math.round((item.liquidoComparado - 1000) * 100) / 100);
  assert.equal(p.dias, c.diasCorridos('2026-03-02', '2026-07-31'));
  assert.equal(p.aa, c.anual(1000, item.liquidoComparado, p.dias));
});

test('32: um registro só é dito no singular', () => {
  const texto = tx.textoApagarIncompletos([{ nome: 'CDB A', instituicao: 'Banco Um' }]);
  assert.match(texto, /^Apagar de vez este registro com dados faltando\?/);
  assert.doesNotMatch(texto, /\(s\)|estes 1/);
  assert.equal(tx.semPontoFinal('confira o campo "vencimento".'), 'confira o campo "vencimento"');
});
