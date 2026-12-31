// Único lugar com regras de imposto, taxas e garantia.
// Conferido em 31/12/2026. Mudou uma regra? Altere aqui e atualize a fonte e a data.

const CONFERIDO = '31/12/2026';

export const REGRAS = {
  ir: {
    // Alíquota sobre o ganho, pelo número de dias corridos.
    faixas: [
      { ateDias: 180, aliquota: 0.225 },
      { ateDias: 360, aliquota: 0.20 },
      { ateDias: 720, aliquota: 0.175 },
      { ateDias: Infinity, aliquota: 0.15 },
    ],
    fonte: 'Lei 11.033/2004, art. 1º; tabela da Receita Federal (página atualizada em 27/04/2026)',
    url: 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026',
    conferido: CONFERIDO,
  },
  lciLca: {
    // Pessoa física. Vale a data de emissão e integralização do título.
    isentasSeEmitidasAte: '2026-12-31',
    aliquotaDepois: 0.05,
    // Suposição do painel (não é lei): o dinheiro do resgate é reaplicado no próximo dia útil.
    diasUteisAteACompra: 1,
    fonte: 'Lei 15.588/2026, arts. 36 a 38 e 40',
    url: 'https://www2.camara.leg.br/legin/fed/lei/2026/lei-15588-15-dezembro-2026-800522-norma-pl.html',
    conferido: CONFERIDO,
  },
  iof: {
    // Parte do ganho cobrada em resgate do 1º ao 29º dia.
    porDia: [96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50,
      46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3].map((p) => p / 100),
    isentos: ['LCA'],
    fonte: 'Decreto 6.306/2007, art. 32 e Anexo',
    url: 'https://www2.camara.leg.br/legin/fed/decret/2007/decreto-6306-14-dezembro-2007-566561-normaatualizada-pe.html',
    conferido: CONFERIDO,
  },
  custodiaTesouro: {
    // Cobrada sobre o valor dos títulos, provisionada todo dia e paga no resgate ou no vencimento:
    // por isso o painel acumula ao longo do tempo, e não sobre o valor final.
    aoAno: 0.002,
    isencaoSelic: 10000,
    fonte: 'B3, Tarifas do Tesouro Direto',
    url: 'https://www.b3.com.br/pt_br/produtos-e-servicos/tarifas/tarifas-de-tesouro-direto/',
    conferido: CONFERIDO,
  },
  fgc: {
    porInstituicao: 250000,
    tetoGlobal: 1000000,
    anosDoTeto: 4,
    cobertos: ['CDB', 'LCI', 'LCA'],
    fonte: 'Resolução 4.222/2013 (Regulamento do FGC), com a Resolução 4.620/2017',
    url: 'https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o&numero=4620',
    conferido: CONFERIDO,
  },
  prazoMinimo: {
    // Em meses. LCI e LCA sem correção por índice de preços.
    lciSemIndice: 6,
    lcaSemIndice: 6,
    fonte: 'Resolução CMN 5.215/2025',
    url: 'https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20CMN&numero=5215',
    conferido: CONFERIDO,
  },
  calendario: {
    diasUteisNoAno: 252,
    // Feriados de data fixa (mês-dia). Carnaval, Sexta-feira Santa e Corpus Christi
    // dependem da Páscoa e são calculados em calculos.js.
    feriadosFixos: ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'],
    fonte: 'Convenção do mercado financeiro (ainda NÃO conferida em fonte oficial)',
    url: null,
    conferido: null,
    // Feriado nacional que só vale a partir de um ano (mês-dia: primeiro ano).
    feriadosDesde: {
      anos: { '11-20': 2024 },
      fonte: 'Lei 14.759/2023, art. 1º (publicada em 22/12/2023): 20 de novembro é feriado nacional',
      url: 'https://www2.camara.leg.br/legin/fed/lei/2023/lei-14759-21-dezembro-2023-795091-publicacaooriginal-170522-pl.html',
      conferido: CONFERIDO,
    },
  },
  // Tesouro IPCA+ e Prefixado: se o preço oficial diferir do extrato mais que isto, pode ser outro título
  // (ex.: com juros semestrais) e o preço não é usado. Escolha do painel, não é lei.
  diferencaMaximaPreco: 0.20,
  avisoVencimentoDias: 30, // escolha do dono do painel, não é lei
  avisoOfertaVelhaDias: 7, // escolha do painel: depois disso, pede para confirmar se a oferta ainda vale
  diasMinimosParaAnualizar: 30, // escolha do painel (não é lei): antes disso "ao ano" engana
  venceuHaPoucoDias: 30, // escolha do painel: por quanto tempo o resumo lembra o que venceu
};
