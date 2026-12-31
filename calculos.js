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
