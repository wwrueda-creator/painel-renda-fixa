// Contas do painel, sem nada de tela. Datas no formato 'AAAA-MM-DD'.
import { REGRAS } from './regras.js';

const UM_DIA = 86400000;
const tempo = (data) => Date.parse(`${data}T00:00:00Z`);
const centavos = (valor) => Math.round((valor + Number.EPSILON) * 100) / 100;
const emAno = (du) => du / REGRAS.calendario.diasUteisNoAno;

export const diasCorridos = (inicio, fim) => Math.round((tempo(fim) - tempo(inicio)) / UM_DIA);

// Faixa de datas aceita pelo painel (evita ano digitado errado).
export const DATA_MINIMA = '2000-01-01';
export const DATA_MAXIMA = '2100-12-31';
export const dataValida = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= DATA_MINIMA && d <= DATA_MAXIMA
  && !Number.isNaN(tempo(d)) && new Date(tempo(d)).toISOString().startsWith(d);

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(ano, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function diaUtil(t, pascoaDoAno) {
  const d = new Date(t);
  if (d.getUTCDay() === 0 || d.getUTCDay() === 6) return false;
  const mesDia = d.toISOString().slice(5, 10);
  const { feriadosFixos, feriadosDesde } = REGRAS.calendario;
  if (feriadosFixos.includes(mesDia) && d.getUTCFullYear() >= (feriadosDesde.anos[mesDia] ?? 0)) return false;
  // Carnaval (2 dias), Sexta-feira Santa e Corpus Christi, contados a partir da Páscoa.
  return ![-48, -47, -2, 60].some((n) => pascoaDoAno + n * UM_DIA === t);
}

// Calendário montado uma vez só: todas as datas úteis e quantas vêm antes de cada dia.
let calendario;
function montarCalendario() {
  if (calendario) return calendario;
  const primeiro = tempo(DATA_MINIMA), ultimo = tempo(DATA_MAXIMA) + 400 * UM_DIA;
  const uteis = [], antes = [], pascoas = {};
  for (let t = primeiro; t <= ultimo; t += UM_DIA) {
    antes.push(uteis.length);
    const ano = new Date(t).getUTCFullYear();
    pascoas[ano] ??= pascoa(ano);
    if (diaUtil(t, pascoas[ano])) uteis.push(new Date(t).toISOString().slice(0, 10));
  }
  calendario = { primeiro, uteis, antes };
  return calendario;
}
function posicaoNoCalendario(data) {
  const { primeiro, antes } = montarCalendario();
  return antes[Math.min(Math.max(Math.round((tempo(data) - primeiro) / UM_DIA), 0), antes.length - 1)];
}

// Conta o dia inicial e não conta o final.
export const diasUteis = (inicio, fim) => Math.max(posicaoNoCalendario(fim) - posicaoNoCalendario(inicio), 0);

export function proximoDiaUtil(data, quantos = 1) {
  const { uteis } = montarCalendario();
  const amanha = new Date(tempo(data) + UM_DIA).toISOString().slice(0, 10);
  return uteis[posicaoNoCalendario(amanha) + quantos - 1];
}

// Mesmo dia, tantos meses depois (no fim do mês, o último dia que existir).
export function somarMeses(data, meses) {
  const [ano, mes, dia] = data.split('-').map(Number);
  const ultimo = new Date(Date.UTC(ano, mes - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + meses, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

export const aliquotaIR = (dias) => REGRAS.ir.faixas.find((f) => dias <= f.ateDias).aliquota;

export const aliquotaIOF = (dias) => (dias >= 30 ? 0 : REGRAS.iof.porDia[Math.max(dias, 1) - 1]);

export const brutoPrefixado = (aplicado, taxaAno, du) => aplicado * (1 + taxaAno) ** emAno(du);

// Serve para CDI e Selic, supondo a taxa anual constante no período.
export function brutoPosFixado(aplicado, taxaAno, percentual, du) {
  const diaria = (1 + taxaAno) ** emAno(1) - 1;
  return aplicado * (1 + diaria * percentual) ** du;
}

export const brutoIPCA = (aplicado, ipcaAno, taxaAno, du) =>
  aplicado * ((1 + ipcaAno) * (1 + taxaAno)) ** emAno(du);

// Imposto e líquido de um resgate na data informada. Não desconta a custódia do Tesouro.
export function resultado({ tipo, aplicado, bruto, inicio, data, emissao = inicio }) {
  const dias = diasCorridos(inicio, data);
  const ganho = Math.max(bruto - aplicado, 0);
  const iof = REGRAS.iof.isentos.includes(tipo) ? 0 : centavos(ganho * aliquotaIOF(dias));
  let aliquota = aliquotaIR(dias);
  if (tipo === 'LCI' || tipo === 'LCA') {
    aliquota = emissao <= REGRAS.lciLca.isentasSeEmitidasAte ? 0 : REGRAS.lciLca.aliquotaDepois;
  }
  const ir = centavos((ganho - iof) * aliquota);
  return { bruto: centavos(bruto), iof, ir, aliquota, liquido: centavos(bruto - iof - ir) };
}

export function custodiaAnual({ tesouroSelic = 0, outros = 0 }) {
  const { aoAno, isencaoSelic } = REGRAS.custodiaTesouro;
  return (Math.max(tesouroSelic - isencaoSelic, 0) + outros) * aoAno;
}

// "Banco Beta", "BANCO BETA" e "Banco Béta S.A." são o mesmo banco.
export function chaveBanco(nome) {
  const simples = String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const semSA = simples.replace(/[\s,-]+s\s*[./]?\s*a\.?$/, '');
  return (semSA && semSA !== 'banco' ? semSA : simples).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function fgc(titulos) {
  const { porInstituicao: limite, tetoGlobal, cobertos } = REGRAS.fgc;
  const bancos = new Map();
  for (const t of titulos) {
    if (!cobertos.includes(t.tipo)) continue;
    const chave = chaveBanco(t.instituicao);
    const banco = bancos.get(chave) ?? { nome: t.instituicao, valor: 0 };
    banco.valor = centavos(banco.valor + t.valor);
    bancos.set(chave, banco);
  }
  const porInstituicao = Object.fromEntries([...bancos.values()].map((b) => [b.nome, b.valor]));
  const valores = Object.values(porInstituicao);
  return {
    porInstituicao,
    acimaDoLimite: Object.keys(porInstituicao).filter((i) => porInstituicao[i] > limite),
    acimaDoTetoGlobal: valores.reduce((soma, v) => soma + Math.min(v, limite), 0) > tetoGlobal,
  };
}

// Bancos que hoje estão dentro do limite, mas passam dele em algum vencimento (projeção).
function fgcNoVencimento(titulos, indices, jaAcima) {
  const { porInstituicao: limite, cobertos } = REGRAS.fgc;
  const bancos = new Map();
  for (const t of titulos.filter((o) => cobertos.includes(o.tipo))) {
    const chave = chaveBanco(t.instituicao);
    bancos.set(chave, [...(bancos.get(chave) ?? []), t]);
  }
  const acima = new Set(jaAcima.map(chaveBanco));
  return [...bancos].filter(([chave]) => !acima.has(chave)).flatMap(([, lista]) => {
    const maior = lista.map(({ vencimento: data }) => ({ data, valor: aplicadoEm(lista, data, indices) }))
      .reduce((a, b) => (b.valor > a.valor ? b : a));
    return maior.valor > limite ? [{ instituicao: lista[0].instituicao, ...maior }] : [];
  });
}

// Soma só o que ainda está aplicado naquele dia.
const aplicadoEm = (lista, data, indices) => centavos(lista.reduce((s, t) =>
  s + (t.inicio <= data && t.vencimento >= data ? brutoEm(t, data, indices) : 0), 0));

// Teto global projetado: em cada vencimento, soma os bancos (cada um só até o limite). Devolve o maior, se passar.
function tetoNoVencimento(titulos, indices) {
  const { porInstituicao: limite, tetoGlobal, cobertos } = REGRAS.fgc;
  const lista = titulos.filter((t) => cobertos.includes(t.tipo));
  const bancos = [...new Set(lista.map((t) => chaveBanco(t.instituicao)))]
    .map((chave) => lista.filter((t) => chaveBanco(t.instituicao) === chave));
  const maior = lista.map(({ vencimento: data }) => ({
    data, valor: centavos(bancos.reduce((s, b) => s + Math.min(aplicadoEm(b, data, indices), limite), 0)),
  })).reduce((a, b) => (b.valor > a.valor ? b : a), { valor: 0 });
  return maior.valor > tetoGlobal ? maior : null;
}

export function situacaoVencimento(vencimento, hoje) {
  const dias = diasCorridos(hoje, vencimento);
  let situacao = 'em dia';
  if (dias < 0) situacao = 'vencido';
  else if (dias <= REGRAS.avisoVencimentoDias) situacao = 'vence logo';
  return { dias, situacao };
}

// Compara na mesma data: ficar até o vencimento ou resgatar hoje e reaplicar.
export function manterOuTrocar({ hoje, dataCompra = hoje, vencimento, liquidoNoVencimento, liquidoHoje, oferta }) {
  const novo = resultado({
    tipo: oferta.tipo,
    aplicado: liquidoHoje,
    bruto: oferta.brutoAte(liquidoHoje),
    inicio: dataCompra,
    emissao: oferta.emissao ?? dataCompra,
    data: vencimento,
  });
  return {
    manter: liquidoNoVencimento,
    trocar: novo.liquido,
    diferenca: centavos(novo.liquido - liquidoNoVencimento),
  };
}

// ---------- Contas da carteira ----------

const mesSeguinte = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1)).toISOString().slice(0, 7);

// Guarda o valor acumulado dia a dia, para não refazer a conta a cada ponto do gráfico.
const memoria = new WeakMap();
function acumulado(indices, chave, inicial, inicio, du, passo) {
  if (!memoria.has(indices)) memoria.set(indices, new Map());
  const guardado = memoria.get(indices);
  if (!guardado.has(chave)) guardado.set(chave, [inicial]);
  const valores = guardado.get(chave);
  const { uteis } = montarCalendario();
  const primeiro = posicaoNoCalendario(inicio);
  while (valores.length <= du) valores.push(passo(valores.at(-1), uteis[primeiro + valores.length - 1]));
  return valores[du];
}

// Com histórico, usa o que aconteceu em cada dia; sem ele, a taxa anual atual.
export function brutoEm(t, data, indices) {
  const du = diasUteis(t.inicio, data);
  if (t.indexador === 'pre') return brutoPrefixado(t.aplicado, t.taxa, du);
  if (t.indexador === 'ipca') {
    if (!indices.ipcaMensal) return brutoIPCA(t.aplicado, indices.ipca, t.taxa, du);
    const inflacao = acumulado(indices, `ipca|${t.inicio}`, 1, t.inicio, du, (fator, dia) => {
      const mes = dia.slice(0, 7);
      const doMes = indices.ipcaMensal[mes];
      if (doMes === undefined) return fator * (1 + indices.ipca) ** emAno(1);
      return fator * (1 + doMes) ** (1 / diasUteis(`${mes}-01`, `${mesSeguinte(mes)}-01`));
    });
    return t.aplicado * inflacao * (1 + t.taxa) ** emAno(du);
  }
  // Taxa extra somada ao índice (ex.: Selic + 0,05% ao ano).
  const extra = (1 + (t.adicional ?? 0)) ** emAno(du);
  const historico = indices[`${t.indexador}Diario`];
  if (!historico) return brutoPosFixado(t.aplicado, indices[t.indexador], t.taxa, du) * extra;
  const atual = (1 + indices[t.indexador]) ** emAno(1) - 1;
  return acumulado(indices, `${t.indexador}|${t.taxa}|${t.aplicado}|${t.inicio}`, t.aplicado, t.inicio, du,
    (valor, dia) => valor * (1 + (historico[dia] ?? atual) * t.taxa)) * extra;
}

// Títulos cujas contas o painel não sabe fazer. Devolve o motivo, ou null.
export function naoSuportado(t) {
  const nome = String(t?.nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!String(t?.tipo ?? '').startsWith('Tesouro') && !nome.includes('tesouro')) return null;
  // Juros semestrais também abreviado: "Juros Sem.", "J. Semest.", "Cupom Sem.".
  if (!/semes|\b(j|jur|juros|cupom|cupons)\.?\s*sem\b(?!\s+juros)|renda\s*(\+|mais)|educa\s*(\+|mais)/.test(nome)) return null;
  return 'o painel não calcula Tesouro com juros semestrais, Renda+ nem Educa+';
}

// Mais de 3 dias úteis sem atualizar.
export const dadoVelho = (data, hoje) => diasUteis(data, hoje) > 3;

// Valor de mercado do Tesouro hoje: preço oficial ou extrato, o que for mais recente (empate: extrato).
function valorDeMercado(t, data, indices) {
  // Título não suportado nunca usa o preço de outro título.
  const preco = naoSuportado(t) ? undefined : indices.precos?.titulos?.[`${t.tipo}|${t.vencimento}`];
  const doExtrato = t.valorExtrato && data >= t.dataExtrato ? { data: t.dataExtrato, valor: t.valorExtrato } : null;
  const oficial = preco && t.quantidade && indices.precos.data >= t.inicio && data >= indices.precos.data
    ? { data: indices.precos.data, valor: centavos(preco * t.quantidade) } : null;
  const usarOficial = oficial && (!doExtrato || oficial.data > doExtrato.data);
  // Preço muito longe do esperado: o título guardado pode ser outro (juros semestrais) ou a quantidade está errada.
  let esperado = ['Tesouro IPCA+', 'Tesouro Prefixado'].includes(t.tipo) ? t.valorExtrato : undefined;
  // Selic só cresce: compara com o extrato (ou o aplicado) corrigido pela própria Selic até a data do preço.
  if (usarOficial && t.tipo === 'Tesouro Selic') {
    const base = t.valorExtrato ? { ...t, aplicado: t.valorExtrato, inicio: t.dataExtrato } : t;
    esperado = base.inicio < oficial.data ? brutoEm(base, oficial.data, indices) : base.aplicado;
  }
  const longe = Boolean(usarOficial && esperado && Math.abs(oficial.valor / esperado - 1) > REGRAS.diferencaMaximaPreco);
  if (usarOficial && !longe) return { ...oficial, origem: 'preço oficial' };
  return doExtrato ? { ...doExtrato, origem: 'extrato', ...(longe && { precoRecusado: true }) }
    : longe ? { precoRecusado: true } : null;
}

export const rendimentoAoAno = (aplicado, liquido, dias) =>
  (dias > 0 ? (liquido / aplicado) ** (365 / dias) - 1 : 0);

// Rendimento ao ano para comparar; null quando ainda é cedo.
export const anual = (aplicado, liquido, dias) =>
  (dias >= REGRAS.diasMinimosParaAnualizar ? rendimentoAoAno(aplicado, liquido, dias) : null);

const ehTesouro = (t) => t.tipo.startsWith('Tesouro');
const menor = (a, b) => (a < b ? a : b);
// Valor médio de quem cresce em ritmo constante de "a" até "b" (média logarítmica).
const valorMedio = (a, b) => (Math.abs(b - a) < 0.01 ? a : (b - a) / Math.log(b / a));

// Valor de cada título em uma data (sem crescer depois do vencimento).
// A custódia do Tesouro é uma estimativa: 0,20% ao ano sobre o valor médio do período, proporcional aos dias.
// Com "mercado", o Tesouro em aberto usa o preço oficial ou o do extrato.
function posicoes(titulos, data, indices, mercado = false) {
  const fontes = titulos.map((t) => {
    if (!mercado || data >= t.vencimento) return null;
    if (ehTesouro(t)) return valorDeMercado(t, data, indices);
    // CDB, LCI e LCA: vale o número que o banco mostrou no último extrato.
    return t.valorExtrato && data >= t.dataExtrato ? { origem: 'extrato', data: t.dataExtrato, valor: t.valorExtrato } : null;
  });
  const brutos = titulos.map((t, k) => {
    if (fontes[k]?.valor) return fontes[k].valor;
    return data > t.inicio ? brutoEm(t, menor(data, t.vencimento), indices) : t.aplicado;
  });
  const medios = titulos.map((t, k) => valorMedio(t.aplicado, brutos[k]));
  const selic = titulos.reduce((s, t, k) => s + (t.tipo === 'Tesouro Selic' ? medios[k] : 0), 0);
  const parteCobradaSelic = selic > 0 ? Math.max(selic - REGRAS.custodiaTesouro.isencaoSelic, 0) / selic : 0;
  return titulos.map((t, k) => {
    const fim = menor(data, t.vencimento);
    const r = resultado({ tipo: t.tipo, aplicado: t.aplicado, bruto: brutos[k], inicio: t.inicio, data: fim, emissao: t.emissao });
    let custodia = 0;
    if (ehTesouro(t)) {
      const base = t.tipo === 'Tesouro Selic' ? medios[k] * parteCobradaSelic : medios[k];
      const anual = base * REGRAS.custodiaTesouro.aoAno;
      custodia = centavos(anual * Math.max(diasCorridos(t.inicio, fim), 0) / 365);
    }
    return { ...r, custodia, liquido: centavos(r.liquido - custodia), fonte: fontes[k]?.valor ? fontes[k] : null,
      precoRecusado: Boolean(fontes[k]?.precoRecusado) };
  });
}

const encerrado = (t, hoje) => Boolean(t.resgatado) || t.vencimento < hoje;

const NOMES = { tipo: 'o tipo', aplicado: 'o valor aplicado', inicio: 'a data da aplicação', vencimento: 'o vencimento', indexador: 'o rendimento', taxa: 'a taxa', juros: 'saber se paga juros semestrais' };
const juntar = (lista) => (lista.length > 1 ? `${lista.slice(0, -1).join(', ')} e ${lista.at(-1)}` : lista[0]);
const falta = (lista) => `falta${lista.length > 1 ? 'm' : ''} ${juntar(lista)}`;

// Título com dados faltando: só o que dá para saber. O que não dá fica null, com o motivo. Nada é suposto.
export function parcial(t, hoje, indices) {
  const motivos = {};
  const semDado = (...campos) => campos.filter((c) => (c === 'juros'
    ? ['Tesouro IPCA+', 'Tesouro Prefixado'].includes(t.tipo) && t.juros !== false : t[c] === undefined)).map((c) => NOMES[c]);
  const encerrada = Boolean(t.vencimento) && t.vencimento < hoje;
  const ate = t.vencimento ? menor(hoje, t.vencimento) : hoje;
  const conhecido = { ...t, quantidade: semDado('juros').length ? undefined : t.quantidade };
  // Bruto: preço oficial ou extrato; sem eles, a estimativa pela taxa, se houver tudo para isso.
  const mercado = t.tipo && t.vencimento && ate < t.vencimento ? valorDeMercado(conhecido, hoje, indices) : null;
  const doExtrato = t.valorExtrato && !(t.dataExtrato > hoje) ? { origem: 'extrato', data: t.dataExtrato, valor: t.valorExtrato } : null;
  const fonte = mercado?.valor ? mercado : doExtrato;
  const paraEstimar = semDado('tipo', 'aplicado', 'inicio', 'indexador', 'taxa', 'juros');
  let bruto = null, origem = null;
  if (fonte) [bruto, origem] = [fonte.valor, fonte.data ? `${fonte.origem} de ${fonte.data.split('-').reverse().join('/')}` : `${fonte.origem} sem data`];
  else if (!paraEstimar.length) [bruto, origem] = [centavos(ate > t.inicio ? brutoEm(t, ate, indices) : t.aplicado), 'estimativa'];
  else motivos.bruto = `${falta(['o valor no extrato'])}, ou ${falta(paraEstimar)}`;
  // Imposto, custódia e líquido no dia pedido, a partir de um valor bruto.
  const conta = (valor, data) => {
    const r = resultado({ tipo: t.tipo, aplicado: t.aplicado, bruto: valor, inicio: t.inicio, data, emissao: t.emissao });
    const custodia = !ehTesouro(t) ? 0 : centavos(Math.max(valorMedio(t.aplicado, valor) - (t.tipo === 'Tesouro Selic' ? REGRAS.custodiaTesouro.isencaoSelic : 0), 0)
      * REGRAS.custodiaTesouro.aoAno * Math.max(diasCorridos(t.inicio, data), 0) / 365);
    return { imposto: centavos(r.ir + r.iof), custodia, liquido: centavos(r.liquido - custodia) };
  };
  const paraImposto = semDado('tipo', 'aplicado', 'inicio');
  const deHoje = bruto !== null && !paraImposto.length ? conta(bruto, ate) : { imposto: null, custodia: null, liquido: null };
  if (deHoje.liquido === null) motivos.imposto = motivos.liquido = bruto === null ? motivos.bruto : falta(paraImposto);
  const paraProjetar = semDado('tipo', 'aplicado', 'inicio', 'vencimento', 'indexador', 'taxa', 'juros');
  const noVencimento = !paraProjetar.length && t.vencimento > t.inicio ? conta(centavos(brutoEm(t, t.vencimento, indices)), t.vencimento).liquido : null;
  if (noVencimento === null) motivos.noVencimento = paraProjetar.length ? falta(paraProjetar) : 'o vencimento está antes da aplicação';
  return {
    ...t, bruto, fonte: origem, ...deHoje, noVencimento, motivos,
    aplicado: t.aplicado ?? null,
    ganho: deHoje.liquido === null ? null : centavos(deHoje.liquido - t.aplicado),
    venc: t.vencimento ? situacaoVencimento(t.vencimento, hoje) : null,
    encerrado: encerrada,
  };
}

// Linha do gráfico de um título incompleto. Sem a data da aplicação (ou sem líquido) não há linha.
export function linhaParcial(p, hoje, indices) {
  if (p.liquido === null || p.inicio >= hoje) return null;
  // Com estimativa pela taxa, o caminho mês a mês; com valor do extrato, só o começo e o valor conhecido.
  if (p.fonte === 'estimativa') return serie({ ...p, vencimento: p.vencimento ?? DATA_MAXIMA }, hoje, indices);
  return [[p.inicio, 0], [p.vencimento ? menor(hoje, p.vencimento) : hoje, centavos((p.liquido / p.aplicado - 1) * 100)]];
}

// Tudo o que está em aberto. Sem o valor aplicado no arquivo, entra o valor atual do extrato, contado à parte.
function somaInvestida(abertas, parciais) {
  const doExtrato = parciais.filter((l) => l.aplicado === null && l.valorExtrato);
  const soma = (lista, f) => centavos(lista.reduce((s, l) => s + f(l), 0));
  return {
    total: soma([...abertas, ...parciais], (l) => l.aplicado ?? l.valorExtrato ?? 0),
    titulos: abertas.length + parciais.length,
    doExtrato: { quantos: doExtrato.length, valor: soma(doExtrato, (l) => l.valorExtrato) },
    semValor: parciais.filter((l) => l.aplicado === null && !l.valorExtrato).length,
  };
}

export function carteira(titulos, hoje, indices, incompletos = []) {
  const ordenados = [...titulos].sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const abertos = ordenados.filter((t) => !encerrado(t, hoje));
  const agora = posicoes(abertos, hoje, indices, true);
  const montar = (t, noDia, fim, ate) => ({
    ...t,
    hoje: noDia,
    fim,
    ganho: centavos(noDia.liquido - t.aplicado),
    dias: Math.max(diasCorridos(t.inicio, menor(ate, t.vencimento)), 0),
    venc: situacaoVencimento(t.vencimento, hoje),
    encerrado: encerrado(t, hoje),
    futura: t.inicio > hoje,
    problema: naoSuportado(t),
  });
  const linhas = ordenados.map((t) => {
    if (encerrado(t, hoje)) {
      // Já saiu da carteira: a conta é só uma estimativa do que valia na saída.
      const saida = t.resgatado ? menor(t.resgatado, hoje) : hoje;
      const [p] = posicoes([t], saida, indices);
      return montar(t, p, p, saida);
    }
    // No vencimento deste título; a isenção do Selic considera os que ainda estarão abertos.
    const juntos = abertos.filter((o) => o === t || (o.vencimento >= t.vencimento && o.inicio < t.vencimento));
    return montar(t, agora[abertos.indexOf(t)], posicoes(juntos, t.vencimento, indices)[juntos.indexOf(t)], hoje);
  });
  const abertas = linhas.filter((l) => !l.encerrado);
  const parciais = incompletos.map((t) => parcial(t, hoje, indices));
  // Nos totais entram os incompletos que já têm líquido; os demais são contados à parte.
  const comLiquido = parciais.filter((l) => !l.encerrado && l.liquido !== null);
  const semLiquido = parciais.filter((l) => !l.encerrado && l.liquido === null);
  const soma = (f, g) => centavos(abertas.reduce((s, l) => s + f(l), 0) + comLiquido.reduce((s, l) => s + g(l), 0));
  const garantia = fgc([...abertas.map((l) => ({ tipo: l.tipo, instituicao: l.emissor ?? l.instituicao, valor: l.hoje.bruto })),
    ...parciais.filter((l) => !l.encerrado).map((l) => ({ tipo: l.tipo, instituicao: l.emissor ?? l.instituicao ?? 'Não informada', valor: l.bruto ?? l.aplicado ?? 0 }))]);
  return {
    linhas,
    abertas,
    // Quantos entram nos totais: zero quer dizer que não há o que somar.
    calculados: abertas.length + comLiquido.length,
    encerradas: linhas.filter((l) => l.encerrado),
    totais: {
      aplicado: soma((l) => l.aplicado, (l) => l.aplicado),
      bruto: soma((l) => l.hoje.bruto, (l) => l.bruto),
      imposto: soma((l) => l.hoje.ir + l.hoje.iof, (l) => l.imposto),
      custodia: soma((l) => l.hoje.custodia, (l) => l.custodia),
      liquido: soma((l) => l.hoje.liquido, (l) => l.liquido),
      noVencimento: soma((l) => l.fim.liquido, (l) => l.noVencimento ?? 0),
    },
    parciais,
    investido: somaInvestida(abertas, parciais.filter((l) => !l.encerrado)),
    foraDoTotal: {
      quantos: semLiquido.length,
      aplicado: centavos(semLiquido.reduce((s, l) => s + (l.aplicado ?? 0), 0)),
      bruto: centavos(semLiquido.reduce((s, l) => s + (l.bruto ?? 0), 0)),
    },
    fgc: garantia,
    fgcVencimento: fgcNoVencimento(abertos.map(doEmissor), indices, garantia.acimaDoLimite),
    fgcTetoVencimento: garantia.acimaDoTetoGlobal ? null : tetoNoVencimento(abertos.map(doEmissor), indices),
  };
}

// Resumo curto: o que vence nos próximos dias e, se nada vencer, o próximo da fila.
export function proximos(abertas) {
  const ordenadas = [...abertas].sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const itens = ordenadas.filter((l) => l.venc.dias <= REGRAS.avisoVencimentoDias);
  return { itens, proximo: ordenadas[0] ?? null };
}

// Venceram há pouco (sem resgate marcado): o total caiu e o dinheiro deve ter caído na conta.
export const venceuHaPouco = (encerradas) =>
  encerradas.filter((l) => !l.resgatado && -l.venc.dias <= REGRAS.venceuHaPoucoDias);

// Valores que o banco mostrou ao longo do tempo: extratos antigos e o atual.
const extratos = (t) => new Map([...(t.historico ?? []), ...(t.valorExtrato && t.dataExtrato ? [{ data: t.dataExtrato, valor: t.valorExtrato }] : [])]
  .map((p) => [p.data, p.valor]));

// Pontos [data, rendimento líquido acumulado em %] no fim de cada mês, em cada extrato e hoje.
export function serie(t, hoje, indices, todos = [t]) {
  const fim = menor(hoje, t.vencimento);
  const datas = new Set();
  const d = new Date(tempo(t.inicio));
  for (let mes = d.getUTCMonth() + 1; ; mes += 1) {
    const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), mes, 0)).toISOString().slice(0, 10);
    if (ultimoDia >= fim) break;
    if (ultimoDia > t.inicio) datas.add(ultimoDia);
  }
  if (fim > t.inicio) datas.add(fim);
  const vistos = extratos(t);
  for (const data of vistos.keys()) if (data > t.inicio && data <= fim) datas.add(data);
  // A isenção do Selic é dividida com os outros títulos que estavam na carteira em cada data (como na tabela).
  const naCarteira = (data) => todos.filter((o) => o === t || (data === hoje ? !encerrado(o, hoje)
    : o.inicio < data && o.vencimento >= data && !(o.resgatado && o.resgatado <= data)));
  return [[t.inicio, 0], ...[...datas].sort().map((data) => {
    const doBanco = vistos.get(data);
    const juntos = naCarteira(data).map((o) => (o === t && doBanco ? { ...o, valorExtrato: doBanco, dataExtrato: data, quantidade: undefined } : o));
    const k = naCarteira(data).indexOf(t);
    return [data, (posicoes(juntos, data, indices, data === fim || Boolean(doBanco))[k].liquido / t.aplicado - 1) * 100];
  })];
}

// A referência de todos: um CDB de 100% do CDI aplicado na mesma data, já sem o imposto.
const referencia = (inicio) => ({ id: 'cdi', nome: 'CDI', tipo: 'CDB', aplicado: 10000, inicio, vencimento: DATA_MAXIMA, indexador: 'cdi', taxa: 1 });
export const serieCDI = (inicio, hoje, indices) => serie(referencia(inicio), hoje, indices);

// Ganho líquido do título como porcentagem do ganho líquido da referência (100 = igual ao CDI).
export function contraCDI(aplicado, liquido, inicio, data, indices) {
  if (!inicio || liquido === null || !aplicado || diasCorridos(inicio, data) < REGRAS.diasMinimosParaAnualizar) return null;
  const ref = referencia(inicio);
  const bruto = brutoEm(ref, data, indices);
  const ganho = resultado({ tipo: 'CDB', aplicado: ref.aplicado, bruto, inicio, data }).liquido / ref.aplicado - 1;
  return ganho > 0 ? ((liquido / aplicado - 1) / ganho) * 100 : null;
}

// A linha do título (rendimento líquido acumulado) vista como porcentagem do CDI em cada data.
// "ate" é a data do último valor conhecido: depois dela não há o que comparar.
export const evolucaoCDI = (pontos, aplicado, inicio, indices, ate = DATA_MAXIMA) => pontos
  .filter(([data]) => data <= ate)
  .map(([data, v]) => [data, contraCDI(aplicado, aplicado * (1 + v / 100), inicio, data, indices)])
  .filter(([, v]) => v !== null);

// Em reais: líquido do título menos o que a referência teria deixado.
export function acimaDoCDI(aplicado, liquido, inicio, data, indices) {
  if (!inicio || liquido === null || !aplicado) return null;
  const ref = referencia(inicio);
  const r = resultado({ tipo: 'CDB', aplicado: ref.aplicado, bruto: brutoEm(ref, data, indices), inicio, data });
  return liquido - aplicado * (r.liquido / ref.aplicado);
}

// Quanto uma LCI ou LCA nova (com o IR dela) precisa render para empatar com um CDB de taxa "cdb".
export const equivalenteIsento = (cdb, dias) => (cdb * (1 - aliquotaIR(dias))) / (1 - REGRAS.lciLca.aliquotaDepois);

// Decisões perto do vencimento ou de uma faixa menor de IR são avisadas com esta antecedência.
export const DIAS_DE_AVISO = 60;

// Próxima queda do IR, se faltar pouco: quantos dias, a nova alíquota e quanto ela poupa no ganho de hoje.
function quedaDoIR(a, hoje) {
  if (a.tipo === 'LCI' || a.tipo === 'LCA' || a.liquidez === false || !a.inicio || !a.imposto || a.bruto === null || a.aplicado === null) return null;
  const dias = diasCorridos(a.inicio, hoje);
  for (let falta = 1; falta <= DIAS_DE_AVISO; falta += 1) {
    const nova = aliquotaIR(dias + falta);
    if (nova < aliquotaIR(dias)) return { dias: falta, aliquota: nova, economia: centavos(Math.max(a.bruto - a.aplicado, 0) * (aliquotaIR(dias) - nova)) };
  }
  return null;
}

const ORDEM_DAS_ACOES = ['substituir', 'avaliar', 'naoRenovar', 'reserva', 'reaplicar', 'manter', 'semDados'];
function acaoPara(a, falta) {
  if (a.cdi === null) return 'semDados';
  const perto = falta !== null && falta <= DIAS_DE_AVISO;
  if (a.cdi > 99.5) return perto ? 'reaplicar' : 'manter';
  if (a.tipo === 'Tesouro Selic') return 'reserva';
  if (a.liquidez !== true || perto) return 'naoRenovar';
  // Vender IPCA+ ou Prefixado antes do vencimento pode dar perda: não se manda substituir.
  return ['Tesouro IPCA+', 'Tesouro Prefixado'].includes(a.tipo) ? 'avaliar' : 'substituir';
}

// Avaliação técnica da carteira, a partir dos itens de porInstituicao.
export function parecer(recebidos, hoje) {
  // Em carência ainda não há resgate.
  const itens = recebidos.map((a) => (a.carencia > hoje ? { ...a, liquidez: false } : a));
  const titulos = itens.map((item) => {
    const falta = item.vencimento ? diasCorridos(hoje, item.vencimento) : null;
    return { item, acao: acaoPara(item, falta), falta, ir: quedaDoIR(item, hoje) };
  }).sort((p, q) => ORDEM_DAS_ACOES.indexOf(p.acao) - ORDEM_DAS_ACOES.indexOf(q.acao) || (p.item.cdi ?? 0) - (q.item.cdi ?? 0));
  const soma = (lista, f) => lista.reduce((s, x) => s + (f(x) ?? 0), 0);
  const com = itens.filter((a) => a.cdi !== null);
  const aplicado = soma(com, (a) => a.aplicado), liquido = soma(com, (a) => a.liquido), acima = soma(com, (a) => a.acima);
  // A porcentagem usa o mesmo líquido de cada título: com extrato antigo, o imposto é o daquela data.
  const comparado = soma(com, (a) => a.liquidoComparado ?? a.liquido);
  const referenciaGanho = comparado - acima - aplicado;
  const total = soma(itens, (a) => a.bruto ?? a.aplicado);
  const fracao = (lista) => (total ? soma(lista, (a) => a.bruto ?? a.aplicado) / total : 0);
  const vencendo = titulos.filter((t) => t.falta !== null && t.falta <= DIAS_DE_AVISO).map((t) => t.item);
  const emissores = new Map();
  for (const a of itens) if (a.emissor) emissores.set(chaveBanco(a.emissor), [...(emissores.get(chaveBanco(a.emissor)) ?? []), a]);
  const maior = [...emissores.values()].map((lista) => ({ nome: lista[0].emissor, fracao: fracao(lista) })).sort((x, y) => y.fracao - x.fracao)[0] ?? null;
  return { titulos, geral: {
    aplicado: centavos(aplicado), liquido: centavos(liquido), acima: centavos(acima),
    comparado: centavos(comparado), cdi: referenciaGanho > 0 ? ((comparado - aplicado) / referenciaGanho) * 100 : null,
    desde: com.map((a) => a.inicio).sort()[0] ?? null,
    diario: fracao(itens.filter((a) => a.liquidez === true)),
    vencendo: { quantos: vencendo.length, fracao: fracao(vencendo) },
    maiorEmissor: maior,
  } };
}

// Caminho em ritmo constante entre dois valores conhecidos: não cria subida nem queda que não houve.
const entre = ([d0, v0], [d1, v1], data) => centavos(v0 * (v1 / v0) ** (d1 === d0 ? 1 : diasCorridos(d0, data) / diasCorridos(d0, d1)));

// Bruto de um título em um fim de mês passado. "deHoje" é o que o topo mostra, se o título segue em aberto.
function brutoPassado(t, data, hoje, indices, deHoje) {
  const conhecidos = [...extratos(t)].filter(([dia]) => dia >= t.inicio && dia <= hoje).sort(([a], [b]) => a.localeCompare(b));
  const antes = conhecidos.filter(([dia]) => dia <= data).at(-1);
  // Vale o extrato daquele mês.
  if (antes && antes[0].slice(0, 7) === data.slice(0, 7) && data < t.vencimento) return { bruto: antes[1], doExtrato: true };
  const depois = conhecidos.find(([dia]) => dia > data) ?? (deHoje && (conhecidos.length || deHoje.fonte) ? [hoje, deHoje.bruto] : null);
  const ate = menor(data, t.vencimento);
  if (ate <= t.inicio) return { bruto: t.aplicado, doExtrato: false };
  // Os dois lados iguais: o mês só repete o último extrato.
  if (depois) return { bruto: entre(antes ?? [t.inicio, t.aplicado], depois, ate), doExtrato: false, ...(antes?.[1] === depois[1] && { repetidoDe: antes[0] }) };
  // Depois do último valor conhecido, cresce pela taxa a partir dele.
  const base = antes ? { ...t, inicio: antes[0], aplicado: antes[1] } : t;
  return { bruto: centavos(brutoEm(base, ate, indices)), doExtrato: false };
}

// Patrimônio bruto em cada fim de mês e hoje. Hoje segue exatamente a regra do total do topo.
export function evolucaoPatrimonio(titulos, hoje, indices) {
  const primeiro = titulos.map((t) => t.inicio).sort()[0];
  if (!primeiro || primeiro >= hoje) return [];
  const datas = [];
  const d = new Date(tempo(primeiro));
  for (let mes = d.getUTCMonth() + 1; ; mes += 1) {
    const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), mes, 0)).toISOString().slice(0, 10);
    if (ultimoDia >= hoje) break;
    datas.push(ultimoDia);
  }
  const abertos = titulos.filter((t) => t.inicio <= hoje && !encerrado(t, hoje));
  const agora = posicoes(abertos, hoje, indices, true);
  const mes = (data, valores) => {
    const soma = (f) => centavos(valores.reduce((s, v) => s + f(v), 0));
    const aplicado = soma((v) => v.aplicado), bruto = soma((v) => v.bruto);
    const repetidos = valores.filter((v) => v.repetidoDe).map((v) => v.repetidoDe).sort();
    return { data, titulos: valores.length, doExtrato: valores.filter((v) => v.doExtrato).length, repetidos: repetidos.length,
      // Só há um mês a citar quando todos repetem o mesmo.
      repetidoDe: repetidos[0]?.slice(0, 7) === repetidos.at(-1)?.slice(0, 7) ? repetidos[0] ?? null : null, aplicado, bruto, ganho: centavos(bruto - aplicado) };
  };
  const passados = datas.map((data) => mes(data, titulos
    .filter((t) => t.inicio <= data && t.vencimento >= data && !(t.resgatado && t.resgatado <= data))
    .map((t) => ({ aplicado: t.aplicado, ...brutoPassado(t, data, hoje, indices, agora[abertos.indexOf(t)]) }))));
  const fontes = agora.map((p) => p.fonte).filter(Boolean);
  const atual = mes(hoje, abertos.map((t, k) => ({ aplicado: t.aplicado, bruto: agora[k].bruto, doExtrato: agora[k].fonte?.origem === 'extrato' })));
  // Valor de extrato ou preço velho: a data do mais antigo aparece na tela.
  return [...passados, { ...atual, oficial: fontes.filter((f) => f.origem === 'preço oficial').length,
    antigo: fontes.map((f) => f.data).filter((dia) => dadoVelho(dia, hoje)).sort()[0] ?? null }];
}

// Ganho e rendimento ao ano de um item de porInstituicao, na mesma data e com o mesmo líquido da comparação com o CDI.
export function doPeriodo({ aplicado, liquidoComparado, inicio, data }) {
  const dias = Math.max(diasCorridos(inicio, data), 0);
  return { ganho: centavos(liquidoComparado - aplicado), dias, aa: anual(aplicado, liquidoComparado, dias) };
}

// Um grupo por instituição onde o dinheiro está, com os títulos e as somas.
export function porInstituicao(dados, indices, hoje) {
  const item = (l, v) => {
    const data = v.data && v.data < hoje ? v.data : hoje;
    // Valor antigo (extrato ou preço) se compara com o CDI, e o imposto, daquela data, e não de hoje.
    const liquido = data < hoje && v.liquido !== null && v.bruto !== null && v.aplicado && l.inicio
      ? centavos(resultado({ tipo: l.tipo, aplicado: v.aplicado, bruto: v.bruto, inicio: l.inicio, data, emissao: l.emissao ?? l.inicio }).liquido
        // A custódia também conta só até aquela data (proporção dos dias).
        - (v.custodia ?? 0) * (diasCorridos(l.inicio, data) / diasCorridos(l.inicio, hoje)))
      : v.liquido;
    // Sem saber de quando é o valor, não há período para comparar.
    const semData = v.origem === 'extrato sem data';
    return { semData, id: l.id, nome: l.nome ?? 'Sem nome', instituicao: l.instituicao ?? 'Não informada', emissor: l.emissor ?? null, tipo: l.tipo ?? null,
      indexador: l.indexador, taxa: l.taxa, adicional: l.adicional, inicio: l.inicio ?? null, vencimento: l.vencimento ?? null,
      liquidez: l.liquidez, carencia: l.carencia, ...v, data, liquidoComparado: liquido, cdi: semData ? null : contraCDI(v.aplicado, liquido, l.inicio, data, indices),
      acima: semData ? null : acimaDoCDI(v.aplicado, liquido, l.inicio, data, indices) };
  };
  const itens = [
    ...dados.abertas.map((l) => item(l, { aplicado: l.aplicado, bruto: l.hoje.bruto, imposto: centavos(l.hoje.ir + l.hoje.iof),
      custodia: l.hoje.custodia, liquido: l.hoje.liquido, data: l.hoje.fonte?.data, origem: l.hoje.fonte?.origem ?? 'estimativa' })),
    ...dados.parciais.map((l, indice) => [l, indice]).filter(([l]) => !l.encerrado).map(([l, indice]) => item(l, { aplicado: l.aplicado, bruto: l.bruto, imposto: l.imposto,
      custodia: l.custodia, liquido: l.liquido, data: l.dataExtrato, origem: l.fonte, incompleto: true, indice })),
  ];
  const grupos = new Map();
  for (const i of itens) {
    const chave = chaveBanco(i.instituicao);
    if (!grupos.has(chave)) grupos.set(chave, { nome: i.instituicao, itens: [] });
    grupos.get(chave).itens.push(i);
  }
  const soma = (lista, campo) => centavos(lista.reduce((s, i) => s + (i[campo] ?? 0), 0));
  return [...grupos.values()].map((g) => ({ ...g, aplicado: soma(g.itens, 'aplicado'), bruto: soma(g.itens, 'bruto'),
    liquido: soma(g.itens, 'liquido'), temAplicado: g.itens.some((i) => i.aplicado !== null), temBruto: g.itens.some((i) => i.bruto !== null), semLiquido: g.itens.filter((i) => i.liquido === null).length }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

// O FGC garante por quem emitiu o título; sem essa informação, pela instituição onde está.
const doEmissor = (t) => (t.emissor ? { ...t, instituicao: t.emissor } : t);

// Limites para pegar taxa digitada errada (não são regra de imposto nem de taxa).
export const LIMITES_TAXA = { cdi: [0.5, 2], selic: [0.5, 2], pre: [0.01, 0.4], ipca: [0, 0.2] };

export function validarOferta(o) {
  const falha = (texto) => { throw new Error(texto); };
  if (typeof o?.instituicao !== 'string' || !o.instituicao.trim()) falha('Informe a instituição da oferta.');
  if (!['CDB', 'LCI', 'LCA'].includes(o.tipo)) falha('Tipo de oferta inválido.');
  if (!Object.hasOwn(LIMITES_TAXA, o.indexador)) falha('Rendimento da oferta inválido.');
  const [min, max] = LIMITES_TAXA[o.indexador];
  if (!(Number.isFinite(o.taxa) && o.taxa >= min && o.taxa <= max)) {
    falha(`Taxa fora do esperado. Para este rendimento, use um número entre ${Math.round(min * 100)} e ${Math.round(max * 100)}.`);
  }
  if (!dataValida(o.vencimento)) falha('Vencimento da oferta inválido.');
  if (o.digitadaEm !== undefined && !dataValida(o.digitadaEm)) falha('Data da oferta inválida.');
  return o;
}

// "Devo trocar?": cada título que ainda não venceu contra a oferta digitada.
export function compararOferta(linhas, oferta, hoje, indices) {
  const abertas = linhas.filter((l) => !l.resgatado && l.vencimento >= hoje);
  const dataCompra = proximoDiaUtil(hoje, REGRAS.lciLca.diasUteisAteACompra);
  const isenta = ['LCI', 'LCA'].includes(oferta.tipo);
  const aliquotaNova = isenta && dataCompra > REGRAS.lciLca.isentasSeEmitidasAte ? REGRAS.lciLca.aliquotaDepois : 0;
  const minimo = { LCI: REGRAS.prazoMinimo.lciSemIndice, LCA: REGRAS.prazoMinimo.lcaSemIndice }[oferta.tipo];
  return abertas.filter((l) => l.vencimento > hoje).map((l) => {
    const venceAntes = l.vencimento <= dataCompra;
    const comparavel = !venceAntes && oferta.vencimento >= l.vencimento;
    const r = comparavel ? manterOuTrocar({
      hoje,
      dataCompra,
      vencimento: l.vencimento,
      liquidoNoVencimento: l.fim.liquido,
      liquidoHoje: l.hoje.liquido,
      oferta: {
        tipo: oferta.tipo,
        emissao: dataCompra,
        brutoAte: (valor) => brutoEm({ ...oferta, aplicado: valor, inicio: dataCompra }, l.vencimento, indices),
      },
    }) : { manter: l.fim.liquido, trocar: null, diferenca: null };
    const emCarencia = l.carencia > hoje;
    const semResgate = l.liquidez === false || emCarencia;
    const comum = { id: l.id, semResgate, nome: l.nome, instituicao: l.instituicao, vencimento: l.vencimento, ...r, comparavel, venceAntes, dataCompra,
      aliquota: isenta ? aliquotaNova : null };
    if (venceAntes) return { ...comum, avisos: [`vence antes de dar para trocar (a compra da oferta só seria em ${dataCompra.split('-').reverse().join('/')})`] };
    const avisos = [];
    if (!comparavel) avisos.push('a oferta acaba antes deste título: não dá para comparar direto, porque não se sabe quanto o dinheiro renderia depois');
    if (emCarencia) avisos.push(`em carência até ${l.carencia.split('-').reverse().join('/')}: ainda não dá para resgatar`);
    if (l.liquidez === false) avisos.push('este título não permite resgate antecipado');
    if (l.liquidez === undefined && !emCarencia) avisos.push('não se sabe se este título permite resgate antecipado: confira no banco');
    if (l.tipo === 'Tesouro IPCA+' || l.tipo === 'Tesouro Prefixado') avisos.push('o preço de venda antes do vencimento varia');
    if (comparavel && oferta.vencimento !== l.vencimento) avisos.push('o prazo da oferta é diferente do prazo deste título');
    if (aliquotaNova) avisos.push(`considerando a compra em ${dataCompra.split('-').reverse().join('/')} (próximo dia útil), já com IR de ${Math.round(aliquotaNova * 100)}%`);
    if (minimo && oferta.vencimento < somarMeses(dataCompra, minimo)) avisos.push(`prazo menor que o mínimo de ${minimo} meses para ${oferta.tipo}`);
    const banco = chaveBanco(oferta.instituicao);
    const outros = abertas.filter((o) => o.id !== l.id && chaveBanco(o.emissor ?? o.instituicao) === banco && REGRAS.fgc.cobertos.includes(o.tipo));
    const jaNoBanco = outros.reduce((s, o) => s + o.hoje.bruto, 0);
    const limite = REGRAS.fgc.porInstituicao;
    if (centavos(jaNoBanco + l.hoje.liquido) > limite) avisos.push(`passaria do limite do FGC em ${oferta.instituicao}`);
    else if (oferta.vencimento > dataCompra) {
      // Projeção: o dinheiro trocado cresce até o vencimento da oferta, junto com o que continua no banco.
      const nova = { ...oferta, aplicado: l.hoje.liquido, inicio: dataCompra };
      const datas = [...outros.map((o) => o.vencimento).filter((d) => d > dataCompra && d < oferta.vencimento), oferta.vencimento].sort();
      const passa = datas.find((d) => centavos(brutoEm(nova, d, indices) + aplicadoEm(outros, d, indices)) > limite);
      if (passa) avisos.push(`pode passar do limite do FGC em ${oferta.instituicao} até ${passa.split('-').reverse().join('/')} (projeção)`);
    }
    return { ...comum, avisos };
  });
}

const TIPOS = ['CDB', 'LCI', 'LCA', 'Tesouro Selic', 'Tesouro IPCA+', 'Tesouro Prefixado'];
// Nomes dos campos como a pessoa os vê na tela.
const CAMPOS = { id: 'identificação', nome: 'nome', instituicao: 'instituição', tipo: 'tipo', indexador: 'rendimento', aplicado: 'aplicado',
  taxa: 'taxa', adicional: 'taxa extra', inicio: 'data da aplicação', vencimento: 'vencimento', emissao: 'data de emissão', liquidez: 'resgate antecipado',
  carencia: 'carência', historico: 'histórico dos extratos', valorExtrato: 'valor no extrato', dataExtrato: 'data do valor do extrato', quantidade: 'quantidade', resgatado: 'data do resgate',
  emissor: 'emissor', codigo: 'código', extratoData: 'data do extrato', juros: 'juros semestrais' };

const texto = (v) => typeof v === 'string' && v.length > 0;
const positivo = (v) => Number.isFinite(v) && v > 0;
const CONFERE_INCOMPLETO = {
  nome: texto, instituicao: texto, emissor: texto, codigo: texto, tipo: (v) => TIPOS.includes(v), indexador: (v) => ['pre', 'cdi', 'selic', 'ipca'].includes(v),
  aplicado: positivo, valorExtrato: positivo, quantidade: positivo, taxa: (v) => Number.isFinite(v) && v >= 0, adicional: Number.isFinite,
  inicio: dataValida, vencimento: dataValida, emissao: dataValida, carencia: dataValida, dataExtrato: dataValida, extratoData: dataValida,
  liquidez: (v) => typeof v === 'boolean', juros: (v) => typeof v === 'boolean',
  historico: (v) => Array.isArray(v) && v.every((p) => dataValida(p?.data) && positivo(p.valor)),
};
// Título com dados faltando: pode faltar campo, mas o que veio tem de estar certo. Devolve o erro, ou null.
export function erroIncompleto(t) {
  const campo = Object.keys(CONFERE_INCOMPLETO).find((c) => t?.[c] !== undefined && !CONFERE_INCOMPLETO[c](t[c]));
  return campo ? `confira o campo "${CAMPOS[campo] ?? campo}".` : null;
}

// Recusa uma cópia de segurança com dados errados, em vez de mostrar contas erradas.
export function validarTitulos(titulos) {
  if (!Array.isArray(titulos) || titulos.length === 0) throw new Error('O arquivo não tem uma lista de títulos.');
  const ids = new Set();
  titulos.forEach((t, k) => {
    const falha = (campo) => { throw new Error(`Título ${k + 1}: confira o campo "${CAMPOS[campo]}".`); };
    for (const campo of ['id', 'nome', 'instituicao']) if (typeof t?.[campo] !== 'string' || !t[campo]) falha(campo);
    if (ids.has(t.id)) falha('id');
    ids.add(t.id);
    if (!TIPOS.includes(t.tipo)) falha('tipo');
    if (!['pre', 'cdi', 'selic', 'ipca'].includes(t.indexador)) falha('indexador');
    if (!(Number.isFinite(t.aplicado) && t.aplicado > 0)) falha('aplicado');
    if (!(Number.isFinite(t.taxa) && t.taxa >= 0 && t.taxa < 5)) falha('taxa');
    if (t.adicional !== undefined && !(['cdi', 'selic'].includes(t.indexador) && Number.isFinite(t.adicional) && t.adicional > -0.05 && t.adicional < 0.2)) falha('adicional');
    if (!dataValida(t.inicio)) falha('inicio');
    if (!dataValida(t.vencimento) || t.vencimento <= t.inicio) falha('vencimento');
    if (t.emissao !== undefined && !dataValida(t.emissao)) falha('emissao');
    if (t.liquidez !== undefined && typeof t.liquidez !== 'boolean') falha('liquidez');
    if (t.carencia !== undefined && !dataValida(t.carencia)) falha('carencia');
    if (t.valorExtrato !== undefined && !(Number.isFinite(t.valorExtrato) && t.valorExtrato > 0)) falha('valorExtrato');
    if (t.valorExtrato !== undefined && !dataValida(t.dataExtrato)) falha('dataExtrato');
    if (t.historico !== undefined && !(Array.isArray(t.historico) && t.historico.every((p) => dataValida(p?.data) && Number.isFinite(p.valor) && p.valor > 0))) falha('historico');
    if (t.quantidade !== undefined && !(Number.isFinite(t.quantidade) && t.quantidade > 0)) falha('quantidade');
    if (t.resgatado !== undefined && !dataValida(t.resgatado)) falha('resgatado');
  });
  return titulos;
}
