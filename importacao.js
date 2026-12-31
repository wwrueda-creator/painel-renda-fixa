// Importação de extratos: o que foi lido, o que falta e como juntar sem duplicar.
import { validarTitulos, dataValida, chaveBanco, naoSuportado } from './calculos.js';

export const TIPOS = ['CDB', 'LCI', 'LCA', 'Tesouro Selic', 'Tesouro IPCA+', 'Tesouro Prefixado'];
export const INDEXADORES = ['pre', 'cdi', 'selic', 'ipca'];
const OBRIGATORIOS = ['nome', 'tipo', 'instituicao', 'aplicado', 'inicio', 'vencimento', 'indexador', 'taxa', 'liquidez'];

const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined);
const numero = (v) => (Number.isFinite(v) && v > 0 ? v : undefined);
const data = (v) => (dataValida(v) ? v : undefined);
// A taxa extra (ex.: Selic + 0,05%) só existe para CDI e Selic; pode ser negativa.
const extra = (t) => (['cdi', 'selic'].includes(t?.indexador) && Number.isFinite(t.adicional) && t.adicional !== 0 ? t.adicional : undefined);
const um = (lista, v) => (lista.includes(v) ? v : undefined);

// O que não veio, ou veio em formato errado, fica vazio. Nada é deduzido.
export function lerImportacao(arquivo) {
  if (arquivo?.formato !== 'painel-importacao' || !Array.isArray(arquivo.titulos) || !arquivo.titulos.length) {
    throw new Error('Este não é um arquivo de importação do painel.');
  }
  const extrato = {
    instituicao: texto(arquivo.extrato?.instituicao),
    data: data(arquivo.extrato?.data),
    totalAplicado: numero(arquivo.extrato?.totalAplicado),
  };
  // Títulos que o painel não sabe calcular ficam de fora, com aviso.
  const recusados = [];
  const aceitos = arquivo.titulos.filter((t) => {
    const motivo = naoSuportado({ tipo: t?.tipo, nome: `${t?.nome} ${t?.tipo}` });
    if (motivo) recusados.push({ nome: texto(t.nome) ?? texto(t.tipo), motivo });
    return !motivo;
  });
  const linhas = aceitos.map((t) => ({
    codigo: texto(t?.codigo),
    nome: texto(t?.nome),
    tipo: um(TIPOS, t?.tipo),
    instituicao: texto(t?.instituicao),
    aplicado: numero(t?.aplicado),
    inicio: data(t?.inicio),
    vencimento: data(t?.vencimento),
    indexador: um(INDEXADORES, t?.indexador),
    taxa: numero(t?.taxa),
    adicional: extra(t),
    emissao: data(t?.emissao),
    liquidez: typeof t?.liquidez === 'boolean' ? t.liquidez : undefined,
    quantidade: numero(t?.quantidade),
    valorExtrato: numero(t?.valorExtrato),
    dataExtrato: numero(t?.valorExtrato) ? (data(t?.dataExtrato) ?? extrato.data) : undefined,
  }));
  return { extrato, linhas, recusados };
}

export const faltando = (linha) => [...OBRIGATORIOS.filter((campo) => linha[campo] === undefined),
  // Valor do extrato só serve com a data dele.
  ...(linha.valorExtrato !== undefined && linha.dataExtrato === undefined ? ['dataExtrato'] : [])];

export function avisosImportacao(extrato, linhas) {
  const avisos = [];
  const soma = linhas.reduce((s, l) => s + (l.aplicado ?? 0), 0);
  if (extrato.totalAplicado && Math.abs(soma - extrato.totalAplicado) > 0.005) {
    const R = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    avisos.push(`A soma dos aplicados (${R(soma)}) não bate com o total do extrato (${R(extrato.totalAplicado)}).`);
  }
  linhas.forEach((l, k) => {
    const n = `Título ${k + 1}:`;
    if (l.inicio && l.vencimento && l.vencimento <= l.inicio) avisos.push(`${n} o vencimento está antes da aplicação.`);
    if (l.inicio && extrato.data && l.inicio > extrato.data) avisos.push(`${n} a aplicação é posterior à data do extrato.`);
    if (l.inicio && l.emissao && l.emissao > l.inicio) avisos.push(`${n} a data de emissão é depois da aplicação.`);
    const estranha = { pre: l.taxa > 0.3, ipca: l.taxa > 0.15, cdi: l.taxa < 0.5 || l.taxa > 2, selic: l.taxa < 0.5 || l.taxa > 2 }[l.indexador];
    if (l.taxa !== undefined && estranha) avisos.push(`${n} a taxa parece estranha; confira.`);
  });
  return avisos;
}

const normal = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const mesmoBanco = (a, b) => chaveBanco(a.instituicao) === chaveBanco(b.instituicao);
const comCodigo = (a, b) => a.codigo && b.codigo;
// Mesmo código só é o mesmo título se a data da aplicação também for a mesma.
const mesmo = (a, b) => mesmoBanco(a, b) && (comCodigo(a, b)
  ? normal(a.codigo) === normal(b.codigo) && a.inicio === b.inicio
  : ['tipo', 'indexador', 'taxa', 'adicional', 'aplicado', 'inicio', 'vencimento'].every((c) => a[c] === b[c]));

// Cada título guardado só pode corresponder a uma linha do extrato.
export function mesclar(guardados, linhas) {
  const titulos = [...guardados];
  const usados = new Set();
  const detalhes = [];
  let proximo = titulos.length;
  for (const linha of linhas) {
    const motivo = naoSuportado(linha);
    if (motivo) throw new Error(`${linha.nome}: ${motivo}.`);
    const limpa = Object.fromEntries(Object.entries(linha).filter(([, v]) => v !== undefined));
    const serve = (t, i) => !usados.has(i) && mesmo(t, limpa);
    // Primeiro o de mesmo valor, para duas compras no mesmo dia não trocarem de lugar.
    let k = titulos.findIndex((t, i) => serve(t, i) && t.aplicado === limpa.aplicado);
    if (k < 0) k = titulos.findIndex(serve);
    if (k >= 0) {
      const antes = titulos[k];
      titulos[k] = { ...antes, ...limpa, id: antes.id };
      usados.add(k);
      detalhes.push({ acao: 'atualiza', antes, depois: titulos[k] });
    } else {
      const codigoRepetido = titulos.some((t) => comCodigo(t, limpa) && normal(t.codigo) === normal(limpa.codigo) && mesmoBanco(t, limpa));
      let id;
      do { proximo += 1; id = `t${proximo}`; } while (titulos.some((t) => t.id === id));
      usados.add(titulos.push({ id, ...limpa }) - 1);
      detalhes.push({ acao: 'novo', depois: titulos.at(-1), codigoRepetido });
    }
  }
  const quantos = (acao) => detalhes.filter((d) => d.acao === acao).length;
  return { titulos: validarTitulos(titulos), novos: quantos('novo'), atualizados: quantos('atualiza'), detalhes };
}
