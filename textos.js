// Pequenos textos e ajustes de tela, separados para poderem ser testados.
const R = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const D = (d) => d.split('-').reverse().join('/');
const Pct = (v) => `${+(v * 100).toFixed(4)}`.replace('.', ',') + '%';

export function prazo({ situacao, dias }) {
  if (situacao === 'vencido') return 'vencido';
  if (situacao === 'vence logo') return dias === 0 ? 'vence hoje' : `vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  return dias === 1 ? 'falta 1 dia' : `faltam ${dias} dias`;
}

export const pontosAbaixo = (v) => `${v.toFixed(1).replace('.', ',')} ${Number(v.toFixed(1)) < 2 ? 'ponto' : 'pontos'} abaixo do maior`;

const CAMPOS = {
  nome: ['Nome'], tipo: ['Tipo'], instituicao: ['Instituição'], emissor: ['Emissor'], aplicado: ['Aplicado', R], inicio: ['Data da aplicação', D],
  vencimento: ['Vencimento', D], indexador: ['Rendimento'], taxa: ['Taxa', Pct], adicional: ['Taxa extra', Pct], emissao: ['Data de emissão', D],
  liquidez: ['Resgate antecipado', (v) => (v ? 'permite' : 'não permite')], carencia: ['Carência', D], valorExtrato: ['Valor no extrato', R], dataExtrato: ['Data do valor', D],
  quantidade: ['Quantidade', (v) => String(v).replace('.', ',')], codigo: ['Código'],
};

// O que muda em um título guardado quando a importação o atualiza.
export function mudancas(antes, depois) {
  return Object.entries(CAMPOS).filter(([k]) => antes[k] !== depois[k])
    .map(([k, [nome, mostrar = String]]) => `${nome}: ${antes[k] === undefined ? '—' : mostrar(antes[k])} → ${depois[k] === undefined ? '—' : mostrar(depois[k])}`);
}

// Resumo do FGC em uma linha. Vazio quando está tudo dentro do limite.
export function resumoFGC({ acimaDoLimite, acimaDoTetoGlobal }, noVencimento, tetoNoVencimento) {
  return [
    ...(acimaDoLimite.length ? [`acima do limite: ${acimaDoLimite.join(', ')}`] : []),
    ...(acimaDoTetoGlobal ? ['total acima do teto'] : []),
    ...(tetoNoVencimento ? ['total pode passar do teto no vencimento'] : []),
    ...(noVencimento.length ? [`pode passar no vencimento: ${noVencimento.map((b) => b.instituicao).join(', ')}`] : []),
  ].join(' · ');
}

// Do arquivo PEDIDO-IMPORTACAO.md, só o que vai para o Claude: o pedido e o formato.
export function pedidoParaCopiar(arquivo) {
  const pedido = arquivo.match(/```text\r?\n([\s\S]*?)```/)?.[1];
  const formato = arquivo.indexOf('## Formato');
  return pedido && formato >= 0 ? `${pedido.trim()}\n\n${arquivo.slice(formato).trim()}\n` : '';
}

// Afasta posições verticais próximas demais, mantendo a ordem. Devolve na ordem recebida.
// Com "maximo", quem passaria do fim empurra o grupo para cima.
export function separar(posicoes, minimo, maximo = Infinity) {
  const saida = [...posicoes];
  let anterior = -Infinity;
  for (const [y, k] of posicoes.map((y, k) => [y, k]).sort((a, b) => a[0] - b[0])) {
    anterior = Math.max(y, anterior + minimo);
    saida[k] = anterior;
  }
  let limite = maximo;
  for (const [, k] of saida.map((y, k) => [y, k]).sort((a, b) => b[0] - a[0])) {
    saida[k] = Math.min(saida[k], limite);
    limite = saida[k] - minimo;
  }
  return saida;
}

// Nomes dos bancos que passam do FGC, hoje ou no vencimento, sem repetir.
export const nomesFGC = ({ acimaDoLimite }, noVencimento) => [...new Set([...acimaDoLimite, ...noVencimento.map((b) => b.instituicao)])];

// Perda não vira "-337% do CDI": aparece a palavra, e não estica a escala dos gráficos.
export const pctCDI = (v) => (v < 0 ? 'perda' : `${Math.round(v)}%`);
export function escalaCDI(valores, folga) {
  const bons = [100, ...valores.filter((v) => v >= 0)];
  return { min: Math.floor((Math.min(...bons) - folga) / 5) * 5, max: Math.ceil((Math.max(...bons) + folga) / 5) * 5 };
}

// De onde vem o valor de um mês no quadro do patrimônio.
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const nomeDoMes = (data) => `${MESES[Number(data.slice(5, 7)) - 1]}/${data.slice(2, 4)}`;
export function origemDoMes({ titulos, doExtrato, oficial = 0, antigo, repetidos = 0, repetidoDe }) {
  if (!titulos) return 'sem títulos';
  if (repetidos === titulos) return repetidoDe ? `repete o extrato de ${nomeDoMes(repetidoDe)}` : 'repete os últimos extratos';
  const origem = doExtrato === titulos ? 'extrato' : doExtrato ? `${doExtrato} de ${titulos} do extrato` : oficial ? '' : 'estimado';
  const comPreco = [origem, oficial ? `${oficial} pelo preço oficial` : ''].filter(Boolean).join(' · ');
  return antigo ? `${comPreco} antigo, de ${D(antigo)}` : comPreco;
}

// A confirmação de "apagar os incompletos" diz o que vai embora.
export const textoApagarIncompletos = (lista) => `${lista.length === 1 ? 'Apagar de vez este registro com dados faltando?'
  : `Apagar de vez estes ${lista.length} registros com dados faltando? Atenção: não são só repetições, todos saem, inclusive os mais novos.`}\n\n${lista
  .map((t) => `• ${t.nome ?? 'Sem nome'} (${t.instituicao ?? 'sem instituição'}${Number.isFinite(t.aplicado) ? `, aplicado ${R(t.aplicado)}` : Number.isFinite(t.valorExtrato) ? `, no extrato ${R(t.valorExtrato)}` : ''}${typeof t.extratoData === 'string' ? `, extrato de ${D(t.extratoData)}` : ''})`).join('\n')}\n\nOs títulos completos ficam. Sem uma cópia, não há como recuperar: se quiser, salve uma antes em Importar.`;

// Para juntar frases sem ficar ".;" no fim.
export const semPontoFinal = (texto) => texto.replace(/\.+$/, '');
