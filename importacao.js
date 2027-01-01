// Importação de extratos: o que foi lido, o que falta e como juntar sem duplicar.
import { validarTitulos, dataValida, chaveBanco, naoSuportado, diasCorridos, erroIncompleto } from './calculos.js';

export const TIPOS = ['CDB', 'LCI', 'LCA', 'Tesouro Selic', 'Tesouro IPCA+', 'Tesouro Prefixado'];
export const INDEXADORES = ['pre', 'cdi', 'selic', 'ipca'];
// Sem estes não há conta. Nome, instituição e resgate antecipado podem faltar: ficam como "não informado".
const OBRIGATORIOS = ['tipo', 'aplicado', 'inicio', 'vencimento', 'indexador', 'taxa'];
const SEM_BANCO = 'Não informada';
const semNome = (l) => `${l.tipo ?? 'Título'} sem nome`;

// Corta em 80 sem partir um emoji ao meio.
function cortar(v, limite = 80) {
  let saida = '';
  for (const { segment } of new Intl.Segmenter('pt-BR').segment(v)) {
    if (saida.length + segment.length > limite) break;
    saida += segment;
  }
  return saida || v.slice(0, limite);
}
const texto = (v) => (typeof v === 'string' && v.trim() ? cortar(v.trim()) : undefined);
// Aceita número e o texto sem dúvida no formato brasileiro ou americano ("R$ 1.000,50", "0.55"). Outra coisa fica vazia.
function numero(v) {
  let n = v;
  if (typeof v === 'string') {
    const s = v.replace(/R\$|\s|%/g, '');
    if (/^([1-9]\d{0,2}(\.\d{3})+|\d+)(,\d+)?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));
    else n = /^\d+\.\d+$/.test(s) ? Number(s) : undefined;
  }
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
const data = (v) => {
  const br = typeof v === 'string' && v.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : v;
  return dataValida(iso) ? iso : undefined;
};
const simples = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const tipoDe = (v) => TIPOS.find((t) => simples(t) === simples(v)) ?? simples(v).match(/^(cdb|lci|lca)\b/)?.[1].toUpperCase();
const indexadorDe = (v) => ({ cdi: 'cdi', di: 'cdi', selic: 'selic', ipca: 'ipca', 'ipca+': 'ipca', pre: 'pre', prefixado: 'pre' })[simples(v)];
// A taxa é decimal (1.00 = 100%). Número que só faz sentido em porcentagem é convertido.
function taxaDe(v, indexador) {
  const n = numero(v);
  if (n === undefined) return undefined;
  const emPorcento = (typeof v === 'string' && v.includes('%')) || (['cdi', 'selic'].includes(indexador) ? n >= 10 : n >= 1);
  return emPorcento ? +(n / 100).toFixed(8) : n;
}
const simNao = (v) => (typeof v === 'boolean' ? v : { sim: true, nao: false }[simples(v)]);

// Outros nomes que o mesmo campo pode ter no arquivo.
const OUTROS_NOMES = { aplicado: ['valorAplicado', 'valorInvestido', 'valorAplicacao', 'valorInicial', 'investido'], valorExtrato: ['valorAtualizado', 'valorBruto', 'saldoBruto'], inicio: ['dataAplicacao', 'dataInicio'],
  vencimento: ['dataVencimento'], instituicao: ['banco', 'corretora'], carencia: ['dataCarencia'], dataExtrato: ['dataPosicao'] };
const CONHECIDOS = ['codigo', 'nome', 'tipo', 'instituicao', 'emissor', 'aplicado', 'inicio', 'vencimento', 'indexador', 'taxa', 'adicional', 'emissao', 'liquidez', 'quantidade', 'valorExtrato', 'dataExtrato', 'carencia'];
const canonico = (chave) => Object.keys(OUTROS_NOMES).find((c) => OUTROS_NOMES[c].includes(chave)) ?? chave;
const veio = (v) => v !== null && v !== undefined && v !== '';

function lerTitulo(original, extrato) {
  const t = { ...original };
  for (const [campo, nomes] of Object.entries(OUTROS_NOMES)) if (!veio(t[campo])) t[campo] = nomes.map((n) => original?.[n]).find(veio);
  const indexador = indexadorDe(t.indexador);
  const linha = {
    codigo: texto(t.codigo),
    nome: texto(t.nome),
    tipo: tipoDe(t.tipo),
    instituicao: texto(t.instituicao) ?? texto(t.emissor),
    emissor: texto(t.emissor),
    aplicado: numero(t.aplicado),
    inicio: data(t.inicio),
    vencimento: data(t.vencimento),
    indexador,
    taxa: taxaDe(t.taxa, indexador),
    adicional: extra({ indexador, adicional: t.adicional }),
    emissao: data(t.emissao),
    liquidez: simNao(t.liquidez),
    carencia: data(t.carencia),
    quantidade: numero(t.quantidade),
    valorExtrato: numero(t.valorExtrato),
    dataExtrato: numero(t.valorExtrato) ? (data(t.dataExtrato) ?? extrato.data) : undefined,
    extratoData: extrato.data, // para um extrato antigo não passar por cima de um novo
  };
  // O que veio no arquivo e não foi entendido aparece na conferência, para nada sumir calado.
  const naoLidos = Object.entries(original ?? {}).filter(([chave, v]) => veio(v) && !(chave === 'adicional' && !Number(v))
    && !(CONHECIDOS.includes(canonico(chave)) && linha[canonico(chave)] !== undefined)).map(([chave]) => chave);
  return naoLidos.length ? { ...linha, naoLidos } : linha;
}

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
  const linhas = aceitos.map((t) => lerTitulo(t, extrato));
  return { extrato, linhas, recusados };
}

// O nome nem sempre diz: nestes tipos a pessoa responde na conferência.
export const perguntaJuros = (linha) => ['Tesouro IPCA+', 'Tesouro Prefixado'].includes(linha.tipo);
// A resposta só vale enquanto a pergunta se aplica: trocou o tipo, ela deixa de contar.
export const deFora = (linha) => perguntaJuros(linha) && linha.juros === true;

export const faltando = (linha) => [...OBRIGATORIOS.filter((campo) => linha[campo] === undefined),
  ...(perguntaJuros(linha) && linha.juros === undefined ? ['juros'] : []),
  // Valor do extrato só serve com a data dele.
  ...(linha.valorExtrato !== undefined && linha.dataExtrato === undefined ? ['dataExtrato'] : [])];

// Título sem algum dado da conta: guardado como veio, fora das contas, para completar depois.
export function guardarIncompleto(linha) {
  const limpa = Object.fromEntries(Object.entries(linha).filter(([k, v]) => v !== undefined && !['posicao', 'mesmoTitulo', 'respostaIncompleto', 'naoLidos', 'doGuardado'].includes(k)
    && (k !== 'juros' || perguntaJuros(linha))));
  return { nome: semNome(linha), instituicao: SEM_BANCO, ...limpa, incompleto: true };
}

// O mesmo título incompleto que já foi completado na Carteira.
export const jaCompletado = (titulos, incompleto) => titulos.some((t) => t.completadoDe === JSON.stringify(incompleto));

// Vários arquivos: o extrato mais antigo primeiro, para o mais novo valer no fim. Sem data, antes de todos.
export const ordenarPorData = (lidos) => [...lidos].sort((a, b) => (a.extrato.data ?? '').localeCompare(b.extrato.data ?? ''));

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

// Talvez o mesmo título guardado (a pessoa responde): só o valor mudou (resgate parcial),
// o mesmo código com outra data, ou mesmo tipo e valor com banco abreviado ou datas próximas.
const IGUAIS_NO_PARCIAL = ['tipo', 'indexador', 'taxa', 'adicional', 'inicio', 'vencimento'];
const outroCodigo = (a, b) => comCodigo(a, b) && normal(a.codigo) !== normal(b.codigo);
// Tipos diferentes nunca são o mesmo título aqui (o mesmo código e data já é tratado em "mesmo").
const candidato = (t, l) => !t.resgatado && !outroCodigo(t, l) && t.tipo === l.tipo && bancoCurto(t) === bancoCurto(l) && (
  Boolean(comCodigo(t, l))
  || IGUAIS_NO_PARCIAL.every((c) => t[c] === l[c])
  || (t.aplicado === l.aplicado && perto(t.inicio, l.inicio) && perto(t.vencimento, l.vencimento)));

// Há nas contas um título que pode ser o mesmo que este?
export const igualGuardado = (titulos, novo) => (novo.resgatado ? undefined
  : titulos.find((t) => !t.resgatado && ((mesmo(t, novo) && t.aplicado === novo.aplicado) || candidato(t, novo))));

// Data mais recente que o título (ou a linha) traz do extrato.
// Data no futuro é erro de digitação e não conta.
const dataDe = (t, hoje) => [t.extratoData, t.dataExtrato].filter((d) => dataValida(d) && d <= hoje).sort().at(-1);

// Linha de extrato antigo que a pessoa já disse ser este título: fica lembrada, sem mudar valor nenhum.
const assinar = (l) => JSON.stringify(['codigo', 'nome', 'instituicao', 'tipo', 'aplicado', 'inicio', 'vencimento', 'indexador', 'taxa', 'adicional'].map((c) => l[c]));
const jaRespondido = (t, l) => Boolean(t.jaVisto?.includes(assinar(l)));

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
    ...[['tipo', 'o tipo muda'], ['indexador', 'o rendimento muda'], ['taxa', 'a taxa muda'], ['vencimento', 'o vencimento muda']]
      .filter(([c]) => antes[c] !== depois[c]).map(([, frase]) => `${frase}. Confira se é o mesmo título.`),
    ...(antes.aplicado !== depois.aplicado && [['quantidade', 'a quantidade'], ['valorExtrato', 'o valor do extrato']].some(([c]) => antes[c] !== undefined && depois[c] === undefined)
      ? [`o arquivo não traz ${[['quantidade', 'a quantidade'], ['valorExtrato', 'o valor do extrato']].filter(([c]) => antes[c] !== undefined && depois[c] === undefined).map(([, n]) => n).join(' nem ')}: o que estava guardado sai.`] : []),
  ];
}

// Campo que o extrato não traz, mas que a pessoa já informou antes (ex.: a data da aplicação).
// Só quando há um único título aberto com a mesma instituição, tipo, aplicado e vencimento.
export function completarComGuardado(linha, titulos) {
  const vazios = OBRIGATORIOS.filter((c) => linha[c] === undefined);
  if (!vazios.length || !linha.aplicado || !linha.vencimento) return linha;
  const iguais = titulos.filter((t) => !t.resgatado && mesmoBanco(t, { instituicao: linha.instituicao ?? SEM_BANCO })
    && t.aplicado === linha.aplicado && t.vencimento === linha.vencimento && (!linha.tipo || t.tipo === linha.tipo)
    && (!linha.codigo || !t.codigo || normal(t.codigo) === normal(linha.codigo)));
  if (iguais.length !== 1) return linha;
  const usados = vazios.filter((c) => iguais[0][c] !== undefined);
  return { ...linha, ...Object.fromEntries(usados.map((c) => [c, iguais[0][c]])), doGuardado: usados };
}

// Cada título guardado só pode corresponder a uma linha do extrato.
export function mesclar(guardados, linhas, hoje = new Date().toISOString().slice(0, 10)) {
  const prontas = linhas.map((linha, i) => {
    const motivo = deFora(linha) ? 'o painel não calcula Tesouro com juros semestrais, Renda+ nem Educa+' : naoSuportado(linha);
    if (motivo) throw new Error(`${linha.nome ?? semNome(linha)}: ${motivo}.`);
    const limpa = Object.fromEntries(Object.entries(linha).filter(([k, v]) => v !== undefined && !['juros', 'posicao', 'mesmoTitulo', 'respostaIncompleto', 'naoLidos', 'doGuardado'].includes(k)));
    if (!['cdi', 'selic'].includes(limpa.indexador)) delete limpa.adicional;
    limpa.instituicao ??= SEM_BANCO;
    return { limpa, posicao: linha.posicao ?? i + 1, escolha: linha.mesmoTitulo, alvo: -1, candidatos: [] };
  });
  // Primeiro os de mesmo valor (duas compras no mesmo dia não trocam de lugar); sempre os abertos antes.
  const usados = new Set();
  const mesmoValor = (t, l) => mesmo(t, l) && t.aplicado === l.aplicado;
  // Antes de todos, o idêntico: títulos com o mesmo código e data não podem trocar de lugar.
  const identico = (t, l) => mesmoValor(t, l) && normal(t.codigo) === normal(l.codigo) && ['nome', 'tipo', 'indexador', 'taxa', 'adicional', 'vencimento'].every((c) => t[c] === l[c]);
  const igualEmTudo = (t, l) => identico(t, l) && ['valorExtrato', 'quantidade'].every((c) => t[c] === l[c]);
  for (const serve of [igualEmTudo, jaRespondido, identico, mesmoValor, mesmo, quaseMesmo]) {
    for (const resgatado of [false, true]) {
      for (const p of prontas) {
        if (p.alvo >= 0) continue;
        p.alvo = guardados.findIndex((t, i) => !usados.has(i) && Boolean(t.resgatado) === resgatado && serve(t, p.limpa));
        if (p.alvo >= 0) usados.add(p.alvo);
      }
    }
  }
  // O que sobrou e pode ser o mesmo título: primeiro as respostas já dadas, depois o que falta perguntar.
  for (const p of prontas.filter((o) => o.alvo < 0)) {
    p.alvo = guardados.findIndex((t, i) => !usados.has(i) && t.id === p.escolha && candidato(t, p.limpa));
    if (p.alvo >= 0) {
      usados.add(p.alvo);
      p.candidatos = [guardados[p.alvo]];
    }
  }
  for (const p of prontas) {
    const sobra = guardados.filter((t, i) => !usados.has(i) && candidato(t, p.limpa));
    if (p.candidatos.length) p.candidatos.push(...sobra); // respondida: dá para trocar a resposta
    else if (p.alvo < 0) p.candidatos = sobra;
  }
  const titulos = [...guardados];
  const detalhes = [];
  let proximo = titulos.length;
  for (const { limpa, posicao, alvo, escolha, candidatos } of prontas) {
    let k = alvo;
    const antes = guardados[alvo];
    const antigo = Boolean(antes && dataDe(limpa, hoje) && dataDe(antes, hoje) && dataDe(limpa, hoje) < dataDe(antes, hoje));
    if (antigo) {
      // Extrato mais velho que o gravado: ficam os valores que estão.
      if (escolha === antes.id) titulos[k] = { ...antes, jaVisto: [...new Set([...(antes.jaVisto ?? []), assinar(limpa)])] };
    } else if (antes) {
      titulos[k] = { ...antes, ...limpa, id: antes.id };
      // A linha nova não traz a taxa extra: a antiga não vale mais.
      if (limpa.adicional === undefined) delete titulos[k].adicional;
      // Mudou o aplicado (resgate parcial): quantidade e valor antigos não valem mais.
      if (antes.aplicado !== limpa.aplicado) {
        if (limpa.quantidade === undefined) delete titulos[k].quantidade;
        if (limpa.valorExtrato === undefined) { delete titulos[k].valorExtrato; delete titulos[k].dataExtrato; }
      }
    } else {
      let id;
      do { proximo += 1; id = `t${proximo}`; } while (titulos.some((t) => t.id === id));
      k = titulos.push({ id, nome: semNome(limpa), ...limpa }) - 1;
    }
    // Cada extrato deixa um ponto no histórico, inclusive os antigos importados depois.
    if (!antes || antes.aplicado === limpa.aplicado) {
      const pontos = new Map([...(antes?.historico ?? []), ...(antigo ? [limpa, antes] : [antes, limpa])
        .filter((t) => t?.valorExtrato && t.dataExtrato).map((t) => ({ data: t.dataExtrato, valor: t.valorExtrato }))].map((x) => [x.data, x.valor]));
      if (pontos.size > 1) titulos[k] = { ...titulos[k], historico: [...pontos].sort().map(([data, valor]) => ({ data, valor })) };
    } else if (!antigo && titulos[k].historico) {
      // Mudou o aplicado (resgate parcial): os valores antigos não se comparam mais.
      const { historico, ...semHistorico } = titulos[k];
      titulos[k] = semHistorico;
    }
    try { validarTitulos([titulos[k]]); } catch (erro) { throw new Error(erro.message.replace(/^Título 1:/, `Título ${posicao}:`)); }
    const resgatado = antes ? undefined : guardados.find((t, i) => t.resgatado && !usados.has(i) && parecido(t, limpa));
    const codigoRepetido = !antes && guardados.some((t) => comCodigo(t, limpa) && normal(t.codigo) === normal(limpa.codigo)
      && mesmoBanco(t, limpa) && t.inicio !== limpa.inicio);
    const aResponder = !antes && candidatos.length > 0 && escolha !== 'novo';
    const difere = antigo && Object.keys(limpa).some((c) => !['extratoData', 'dataExtrato'].includes(c) && limpa[c] !== antes[c]);
    let confirmar = antigo ? (difere ? [`este extrato é mais antigo que o já gravado de "${antes.nome}": nada deste título muda.`] : [])
      : aConfirmar(antes, titulos[k], resgatado);
    if (aResponder) confirmar = [...confirmar, `parece com "${candidatos[0].nome}" (${candidatos[0].instituicao}, ${dinheiro(candidatos[0].aplicado)}), que já está guardado. Responda se é o mesmo título.`];
    detalhes.push({ acao: antes ? 'atualiza' : 'novo', ...(antes && { antes }), depois: titulos[k], codigoRepetido,
      confirmar, antigo, candidatos, aResponder });
  }
  const quantos = (acao) => detalhes.filter((d) => d.acao === acao).length;
  return { titulos: titulos.length ? validarTitulos(titulos) : titulos, novos: quantos('novo'), atualizados: quantos('atualiza'), detalhes };
}

// ---------- Incompletos já guardados ----------
// É o mesmo título com dados faltando? Banco, tipo, código (ou nome) iguais, e nada que os dois tragam pode diferir.
// Sem código, é preciso ter o aplicado e o vencimento nos dois. Na dúvida, não é.
const IGUAIS_SE_VIEREM = ['inicio', 'vencimento', 'aplicado', 'indexador', 'taxa', 'adicional'];
function mesmoIncompleto(a, b) {
  if (!a.tipo || a.tipo !== b.tipo || !mesmoBanco(a, b)) return false;
  if (a.emissor && b.emissor && chaveBanco(a.emissor) !== chaveBanco(b.emissor)) return false;
  const codigos = comCodigo(a, b);
  if (codigos ? normal(a.codigo) !== normal(b.codigo) : normal(a.nome) !== normal(b.nome)) return false;
  if (IGUAIS_SE_VIEREM.some((c) => a[c] !== undefined && b[c] !== undefined && a[c] !== b[c])) return false;
  return Boolean(codigos) || [a, b].every((t) => t.aplicado !== undefined && t.vencimento !== undefined);
}

const pontosDe = (...titulos) => [...new Map(titulos.flatMap((t) => [...(t.historico ?? []),
  ...(t.valorExtrato && t.dataExtrato ? [{ data: t.dataExtrato, valor: t.valorExtrato }] : [])]).map((p) => [p.data, p.valor]))]
  .sort(([a], [b]) => a.localeCompare(b)).map(([data, valor]) => ({ data, valor }));
const comHistorico = (titulo, pontos) => (pontos.length > 1 ? { ...titulo, historico: pontos } : titulo);

// Junta o registro guardado com o que veio agora: vale o do extrato mais novo.
function fundir(guardado, novo) {
  const antigo = Boolean(guardado.extratoData && novo.extratoData && novo.extratoData < guardado.extratoData);
  const [velho, atual] = antigo ? [novo, guardado] : [guardado, novo];
  return { acao: antigo ? 'antigo' : 'atualiza', titulo: comHistorico({ ...velho, ...atual }, pontosDe(velho, atual)) };
}

// Mesma data de extrato e outro valor: pode ser o arquivo corrigido ou um segundo título. Só a pessoa sabe.
const conflita = (guardado, novo) => novo.valorExtrato !== undefined && (pontosDe(guardado).some((p) => p.data === novo.dataExtrato && p.valor !== novo.valorExtrato)
  || (guardado.extratoData === novo.extratoData && guardado.valorExtrato !== undefined && guardado.valorExtrato !== novo.valorExtrato));
const distancia = (a, b) => Math.abs((a.valorExtrato ?? 0) - (b.valorExtrato ?? 0));

// Era o mesmo título: o valor do arquivo novo passa a ser o daquela data.
function corrigirValor({ titulo }, novo) {
  if (novo.valorExtrato !== undefined && novo.dataExtrato) {
    if (titulo.dataExtrato === novo.dataExtrato) titulo.valorExtrato = novo.valorExtrato;
    if (titulo.historico) titulo.historico = titulo.historico.map((p) => (p.data === novo.dataExtrato ? { ...p, valor: novo.valorExtrato } : p));
  }
  return { acao: 'atualiza', titulo };
}

// O que fica guardado depois de importar: "r" é o resultado de mesclar; "incompletos", as linhas que ficaram sem dados.
// "respostas": por linha incompleta, 'novo' ou o valor guardado que é o mesmo título. "dois": por detalhe, não juntar.
export function juntarImportacao(separados, r, incompletos, respostas = [], dois = []) {
  const lista = [...separados];
  const usados = new Set();
  const candidatos = (novo) => lista.map((t, k) => k).filter((k) => !usados.has(k) && lista[k]?.incompleto && !erroIncompleto(lista[k]) && mesmoIncompleto(lista[k], novo));
  // Primeiro os idênticos, para duas compras iguais não trocarem de lugar.
  const exatos = incompletos.map((novo) => {
    const k = lista.findIndex((t, i) => !usados.has(i) && JSON.stringify(t) === JSON.stringify(novo));
    if (k >= 0) usados.add(k);
    return k;
  });
  const linhas = incompletos.map((novo, n) => {
    if (exatos[n] >= 0) return { acao: 'igual' };
    const iguais = candidatos(novo).sort((a, b) => distancia(lista[a], novo) - distancia(lista[b], novo)
      || (lista[b].extratoData ?? '').localeCompare(lista[a].extratoData ?? ''));
    const guardar = () => { usados.add(lista.push(novo) - 1); return { acao: 'novo' }; };
    if (!iguais.length) return guardar();
    const livres = iguais.filter((k) => !conflita(lista[k], novo));
    let k = livres[0], opcoes;
    if (k === undefined) {
      opcoes = iguais.map((i) => lista[i].valorExtrato);
      if (respostas[n] === 'novo') return { ...guardar(), opcoes };
      k = iguais.find((i) => String(lista[i].valorExtrato) === respostas[n]);
      if (k === undefined) return { acao: 'perguntar', opcoes };
    }
    const junto = opcoes ? corrigirValor(fundir(lista[k], novo), novo) : fundir(lista[k], novo);
    lista[k] = junto.titulo;
    usados.add(k);
    return { acao: junto.acao, outros: livres.length > 1 ? livres.length - 1 : 0, ...(opcoes && { opcoes }) };
  });
  // O título que agora veio completo toma o lugar do registro incompleto (um para cada).
  let titulos = r.titulos;
  const absorvidos = [], mantidos = [], parecidos = [], saem = new Set();
  r.detalhes.forEach((d, detalhe) => {
    const iguais = candidatos(d.depois).sort((a, b) => distancia(lista[a], d.depois) - distancia(lista[b], d.depois));
    if (!iguais.length) return;
    // Já havia o título nas contas: pode ser outra compra igual. Não some sozinho.
    if (d.acao !== 'novo') { parecidos.push({ detalhe, quantos: iguais.length, nome: lista[iguais[0]].nome }); return; }
    const velho = lista[iguais[0]];
    // A pessoa disse que são dois títulos: o incompleto fica.
    if (dois[detalhe]) { mantidos.push({ detalhe, nome: velho.nome }); return; }
    usados.add(iguais[0]);
    saem.add(iguais[0]);
    const pontos = pontosDe(velho, d.depois);
    const ultimo = pontos.at(-1);
    titulos = titulos.map((t) => (t.id !== d.depois.id ? t : comHistorico({ ...t,
      ...(ultimo && { valorExtrato: ultimo.valor, dataExtrato: ultimo.data }) }, pontos)));
    absorvidos.push({ detalhe, nome: velho.nome });
    if (iguais.length > 1) parecidos.push({ detalhe, quantos: iguais.length - 1, nome: velho.nome });
  });
  return { titulos, separados: lista.filter((_, k) => !saem.has(k)), linhas, absorvidos, mantidos, parecidos };
}
