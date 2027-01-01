// Leitura e gravação dos títulos no aparelho, sem nada de tela.
// Um título com problema não bloqueia os outros: fica à parte, sem ser apagado.
import { validarTitulos, erroIncompleto, naoSuportado } from './calculos.js';

export const CHAVES = { titulos: 'painel.titulos', oferta: 'painel.oferta', separados: 'painel.separados' };
export const SEM_GRAVAR = 'Não deu para gravar: o armazenamento deste aparelho está cheio ou bloqueado. Nada foi apagado.';

const erroDe = (titulo) => { try { validarTitulos([titulo]); return null; } catch (erro) { return erro.message.replace(/^Título 1: /, ''); } };

// Divide a lista entre os títulos bons e os que têm problema.
function dividir(lista) {
  const bons = [], ruins = [], ids = new Set();
  for (const titulo of lista) {
    if (erroDe(titulo) || ids.has(titulo.id)) ruins.push(titulo);
    else { ids.add(titulo.id); bons.push(titulo); }
  }
  return { bons, ruins };
}

// Junta as duas listas sem repetir o que já está na primeira (dois iguais continuam dois).
export function juntar(primeira, segunda) {
  const resto = primeira.map((t) => JSON.stringify(t));
  return [...primeira, ...segunda.filter((t) => {
    const k = resto.indexOf(JSON.stringify(t));
    if (k >= 0) resto.splice(k, 1);
    return k < 0;
  })];
}

const lista = (cru) => {
  if (cru === null) return [];
  try { const v = JSON.parse(cru); return Array.isArray(v) ? v : [v]; } catch { return [cru]; }
};

// "incompleto": só faltam dados. Com campo estragado, é um título com problema.
const comErro = (titulos) => titulos.map((titulo) => {
  const estragado = titulo?.incompleto ? erroIncompleto(titulo) : null;
  return { titulo, erro: estragado ?? erroDe(titulo) ?? 'identificação repetida', incompleto: Boolean(titulo?.incompleto) && !estragado };
});

// estado: "bloqueado" (o navegador não deixa ler), "vazio", "ok" ou "ruim" (há algo, mas nada se aproveita).
export function abrir(loja) {
  let cru, aParte;
  try {
    cru = loja.getItem(CHAVES.titulos);
    aParte = loja.getItem(CHAVES.separados);
  } catch {
    return { estado: 'bloqueado', titulos: [], separados: [] };
  }
  const guardados = lista(aParte);
  const ruim = (erro) => ({ estado: 'ruim', cru, erro, titulos: [], separados: comErro(guardados) });
  if (cru === null) return { estado: guardados.length ? 'ok' : 'vazio', titulos: [], separados: comErro(guardados) };
  let todos;
  try { todos = JSON.parse(cru); } catch (erro) { return ruim(erro.message); }
  if (!Array.isArray(todos) || !todos.length) return ruim('Não há uma lista de títulos.');
  const { bons, ruins } = dividir(todos);
  return { estado: 'ok', titulos: bons, separados: comErro(juntar(guardados, ruins)) };
}

// Grava o que mudou. Os separados são guardados ANTES, para nunca gravar por cima deles.
export function gravar(loja, antes, { titulos = antes.titulos, separados = antes.separados.map((s) => s.titulo) }) {
  try {
    const escrever = (chave, valor) => {
      if (!valor.length) loja.removeItem(chave);
      else if (loja.getItem(chave) !== JSON.stringify(valor)) loja.setItem(chave, JSON.stringify(valor));
    };
    const atuais = antes.separados.map((s) => s.titulo);
    if (atuais.length) escrever(CHAVES.separados, atuais);
    escrever(CHAVES.titulos, titulos);
    escrever(CHAVES.separados, separados);
  } catch {
    throw new Error(SEM_GRAVAR);
  }
}

// Tira só os registros com dados faltando; devolve quantos saíram.
export function apagarIncompletos(loja, antes) {
  const ficam = antes.separados.filter((s) => !s.incompleto).map((s) => s.titulo);
  const saem = antes.separados.length - ficam.length;
  if (saem) gravar(loja, antes, { separados: ficam });
  return saem;
}

// Restaura tudo ou nada: se a oferta falhar, os títulos voltam como eram. Oferta undefined = não mexer.
export function restaurar(loja, antes, novo, oferta) {
  let velho;
  try { velho = Object.values(CHAVES).map((chave) => [chave, loja.getItem(chave)]); } catch { throw new Error(SEM_GRAVAR); }
  try {
    gravar(loja, antes, novo);
    if (oferta === null) loja.removeItem(CHAVES.oferta);
    else if (oferta !== undefined) loja.setItem(CHAVES.oferta, JSON.stringify(oferta));
  } catch {
    try {
      // Os separados voltam primeiro, para não se perderem se algo falhar no meio.
      for (const [chave, valor] of velho.sort(([c]) => (c === CHAVES.separados ? -1 : 1))) {
        if (loja.getItem(chave) === valor) continue;
        if (valor === null) loja.removeItem(chave); else loja.setItem(chave, valor);
      }
    } catch {
      throw new Error('O aparelho gravou só uma parte da cópia. Confira os seus títulos e a oferta.');
    }
    throw new Error(SEM_GRAVAR);
  }
}

// Onde está agora o título com problema que aparecia na tela (outra aba pode ter mudado a lista).
export const posicaoSeparado = (agora, titulo) =>
  agora.separados.findIndex((s) => JSON.stringify(s.titulo) === JSON.stringify(titulo));

// "Salvar o que está guardado": leva também os títulos separados, se houver.
export function paraSalvarIlegivel(meus, oferta) {
  if (!meus.separados.length) return meus.cru;
  return JSON.stringify({ versao: 1, titulos: [], oferta, separados: meus.separados.map((s) => s.titulo), ilegivel: meus.cru }, null, 2);
}

// Devolve o que gravar quando o título separado número k foi corrigido.
export function corrigirSeparado(antes, k, novo) {
  let id = typeof novo.id === 'string' && novo.id ? novo.id : 't1';
  for (let n = 1; antes.titulos.some((t) => t.id === id); n += 1) id = `t${n}`;
  const certo = { ...novo, id };
  validarTitulos([certo]);
  return { titulos: [...antes.titulos, certo], separados: antes.separados.filter((_, i) => i !== k).map((s) => s.titulo) };
}

// Correção de um título completo em aberto. Campo com valor undefined é apagado.
export function corrigirTitulo(antes, id, campos) {
  const velho = antes.titulos.find((t) => t.id === id);
  if (!velho) throw new Error('Este título não está mais guardado.');
  const { juros, ...resto } = campos;
  const novo = Object.fromEntries(Object.entries({ ...velho, ...resto }).filter(([, v]) => v !== undefined));
  if (!['cdi', 'selic'].includes(novo.indexador)) delete novo.adicional;
  if (novo.valorExtrato === undefined) delete novo.dataExtrato;
  if (novo.valorExtrato !== velho.valorExtrato || novo.dataExtrato !== velho.dataExtrato) {
    const outros = (novo.historico ?? []).filter((p) => p.data !== velho.dataExtrato);
    // No mesmo mês é correção: o ponto errado sai. Em outro mês, o valor antigo continua no histórico.
    if (!novo.dataExtrato || novo.dataExtrato.slice(0, 7) === velho.dataExtrato?.slice(0, 7)) {
      if (novo.historico) novo.historico = outros;
    } else if (velho.valorExtrato && velho.dataExtrato) {
      novo.historico = [...outros, { data: velho.dataExtrato, valor: velho.valorExtrato }].sort((a, b) => a.data.localeCompare(b.data));
    }
  }
  const perguntar = ['Tesouro IPCA+', 'Tesouro Prefixado'];
  if (juros === true || (perguntar.includes(novo.tipo) && !perguntar.includes(velho.tipo) && juros !== false)) {
    throw new Error(juros ? 'O painel não calcula Tesouro com juros semestrais.' : 'Diga se paga juros semestrais.');
  }
  const motivo = naoSuportado(novo);
  if (motivo) throw new Error(`Não dá para salvar: ${motivo}.`);
  validarTitulos([novo]);
  return { titulos: antes.titulos.map((t) => (t === velho ? novo : t)) };
}

// Aceita a cópia de segurança e também o arquivo "o que está guardado".
export function lerCopia(copia) {
  // Arquivo de importação não é cópia: restaurá-lo apagaria os títulos e a oferta.
  const usarImportar = () => { throw new Error('Este arquivo não é uma cópia do painel. Para trazer um extrato, use a tela Importar (Arquivo de importação).'); };
  if (copia?.formato === 'painel-importacao') usarImportar();
  const titulos = Array.isArray(copia) ? copia : copia?.titulos;
  const aParte = Array.isArray(copia?.separados) ? copia.separados : [];
  if (!Array.isArray(titulos) || !(titulos.length + aParte.length)) validarTitulos([]);
  const { bons, ruins } = dividir(titulos);
  // Sem título bom e sem nenhuma identificação, não saiu do painel.
  if (!bons.length && !aParte.length && !titulos.some((t) => t?.id)) usarImportar();
  const separados = juntar(aParte, ruins);
  // Só separa o que parece um título; qualquer outra coisa é recusada.
  if (separados.some((t) => typeof t?.nome !== 'string' || !t.nome)) validarTitulos(separados);
  // Incompleto com campo estragado volta como título com problema.
  return { titulos: bons, separados: separados.map((t) => {
    if (!t.incompleto || !erroIncompleto(t)) return t;
    const { incompleto, ...problema } = t;
    return problema;
  }) };
}
