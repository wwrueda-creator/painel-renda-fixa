// Importação de extratos: o que foi lido, o que falta e como juntar sem duplicar.
import { validarTitulos, dataValida, chaveBanco, naoSuportado, diasCorridos } from './calculos.js';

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

// O nome nem sempre diz: nestes tipos a pessoa responde na conferência.
export const perguntaJuros = (linha) => ['Tesouro IPCA+', 'Tesouro Prefixado'].includes(linha.tipo);

export const faltando = (linha) => [...OBRIGATORIOS.filter((campo) => linha[campo] === undefined),
  ...(perguntaJuros(linha) && linha.juros === undefined ? ['juros'] : []),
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

// Sem código, a única diferença é a taxa extra: tratado como o mesmo título, com confirmação.
const quaseMesmo = (a, b) => !comCodigo(a, b) && mesmo({ ...a, adicional: undefined }, { ...b, adicional: undefined });

// Parecido com um resgatado: mesmo código, ou mesmo banco e valor com datas próximas (escolha do painel: 7 dias).
const DIAS_PROXIMOS = 7;
const bancoCurto = (t) => chaveBanco(t.instituicao).replace(/^banco /, '');
const perto = (a, b) => Math.abs(diasCorridos(a, b)) <= DIAS_PROXIMOS;
const parecido = (t, l) => (comCodigo(t, l) && normal(t.codigo) === normal(l.codigo))
  || (bancoCurto(t) === bancoCurto(l) && t.aplicado === l.aplicado && perto(t.inicio, l.inicio) && perto(t.vencimento, l.vencimento));

const dinheiro = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const porcento = (v) => (v === undefined ? 'sem taxa extra' : `${String(+(v * 100).toFixed(4)).replace('.', ',')}%`);

// O que a pessoa precisa conferir antes de gravar.
function aConfirmar(antes, depois, resgatado) {
  if (!antes) {
    return resgatado ? [`parece com "${resgatado.nome}" (${resgatado.instituicao}, ${dinheiro(resgatado.aplicado)}), que está marcado como resgatado. Se for o mesmo, não grave: ele voltaria a somar nos totais.`] : [];
  }
  return [
    ...(antes.aplicado !== depois.aplicado ? [`o valor aplicado muda de ${dinheiro(antes.aplicado)} para ${dinheiro(depois.aplicado)}. Confira se é o mesmo título.`] : []),
    ...(antes.adicional !== depois.adicional ? [`a taxa extra muda: ${porcento(antes.adicional)} → ${porcento(depois.adicional)}. Confira se é o mesmo título.`] : []),
  ];
}

// Cada título guardado só pode corresponder a uma linha do extrato.
export function mesclar(guardados, linhas) {
  const prontas = linhas.map((linha, i) => {
    const motivo = linha.juros ? 'o painel não calcula Tesouro com juros semestrais, Renda+ nem Educa+' : naoSuportado(linha);
    if (motivo) throw new Error(`${linha.nome}: ${motivo}.`);
    const limpa = Object.fromEntries(Object.entries(linha).filter(([k, v]) => v !== undefined && k !== 'juros' && k !== 'posicao'));
    if (!['cdi', 'selic'].includes(limpa.indexador)) delete limpa.adicional;
    return { limpa, posicao: linha.posicao ?? i + 1, alvo: -1 };
  });
  // Primeiro os de mesmo valor (duas compras no mesmo dia não trocam de lugar); sempre os abertos antes.
  const usados = new Set();
  const mesmoValor = (t, l) => mesmo(t, l) && t.aplicado === l.aplicado;
  for (const serve of [mesmoValor, mesmo, quaseMesmo]) {
    for (const resgatado of [false, true]) {
      for (const p of prontas) {
        if (p.alvo >= 0) continue;
        p.alvo = guardados.findIndex((t, i) => !usados.has(i) && Boolean(t.resgatado) === resgatado && serve(t, p.limpa));
        if (p.alvo >= 0) usados.add(p.alvo);
      }
    }
  }
  const titulos = [...guardados];
  const detalhes = [];
  let proximo = titulos.length;
  for (const { limpa, posicao, alvo } of prontas) {
    let k = alvo;
    const antes = guardados[alvo];
    if (antes) {
      titulos[k] = { ...antes, ...limpa, id: antes.id };
      // A linha nova não traz a taxa extra: a antiga não vale mais.
      if (limpa.adicional === undefined) delete titulos[k].adicional;
    } else {
      let id;
      do { proximo += 1; id = `t${proximo}`; } while (titulos.some((t) => t.id === id));
      k = titulos.push({ id, ...limpa }) - 1;
    }
    try { validarTitulos([titulos[k]]); } catch (erro) { throw new Error(erro.message.replace(/^Título 1:/, `Título ${posicao}:`)); }
    const resgatado = antes ? undefined : guardados.find((t, i) => t.resgatado && !usados.has(i) && parecido(t, limpa));
    const codigoRepetido = !antes && guardados.some((t) => comCodigo(t, limpa) && normal(t.codigo) === normal(limpa.codigo)
      && mesmoBanco(t, limpa) && t.inicio !== limpa.inicio);
    detalhes.push({ acao: antes ? 'atualiza' : 'novo', ...(antes && { antes }), depois: titulos[k], codigoRepetido,
      confirmar: aConfirmar(antes, titulos[k], resgatado) });
  }
  const quantos = (acao) => detalhes.filter((d) => d.acao === acao).length;
  return { titulos: titulos.length ? validarTitulos(titulos) : titulos, novos: quantos('novo'), atualizados: quantos('atualiza'), detalhes };
}
