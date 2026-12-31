// Busca índices (Banco Central) e preços do Tesouro (Tesouro Transparente) e grava em dados/.
// Só dados públicos. Roda pelo GitHub Actions (.github/workflows/dados.yml).
import { readFileSync, writeFileSync } from 'node:fs';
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

export const FONTE_INDICES = 'Banco Central do Brasil, SGS (séries 11, 12, 433, 1178, 4389 e 13522)';
export const FONTE_PRECOS = 'Tesouro Transparente: preços e taxas dos títulos (preço de venda da manhã)';

// Fora destes limites é erro da fonte, não mercado. Taxas em decimal; o IPCA do mês pode ser zero ou negativo.
const LIMITES = { cdi: [0.005, 1], selic: [0.005, 1], ipca: [-0.05, 0.5], cdiDiario: [0.00002, 0.003], selicDiario: [0.00002, 0.003], ipcaMensal: [-0.03, 0.05] };
const PRECO_MINIMO = 10, PRECO_MAXIMO = 100000; // preço de um título do Tesouro, em reais
const MUDANCA_MAXIMA = 1.5; // preço não sobe nem cai mais que isso de um arquivo para o outro

// Amanhã, para não barrar por causa de fuso.
const limiteDeData = (agora) => new Date(agora.getTime() + 86400000).toISOString().slice(0, 10);
const diasEntre = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

const iso = (br) => br.split('/').reverse().join('-');

export function lerSerie(json) {
  if (!Array.isArray(json) || !json.length) throw new Error('série vazia');
  return json.map(({ data, valor }) => {
    const numero = Number(valor) / 100;
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data) || typeof valor !== 'string' || !valor.trim() || !Number.isFinite(numero)) throw new Error(`dado inválido: ${data} ${valor}`);
    return [iso(data), Number(numero.toPrecision(10))];
  });
}

export function lerTesouro(csv, agora = new Date()) {
  // A data vai para a tela: só aceita data de verdade e que não seja do futuro.
  const limite = limiteDeData(agora);
  const [cabecalho, ...linhas] = csv.trim().split(/\r?\n/);
  const col = (nome) => cabecalho.split(';').indexOf(nome);
  const [tipo, vencimento, base, preco] = ['Tipo Titulo', 'Data Vencimento', 'Data Base', 'PU Venda Manha'].map(col);
  if ([tipo, vencimento, base, preco].includes(-1)) throw new Error('o arquivo do Tesouro mudou de formato');
  let data = '';
  let titulos = {};
  let ruim = null; // preço do dia mais recente que não deu para usar
  for (const linha of linhas) {
    const campos = linha.split(';');
    if (![campos[base], campos[vencimento]].every((d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d))) throw new Error('data inválida no arquivo do Tesouro');
    const dia = iso(campos[base]);
    if (dia > limite) throw new Error(`data do futuro no arquivo do Tesouro: ${dia}`);
    if (dia > data) { data = dia; titulos = {}; ruim = null; }
    if (dia !== data) continue;
    const texto = campos[preco] ?? '';
    const valor = /^\d+(,\d+)?$/.test(texto) ? Number(texto.replace(',', '.')) : NaN;
    if (valor === 0) continue; // título sem preço no dia
    if (valor >= PRECO_MINIMO && valor <= PRECO_MAXIMO) titulos[`${campos[tipo]}|${iso(campos[vencimento])}`] = valor;
    else ruim = `preço ilegível ou fora do esperado em ${campos[tipo]} ${campos[vencimento]}: "${texto}"`;
  }
  if (ruim) throw new Error(ruim);
  if (!Object.keys(titulos).length) throw new Error('nenhum preço do Tesouro');
  return { data, titulos };
}

export function montarIndices(series, agora = new Date()) {
  const ultimo = (nome) => series[nome].at(-1);
  const limite = limiteDeData(agora);
  for (const [nome, [minimo, maximo]] of Object.entries(LIMITES)) {
    for (const [data, v] of series[nome]) {
      if (data > limite) throw new Error(`data do futuro em ${nome}: ${data}`);
      if (!(v >= minimo && v <= maximo)) throw new Error(`valor fora do esperado em ${nome}: ${v} em ${data}`);
    }
  }
  // Resposta incompleta: a taxa ao ano não pode ficar para trás da diária, nem os 12 meses para trás do mês.
  for (const [nome, base, dias] of [['cdi', 'cdiDiario', 10], ['selic', 'selicDiario', 10], ['ipca', 'ipcaMensal', 40]]) {
    if (diasEntre(ultimo(nome)[0], ultimo(base)[0]) > dias) throw new Error(`série ${nome} atrasada: ${ultimo(nome)[0]}`);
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
    fonte: FONTE_INDICES,
  };
}

// Compara com o que já está gravado antes de gravar por cima. Devolve o que gravar.
// "inicio" é o primeiro dia pedido ao Banco Central: o histórico anterior a ele é mantido do arquivo.
export function conferirNovos({ indices, precos }, antes, inicio) {
  const velho = antes.indices?.exemplo === false ? antes.indices : null;
  const juntos = { ...indices };
  if (velho) {
    for (const nome of ['data', 'ipcaData']) {
      if (indices[nome] < velho[nome]) throw new Error(`os índices novos são mais antigos que os gravados (${indices[nome]} < ${velho[nome]})`);
    }
    for (const nome of ['cdiDiario', 'selicDiario', 'ipcaMensal']) {
      const comeco = nome === 'ipcaMensal' ? inicio.slice(0, 7) : inicio;
      const fora = {};
      for (const [dia, v] of Object.entries(velho[nome] ?? {})) {
        if (dia < comeco) fora[dia] = v;
        else if (!(dia in indices[nome])) throw new Error(`o histórico de ${nome} encolheu: falta ${dia}`);
      }
      juntos[nome] = { ...fora, ...indices[nome] };
    }
  }
  const gravados = antes.precos;
  if (gravados?.titulos) {
    if (precos.data < gravados.data) throw new Error(`os preços novos são mais antigos que os gravados (${precos.data} < ${gravados.data})`);
    for (const [titulo, valor] of Object.entries(precos.titulos)) {
      const anterior = gravados.titulos[titulo];
      if (anterior && !(valor / anterior <= MUDANCA_MAXIMA && anterior / valor <= MUDANCA_MAXIMA)) {
        throw new Error(`o preço de ${titulo} mudou demais: de ${anterior} para ${valor}`);
      }
    }
    // Vencido sai da lista; os outros não somem de uma vez.
    const abertos = Object.keys(gravados.titulos).filter((t) => t.split('|')[1] > precos.data);
    const sumidos = abertos.filter((t) => !(t in precos.titulos));
    if (sumidos.length > Math.max(3, abertos.length * 0.1)) throw new Error(`sumiram ${sumidos.length} títulos do Tesouro de uma vez`);
  }
  return { indices: juntos, precos };
}

// Arquivo que ainda não existe ou está estragado não serve de comparação.
const gravado = (arquivo) => { try { return JSON.parse(readFileSync(arquivo, 'utf8')); } catch { return undefined; } };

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
  precos.fonte = FONTE_PRECOS;
  const novos = conferirNovos({ indices: montarIndices(series), precos },
    { indices: gravado('dados/indices.json'), precos: gravado('dados/precos.json') }, iso(INICIO));
  // Só grava depois que tudo deu certo, para nunca ficar pela metade.
  writeFileSync('dados/indices.json', `${JSON.stringify(novos.indices)}\n`);
  writeFileSync('dados/precos.json', `${JSON.stringify(novos.precos, null, 1)}\n`);
  console.log(`Índices até ${series.cdiDiario.at(-1)[0]}; preços do Tesouro de ${precos.data}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await principal();
