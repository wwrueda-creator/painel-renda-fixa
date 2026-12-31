// Busca índices (Banco Central) e preços do Tesouro (Tesouro Transparente) e grava em dados/.
// Só dados públicos. Roda pelo GitHub Actions (.github/workflows/dados.yml).
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// O Banco Central só entrega até 10 anos de série diária por consulta.
const INICIO = `01/01/${new Date().getUTCFullYear() - 9}`;
const SGS = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs';
const SERIES = {
  cdiDiario: 12, // CDI, % ao dia
  selicDiario: 11, // Selic, % ao dia
  cdi: 4389, // CDI, % ao ano (base 252)
  selic: 1178, // Selic, % ao ano (base 252)
  ipcaMensal: 433, // IPCA, % no mês
  ipca: 13522, // IPCA, % em 12 meses
};
const TESOURO = 'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv';

const iso = (br) => br.split('/').reverse().join('-');

export function lerSerie(json) {
  if (!Array.isArray(json) || !json.length) throw new Error('série vazia');
  return json.map(({ data, valor }) => {
    const numero = Number(valor) / 100;
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data) || valor === '' || !Number.isFinite(numero)) throw new Error(`dado inválido: ${data} ${valor}`);
    return [iso(data), Number(numero.toPrecision(10))];
  });
}

export function lerTesouro(csv, agora = new Date()) {
  // A data vai para a tela: só aceita data de verdade e que não seja do futuro.
  const limite = new Date(agora.getTime() + 86400000).toISOString().slice(0, 10);
  const [cabecalho, ...linhas] = csv.trim().split(/\r?\n/);
  const col = (nome) => cabecalho.split(';').indexOf(nome);
  const [tipo, vencimento, base, preco] = ['Tipo Titulo', 'Data Vencimento', 'Data Base', 'PU Venda Manha'].map(col);
  if ([tipo, vencimento, base, preco].includes(-1)) throw new Error('o arquivo do Tesouro mudou de formato');
  let data = '';
  let titulos = {};
  for (const linha of linhas) {
    const campos = linha.split(';');
    if (![campos[base], campos[vencimento]].every((d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d))) throw new Error('data inválida no arquivo do Tesouro');
    const dia = iso(campos[base]);
    if (dia > limite) throw new Error(`data do futuro no arquivo do Tesouro: ${dia}`);
    if (dia > data) { data = dia; titulos = {}; }
    const valor = Number(campos[preco].replace(',', '.'));
    if (dia === data && valor > 0) titulos[`${campos[tipo]}|${iso(campos[vencimento])}`] = valor;
  }
  if (!Object.keys(titulos).length) throw new Error('nenhum preço do Tesouro');
  return { data, titulos };
}

export function montarIndices(series) {
  const ultimo = (nome) => series[nome].at(-1);
  for (const [nome, maximo] of [['cdi', 1], ['selic', 1], ['ipca', 1], ['cdiDiario', 0.005], ['selicDiario', 0.005]]) {
    if (series[nome].some(([, v]) => v < 0 || v > maximo)) throw new Error(`valor fora do esperado em ${nome}`);
  }
  return {
    exemplo: false,
    data: ultimo('cdiDiario')[0],
    cdi: ultimo('cdi')[1],
    selic: ultimo('selic')[1],
    ipca: ultimo('ipca')[1],
    ipcaData: ultimo('ipcaMensal')[0],
    cdiDiario: Object.fromEntries(series.cdiDiario),
    selicDiario: Object.fromEntries(series.selicDiario),
    ipcaMensal: Object.fromEntries(series.ipcaMensal.map(([d, v]) => [d.slice(0, 7), v])),
    fonte: 'Banco Central do Brasil, SGS (séries 11, 12, 433, 1178, 4389 e 13522)',
  };
}

async function baixar(url) {
  for (let tentativa = 1; ; tentativa += 1) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`${r.status} em ${url}`);
      return r;
    } catch (erro) {
      if (tentativa === 3) throw erro;
      await new Promise((pronto) => setTimeout(pronto, 5000 * tentativa));
    }
  }
}

async function principal() {
  const hoje = new Date().toISOString().slice(0, 10).split('-').reverse().join('/');
  const series = {};
  for (const [nome, codigo] of Object.entries(SERIES)) {
    series[nome] = lerSerie(await (await baixar(`${SGS}.${codigo}/dados?formato=json&dataInicial=${INICIO}&dataFinal=${hoje}`)).json());
  }
  const precos = lerTesouro(Buffer.from(await (await baixar(TESOURO)).arrayBuffer()).toString('latin1'));
  precos.fonte = 'Tesouro Transparente: preços e taxas dos títulos (preço de venda da manhã)';
  // Só grava depois que tudo deu certo, para nunca ficar pela metade.
  writeFileSync('dados/indices.json', `${JSON.stringify(montarIndices(series))}\n`);
  writeFileSync('dados/precos.json', `${JSON.stringify(precos, null, 1)}\n`);
  console.log(`Índices até ${series.cdiDiario.at(-1)[0]}; preços do Tesouro de ${precos.data}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await principal();
