// Dados FALSOS. Importar com dados faltando, sem inventar nenhum valor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerImportacao, faltando, mesclar, guardarIncompleto, ordenarPorData, jaCompletado } from '../importacao.js';
import { validarTitulos } from '../calculos.js';
import { abrir, gravar, lerCopia } from '../armazenamento.js';

const titulo = (x) => ({ nome: 'CDB X', tipo: 'CDB', instituicao: 'Banco Exemplo', aplicado: 1000, inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, ...x });
const arquivo = (titulos, data = '2026-12-31') => ({ formato: 'painel-importacao', versao: 1, extrato: { instituicao: 'Banco Exemplo', data }, titulos });
const linha = (x) => lerImportacao(arquivo([titulo(x)])).linhas[0];
const loja = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('sem nome, banco ou resgate antecipado: entra nas contas, como não informado', () => {
  const l = linha({ nome: null, instituicao: null, liquidez: null });
  assert.deepEqual(faltando(l), []);
  const [t] = mesclar([], [l]).titulos;
  assert.equal(t.nome, 'CDB sem nome');
  assert.equal(t.instituicao, 'Não informada');
  assert.equal(t.liquidez, undefined);
  assert.doesNotThrow(() => validarTitulos([t]));
});

test('resgate antecipado com valor errado continua recusado', () => {
  assert.throws(() => validarTitulos([{ id: 't1', ...titulo({ liquidez: 'sim' }) }]), /resgate antecipado/);
});

test('sem valor ou data: vira incompleto, guardado fora das contas, sem valor inventado', () => {
  const l = linha({ aplicado: null, taxa: null });
  assert.deepEqual(faltando(l), ['aplicado', 'taxa']);
  const guardado = guardarIncompleto(l);
  assert.equal(guardado.incompleto, true);
  assert.ok(!('aplicado' in guardado) && !('taxa' in guardado));
  const l2 = loja();
  gravar(l2, abrir(l2), { titulos: [], separados: [guardado] });
  const meus = abrir(l2);
  assert.equal(meus.estado, 'ok');
  assert.equal(meus.titulos.length, 0);
  assert.deepEqual(meus.separados[0].titulo, guardado);
  // A cópia de segurança leva e traz os incompletos.
  assert.deepEqual(lerCopia({ versao: 1, titulos: [], separados: [guardado] }).separados, [guardado]);
});

test('vários arquivos: o extrato mais antigo vem primeiro; sem data, antes de todos', () => {
  const lidos = ['2026-12-31', null, '2026-10-31'].map((d) => lerImportacao(arquivo([titulo()], d)));
  assert.deepEqual(ordenarPorData(lidos).map((a) => a.extrato.data), [undefined, '2026-10-31', '2026-12-31']);
});

test('importar de novo o que já foi completado não volta para os incompletos', () => {
  const guardado = guardarIncompleto(linha({ inicio: null }));
  const completado = [{ id: 't1', ...titulo(), completadoDe: JSON.stringify(guardado) }];
  assert.equal(jaCompletado(completado, guardado), true);
  assert.equal(jaCompletado([], guardado), false);
  assert.equal(jaCompletado(completado, guardarIncompleto(linha({ inicio: null, aplicado: 900 }))), false);
});
