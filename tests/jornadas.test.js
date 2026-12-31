// Jornadas aleatórias com títulos FALSOS: nada some nem duplica sem confirmação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerImportacao, mesclar } from '../importacao.js';
import { abrir, gravar, juntar, lerCopia, restaurar } from '../armazenamento.js';

const JORNADAS = 3000, PASSOS = 14;

// Sorteio com semente: uma falha se repete igual.
const sorteio = (semente) => {
  let s = semente;
  const n = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  return { n, de: (lista) => lista[Math.floor(n() * lista.length)] };
};
const loja = () => {
  const dados = new Map();
  return { getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => dados.set(k, v), removeItem: (k) => dados.delete(k) };
};

function titulo(r) {
  const tipo = r.de(['CDB', 'CDB', 'LCI', 'Tesouro Selic', 'Tesouro IPCA+']);
  const t = {
    nome: `${tipo} ${r.de(['A', 'B'])}`, tipo, instituicao: r.de(['Banco Exemplo', 'Exemplo', 'Banco Alfa']),
    aplicado: r.de([1000, 6000, 10000]), inicio: r.de(['2026-01-02', '2026-01-03', '2026-03-02']),
    vencimento: r.de(['2028-01-03', '2029-01-02']), indexador: tipo === 'Tesouro IPCA+' ? 'ipca' : 'cdi',
    taxa: tipo === 'Tesouro IPCA+' ? 0.07 : r.de([1, 1.1]), liquidez: true,
  };
  if (r.n() < 0.4) t.codigo = r.de(['F-1', 'F-2', 'F-3']);
  if (r.n() < 0.3) t.valorExtrato = t.aplicado + 100;
  if (tipo.startsWith('Tesouro') && r.n() < 0.5) t.quantidade = 0.5;
  return t;
}
const arquivo = (titulos, data) => ({ formato: 'painel-importacao', versao: 1, extrato: { data }, titulos });
const juros = (l) => (l.tipo === 'Tesouro IPCA+' ? { ...l, juros: false } : l);

// Importa como a tela: responde cada pergunta e só então grava. Devolve o resultado.
function importar(r, guardados, arq, caso) {
  const linhas = lerImportacao(arq).linhas.map(juros);
  let res = mesclar(guardados, linhas);
  for (let volta = 0; res.detalhes.some((d) => d.aResponder); volta += 1) {
    assert.ok(volta <= linhas.length, `${caso}: a pergunta não acaba`);
    const k = res.detalhes.findIndex((d) => d.aResponder);
    assert.ok(res.detalhes[k].confirmar.length, `${caso}: pergunta sem aviso`);
    linhas[k] = { ...linhas[k], mesmoTitulo: r.n() < 0.6 ? r.de(res.detalhes[k].candidatos).id : 'novo' };
    res = mesclar(guardados, linhas);
  }
  return { ...res, linhas };
}

// O que a importação pode e não pode fazer com o que já estava guardado.
function conferir(antes, res, caso) {
  const depois = res.titulos;
  assert.equal(depois.length, antes.length + res.novos, `${caso}: sumiu ou duplicou`);
  assert.equal(res.detalhes.length, res.linhas.length, caso);
  assert.equal(new Set(depois.map((t) => t.id)).size, depois.length, `${caso}: id repetido`);
  const mudados = new Set(res.detalhes.filter((d) => d.acao === 'atualiza').map((d) => d.antes.id));
  assert.equal(mudados.size, res.atualizados, `${caso}: duas linhas no mesmo título`);
  antes.forEach((t, i) => {
    assert.equal(depois[i].id, t.id, caso);
    assert.equal(Boolean(depois[i].resgatado), Boolean(t.resgatado), `${caso}: resgate mudou`);
    if (!mudados.has(t.id)) assert.deepEqual(depois[i], t, `${caso}: mudou sem ser atualizado`);
  });
  // Mudou dado importante de um título guardado? Tem de ter aviso.
  for (const d of res.detalhes.filter((o) => o.acao === 'atualiza')) {
    if (['tipo', 'aplicado', 'taxa', 'vencimento', 'indexador'].some((c) => d.antes[c] !== d.depois[c])) {
      assert.ok(d.confirmar.length, `${caso}: mudou sem confirmação ${JSON.stringify([d.antes, d.depois])}`);
    }
  }
}

test(`${JORNADAS} jornadas aleatórias de importar, resgatar, apagar, copiar e restaurar`, () => {
  const vistos = {};
  for (let semente = 1; semente <= JORNADAS; semente += 1) {
    const r = sorteio(semente), aparelho = loja(), arquivos = [];
    let copia = null;
    const titulos = () => abrir(aparelho).titulos;
    const salvar = (lista) => gravar(aparelho, abrir(aparelho), { titulos: lista });
    for (let passo = 0; passo < PASSOS; passo += 1) {
      const acao = r.de(['importar', 'importar', 'reimportar', 'parcial', 'resgatar', 'desfazer', 'apagar', 'salvar', 'restaurar']);
      const caso = `semente ${semente}, passo ${passo} (${acao})`;
      const antes = titulos();
      vistos[acao] = (vistos[acao] ?? 0) + 1;
      if (['importar', 'reimportar', 'parcial'].includes(acao)) {
        let arq;
        if (acao === 'importar') {
          const novos = Array.from({ length: 1 + Math.floor(r.n() * 3) }, () => titulo(r));
          if (r.n() < 0.3) novos.push({ ...novos[0] }); // duas compras iguais no mesmo arquivo
          arq = arquivo(novos, r.de(['2026-06-30', '2026-12-31']));
        } else if (!arquivos.length) continue;
        else {
          arq = structuredClone(r.de(arquivos));
          if (acao === 'parcial') { // resgate parcial: menor valor, com ou sem o código
            const t = r.de(arq.titulos);
            t.aplicado = Math.round(t.aplicado * 0.6);
            delete t.valorExtrato; delete t.quantidade;
            if (r.n() < 0.5) delete t.codigo;
          }
        }
        arquivos.push(arq);
        const res = importar(r, antes, arq, caso);
        conferir(antes, res, caso);
        salvar(res.titulos);
        // O mesmo arquivo, mais duas vezes, respondendo "é o mesmo": nada muda.
        for (let vez = 0; vez < 2; vez += 1) {
          const linhas = lerImportacao(arq).linhas.map(juros);
          const outra = mesclar(titulos(), linhas);
          assert.equal(outra.novos, 0, `${caso}: reimportar criou título ${JSON.stringify(arq.titulos)}`);
          assert.equal(outra.detalhes.some((d) => d.aResponder), false, `${caso}: perguntou de novo ${JSON.stringify(arq.titulos)}`);
          assert.deepEqual(outra.titulos, titulos(), `${caso}: reimportar mudou ${JSON.stringify(arq.titulos)}`);
        }
      } else if (acao === 'resgatar' || acao === 'desfazer') {
        if (!antes.length) continue;
        const alvo = r.de(antes).id;
        salvar(antes.map((t) => (t.id !== alvo ? t : JSON.parse(JSON.stringify({ ...t, resgatado: acao === 'resgatar' ? '2026-07-01' : undefined })))));
        assert.equal(titulos().length, antes.length, caso);
      } else if (acao === 'apagar') {
        if (!antes.length) continue;
        const alvo = r.de(antes).id;
        salvar(antes.filter((t) => t.id !== alvo));
        assert.equal(titulos().length, antes.length - 1, caso);
      } else if (acao === 'salvar') {
        if (antes.length) copia = JSON.stringify({ versao: 1, titulos: antes, oferta: null });
      } else if (copia) {
        const lida = lerCopia(JSON.parse(copia));
        const agora = abrir(aparelho);
        restaurar(aparelho, agora, { titulos: lida.titulos, separados: juntar(agora.separados.map((s) => s.titulo), lida.separados) }, null);
        assert.deepEqual(titulos(), JSON.parse(copia).titulos, `${caso}: restaurar não voltou igual`);
        assert.deepEqual(abrir(aparelho).separados, [], caso);
      }
    }
  }
  for (const [acao, vezes] of Object.entries(vistos)) assert.ok(vezes > 1000, acao);
});
