// Contas do painel, sem nada de tela. Datas no formato 'AAAA-MM-DD'.
import { REGRAS } from './regras.js';

const UM_DIA = 86400000;
const tempo = (data) => Date.parse(`${data}T00:00:00Z`);
const centavos = (valor) => Math.round((valor + Number.EPSILON) * 100) / 100;
const emAno = (du) => du / REGRAS.calendario.diasUteisNoAno;

export const diasCorridos = (inicio, fim) => Math.round((tempo(fim) - tempo(inicio)) / UM_DIA);

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(ano, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function diaUtil(t) {
  const d = new Date(t);
  if (d.getUTCDay() === 0 || d.getUTCDay() === 6) return false;
  if (REGRAS.calendario.feriadosFixos.includes(d.toISOString().slice(5, 10))) return false;
  // Carnaval (2 dias), Sexta-feira Santa e Corpus Christi, contados a partir da Páscoa.
  const p = pascoa(d.getUTCFullYear());
  return ![-48, -47, -2, 60].some((n) => p + n * UM_DIA === t);
}

// Conta o dia inicial e não conta o final.
export function diasUteis(inicio, fim) {
  let total = 0;
  for (let t = tempo(inicio); t < tempo(fim); t += UM_DIA) if (diaUtil(t)) total += 1;
  return total;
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

export function fgc(titulos) {
  const { porInstituicao: limite, tetoGlobal, cobertos } = REGRAS.fgc;
  const porInstituicao = {};
  for (const t of titulos) {
    if (!cobertos.includes(t.tipo)) continue;
    porInstituicao[t.instituicao] = (porInstituicao[t.instituicao] ?? 0) + t.valor;
  }
  const valores = Object.values(porInstituicao);
  return {
    porInstituicao,
    acimaDoLimite: Object.keys(porInstituicao).filter((i) => porInstituicao[i] > limite),
    acimaDoTetoGlobal: valores.reduce((soma, v) => soma + Math.min(v, limite), 0) > tetoGlobal,
  };
}

export function situacaoVencimento(vencimento, hoje) {
  const dias = diasCorridos(hoje, vencimento);
  let situacao = 'em dia';
  if (dias < 0) situacao = 'vencido';
  else if (dias <= REGRAS.avisoVencimentoDias) situacao = 'vence logo';
  return { dias, situacao };
}

// Compara na mesma data: ficar até o vencimento ou resgatar hoje e reaplicar.
export function manterOuTrocar({ hoje, vencimento, liquidoNoVencimento, liquidoHoje, oferta }) {
  const novo = resultado({
    tipo: oferta.tipo,
    aplicado: liquidoHoje,
    bruto: oferta.brutoAte(liquidoHoje),
    inicio: hoje,
    data: vencimento,
  });
  return {
    manter: liquidoNoVencimento,
    trocar: novo.liquido,
    diferenca: centavos(novo.liquido - liquidoNoVencimento),
  };
}

// ---------- Contas da carteira ----------

// Datas úteis do período, contando a inicial e não a final.
function datasUteis(inicio, fim) {
  const datas = [];
  for (let t = tempo(inicio); t < tempo(fim); t += UM_DIA) if (diaUtil(t)) datas.push(new Date(t).toISOString().slice(0, 10));
  return datas;
}

const mesSeguinte = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1)).toISOString().slice(0, 7);

// Com histórico, usa o que aconteceu em cada dia; sem ele, a taxa anual atual.
export function brutoEm(t, data, indices) {
  const du = diasUteis(t.inicio, data);
  if (t.indexador === 'pre') return brutoPrefixado(t.aplicado, t.taxa, du);
  if (t.indexador === 'ipca') {
    if (!indices.ipcaMensal) return brutoIPCA(t.aplicado, indices.ipca, t.taxa, du);
    const noMes = {};
    const inflacao = datasUteis(t.inicio, data).reduce((fator, dia) => {
      const mes = dia.slice(0, 7);
      const doMes = indices.ipcaMensal[mes];
      if (doMes === undefined) return fator * (1 + indices.ipca) ** emAno(1);
      noMes[mes] ??= diasUteis(`${mes}-01`, `${mesSeguinte(mes)}-01`);
      return fator * (1 + doMes) ** (1 / noMes[mes]);
    }, 1);
    return t.aplicado * inflacao * (1 + t.taxa) ** emAno(du);
  }
  const historico = indices[`${t.indexador}Diario`];
  if (!historico) return brutoPosFixado(t.aplicado, indices[t.indexador], t.taxa, du);
  const atual = (1 + indices[t.indexador]) ** emAno(1) - 1;
  return datasUteis(t.inicio, data).reduce((valor, dia) => valor * (1 + (historico[dia] ?? atual) * t.taxa), t.aplicado);
}

// Mais de 3 dias úteis sem atualizar.
export const dadoVelho = (data, hoje) => diasUteis(data, hoje) > 3;

// Valor de mercado do Tesouro hoje: preço oficial ou extrato, o que for mais recente (empate: extrato).
function valorDeMercado(t, data, indices) {
  const preco = indices.precos?.titulos?.[`${t.tipo}|${t.vencimento}`];
  const doExtrato = t.valorExtrato && data >= t.dataExtrato ? { data: t.dataExtrato, valor: t.valorExtrato } : null;
  const oficial = preco && t.quantidade && indices.precos.data >= t.inicio && data >= indices.precos.data
    ? { data: indices.precos.data, valor: centavos(preco * t.quantidade) } : null;
  if (oficial && (!doExtrato || oficial.data > doExtrato.data)) return { ...oficial, origem: 'preço oficial' };
  return doExtrato ? { ...doExtrato, origem: 'extrato' } : null;
}

export const rendimentoAoAno = (aplicado, liquido, dias) =>
  (dias > 0 ? (liquido / aplicado) ** (365 / dias) - 1 : 0);

const ehTesouro = (t) => t.tipo.startsWith('Tesouro');
const menor = (a, b) => (a < b ? a : b);

// Valor de cada título em uma data (sem crescer depois do vencimento).
// A custódia do Tesouro é uma estimativa: 0,20% ao ano sobre o valor na data, proporcional aos dias.
// Com "mercado", o Tesouro em aberto usa o preço oficial ou o do extrato.
function posicoes(titulos, data, indices, mercado = false) {
  const fontes = titulos.map((t) => (mercado && ehTesouro(t) && data < t.vencimento ? valorDeMercado(t, data, indices) : null));
  const brutos = titulos.map((t, k) => {
    if (fontes[k]) return fontes[k].valor;
    return data > t.inicio ? brutoEm(t, menor(data, t.vencimento), indices) : t.aplicado;
  });
  const selic = titulos.reduce((s, t, k) => s + (t.tipo === 'Tesouro Selic' ? brutos[k] : 0), 0);
  const parteCobradaSelic = selic > 0 ? Math.max(selic - REGRAS.custodiaTesouro.isencaoSelic, 0) / selic : 0;
  return titulos.map((t, k) => {
    const fim = menor(data, t.vencimento);
    const r = resultado({ tipo: t.tipo, aplicado: t.aplicado, bruto: brutos[k], inicio: t.inicio, data: fim, emissao: t.emissao });
    let custodia = 0;
    if (ehTesouro(t)) {
      const base = t.tipo === 'Tesouro Selic' ? brutos[k] * parteCobradaSelic : brutos[k];
      const anual = base * REGRAS.custodiaTesouro.aoAno;
      custodia = centavos(anual * Math.max(diasCorridos(t.inicio, fim), 0) / 365);
    }
    return { ...r, custodia, liquido: centavos(r.liquido - custodia), fonte: fontes[k] };
  });
}

export function carteira(titulos, hoje, indices) {
  const ordenados = [...titulos].sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const agora = posicoes(ordenados, hoje, indices, true);
  const linhas = ordenados.map((t, k) => ({
    ...t,
    hoje: agora[k],
    // No vencimento deste título; a isenção do Selic considera os outros na mesma data.
    fim: posicoes(ordenados, t.vencimento, indices)[k],
    ganho: centavos(agora[k].liquido - t.aplicado),
    dias: Math.max(diasCorridos(t.inicio, menor(hoje, t.vencimento)), 0),
    venc: situacaoVencimento(t.vencimento, hoje),
  }));
  const soma = (f) => centavos(linhas.reduce((s, l) => s + f(l), 0));
  return {
    linhas,
    totais: {
      aplicado: soma((l) => l.aplicado),
      bruto: soma((l) => l.hoje.bruto),
      imposto: soma((l) => l.hoje.ir + l.hoje.iof),
      custodia: soma((l) => l.hoje.custodia),
      liquido: soma((l) => l.hoje.liquido),
      noVencimento: soma((l) => l.fim.liquido),
    },
    fgc: fgc(linhas.map((l) => ({ tipo: l.tipo, instituicao: l.instituicao, valor: l.hoje.bruto }))),
  };
}

// Pontos [data, rendimento líquido acumulado em %] no fim de cada mês, até hoje.
export function serie(t, hoje, indices) {
  const fim = menor(hoje, t.vencimento);
  const datas = [];
  const d = new Date(tempo(t.inicio));
  for (let mes = d.getUTCMonth() + 1; ; mes += 1) {
    const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), mes, 0)).toISOString().slice(0, 10);
    if (ultimoDia >= fim) break;
    if (ultimoDia > t.inicio) datas.push(ultimoDia);
  }
  if (fim > t.inicio) datas.push(fim);
  return [[t.inicio, 0], ...datas.map((data) => [data, (posicoes([t], data, indices, data === fim)[0].liquido / t.aplicado - 1) * 100])];
}

// "Devo trocar?": cada título que ainda não venceu contra a oferta digitada.
export function compararOferta(linhas, oferta, hoje, indices) {
  return linhas.filter((l) => l.vencimento > hoje).map((l) => {
    const r = manterOuTrocar({
      hoje,
      vencimento: l.vencimento,
      liquidoNoVencimento: l.fim.liquido,
      liquidoHoje: l.hoje.liquido,
      oferta: {
        tipo: oferta.tipo,
        brutoAte: (valor) => brutoEm({ ...oferta, aplicado: valor, inicio: hoje }, l.vencimento, indices),
      },
    });
    const avisos = [];
    if (!l.liquidez) avisos.push('este título não permite resgate antecipado');
    if (l.tipo === 'Tesouro IPCA+' || l.tipo === 'Tesouro Prefixado') avisos.push('o preço de venda antes do vencimento varia');
    if (oferta.vencimento !== l.vencimento) avisos.push('o prazo da oferta é diferente do prazo deste título');
    const minimo = { LCI: REGRAS.prazoMinimo.lciSemIndice, LCA: REGRAS.prazoMinimo.lcaSemIndice }[oferta.tipo];
    if (minimo && diasCorridos(hoje, oferta.vencimento) < minimo * 30) avisos.push(`prazo menor que o mínimo de ${minimo} meses para ${oferta.tipo}`);
    const jaNoBanco = linhas.reduce((s, o) => s + (o.id !== l.id && o.instituicao === oferta.instituicao && REGRAS.fgc.cobertos.includes(o.tipo) ? o.hoje.bruto : 0), 0);
    if (jaNoBanco + l.hoje.liquido > REGRAS.fgc.porInstituicao) avisos.push(`passaria do limite do FGC em ${oferta.instituicao}`);
    return { id: l.id, nome: l.nome, instituicao: l.instituicao, vencimento: l.vencimento, ...r, avisos };
  });
}

const TIPOS = ['CDB', 'LCI', 'LCA', 'Tesouro Selic', 'Tesouro IPCA+', 'Tesouro Prefixado'];
const dataValida = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
  && !Number.isNaN(tempo(d)) && new Date(tempo(d)).toISOString().startsWith(d);

// Recusa uma cópia de segurança com dados errados, em vez de mostrar contas erradas.
export function validarTitulos(titulos) {
  if (!Array.isArray(titulos) || titulos.length === 0) throw new Error('O arquivo não tem uma lista de títulos.');
  const ids = new Set();
  titulos.forEach((t, k) => {
    const falha = (campo) => { throw new Error(`Título ${k + 1}: campo "${campo}" inválido.`); };
    for (const campo of ['id', 'nome', 'instituicao']) if (typeof t?.[campo] !== 'string' || !t[campo]) falha(campo);
    if (ids.has(t.id)) falha('id');
    ids.add(t.id);
    if (!TIPOS.includes(t.tipo)) falha('tipo');
    if (!['pre', 'cdi', 'selic', 'ipca'].includes(t.indexador)) falha('indexador');
    if (!(Number.isFinite(t.aplicado) && t.aplicado > 0)) falha('aplicado');
    if (!(Number.isFinite(t.taxa) && t.taxa >= 0 && t.taxa < 5)) falha('taxa');
    if (!dataValida(t.inicio)) falha('inicio');
    if (!dataValida(t.vencimento) || t.vencimento <= t.inicio) falha('vencimento');
    if (t.emissao !== undefined && !dataValida(t.emissao)) falha('emissao');
    if (typeof t.liquidez !== 'boolean') falha('liquidez');
    if (t.valorExtrato !== undefined && !(Number.isFinite(t.valorExtrato) && t.valorExtrato > 0)) falha('valorExtrato');
    if (t.valorExtrato !== undefined && !dataValida(t.dataExtrato)) falha('dataExtrato');
    if (t.quantidade !== undefined && !(Number.isFinite(t.quantidade) && t.quantidade > 0)) falha('quantidade');
  });
  return titulos;
}
