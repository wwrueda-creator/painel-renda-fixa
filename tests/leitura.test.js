// Dados FALSOS. A leitura aceita o formato brasileiro e outros nomes de campo, e avisa o que não entendeu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerImportacao, faltando, guardarIncompleto, mesclar } from '../importacao.js';
import { parcial, carteira, compararOferta, validarTitulos } from '../calculos.js';

const indices = { cdi: 0.1, selic: 0.1, ipca: 0.04, data: '2026-12-30', ipcaData: '2026-11-01' };
const hoje = '2027-01-04';
const ler = (titulo, data = '2026-12-31') => lerImportacao({ formato: 'painel-importacao', versao: 1, extrato: { data }, titulos: [titulo] }).linhas[0];
const completo = { nome: 'CDB Teste', tipo: 'CDB', instituicao: 'Banco Teste', aplicado: 1000, inicio: '2026-03-10', vencimento: '2029-03-12', indexador: 'cdi', taxa: 1 };

test('números e datas no formato brasileiro', () => {
  const l = ler({ ...completo, aplicado: 'R$ 1.000,00', valorExtrato: '1.100,50', inicio: '10/03/2026', quantidade: '0.550' }, '31/12/2026');
  assert.deepEqual([l.aplicado, l.valorExtrato, l.inicio, l.dataExtrato, l.quantidade], [1000, 1100.5, '2026-03-10', '2026-12-31', 0.55]);
});

test('texto que não é número ou data continua sem ser lido, e é avisado', () => {
  const l = ler({ ...completo, aplicado: 'mil reais', vencimento: '2029', valorLiquido: 900 });
  assert.equal(l.aplicado, undefined);
  assert.equal(l.vencimento, undefined);
  assert.deepEqual(l.naoLidos, ['aplicado', 'vencimento', 'valorLiquido']);
});

test('outros nomes de campo, tipo e rendimento escritos de outro jeito', () => {
  const l = ler({ nome: 'CDB Teste', tipo: 'cdb pós', emissor: 'Banco Teste', valorAplicado: 1000, valorAtualizado: 1100, dataAplicacao: '2026-03-10',
    dataVencimento: '2029-03-12', indexador: 'DI', taxa: 105, dataCarencia: '2027-06-01' });
  assert.deepEqual([l.tipo, l.instituicao, l.aplicado, l.valorExtrato, l.inicio, l.vencimento, l.indexador, l.taxa, l.carencia],
    ['CDB', 'Banco Teste', 1000, 1100, '2026-03-10', '2029-03-12', 'cdi', 1.05, '2027-06-01']);
  assert.equal(l.naoLidos, undefined);
  assert.equal(ler({ ...completo, indexador: 'prefixado', taxa: '12,5%' }).taxa, 0.125);
});

test('extrato sem data: o valor atualizado aparece, marcado como sem data', () => {
  const l = ler({ nome: 'CDB Teste', tipo: 'CDB', aplicado: 1000, valorExtrato: 1100 }, null);
  const p = parcial(guardarIncompleto(l), hoje, indices);
  assert.deepEqual([p.aplicado, p.bruto, p.fonte], [1000, 1100, 'extrato sem data']);
  assert.ok(!('naoLidos' in guardarIncompleto({ ...l, naoLidos: ['x'] })));
});

test('carência é guardada e impede a sugestão de troca antes dela', () => {
  const l = ler({ ...completo, liquidez: true, carencia: '2027-06-01' });
  const [t] = mesclar([], [l]).titulos;
  assert.equal(t.carencia, '2027-06-01');
  assert.throws(() => validarTitulos([{ ...t, carencia: 'logo' }]), /carência/);
  const oferta = { instituicao: 'Outro', tipo: 'CDB', indexador: 'cdi', taxa: 1.2, vencimento: '2029-03-12' };
  const [m] = compararOferta(carteira([t], hoje, indices).linhas, oferta, hoje, indices);
  assert.equal(m.semResgate, true);
  assert.match(m.avisos.join(' '), /carência até 01\/06\/2027/);
  assert.deepEqual(faltando(l), []);
});

test('"valorInvestido" também é o valor aplicado', () => {
  assert.equal(ler({ nome: 'C6', tipo: 'CDB', valorInvestido: 500 }).aplicado, 500);
});
