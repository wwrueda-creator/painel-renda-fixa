// Todos os valores aqui são FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prazo, pontosAbaixo, mudancas, separar } from '../textos.js';

test('32: singular e plural nos prazos e nos pontos', () => {
  assert.equal(prazo({ situacao: 'vence logo', dias: 1 }), 'vence em 1 dia');
  assert.equal(prazo({ situacao: 'vence logo', dias: 0 }), 'vence hoje');
  assert.equal(prazo({ situacao: 'vence logo', dias: 2 }), 'vence em 2 dias');
  assert.equal(prazo({ situacao: 'em dia', dias: 1 }), 'falta 1 dia');
  assert.equal(prazo({ situacao: 'em dia', dias: 40 }), 'faltam 40 dias');
  assert.equal(prazo({ situacao: 'vencido', dias: -3 }), 'vencido');
  assert.equal(pontosAbaixo(1.5), '1,5 ponto abaixo do maior');
  assert.equal(pontosAbaixo(2.5), '2,5 pontos abaixo do maior');
});

test('2: antes e depois de uma atualização, só o que mudou', () => {
  const antes = { id: 'a', aplicado: 10000, taxa: 1, nome: 'CDB', liquidez: true };
  const texto = mudancas(antes, { ...antes, aplicado: 8000, liquidez: false, valorExtrato: 8100 });
  assert.deepEqual(texto.map((t) => t.replace(/\s/g, ' ')), ['Aplicado: R$ 10.000,00 → R$ 8.000,00',
    'Resgate antecipado: permite → não permite', 'Valor no extrato: — → R$ 8.100,00']);
  assert.deepEqual(mudancas(antes, antes), []);
});

test('25: números no fim das linhas do gráfico não ficam um em cima do outro', () => {
  assert.deepEqual(separar([50, 52, 51, 100], 12), [50, 74, 62, 100]);
});
