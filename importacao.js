// Importação de extratos: o que foi lido, o que falta e como juntar sem duplicar.
import { validarTitulos } from './calculos.js';

export const TIPOS = ['CDB', 'LCI', 'LCA', 'Tesouro Selic', 'Tesouro IPCA+', 'Tesouro Prefixado'];
export const INDEXADORES = ['pre', 'cdi', 'selic', 'ipca'];
const OBRIGATORIOS = ['nome', 'tipo', 'instituicao', 'aplicado', 'inicio', 'vencimento', 'indexador', 'taxa', 'liquidez'];

const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined);
const numero = (v) => (Number.isFinite(v) && v > 0 ? v : undefined);
const data = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString().startsWith(v) ? v : undefined);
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
  const linhas = arquivo.titulos.map((t) => ({
    codigo: texto(t?.codigo),
    nome: texto(t?.nome),
    tipo: um(TIPOS, t?.tipo),
    instituicao: texto(t?.instituicao),
    aplicado: numero(t?.aplicado),
    inicio: data(t?.inicio),
    vencimento: data(t?.vencimento),
    indexador: um(INDEXADORES, t?.indexador),
    taxa: numero(t?.taxa),
    liquidez: typeof t?.liquidez === 'boolean' ? t.liquidez : undefined,
    quantidade: numero(t?.quantidade),
    valorExtrato: numero(t?.valorExtrato),
    dataExtrato: numero(t?.valorExtrato) ? (data(t?.dataExtrato) ?? extrato.data) : undefined,
  }));
  return { extrato, linhas };
}

export const faltando = (linha) => OBRIGATORIOS.filter((campo) => linha[campo] === undefined);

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
    const estranha = { pre: l.taxa > 0.3, ipca: l.taxa > 0.15, cdi: l.taxa < 0.5 || l.taxa > 2, selic: l.taxa < 0.5 || l.taxa > 2 }[l.indexador];
    if (l.taxa !== undefined && estranha) avisos.push(`${n} a taxa parece estranha; confira.`);
  });
  return avisos;
}

const normal = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const mesmo = (a, b) => (a.codigo && b.codigo
  ? a.codigo === b.codigo && normal(a.instituicao) === normal(b.instituicao)
  : ['tipo', 'indexador', 'taxa', 'aplicado', 'inicio', 'vencimento'].every((c) => a[c] === b[c])
    && normal(a.instituicao) === normal(b.instituicao));

// Cada título guardado só pode corresponder a uma linha do extrato.
export function mesclar(guardados, linhas) {
  const titulos = [...guardados];
  const usados = new Set();
  let novos = 0, atualizados = 0;
  let proximo = titulos.length;
  for (const linha of linhas) {
    const limpa = Object.fromEntries(Object.entries(linha).filter(([, v]) => v !== undefined));
    const k = titulos.findIndex((t, i) => !usados.has(i) && mesmo(t, limpa));
    if (k >= 0) {
      titulos[k] = { ...titulos[k], ...limpa, id: titulos[k].id };
      usados.add(k);
      atualizados += 1;
    } else {
      let id;
      do { proximo += 1; id = `t${proximo}`; } while (titulos.some((t) => t.id === id));
      usados.add(titulos.push({ id, ...limpa }) - 1);
      novos += 1;
    }
  }
  return { titulos: validarTitulos(titulos), novos, atualizados };
}
