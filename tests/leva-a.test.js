// Itens 53 a 81 (leva A). Todos os arquivos e valores aqui são FALSOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as c from '../calculos.js';
import { REGRAS } from '../regras.js';
import { lerImportacao, mesclar, igualGuardado, deFora } from '../importacao.js';
import * as a from '../armazenamento.js';
import { resumoFGC } from '../textos.js';

const indices = { cdi: 0.10, selic: 0.10, ipca: 0.05 };
const bruto = (extra = {}) => ({ nome: 'CDB', tipo: 'CDB', instituicao: 'Banco Exemplo', aplicado: 10000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, ...extra });
const linhas = (titulos, data = '2026-12-31') => lerImportacao({ formato: 'painel-importacao', versao: 1, extrato: { data }, titulos }).linhas;
const uma = (extra, data) => linhas([bruto(extra)], data);
const escolher = (ls, escolha) => ls.map((l) => ({ ...l, mesmoTitulo: escolha }));
const confirmar = (r) => r.detalhes.flatMap((d) => d.confirmar).join(' | ');
const titulo = (extra = {}) => ({ id: 'x', ...bruto({ indexador: 'pre', taxa: 0.10 }), ...extra });
const selic = (id, extra = {}) => titulo({ id, tipo: 'Tesouro Selic', instituicao: 'Tesouro', indexador: 'selic', taxa: 1, ...extra });

test('53: "juros" só vale quando a pergunta se aplica', () => {
  const [l] = uma();
  assert.equal(deFora({ ...l, juros: true }), false);
  assert.equal(deFora({ ...l, tipo: 'Tesouro IPCA+', juros: true }), true);
  assert.equal(mesclar([], [{ ...l, juros: true }]).novos, 1);
});

test('55: resgate parcial sem código pergunta, não duplica calado', () => {
  const um = mesclar([], uma()).titulos;
  const r = mesclar(um, uma({ aplicado: 6000 }));
  assert.equal(r.detalhes[0].aResponder, true);
  assert.deepEqual(r.detalhes[0].candidatos.map((t) => t.id), [um[0].id]);
  assert.match(confirmar(r), /mesmo título/);
  const atualiza = mesclar(um, escolher(uma({ aplicado: 6000 }), um[0].id));
  assert.deepEqual(atualiza.titulos.map((t) => t.aplicado), [6000]);
  assert.match(confirmar(atualiza), /valor aplicado muda/);
  assert.deepEqual(mesclar(atualiza.titulos, uma({ aplicado: 6000 })).titulos, atualiza.titulos);
  const outro = mesclar(um, escolher(uma({ aplicado: 6000 }), 'novo'));
  assert.deepEqual(outro.titulos.map((t) => t.aplicado), [10000, 6000]);
  assert.equal(outro.detalhes[0].aResponder, false);
});

test('55: duas compras iguais no mesmo arquivo continuam duas', () => {
  const duas = linhas([bruto(), bruto()]);
  const um = mesclar([], duas);
  assert.equal(um.titulos.length, 2);
  assert.equal(um.detalhes.some((d) => d.aResponder), false);
  assert.deepEqual(mesclar(um.titulos, duas).titulos, um.titulos);
  const r = mesclar(mesclar([], uma()).titulos, duas);
  assert.equal(r.titulos.length, 2);
  assert.equal(confirmar(r), '');
});

test('56: se o aplicado mudou, quantidade e valor de extrato antigos saem', () => {
  const tesouro = { codigo: 'F-1', tipo: 'Tesouro Selic', instituicao: 'Tesouro', indexador: 'selic' };
  const um = mesclar([], uma({ ...tesouro, quantidade: 0.5, valorExtrato: 10500 })).titulos;
  const r = mesclar(um, uma({ ...tesouro, aplicado: 4000 }));
  for (const campo of ['quantidade', 'valorExtrato', 'dataExtrato']) assert.equal(r.titulos[0][campo], undefined, campo);
  assert.match(confirmar(r), /quantidade.*valor do extrato/);
  const com = mesclar(um, uma({ ...tesouro, aplicado: 4000, quantidade: 0.2, valorExtrato: 4200 })).titulos[0];
  assert.deepEqual([com.quantidade, com.valorExtrato], [0.2, 4200]);
  // Aplicado igual: mantém o que já havia.
  assert.equal(mesclar(um, uma(tesouro)).titulos[0].quantidade, 0.5);
});

test('57: com menos de 30 dias não anualiza', () => {
  assert.equal(REGRAS.diasMinimosParaAnualizar, 30);
  assert.equal(c.anual(1000, 988, 1), null);
  assert.equal(c.anual(1000, 988, 29), null);
  assert.equal(c.anual(1000, 1010, 30), c.rendimentoAoAno(1000, 1010, 30));
});

test('59: vence antes ou no dia da compra da oferta: não compara', () => {
  const hoje = '2026-12-31', compra = c.proximoDiaUtil(hoje, 1);
  const oferta = { tipo: 'CDB', instituicao: 'Banco Delta', indexador: 'cdi', taxa: 1.2, vencimento: '2029-01-02' };
  const carteira = c.carteira([titulo({ vencimento: compra })], hoje, indices).linhas;
  const [r] = c.compararOferta(carteira, oferta, hoje, indices);
  assert.equal(r.comparavel, false);
  assert.equal(r.venceAntes, true);
  assert.equal(r.diferenca, null);
  assert.match(r.avisos.join(), /vence antes de dar para trocar/);
});

test('60: o teto do FGC é projetado até o vencimento', () => {
  const cinco = ['A', 'B', 'C', 'D', 'E'].map((b) => titulo({ id: b, instituicao: `Banco ${b}`, aplicado: 190000, taxa: 0.12, inicio: '2026-12-01', vencimento: '2028-12-01' }));
  const r = c.carteira(cinco, '2026-12-31', indices);
  assert.equal(r.fgc.acimaDoTetoGlobal, false);
  assert.equal(r.fgcTetoVencimento.data, '2028-12-01');
  assert.equal(r.fgcTetoVencimento.valor > REGRAS.fgc.tetoGlobal, true);
  assert.match(resumoFGC(r.fgc, [], r.fgcTetoVencimento), /teto no vencimento/);
});

test('60: a oferta avisa quando o valor projetado passar de R$ 250 mil', () => {
  const oferta = { tipo: 'CDB', instituicao: 'Banco Delta', indexador: 'pre', taxa: 0.12, vencimento: '2029-01-02' };
  const carteira = c.carteira([titulo({ aplicado: 220000 })], '2026-12-31', indices).linhas;
  const [r] = c.compararOferta(carteira, oferta, '2026-12-31', indices);
  assert.doesNotMatch(r.avisos.join(), /passaria do limite/);
  assert.match(r.avisos.join(), /pode passar.*FGC.*02\/01\/2029/);
});

test('61: quantidade errada no Tesouro Selic é recusada, com aviso', () => {
  const comPreco = { ...indices, precos: { data: '2026-12-30', titulos: { 'Tesouro Selic|2028-01-03': 20500 } } };
  const linha = (extra) => c.carteira([selic('a', { aplicado: 16000, inicio: '2026-05-05', ...extra })], '2026-12-31', comPreco).linhas[0];
  for (const extra of [{ quantidade: 8.5 }, { quantidade: 8.5, valorExtrato: 17000, dataExtrato: '2026-12-01' }]) {
    const l = linha(extra);
    assert.equal(l.hoje.precoRecusado, true);
    assert.equal(l.hoje.bruto < 20000, true);
  }
  assert.equal(linha({ quantidade: 0.85 }).hoje.fonte.origem, 'preço oficial');
  // Título antigo, sem extrato: o ganho de anos não é confundido com erro.
  const antigo = linha({ quantidade: 0.85, aplicado: 11000, inicio: '2022-05-05' });
  assert.equal(Boolean(antigo.hoje.precoRecusado), false);
});

test('64: banco abreviado ou data 1 dia diferente pede confirmação', () => {
  const um = mesclar([], uma()).titulos;
  for (const mudanca of [{ instituicao: 'Exemplo' }, { inicio: '2026-01-03' }]) {
    const r = mesclar(um, uma(mudanca));
    assert.equal(r.detalhes[0].aResponder, true, JSON.stringify(mudanca));
    assert.match(confirmar(r), /mesmo título/);
    assert.equal(mesclar(um, escolher(uma(mudanca), um[0].id)).titulos.length, 1);
  }
  const codigos = mesclar([], uma({ codigo: 'A' })).titulos;
  assert.equal(confirmar(mesclar(codigos, uma({ codigo: 'B' }))), '');
});

test('66: extrato mais antigo não troca o valor novo', () => {
  const t = { codigo: 'F-1', valorExtrato: 11000 };
  const novo = mesclar([], uma(t, '2026-12-31')).titulos;
  const r = mesclar(novo, uma({ ...t, aplicado: 12000, valorExtrato: 10500 }, '2026-06-30'));
  assert.deepEqual(r.titulos, novo);
  assert.match(confirmar(r), /mais antigo/);
  assert.equal(confirmar(mesclar(novo, uma(t, '2026-06-30').map((l) => ({ ...l, valorExtrato: undefined, dataExtrato: undefined })))), '');
});

test('72: o gráfico termina no mesmo valor da tabela com 2 Tesouro Selic', () => {
  const dois = [selic('a', { aplicado: 8000 }), selic('b', { aplicado: 8000 })];
  const [p] = c.carteira(dois, '2026-12-31', indices).linhas;
  assert.equal(c.serie(dois[0], '2026-12-31', indices, dois).at(-1)[1], (p.hoje.liquido / 8000 - 1) * 100);
});

test('73: soma exata de R$ 250.000 não é "acima do limite"', () => {
  const r = c.fgc([80000.05, 80000.35, 89999.60].map((valor) => ({ tipo: 'CDB', instituicao: 'Banco Alfa', valor })));
  assert.deepEqual(r.acimaDoLimite, []);
  const oferta = { tipo: 'CDB', instituicao: 'Banco Alfa', indexador: 'pre', taxa: 0.1, vencimento: '2028-01-03' };
  const t = (id, v, banco = 'Banco Alfa') => ({ ...titulo({ id, instituicao: banco }), hoje: { bruto: v, liquido: v }, fim: { liquido: v } });
  const res = c.compararOferta([t('a', 80000.05), t('b', 80000.35), t('c', 89999.60, 'Banco Beta')], oferta, '2026-12-31', indices);
  assert.doesNotMatch(res.find((l) => l.id === 'c').avisos.join(), /passaria do limite/);
});

test('71, 74 e 75: vencido há pouco, ganho dos encerrados e aplicação futura', () => {
  const lista = [titulo({ id: 'v', vencimento: '2026-12-30' }), titulo({ id: 'r', resgatado: '2026-07-01' }),
    titulo({ id: 'f', inicio: '2027-02-01' }), titulo({ id: 'velho', vencimento: '2026-11-30' })];
  const r = c.carteira(lista, '2026-12-31', indices);
  assert.deepEqual(c.venceuHaPouco(r.encerradas).map((l) => l.id), ['v']);
  const resgatado = r.encerradas.find((l) => l.id === 'r');
  assert.equal(resgatado.hoje.bruto, Math.round(c.brutoEm(lista[1], '2026-07-01', indices) * 100) / 100);
  assert.equal(resgatado.ganho > 0, true);
  assert.equal(r.abertas.find((l) => l.id === 'f').futura, true);
  assert.equal(r.totais.aplicado, 10000); // o futuro continua somado, com aviso na tela
});

const loja = (inicial = {}, falhaEm = () => false) => {
  const dados = new Map(Object.entries(inicial));
  return { dados, getItem: (k) => dados.get(k) ?? null, removeItem: (k) => dados.delete(k),
    setItem: (k, v) => { if (falhaEm(k, v)) throw new Error('cheio'); dados.set(k, v); } };
};

test('76: falhou gravar a oferta na restauração, tudo volta como era', () => {
  const inicial = { [a.CHAVES.titulos]: JSON.stringify([titulo()]), [a.CHAVES.oferta]: '{"a":1}' };
  const l = loja(inicial, (k, v) => k === a.CHAVES.oferta && v === '{"b":2}');
  assert.throws(() => a.restaurar(l, a.abrir(l), { titulos: [titulo({ id: 'y' })] }, { b: 2 }), /Nada foi apagado/);
  assert.deepEqual(Object.fromEntries(l.dados), inicial);
});

test('78: mesmo código e data, mas outro tipo, taxa ou vencimento, pede confirmação', () => {
  const um = mesclar([], uma({ codigo: 'F-1' })).titulos;
  for (const [mudanca, texto] of [[{ tipo: 'LCI' }, /tipo/], [{ taxa: 1.1 }, /a taxa muda/], [{ vencimento: '2029-01-02' }, /vencimento/], [{ indexador: 'selic' }, /rendimento/]]) {
    assert.match(confirmar(mesclar(um, uma({ codigo: 'F-1', ...mudanca }))), texto);
  }
});

test('79: o título com problema é achado pelo conteúdo, não pela posição', () => {
  const ruim = (nome) => ({ titulo: { nome }, erro: 'x' });
  assert.equal(a.posicaoSeparado({ separados: [ruim('B')] }, { nome: 'B' }), 0);
  assert.equal(a.posicaoSeparado({ separados: [ruim('B')] }, { nome: 'A' }), -1);
});

test('80: nome longo não é cortado no meio do emoji', () => {
  for (const nome of [`${'a'.repeat(79)}😀b`, `${'a'.repeat(77)}👨‍👩‍👧‍👦`]) {
    const [l] = uma({ nome });
    assert.equal(l.nome.isWellFormed(), true);
    assert.equal(l.nome.length <= 80, true);
    assert.doesNotMatch(l.nome, /\u200d$|\u200d.$/u);
  }
});

test('54: corrigir um separado avisa se já há um igual; salvar o ilegível leva os separados', () => {
  assert.equal(igualGuardado([titulo()], titulo({ id: 'z' })).id, 'x');
  assert.equal(igualGuardado([titulo()], titulo({ id: 'z', aplicado: 6000 })).id, 'x');
  assert.equal(igualGuardado([titulo()], titulo({ id: 'z', instituicao: 'Banco Outro' })), undefined);
  assert.equal(igualGuardado([titulo()], titulo({ id: 'z', resgatado: '2026-02-01' })), undefined);
  const meus = a.abrir(loja({ [a.CHAVES.titulos]: 'lixo{', [a.CHAVES.separados]: '[{"nome":"Sep"}]' }));
  const texto = a.paraSalvarIlegivel(meus, null);
  const lida = a.lerCopia(JSON.parse(texto));
  assert.deepEqual(lida.separados, [{ nome: 'Sep' }]);
  assert.equal(JSON.parse(texto).ilegivel, 'lixo{');
  assert.equal(a.paraSalvarIlegivel(a.abrir(loja({ [a.CHAVES.titulos]: 'lixo{' })), null), 'lixo{');
});

test('sw.js com versão nova', () => {
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /\$\{PREFIXO\}v8`/);
});

test('78: dois títulos com o mesmo código e data não trocam de lugar ao reimportar', () => {
  const a1 = bruto({ codigo: 'F-2', vencimento: '2029-01-02' }), b1 = bruto({ codigo: 'F-2', taxa: 1.1 });
  const um = mesclar([], linhas([a1, b1])).titulos;
  const r = mesclar(um, linhas([b1, a1]));
  assert.deepEqual(r.titulos, um);
  assert.equal(confirmar(r), '');
});

test('linhas quase iguais (só uma com valor do extrato) não trocam de lugar ao reimportar', () => {
  const nova = linhas([bruto({ valorExtrato: 10100 }), bruto()]);
  const um = mesclar([], nova).titulos;
  assert.deepEqual(mesclar(um, [nova[1], nova[0]]).titulos, um);
});

test('66: extrato antigo respondido "é o mesmo" não pergunta de novo nem muda valores', () => {
  const um = mesclar([], uma({ aplicado: 6000 }, '2026-12-31')).titulos;
  const antigo = uma({}, '2026-06-30');
  const r = mesclar(um, escolher(antigo, um[0].id));
  assert.equal(r.titulos[0].aplicado, 6000);
  const depois = mesclar(r.titulos, antigo);
  assert.equal(depois.detalhes[0].aResponder, false);
  assert.deepEqual(depois.titulos, r.titulos);
});

test('66: data de extrato no futuro (digitada errada) não trava as próximas atualizações', () => {
  const errado = mesclar([], uma({ codigo: 'F-1', valorExtrato: 11000 }, '2062-12-31')).titulos;
  const r = mesclar(errado, uma({ codigo: 'F-1', valorExtrato: 11500 }, '2026-12-31'), '2026-12-31');
  assert.equal(r.titulos[0].valorExtrato, 11500);
});
