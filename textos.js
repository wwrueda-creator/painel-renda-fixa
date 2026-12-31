// Pequenos textos e ajustes de tela, separados para poderem ser testados.
const R = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const D = (d) => d.split('-').reverse().join('/');
const Pct = (v) => `${+(v * 100).toFixed(4)}`.replace('.', ',') + '%';

export function prazo({ situacao, dias }) {
  if (situacao === 'vencido') return 'vencido';
  if (situacao === 'vence logo') return dias === 0 ? 'vence hoje' : `vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  return dias === 1 ? 'falta 1 dia' : `faltam ${dias} dias`;
}

export const pontosAbaixo = (v) => `${v.toFixed(1).replace('.', ',')} ${Number(v.toFixed(1)) < 2 ? 'ponto' : 'pontos'} abaixo do 1º`;

const CAMPOS = {
  nome: ['Nome'], tipo: ['Tipo'], instituicao: ['Instituição'], aplicado: ['Aplicado', R], inicio: ['Data da aplicação', D],
  vencimento: ['Vencimento', D], indexador: ['Rendimento'], taxa: ['Taxa', Pct], adicional: ['Taxa extra', Pct], emissao: ['Data de emissão', D],
  liquidez: ['Resgate antecipado', (v) => (v ? 'permite' : 'não permite')], valorExtrato: ['Valor no extrato', R], dataExtrato: ['Data do valor', D],
  quantidade: ['Quantidade', (v) => String(v).replace('.', ',')], codigo: ['Código'],
};

// O que muda em um título guardado quando a importação o atualiza.
export function mudancas(antes, depois) {
  return Object.entries(CAMPOS).filter(([k]) => antes[k] !== depois[k])
    .map(([k, [nome, mostrar = String]]) => `${nome}: ${antes[k] === undefined ? '—' : mostrar(antes[k])} → ${depois[k] === undefined ? '—' : mostrar(depois[k])}`);
}

// Afasta posições verticais próximas demais, mantendo a ordem. Devolve na ordem recebida.
export function separar(posicoes, minimo) {
  const saida = [...posicoes];
  let anterior = -Infinity;
  for (const [y, k] of posicoes.map((y, k) => [y, k]).sort((a, b) => a[0] - b[0])) {
    anterior = Math.max(y, anterior + minimo);
    saida[k] = anterior;
  }
  return saida;
}
