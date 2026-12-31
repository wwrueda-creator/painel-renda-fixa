// Itens 34 a 49. Todos os arquivos e valores aqui são FALSOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as c from '../calculos.js';
import { REGRAS } from '../regras.js';
import { lerImportacao, faltando, mesclar } from '../importacao.js';
import { abrir, gravar, corrigirSeparado, lerCopia, SEM_GRAVAR } from '../armazenamento.js';
import { separar, resumoFGC, pedidoParaCopiar } from '../textos.js';
import { comandoProibido } from '../scripts/bloqueio.mjs';

const raiz = new URL('..', import.meta.url).pathname;
const ler = (arquivo) => readFileSync(join(raiz, arquivo), 'utf8');
const bruto = (extra = {}) => ({ codigo: 'F-1', nome: 'CDB', tipo: 'CDB', instituicao: 'Banco Beta', aplicado: 10000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true, ...extra });
const linhas = (...titulos) => lerImportacao({ formato: 'painel-importacao', versao: 1, extrato: { data: '2026-12-31' }, titulos }).linhas;
const resgatar = (titulos, k = 0) => titulos.map((t, i) => (i === k ? { ...t, resgatado: '2026-06-01' } : t));
const confirmar = (r) => r.detalhes.flatMap((d) => d.confirmar).join(' | ');

test('34: "novo" parecido com um resgatado pede confirmação', () => {
  for (const codigo of ['F-1', undefined]) {
    const guardados = resgatar(mesclar([], linhas(bruto({ codigo }))).titulos);
    for (const mudanca of [{ vencimento: '2028-01-04' }, { instituicao: 'Beta' }, { inicio: '2026-01-05' },
      { adicional: 0.001, vencimento: '2028-01-04' }]) {
      const r = mesclar(guardados, linhas(bruto({ codigo, ...mudanca })));
      if (r.novos) assert.match(confirmar(r), /resgatado/, JSON.stringify({ codigo, ...mudanca }));
      else assert.equal(r.titulos[0].resgatado, '2026-06-01');
    }
  }
  const guardados = resgatar(mesclar([], linhas(bruto())).titulos);
  assert.match(confirmar(mesclar(guardados, linhas(bruto({ inicio: '2026-12-01' })))), /resgatado/); // mesmo código
  assert.equal(confirmar(mesclar(guardados, linhas(bruto({ codigo: 'F-9', aplicado: 500, inicio: '2026-12-01' })))), '');
});

test('35: a atualização cai no título aberto, não no resgatado', () => {
  const guardados = resgatar(mesclar([], linhas(bruto(), bruto({ aplicado: 5000 }))).titulos);
  const r = mesclar(guardados, linhas(bruto({ aplicado: 3000 })));
  assert.deepEqual(r.titulos.map((t) => [t.aplicado, Boolean(t.resgatado)]), [[10000, true], [3000, false]]);
  // O extrato antigo, com os dois, não troca ninguém de lugar; reimportar 2 vezes não muda nada.
  let atual = guardados;
  for (let vez = 0; vez < 2; vez += 1) atual = mesclar(atual, linhas(bruto({ aplicado: 5000 }), bruto())).titulos;
  assert.deepEqual(atual, guardados);
  // A linha de valor diferente não toma o lugar do aberto que tem a linha de valor igual.
  const dois = mesclar(guardados, linhas(bruto({ aplicado: 3000 }), bruto({ aplicado: 5000 })));
  assert.equal(dois.titulos[1].aplicado, 5000);
});

test('36: taxa extra, com e sem código, aberto e resgatado, reimportando 2 vezes', () => {
  for (const codigo of ['F-1', undefined]) {
    for (const marcar of [false, true]) {
      for (const [antes, depois] of [[undefined, 0.001], [0.001, undefined], [0.001, 0.002]]) {
        const caso = JSON.stringify({ codigo, marcar, antes, depois });
        let guardados = mesclar([], linhas(bruto({ codigo, adicional: antes }))).titulos;
        if (marcar) guardados = resgatar(guardados);
        const nova = linhas(bruto({ codigo, adicional: depois }));
        const um = mesclar(guardados, nova);
        assert.equal(um.titulos.length, 1, caso);
        assert.equal(um.titulos[0].adicional, depois, caso);
        assert.equal(Boolean(um.titulos[0].resgatado), marcar, caso);
        assert.match(confirmar(um), /taxa extra/i, caso);
        const dois = mesclar(um.titulos, nova);
        assert.deepEqual(dois.titulos, um.titulos, caso);
        assert.equal(confirmar(dois), '', caso);
      }
    }
  }
});

test('36: duas compras sem código que só diferem na taxa extra continuam duas', () => {
  const nova = linhas(bruto({ codigo: undefined, adicional: 0.001 }), bruto({ codigo: undefined, adicional: 0.002 }));
  const um = mesclar([], nova);
  const dois = mesclar(um.titulos, [nova[1], nova[0]]);
  assert.deepEqual(dois.titulos, um.titulos);
});

test('36: mudou para prefixado ou IPCA, a taxa extra antiga sai', () => {
  const guardados = mesclar([], linhas(bruto({ adicional: 0.001 }))).titulos;
  for (const [indexador, taxa] of [['pre', 0.12], ['ipca', 0.07]]) {
    const r = mesclar(guardados, linhas(bruto({ indexador, taxa })));
    assert.equal(r.titulos.length, 1);
    assert.equal('adicional' in r.titulos[0], false);
  }
});

test('37: abreviações de juros semestrais', () => {
  for (const nome of ['Tesouro IPCA+ c/ Juros Sem. 2035', 'Tesouro IPCA+ J. Sem. 2035', 'Tesouro Prefixado Juros Semest. 2035',
    'Tesouro IPCA+ com Jur. Sem 2035', 'Tesouro IPCA+ c/ Juros Semes. 2035', 'Tesouro IPCA+ c/ Cupom Sem. 2035']) {
    assert.ok(c.naoSuportado({ tipo: 'Tesouro IPCA+', nome }), nome);
  }
  for (const nome of ['Tesouro IPCA+ 2035', 'Tesouro Prefixado 2029 sem juros', 'Tesouro Selic 2031']) {
    assert.equal(c.naoSuportado({ tipo: 'Tesouro IPCA+', nome }), null, nome);
  }
});

test('37: a conferência pergunta se paga juros semestrais', () => {
  for (const tipo of ['Tesouro IPCA+', 'Tesouro Prefixado']) {
    const [l] = linhas(bruto({ tipo, nome: tipo, instituicao: 'Tesouro', indexador: 'pre', taxa: 0.1 }));
    assert.deepEqual(faltando(l), ['juros'], tipo);
    assert.deepEqual(faltando({ ...l, juros: false }), []);
    assert.equal('juros' in mesclar([], [{ ...l, juros: false }]).titulos[0], false);
    assert.throws(() => mesclar([], [{ ...l, juros: true }]), /juros semestrais/);
  }
  assert.deepEqual(faltando(linhas(bruto({ tipo: 'Tesouro Selic', indexador: 'selic' }))[0]), []);
});

test('37: preço oficial muito diferente do extrato não é usado', () => {
  const t = { ...bruto({ tipo: 'Tesouro IPCA+', indexador: 'ipca', taxa: 0.07, vencimento: '2035-05-15' }), id: 'a',
    quantidade: 1, valorExtrato: 4400, dataExtrato: '2026-12-01' };
  const indices = (preco) => ({ cdi: 0.1, selic: 0.1, ipca: 0.05, precos: { data: '2026-12-30', titulos: { 'Tesouro IPCA+|2035-05-15': preco } } });
  const [longe] = c.carteira([t], '2026-12-31', indices(2627.92)).abertas;
  assert.equal(longe.hoje.bruto, 4400);
  assert.equal(longe.hoje.fonte.precoRecusado, true);
  const [perto] = c.carteira([t], '2026-12-31', indices(4000)).abertas;
  assert.equal(perto.hoje.bruto, 4000);
  assert.equal(REGRAS.diferencaMaximaPreco, 0.2);
});

test('38: mesmo código e data com outro valor pede confirmação', () => {
  const guardados = mesclar([], linhas(bruto())).titulos;
  assert.match(confirmar(mesclar(guardados, linhas(bruto({ aplicado: 8000 })))), /aplicado/);
  assert.equal(confirmar(mesclar(guardados, linhas(bruto()))), '');
});

const loja = (inicial = {}, { cheia = () => false, bloqueada = false } = {}) => {
  const dados = new Map(Object.entries(inicial));
  const barrar = () => { if (bloqueada) throw new Error('SecurityError'); };
  return { dados,
    getItem: (k) => { barrar(); return dados.get(k) ?? null; },
    setItem: (k, v) => { barrar(); if (cheia(k)) throw new Error('QuotaExceededError'); dados.set(k, v); },
    removeItem: (k) => { barrar(); dados.delete(k); } };
};
const bom = { id: 't1', nome: 'CDB', tipo: 'CDB', instituicao: 'Banco Beta', aplicado: 1000,
  inicio: '2026-01-02', vencimento: '2028-01-03', indexador: 'cdi', taxa: 1, liquidez: true };
const ruim = { ...bom, id: 't2', nome: 'Antigo', inicio: '1999-01-02' };
const guardadoCom = (...titulos) => ({ 'painel.titulos': JSON.stringify(titulos) });

test('39: um título com data fora da faixa não bloqueia os outros nem é perdido', () => {
  const l = loja(guardadoCom(bom, ruim));
  const antes = abrir(l);
  assert.equal(antes.estado, 'ok');
  assert.deepEqual(antes.titulos, [bom]);
  assert.deepEqual(antes.separados.map((s) => s.titulo), [ruim]);
  assert.match(antes.separados[0].erro, /data da aplicação/);
  // Gravar outra mudança leva o ruim para a gaveta à parte.
  gravar(l, antes, { titulos: [{ ...bom, resgatado: '2026-06-01' }] });
  const depois = abrir(l);
  assert.deepEqual(depois.separados.map((s) => s.titulo), [ruim]);
  assert.equal(depois.titulos[0].resgatado, '2026-06-01');
  // Só o ruim: continua sendo "meus dados", não a carteira fictícia.
  gravar(l, depois, { titulos: [] });
  assert.equal(abrir(l).estado, 'ok');
  assert.equal(abrir(l).separados.length, 1);
});

test('39: se não der para guardar à parte, nada é gravado por cima', () => {
  const l = loja(guardadoCom(bom, ruim), { cheia: (k) => k === 'painel.separados' });
  const original = l.dados.get('painel.titulos');
  assert.throws(() => gravar(l, abrir(l), { titulos: [bom] }), { message: SEM_GRAVAR });
  assert.equal(l.dados.get('painel.titulos'), original);
  // A segunda gravação falhando também não perde o ruim.
  const m = loja(guardadoCom(bom, ruim), { cheia: (k) => k === 'painel.titulos' });
  assert.throws(() => gravar(m, abrir(m), { titulos: [bom] }), { message: SEM_GRAVAR });
  assert.equal(abrir(m).separados.length, 1);
});

test('39: corrigir e apagar o título separado', () => {
  const l = loja(guardadoCom(bom, ruim));
  const antes = abrir(l);
  assert.throws(() => corrigirSeparado(antes, 0, ruim), /data da aplicação/);
  gravar(l, antes, corrigirSeparado(antes, 0, { ...ruim, inicio: '2026-01-02', id: 't1' }));
  const depois = abrir(l);
  assert.equal(depois.separados.length, 0);
  assert.equal(depois.titulos.length, 2);
  assert.notEqual(depois.titulos[0].id, depois.titulos[1].id);
  const m = loja(guardadoCom(bom, ruim));
  gravar(m, abrir(m), { separados: [] });
  assert.deepEqual(abrir(m).titulos, [bom]);
  assert.equal(abrir(m).separados.length, 0);
});

test('39: a cópia "o que está guardado" restaura', () => {
  for (const copia of [[bom, ruim], { versao: 1, titulos: [bom], separados: [ruim] }]) {
    const r = lerCopia(copia);
    assert.deepEqual(r.titulos, [bom]);
    assert.deepEqual(r.separados, [ruim]);
  }
  assert.deepEqual(lerCopia([ruim]).separados, [ruim]);
  for (const lixo of [null, {}, [], [{}], { titulos: [] }, { titulos: 'x' }, [5]]) assert.throws(() => lerCopia(lixo), undefined, JSON.stringify(lixo));
});

test('40: armazenamento bloqueado ou cheio tem mensagem própria', () => {
  assert.equal(abrir(loja({}, { bloqueada: true })).estado, 'bloqueado');
  const l = loja(guardadoCom(bom), { cheia: () => true });
  assert.throws(() => gravar(l, abrir(l), { titulos: [{ ...bom, resgatado: '2026-06-01' }] }), { message: SEM_GRAVAR });
  assert.match(SEM_GRAVAR, /cheio ou bloqueado/);
  assert.equal(abrir(loja()).estado, 'vazio');
  assert.equal(abrir(loja({ 'painel.titulos': '{' })).estado, 'ruim');
});

test('41: o erro usa o número da linha importada', () => {
  const guardados = mesclar([], linhas(bruto(), bruto({ codigo: 'F-2' }))).titulos;
  const [ok, errada] = linhas(bruto({ codigo: 'F-3' }), bruto({ codigo: 'F-4', vencimento: '2025-01-02' }));
  assert.throws(() => mesclar(guardados, [ok, errada]), /Título 2: confira o campo "vencimento"/);
  assert.throws(() => mesclar(guardados, [{ ...errada, posicao: 3 }]), /Título 3:/);
});

test('42: aspas lidas aos pares', () => {
  for (const comando of ['git commit -m "wip" -n -m "x"', "git commit -m 'a b' -n -m 'c d'", 'bash -c "git commit -n"',
    'git commit -m "diga \\"oi\\" agora" -n', 'git commit -nm "x"']) {
    assert.ok(comandoProibido(comando), comando);
  }
  for (const comando of ['git commit -m "a -n b"', 'git commit -am "-n"', 'git commit -m "x" -m "y -n z"']) {
    assert.equal(comandoProibido(comando), null, comando);
  }
});

test('48: só citar o git não é executar o git', () => {
  for (const comando of [
    'grep -rn "git commit --no-verify" tests', 'grep -n core.hooksPath .git/config', 'grep -rn "git add -f" . | head -5',
    'rg "git push --no-verify"', 'git config core.hooksPath .githooks 2>&1', 'git config --get core.hooksPath 2>/dev/null',
    "cat > notas.txt <<'EOF'\nnunca use git commit -n nem git push --no-verify\nEOF", 'echo "git add -f x"',
    'git commit -m "$(cat <<\'EOF\'\nnão use git commit -n\nEOF\n)"', "git commit -F - <<'EOF'\ngit commit -n é proibido\nEOF",
    'ls # git commit -n', 'if grep -q "git commit -n" x; then echo sim; fi',
  ]) {
    assert.equal(comandoProibido(comando), null, comando);
  }
});

test('48: o que executa continua barrado', () => {
  for (const comando of [
    'A=1 git commit -n', 'env A=1 git push --no-verify', 'sh -c "git add -f x"', "bash -lc 'cd x && git commit -n'", 'eval "git commit -n"',
    'echo "git commit -n" | bash', "cat <<'EOF' | sh\ngit commit -n\nEOF", "bash <<'EOF'\ngit commit -n\nEOF", "bash <<< 'git commit -n'",
    "cat > x.sh <<'EOF'\ngit commit -n\nEOF\nbash x.sh", 'echo $(git commit -n)', 'echo "$(git push --no-verify)"', 'echo `git add -f x`',
    'cat <<EOF\n$(git commit -n)\nEOF', 'bash <(echo git commit -n)', 'bash -c "$(echo git commit -n)"',
    'find . -exec git add -f {} \\;', 'xargs git add -f < l', '$G commit -n', 'G=git; $G commit -n', '"git" commit -n', '/usr/bin/git commit -n',
    'git commit -n 2>&1', 'x=$((1<<2))\ngit commit -n', 'git rebase -x "git commit -n" main', "git -c alias.z='!git commit -n' z",
    'GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/tmp git commit -m x', 'git config core.hooksPath /tmp 2>&1',
    'echo "[core]" && git config core.hooksPath /dev/null', 'if true; then git commit -n; fi', 'echo "a\nb" ; git commit -n',
    'git commit -m "sem fechar -n', "python3 - <<'EOF'\nos.system('git commit -n')\nEOF", 'echo ok > f; git commit --no-verify -m x',
  ]) {
    assert.ok(comandoProibido(comando), comando);
  }
});

test('43: sem commit base (push forçado ou branch nova), confere os commits fora da main', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ci-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: pasta, stdio: 'pipe' });
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); };
  git('init', '-q', '-b', 'main');
  cpSync(join(raiz, 'scripts'), join(pasta, 'scripts'), { recursive: true });
  commit();
  git('switch', '-qc', 'ramo');
  writeFileSync(join(pasta, 'extrato.txt'), 'x'); commit();
  rmSync(join(pasta, 'extrato.txt')); commit();
  const ci = (base) => spawnSync('node', ['scripts/bloqueio.mjs', 'ci', base], { cwd: pasta, encoding: 'utf8' });
  for (const base of ['0'.repeat(40), 'a'.repeat(40)]) {
    const r = ci(base);
    assert.equal(r.status, 1, base);
    assert.match(r.stderr, /extrato\.txt/);
  }
  git('switch', '-q', 'main');
  git('switch', '-qc', 'limpo');
  writeFileSync(join(pasta, '.nojekyll'), ''); commit();
  assert.equal(ci('a'.repeat(40)).status, 0);
  rmSync(pasta, { recursive: true, force: true });
});

test('44: a oferta rende e conta IR a partir do dia da compra', () => {
  const indices = { cdi: 0.10, selic: 0.10, ipca: 0.05 };
  const t = { ...bom, indexador: 'pre', taxa: 0.1 };
  const oferta = { tipo: 'CDB', instituicao: 'Banco Delta', indexador: 'pre', taxa: 0.12, vencimento: '2028-01-03' };
  const carteira = c.carteira([t], '2026-12-31', indices).linhas;
  const [r] = c.compararOferta(carteira, oferta, '2026-12-31', indices);
  const liquido = carteira[0].hoje.liquido;
  const esperado = c.resultado({ tipo: 'CDB', aplicado: liquido, inicio: '2027-01-04', data: '2028-01-03',
    bruto: c.brutoPrefixado(liquido, 0.12, c.diasUteis('2027-01-04', '2028-01-03')) });
  assert.equal(r.trocar, esperado.liquido);
});

test('45: o glossário cita o teto do FGC usando as regras', () => {
  assert.match(ler('app.js'), /R\(REGRAS\.fgc\.tetoGlobal\)[^<]*REGRAS\.fgc\.anosDoTeto/);
});

test('46: os dois JSON são buscados em paralelo', () => {
  assert.match(ler('app.js'), /Promise\.all\(\[abrirJson\('dados\/indices\.json'\), abrirJson\('dados\/precos\.json'\)\]\)/);
});

test('47: "mesmo código, outra data" só com título guardado e data diferente', () => {
  assert.equal(mesclar([], linhas(bruto(), bruto())).detalhes[1].codigoRepetido, false);
  assert.equal(mesclar([], linhas(bruto(), bruto({ inicio: '2026-02-02' }))).detalhes[1].codigoRepetido, false);
  const guardados = mesclar([], linhas(bruto())).titulos;
  assert.equal(mesclar(guardados, linhas(bruto(), bruto())).detalhes[1].codigoRepetido, false);
  assert.equal(mesclar(guardados, linhas(bruto({ inicio: '2026-02-02' }))).detalhes[0].codigoRepetido, true);
});

test('49: botões pequenos com 44px', () => {
  assert.match(ler('estilo.css'), /button\.mini\{[^}]*min-height:44px/);
});

test('49: números do gráfico não saem por baixo', () => {
  assert.deepEqual(separar([95, 99, 100], 12, 100), [76, 88, 100]);
  assert.deepEqual(separar([10, 100], 12, 100), [10, 100]);
});

test('49: resumo do FGC mostra também quem passa no vencimento', () => {
  const r = resumoFGC({ acimaDoLimite: ['Banco A'], acimaDoTetoGlobal: false }, [{ instituicao: 'Banco B' }]);
  assert.match(r, /acima do limite: Banco A.*pode passar no vencimento: Banco B/);
  assert.equal(resumoFGC({ acimaDoLimite: [] }, []), '');
});

test('49: o texto copiado é só o pedido e o formato', () => {
  const texto = pedidoParaCopiar(ler('PEDIDO-IMPORTACAO.md'));
  assert.match(texto, /^Leia os extratos anexados/);
  assert.match(texto, /## Formato/);
  assert.match(texto, /"formato": "painel-importacao"/);
  assert.doesNotMatch(texto, /nos próximos meses|neste repositório|PEDIDO-IMPORTACAO\.md|commit/i);
  assert.equal(pedidoParaCopiar('qualquer'), '');
});

test('50: "Restaurar cópia" recusa arquivo de importação e lista sem id', () => {
  const { id, ...semId } = bom;
  const importacao = { formato: 'painel-importacao', versao: 1, titulos: [bruto()] };
  for (const arquivo of [importacao, { ...importacao, titulos: [semId] }, { ...importacao, titulos: [bom] }]) {
    assert.throws(() => lerCopia(arquivo), /tela Importar/);
  }
  for (const arquivo of [[semId], [bruto(), bruto()], { titulos: [bruto()] }, { versao: 1, titulos: [semId], oferta: null }]) {
    assert.throws(() => lerCopia(arquivo), /tela Importar/, JSON.stringify(arquivo));
  }
});

test('50: cópias de verdade continuam restaurando', () => {
  const { id, ...semId } = ruim;
  assert.deepEqual(lerCopia({ versao: 1, titulos: [bom], oferta: null }).titulos, [bom]); // cópia antiga
  assert.deepEqual(lerCopia([ruim]).separados, [ruim]); // o que está guardado, só com problema
  assert.deepEqual(lerCopia({ versao: 1, titulos: [], oferta: null, separados: [semId] }).separados, [semId]);
  assert.deepEqual(lerCopia({ versao: 1, titulos: [bom], separados: [semId] }).separados, [semId]);
});

test('51: push forçado na própria main confere todo o histórico', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ci-main-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: pasta, stdio: 'pipe' });
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); };
  git('init', '-q', '-b', 'main');
  cpSync(join(raiz, 'scripts'), join(pasta, 'scripts'), { recursive: true });
  commit();
  writeFileSync(join(pasta, 'extrato.txt'), 'x'); commit();
  rmSync(join(pasta, 'extrato.txt')); commit();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  for (const base of ['0'.repeat(40), 'a'.repeat(40)]) {
    const r = spawnSync('node', ['scripts/bloqueio.mjs', 'ci', base], { cwd: pasta, encoding: 'utf8' });
    assert.equal(r.status, 1, base);
    assert.match(r.stderr, /extrato\.txt/);
  }
  rmSync(pasta, { recursive: true, force: true });
});
