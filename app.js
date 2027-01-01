// Telas do painel. As contas ficam em calculos.js; as regras, em regras.js.
import * as c from './calculos.js';
import { REGRAS } from './regras.js';
import { CARTEIRA_FICTICIA } from './carteira-ficticia.js';
import { TIPOS, lerImportacao, faltando, avisosImportacao, mesclar, perguntaJuros, deFora, igualGuardado, guardarIncompleto, ordenarPorData, jaCompletado, completarComGuardado, juntarImportacao } from './importacao.js';
import { CHAVES, SEM_GRAVAR, abrir, gravar, juntar, corrigirSeparado, corrigirTitulo, lerCopia, restaurar, posicaoSeparado, paraSalvarIlegivel, apagarIncompletos } from './armazenamento.js';
import { prazo, pontosAbaixo, mudancas, pedidoParaCopiar, nomesFGC, pctCDI, escalaCDI, origemDoMes, textoApagarIncompletos, nomeDoMes, semPontoFinal } from './textos.js';

const tela = document.getElementById('tela');
const CORES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];
const TRACOS = ['', '8 4', '2 3', '12 4 2 4', '5 3', '1 0'];

const esc = (s) => String(s).replace(/[&<>"']/g, (l) => `&#${l.charCodeAt(0)};`);
const R = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const D = (d) => d.split('-').reverse().join('/');
const P = (v) => `${v.toFixed(1).replace('.', ',')}%`;
const delta = (v) => (v >= 0 ? `<span class="up">▲ +${R(v)}</span>` : `<span class="down">▼ −${R(-v)}</span>`);
const hojeLocal = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

// ---------- Dados guardados só neste aparelho ----------
// Só toca no localStorage na hora de usar: bloqueado, o próprio acesso dá erro.
const loja = {
  getItem: (chave) => localStorage.getItem(chave),
  setItem: (chave, valor) => localStorage.setItem(chave, valor),
  removeItem: (chave) => localStorage.removeItem(chave),
};
const ler = (chave) => { try { return JSON.parse(loja.getItem(chave)); } catch { return null; } };
const guardado = () => abrir(loja);
// Apaga as chaves pedidas; se o aparelho não deixar, avisa.
function remover(...chaves) {
  try { chaves.forEach((chave) => loja.removeItem(chave)); } catch { alert(SEM_GRAVAR); }
}

// Uma oferta estragada não vai para a tela.
function ofertaGuardada() {
  const oferta = ler('painel.oferta');
  if (!oferta) return { oferta: null };
  try { return { oferta: c.validarOferta(oferta) }; } catch (erro) { return { oferta: null, erro: erro.message }; }
}

let indices, titulos, separados, ficticia, ilegivel, bloqueado, hoje, dados;
function recalcular() {
  const meus = guardado();
  // Dado ilegível não vira carteira fictícia, para não ser gravado por cima.
  ilegivel = meus.estado === 'ruim' ? meus : null;
  bloqueado = meus.estado === 'bloqueado';
  ficticia = meus.estado === 'vazio';
  titulos = ficticia ? CARTEIRA_FICTICIA : meus.titulos;
  separados = meus.separados;
  hoje = hojeLocal();
  dados = c.carteira(titulos, hoje, indices, separados.filter((s) => s.incompleto).map((s) => s.titulo));
}

// ---------- Pedaços de tela ----------
const aviso = (texto) => `<div class="alerta"><i aria-hidden="true">⚠</i> <span>${texto}</span></div>`;
function dataDosDados() {
  if (indices.exemplo) return aviso(`Taxas de exemplo (CDI ${P(indices.cdi * 100)}, Selic ${P(indices.selic * 100)}, IPCA ${P(indices.ipca * 100)} ao ano). Não são as taxas reais.`);
  const precos = c.dataValida(indices.precos?.data) ? indices.precos.data : null;
  const velhos = [c.dadoVelho(indices.data, hoje) && 'CDI e Selic', precos && c.dadoVelho(precos, hoje) && 'preços do Tesouro',
    c.diasCorridos(indices.ipcaData, hoje) > 75 && 'IPCA'].filter(Boolean);
  const semPrecos = indices.precos ? '' : aviso('Os preços do Tesouro não puderam ser lidos. Os títulos do Tesouro usam o extrato ou uma estimativa.');
  return `${semPrecos}<p class="leg">CDI e Selic de ${D(indices.data)} · IPCA de ${indices.ipcaData.slice(5, 7)}/${indices.ipcaData.slice(0, 4)}${precos ? ` · preços do Tesouro de ${D(precos)}` : ''}</p>
${velhos.length ? aviso(`Dados velhos: ${velhos.join(', ')}. Os valores podem estar desatualizados.`) : ''}`;
}
function avisosDosTitulos() {
  const antigos = dados.abertas.filter((l) => l.hoje.fonte && c.dadoVelho(l.hoje.fonte.data, hoje));
  const deQuando = (l) => `${l.hoje.fonte.origem} de ${D(l.hoje.fonte.data)}`;
  const velhos = !antigos.length ? [] : [aviso(antigos.length === 1 ? `${esc(antigos[0].nome)}: o valor é do ${deQuando(antigos[0])}, não é de hoje.`
    : `${antigos.length} títulos com valor que não é de hoje: ${antigos.map((l) => `${esc(l.nome)} (${deQuando(l)})`).join('; ')}.`)];
  const problemas = dados.abertas.filter((l) => l.problema)
    .map((l) => aviso(`${esc(l.nome)}: ${l.problema}. Os valores dele podem estar errados.`));
  const longe = dados.abertas.filter((l) => l.hoje.precoRecusado)
    .map((l) => aviso(`${esc(l.nome)}: o preço oficial do Tesouro ficou mais de ${PT(REGRAS.diferencaMaximaPreco)} diferente ${l.tipo === 'Tesouro Selic'
      ? 'do esperado pelo aplicado ou extrato e não foi usado. Confira a quantidade de títulos.'
      : 'do valor do extrato e não foi usado. Confira se este título paga juros semestrais.'}`));
  const futuras = dados.abertas.filter((l) => l.futura)
    .map((l) => aviso(`${esc(l.nome)}: a aplicação ainda não aconteceu (data ${D(l.inicio)}). Ele está somado nos totais pelo valor aplicado. Confira a data.`));
  return [...futuras, ...velhos, ...problemas, ...longe].join('');
}
// O botão nativo vem no idioma do aparelho ("Choose File"): fica escondido atrás de um em português.
const campoArquivo = (id, rotulo, varios = false) => `<label class="arquivo">${rotulo}<span>Escolher arquivo${varios ? '(s)' : ''}</span><input type="file" id="${id}" accept="application/json,.json"${varios ? ' multiple' : ''}></label>`;
const comProblema = () => separados.filter((s) => !s.incompleto);
const abertosParciais = () => dados.parciais.filter((l) => !l.encerrado);
// Abertos com data de vencimento, completos ou não, no mesmo formato das listas.
const comVencimento = () => [...dados.abertas.map((l) => ({ ...l, valorFim: l.fim.liquido })),
  ...abertosParciais().filter((l) => l.venc).map((l) => ({ ...l, valorFim: l.noVencimento }))];
const foraDoNumero = () => {
  const f = dados.foraDoTotal;
  return f.quantos ? aviso(`Fora do número acima: ${f.quantos} título(s) sem dados para calcular o líquido${f.aplicado ? ` · aplicado ${R(f.aplicado)}` : ''}${f.bruto ? ` · valor bruto conhecido ${R(f.bruto)}` : ''}. O motivo de cada um está na Carteira.`) : '';
};
// Título por título, o que entrou na soma e o que ficou de fora.
function comoFoiSomado() {
  const linha = (l, valor, como) => `<li><b>${esc(l.nome ?? 'Sem nome')}</b> (${esc(l.instituicao ?? 'Não informada')}): ${valor === null ? '' : `${R(valor)} · `}${como}</li>`;
  return `<details><summary>Ver o que foi somado, título por título</summary><ul class="leg">${[
    ...dados.abertas.map((l) => linha(l, l.aplicado, 'valor aplicado')),
    ...abertosParciais().map((l) => (l.aplicado !== null ? linha(l, l.aplicado, 'valor aplicado')
      : l.valorExtrato ? linha(l, l.valorExtrato, 'valor atual do extrato (o aplicado não veio)') : linha(l, null, 'não somado: o arquivo não trouxe nenhum valor'))),
    ...dados.encerradas.map((l) => linha(l, null, `fora da soma: ${l.resgatado ? 'resgatado' : `venceu em ${D(l.vencimento)}`}`)),
    ...dados.parciais.filter((l) => l.encerrado).map((l) => linha(l, null, `fora da soma: venceu em ${D(l.vencimento)}`)),
    ...comProblema().map((s) => linha(s.titulo ?? {}, null, 'fora da soma: guardado com problema')),
  ].join('')}</ul><p class="leg">Título que não está nesta lista não foi gravado: importe o arquivo dele de novo.</p></details>`;
}
const totalInvestido = () => {
  const i = dados.investido;
  return `<div class="investido"><small>Total investido · ${i.titulos} título(s)</small><b>${R(i.total)}</b>${i.doExtrato.quantos ? `<small>Inclui ${R(i.doExtrato.valor)} de ${i.doExtrato.quantos} título(s) sem valor aplicado no arquivo: entrou o valor atual do extrato.</small>` : ''}${i.semValor ? `<small class="motivo">${i.semValor} título(s) sem nenhum valor no arquivo não somam.</small>` : ''}${comoFoiSomado()}</div>`;
};
// Escolheu vários arquivos e não terminou: o que falta ainda não entrou nas contas.
const importacaoAberta = () => (pendente && location.hash !== '#importar'
  ? aviso(`A importação não terminou: ${fila.length + 1} arquivo(s) ainda não foram gravados e não entram nas contas. <a href="#importar">Terminar em Importar</a>.`) : '');
// Fica no fim de cada tela: o que importa aparece primeiro.
const avisoFaltas = () => (dados.parciais.length ? aviso(`${dados.parciais.length} título(s) importado(s) com dados faltando: aparecem com o que há, e o resto vazio com o motivo. <a href="#carteira" data-completar>Completar na Carteira</a>. Para tirar só uma repetição, use Apagar na Carteira. O botão a seguir apaga todos: <button class="mini" id="apagar-incompletos">${dados.parciais.length === 1 ? 'Apagar o registro' : `Apagar os ${dados.parciais.length}`} com dados faltando</button>`) : '');
const cabecalho = (nome) => `<header><h1>${nome}</h1><p>Posição em ${D(hoje)}${ficticia ? ' · carteira fictícia' : ''}</p></header>
${importacaoAberta()}${dataDosDados()}${comProblema().length ? aviso(`${comProblema().length} título(s) guardado(s) com problema ficaram fora das contas. Nada foi apagado. <a href="#carteira">Corrigir ou apagar na Carteira</a>.`) : ''}`;

const alertaFGC = () => {
  const avisos = dados.fgc.acimaDoLimite.map((i) => aviso(`<b>FGC:</b> ${esc(i)} soma ${R(dados.fgc.porInstituicao[i])}, acima da garantia de ${R(REGRAS.fgc.porInstituicao)}.`));
  if (dados.fgc.acimaDoTetoGlobal) avisos.push(aviso(`<b>FGC:</b> o total coberto passa de ${R(REGRAS.fgc.tetoGlobal)}.`));
  const teto = dados.fgcTetoVencimento;
  if (teto) avisos.push(aviso(`<b>FGC no vencimento:</b> somando até ${R(REGRAS.fgc.porInstituicao)} por instituição, o total coberto pode chegar a ${R(teto.valor)} em ${D(teto.data)}, acima do teto de ${R(REGRAS.fgc.tetoGlobal)} (estimativa).`));
  avisos.push(...dados.fgcVencimento.map((b) => aviso(`<b>FGC no vencimento:</b> ${esc(b.instituicao)} hoje está dentro da garantia, mas pode chegar a ${R(b.valor)} em ${D(b.data)} (estimativa).`)));
  return avisos.join('');
};

const avisoEncerrados = () => (dados.encerradas.length
  ? `<p class="leg">${dados.encerradas.length} título(s) vencido(s) ou resgatado(s) fora dos totais. <a href="#carteira">Ver na Carteira</a>.</p>` : '');

const listaVencimentos = (linhas) => `<ul class="linha">${linhas.map((l) => `<li class="${l.venc.situacao === 'em dia' ? '' : 'urg'}"><time>${D(l.vencimento)}</time><span>${esc(l.nome)}<small>${esc(l.instituicao)} · ${l.venc.situacao === 'em dia' ? '' : '⚠ '}${prazo(l.venc)}</small></span><b>${l.valorFim === null ? '—' : R(l.valorFim)}</b></li>`).join('')}</ul>`;

// O essencial antes do número grande: o que vence, o próximo e o FGC.
// Só o que não aparece em outro quadro: o que venceu há pouco.
function resumoRapido() {
  const venceram = c.venceuHaPouco(dados.encerradas);
  return venceram.length ? `<article class="card curto"><p class="atencao"><b>⚠ Venceu há pouco:</b> ${venceram.map((l) => `${esc(l.nome)} (${esc(l.instituicao)}), ${R(l.hoje.liquido)}`).join('; ')} (líquido estimado). Confira se o dinheiro caiu na conta.</p></article>` : '';
}
function venceLogo() {
  const { itens, proximo } = c.proximos(comVencimento());
  const corpo = itens.length ? listaVencimentos(itens)
    : `<p>Nada vence nos próximos ${REGRAS.avisoVencimentoDias} dias.${proximo ? ' O próximo é:' : ''}</p>${proximo ? listaVencimentos([proximo]) : ''}`;
  return `${corpo}<p class="leg"><a href="#vencimentos">Ver todos os vencimentos</a> · valores estimados no vencimento</p>`;
}

// Sem nenhum título com cálculo, não há soma: traço, e não "R$ 0,00".
const somado = (v) => (dados.calculados ? R(v) : '—');

// Nada em aberto: em vez de "R$ 0,00", dizer o que aconteceu.
const semAbertos = () => (!dados.abertas.length && !abertosParciais().length && dados.encerradas.length
  ? `<article class="card"><h2>${dados.encerradas.some((l) => l.resgatado) ? 'Todos os seus títulos já venceram ou foram resgatados' : 'Todos os seus títulos já venceram'}</h2><p>Os valores de cada um estão na Carteira. <a href="#carteira">Ver na Carteira</a>.</p></article>` : '');

// Carência e liquidez, como vieram.
const resgate = (l) => (l.carencia > hoje ? `em carência: resgate a partir de ${D(l.carencia)}`
  : `resgate antecipado: ${l.liquidez === undefined ? 'não informado' : l.liquidez ? 'permite' : 'não permite'}`);

// Campo sem valor fica com traço; o motivo aparece uma vez, junto do nome.
const celula = (rotulo, valor, mostrar = R) => `<td data-l="${rotulo}">${valor === null ? '—' : mostrar(valor)}</td>`;
function porQue(l) {
  const campos = [['bruto', 'bruto'], ['liquido', 'imposto, líquido e ganho'], ['noVencimento', 'valor no vencimento']];
  const grupos = new Map(l.aplicado === null ? [['não veio no arquivo', ['aplicado']]] : []);
  for (const [chave, nome] of campos) {
    const motivo = l.motivos[chave];
    if (motivo) grupos.set(motivo, [...(grupos.get(motivo) ?? []), nome]);
  }
  return [...grupos].map(([motivo, nomes]) => `<small class="motivo">Sem ${esc(nomes.join(', '))}: ${esc(motivo)}.</small>`).join('');
}
const linhasParciais = (acoes) => dados.parciais.map((l, k) => `<tr><td><b>${esc(l.nome ?? 'Sem nome')}</b><small>${esc(l.instituicao ?? 'Não informada')} · ${l.vencimento ? `${l.encerrado ? 'venceu' : 'vence'} ${D(l.vencimento)}` : 'vencimento não informado'} · dados faltando${l.fonte ? ` · ${l.fonte}` : ''}${l.encerrado ? ' · fora dos totais' : ''}</small><small>${resgate(l)}</small>${porQue(l)}${acoes ? `<a class="mini" href="#carteira" data-completar="${k}">Completar</a>` : ''}</td>${celula('Aplicado', l.aplicado)}${celula('Bruto hoje', l.bruto)}${celula('Imposto (estimado)', l.imposto)}${celula('Custódia (estimada)', l.custodia)}${celula('Líquido hoje', l.liquido)}${celula('Ganho líquido', l.ganho, delta)}${celula('No vencimento (estimativa)', l.noVencimento)}</tr>`).join('');

const tabela = (acoes = false) => `<table class="tb"><thead><tr><th>Título</th><th>Aplicado</th><th>Bruto hoje</th><th>Imposto (estim.)</th><th>Custódia (estim.)</th><th>Líquido hoje</th><th>Ganho líquido</th><th>No vencimento (estim.)</th></tr></thead><tbody>${dados.abertas.map((l) => `<tr><td><b>${esc(l.nome)}</b><small>${esc(l.instituicao)} · vence ${D(l.vencimento)} · ${l.hoje.fonte ? `${l.hoje.fonte.origem} de ${D(l.hoje.fonte.data)}` : 'estimativa'}${l.valorExtrato && l.hoje.fonte?.origem !== 'extrato' ? ` · no extrato de ${D(l.dataExtrato)}: ${R(l.valorExtrato)}` : ''}</small><small>${resgate(l)}</small>${acoes && !ficticia ? `<button class="mini" data-resgatar="${esc(l.id)}">Já resgatei</button> <button class="mini" data-editar="${esc(l.id)}">Corrigir</button> <button class="mini" data-excluir="${esc(l.id)}">Apagar</button>` : ''}</td><td data-l="Aplicado">${R(l.aplicado)}</td><td data-l="Bruto hoje">${R(l.hoje.bruto)}</td><td data-l="Imposto (estimado)">${R(l.hoje.ir + l.hoje.iof)}</td><td data-l="Custódia (estimada)">${R(l.hoje.custodia)}</td><td data-l="Líquido hoje"><b>${R(l.hoje.liquido)}</b></td><td data-l="Ganho líquido">${delta(l.ganho)}</td><td data-l="No vencimento (estimativa)">${R(l.fim.liquido)}</td></tr>`).join('')}${linhasParciais(acoes)}</tbody></table>`;

const listaEncerrados = () => (dados.encerradas.length ? `<article class="card"><h2>Vencidos e resgatados (fora dos totais)</h2><ul class="linha">${dados.encerradas.map((l) => `<li><time>${D(l.resgatado ?? l.vencimento)}</time><span>${esc(l.nome)}<small>${esc(l.instituicao)} · ${l.resgatado ? 'resgatado' : 'vencido'} · aplicado ${R(l.aplicado)}</small><small>Na saída (estimativa): bruto ${R(l.hoje.bruto)} · imposto ${R(l.hoje.ir + l.hoje.iof)}${l.hoje.custodia ? ` · custódia ${R(l.hoje.custodia)}` : ''} · líquido ${R(l.hoje.liquido)} · ${delta(l.ganho)}</small></span><span class="acoes">${ficticia ? '' : `${l.resgatado ? `<button class="mini" data-desfazer="${esc(l.id)}">Desfazer</button>` : ''}<button class="mini" data-excluir="${esc(l.id)}">Apagar</button>`}</span></li>`).join('')}</ul></article>` : '');

const textoFalta = (t) => (faltando(t).length
  ? `Incompleto. Falta: ${faltando(t).map((n) => (n === 'juros' ? 'dizer se paga juros semestrais' : ROTULOS[n])).join(', ')}.`
  : 'Incompleto: confira os dados e salve a correção.');

// Títulos incompletos ou com problema: aqui dá para completar, corrigir ou apagar.
const CAMPOS_SEPARADO = () => [...Object.keys(ROTULOS), 'resgatado'];
const listaSeparados = () => (separados.length ? `<article class="card" id="completar"><h2>${dados.parciais.length ? 'Completar ou apagar' : 'Guardados com problema (fora das contas)'}</h2>${separados.map(({ titulo, erro, incompleto }, k) => {
  const t = titulo && typeof titulo === 'object' ? titulo : {};
  return `<div${incompleto ? ' data-incompleto' : ''}><p><b>${esc(t.nome ?? 'Sem nome')}</b> · ${esc(t.instituicao ?? 'sem instituição')}${Number.isFinite(t.aplicado) ? ` · aplicado ${R(t.aplicado)}` : ''}${incompleto && Number.isFinite(t.valorExtrato) ? ` · no extrato ${R(t.valorExtrato)}` : ''}</p>${aviso(esc(incompleto ? textoFalta(t) : erro))}
<details><summary>Corrigir</summary><form class="grade separado" data-separado="${k}">${CAMPOS_SEPARADO().map((n) => campo(t, k, n, '') + (n === 'tipo' && t.incompleto && (!t.tipo || perguntaJuros(t)) ? campoJuros(t, k, '') : '')).join('')}<button class="acao">Salvar correção</button></form><p class="atencao" role="alert"></p></details>
<button class="mini" data-apagar-separado="${k}">Apagar</button></div>`;
}).join('')}</article>` : '');

// Correção de um título completo em aberto (a carteira fictícia não é editada).
let corrigindo = null;
function formCorrecao() {
  const t = !ficticia && dados.abertas.some((l) => l.id === corrigindo) && titulos.find((o) => o.id === corrigindo);
  if (!t) return '';
  return `<article class="card" id="corrigir"><h2>Corrigir: ${esc(t.nome)} (${esc(t.instituicao)})</h2>
<form class="grade" data-correcao="${esc(t.id)}">${Object.keys(ROTULOS).map((n) => campo(t, '', n, '') + (n === 'tipo' && !perguntaJuros(t) ? campoJuros(t, '', '').replace('<label', '<label hidden') : '')).join('')}<button class="acao">Salvar correção</button><button type="button" class="acao" id="cancelar-correcao">Cancelar</button></form><p class="atencao" role="alert"></p></article>`;
}

function salvarCorrecao(form) {
  const id = form.dataset.correcao;
  const antes = guardado();
  const velho = titulos.find((t) => t.id === id);
  if (JSON.stringify(antes.titulos.find((t) => t.id === id)) !== JSON.stringify(velho)) { alert(MUDOU); return mostrar(); }
  // Só o que foi mexido, para nenhum número mudar sozinho no arredondamento.
  const campos = {};
  for (const [nome, texto] of new FormData(form)) {
    const controle = form.elements[nome];
    const inicial = controle.options ? [...controle.options].find((o) => o.defaultSelected)?.value ?? '' : controle.defaultValue;
    if (texto !== inicial) campos[nome] = converter(nome, texto);
  }
  try {
    const mudanca = corrigirTitulo(antes, id, campos);
    const outros = antes.titulos.filter((t) => t.id !== id);
    const igual = !igualGuardado(outros, velho) && igualGuardado(outros, mudanca.titulos.find((t) => t.id === id));
    if (igual && !confirm(`Já há nas contas um título parecido: "${igual.nome}" (${igual.instituicao}, ${R(igual.aplicado)}). Se for o mesmo, cancele e apague um deles, para não somar em dobro. Salvar mesmo assim?`)) return;
    gravar(loja, antes, mudanca);
    corrigindo = null;
    mostrar();
  } catch (erro) {
    form.parentElement.querySelector('[role=alert]').textContent = erro.message.replace(/^Título 1: /, '');
  }
}

const nomeDoRendimento = (o) => ({ cdi: `${PT(o.taxa)} do CDI`, selic: `${PT(o.taxa)} da Selic`, pre: `${PT(o.taxa)} ao ano`, ipca: `IPCA + ${PT(o.taxa)} ao ano` }[o.indexador]);
const PT = (v) => `${String(+(v * 100).toFixed(2)).replace('.', ',')}%`;
const vencidaAOferta = (o) => o.vencimento <= hoje;

// Qual é a oferta, de quando é, e como tirá-la.
function descricaoOferta(o) {
  const idade = o.digitadaEm ? c.diasCorridos(o.digitadaEm, hoje) : null;
  return `<p><b>Oferta:</b> ${esc(o.tipo)} do ${esc(o.instituicao)}, ${nomeDoRendimento(o)}, até ${D(o.vencimento)} · ${o.digitadaEm ? `digitada em ${D(o.digitadaEm)}` : 'sem data de quando foi digitada'}. <button class="mini" id="remover-oferta">Remover oferta</button></p>
${vencidaAOferta(o) ? aviso('Esta oferta já venceu. Remova ou digite outra.') : idade === null || idade > REGRAS.avisoOfertaVelhaDias ? aviso('Confirme no banco se esta oferta ainda vale.') : ''}`;
}

const comparacoes = () => {
  const { oferta } = ofertaGuardada();
  return oferta && !vencidaAOferta(oferta) ? { oferta, linhas: c.compararOferta(dados.linhas, oferta, hoje, indices) } : null;
};

// Título com resgate antecipado que vence hoje não tem o que trocar.
const venceHoje = () => dados.abertas.filter((l) => l.liquidez && l.vencimento === hoje)
  .map((l) => `<p>${esc(l.nome)} (${esc(l.instituicao)}) vence hoje: o dinheiro sai no próprio vencimento, não há o que resgatar antes. Confira se caiu na conta.</p>`).join('');

function cartaoTroca() {
  const { oferta, erro } = ofertaGuardada();
  if (erro) return `${aviso(`A oferta guardada não pôde ser usada. ${esc(erro)}`)}<p><a href="#comparacao">Digite a oferta de novo</a>.</p>`;
  if (!oferta) return '<p>Ainda não há uma oferta para comparar. <a href="#comparacao">Digite uma oferta</a> que você viu no banco.</p>';
  const r = comparacoes();
  if (!r) return descricaoOferta(oferta);
  const resgataveis = r.linhas.filter((l) => !l.semResgate);
  if (!resgataveis.length) return `${descricaoOferta(oferta)}${venceHoje() || '<p>Nenhum título em aberto permite resgate antecipado.</p>'}`;
  const possiveis = resgataveis.filter((l) => l.comparavel);
  if (!possiveis.length) {
    return `${descricaoOferta(oferta)}<p>${resgataveis.every((l) => l.venceAntes) ? 'Os seus títulos que permitem resgate vencem antes de dar para trocar.' : 'Não dá para comparar direto: a oferta acaba antes dos seus títulos que permitem resgate.'}</p>${venceHoje()}`;
  }
  const m = possiveis.reduce((a, b) => (b.diferenca > a.diferenca ? b : a));
  return `${descricaoOferta(oferta)}<p>${m.diferenca > 0 ? 'Maior diferença a favor da troca' : 'A troca não rende mais em nenhum título comparável. A menor perda seria'}: <b>${esc(m.nome)}</b> (${esc(m.instituicao)}), comparado em ${D(m.vencimento)}. É uma estimativa; a decisão é sua.</p>
<div class="comp"><div><small>Manter</small><b>${R(m.manter)}</b></div><div><small>Trocar</small><b>${R(m.trocar)}</b></div><div><small>Diferença</small><b>${delta(m.diferenca)}</b></div></div>
${m.avisos.length ? `<ul class="avisos">${m.avisos.map((a) => `<li>⚠ ${esc(a)}</li>`).join('')}</ul>` : ''}`;
}

function graficoPontos(grupos) {
  const porId = new Map(grupos.flatMap((g) => g.itens).filter((a) => a.id).map((a) => [a.id, a]));
  // Mesma data e mesmo líquido do parecer: com extrato antigo, o período termina na data dele.
  const todos = dados.abertas.map((l) => ({ ...l, ativo: porId.get(l.id), ...c.doPeriodo(porId.get(l.id)) })).filter((l) => l.dias > 0);
  if (!todos.length) return '';
  const itens = todos.filter((l) => l.aa !== null).map((l) => ({ ...l, aa: l.aa * 100 })).sort((a, b) => b.aa - a.aa);
  const periodo = (l) => `${delta(l.ganho)} · ${P((l.ganho / l.aplicado) * 100)} em ${l.dias} ${l.dias === 1 ? 'dia' : 'dias'}${l.ativo.data < hoje ? ` (até ${D(l.ativo.data)})` : ''}`;
  const cedo = todos.filter((l) => l.aa === null).map((l) => `<li><div class="rot"><span>${marca(l.ativo)} <b>${esc(l.nome)}</b> · ${esc(l.instituicao)}</span><strong>cedo para comparar</strong></div><small>${periodo(l)}</small></li>`).join('');
  let lista = '', escala = '';
  if (itens.length) {
    // Perda não entra na escala, para não achatar os outros.
    const ganhos = itens.map((l) => l.aa).filter((v) => v >= 0);
    const lo = Math.floor(Math.min(...(ganhos.length ? ganhos : [0])) * 2) / 2 - 0.5;
    const hi = Math.ceil(Math.max(...(ganhos.length ? ganhos : [0])) * 2) / 2 + 0.5;
    const x = (v) => (Math.max(v - lo, 0) / (hi - lo)) * 100;
    lista = itens.map((l, k) => `<li><div class="rot"><span>${marca(l.ativo)} <b>${esc(l.nome)}</b> · ${esc(l.instituicao)}</span><strong>${l.aa < 0 ? `<span class="down">perda de ${perdeu(l.ativo)}</span>` : `${P(l.aa)} a.a.`}</strong></div><div class="trilho" aria-hidden="true"><s style="width:${x(l.aa)}%"></s><em style="left:${x(l.aa)}%"></em></div><small>${periodo(l)}${l.aa < 0 ? '' : k ? ` · ${pontosAbaixo(itens[0].aa - l.aa)}` : ' · maior rendimento'}</small></li>`).join('');
    escala = `<div class="eixo"><span>${P(lo)}</span><span>${P((lo + hi) / 2)}</span><span>${P(hi)}</span></div><p class="leg">Escala ampliada (não começa em zero) para mostrar a diferença.</p>`;
  }
  return `<article class="card graf"><h2>Comparação dos rendimentos (líquido estimado, ao ano)</h2><ol>${lista}${cedo}</ol>${escala}${cedo ? `<p class="leg">Com menos de ${REGRAS.diasMinimosParaAnualizar} dias aplicados, o painel mostra só o ganho do período.</p>` : ''}</article>`;
}

// ---------- Cartões por instituição e comparação com o CDI ----------
// O mesmo número e a mesma cor acompanham o título nos cartões, no ranking e no gráfico.
function ativos() {
  const grupos = c.porInstituicao(dados, indices, hoje);
  grupos.flatMap((g) => g.itens).forEach((a, k) => Object.assign(a, { n: k + 1, cor: CORES[k % CORES.length], traco: TRACOS[(k + Math.floor(k / CORES.length)) % TRACOS.length] }));
  return grupos;
}
// Quanto o título perdeu, na data do valor comparado.
const perdeu = (a) => R(a.aplicado - a.liquidoComparado);
const marca = (a) => `<em class="num" style="border-color:${a.cor}">${a.n}</em>`;
// Até meio ponto de diferença conta como igual.
const situacaoCDI = (v) => (v === null ? null : v >= 100.5 ? { classe: 'up', texto: '▲ acima do CDI' }
  : v > 99.5 ? { classe: '', texto: '= igual ao CDI' } : { classe: 'down', texto: '▼ abaixo do CDI' });
const semComparar = (a) => (!a.inicio ? 'falta a data da aplicação' : a.semData ? 'falta a data do valor no extrato' : a.liquido === null ? 'faltam dados' : 'cedo para comparar');

function barrasCDI(itens, comNome = false) {
  const maximo = Math.max(130, ...itens.map((a) => a.cdi ?? 0));
  const ordenados = [...itens].sort((a, b) => (b.cdi ?? -Infinity) - (a.cdi ?? -Infinity));
  return `<ol class="cdi">${ordenados.map((a) => {
    const s = situacaoCDI(a.cdi);
    return `<li>${marca(a)}<span class="nome">${esc(a.nome)}${comNome ? `<small>${esc(a.instituicao)}</small>` : ''}</span><strong>${s ? pctCDI(a.cdi) : '—'}</strong>
<span class="trilha" aria-hidden="true">${s ? `<s style="width:${Math.max(a.cdi, 0) / maximo * 100}%;background:${a.cor}"></s>` : ''}<u style="left:${100 / maximo * 100}%"></u></span>
<small class="${s?.classe ?? 'atencao'}">${!s ? semComparar(a) : a.cdi < 0 ? `▼ perda de ${perdeu(a)}` : s.texto}</small></li>`;
  }).join('')}</ol>`;
}
const LEGENDA_CDI = '<p class="leg">100% = o mesmo ganho, já sem imposto, de um CDB de 100% do CDI aplicado na mesma data. O traço vertical marca os 100%. LCI e LCA isentas aparecem mais altas porque não pagam IR.</p>';

// Quanto do dinheiro da instituição está em cada título.
function composicao(g) {
  const total = g.itens.reduce((s, a) => s + (a.bruto ?? a.aplicado ?? 0), 0);
  if (!total) return '';
  const parte = (a) => ((a.bruto ?? a.aplicado ?? 0) / total) * 100;
  return `<div class="partes" role="img" aria-label="${esc(g.itens.map((a) => `${a.n}: ${P(parte(a))}`).join('; '))}">${g.itens.map((a) => `<i style="width:${parte(a)}%;background:${a.cor}"></i>`).join('')}</div>
<p class="leg">${g.itens.map((a) => `<span class="fatia">${marca(a)} ${P(parte(a))}</span>`).join(' ')}</p>`;
}

const ou = (v, mostrar = R) => (v === null || v === undefined ? '—' : mostrar(v));
function detalhesDoTitulo(a) {
  const linhas = [
    ['Emissor', a.emissor ?? 'não informado'],
    ['Rendimento', a.taxa === undefined || !a.indexador ? '—' : `${nomeDoRendimento(a)}${a.adicional ? ` + ${PT(a.adicional)}` : ''}`],
    ['Aplicação', ou(a.inicio, D)], ['Vencimento', ou(a.vencimento, D)], ['Resgate', resgate(a).replace('resgate antecipado: ', '')],
    ['Aplicado', ou(a.aplicado)], ['Bruto', ou(a.bruto)], ['Imposto (estimado)', ou(a.imposto)], ['Custódia (estimada)', ou(a.custodia)], ['Líquido', ou(a.liquido)],
    ['Valor de', `${a.origem ?? '—'}${a.origem === 'extrato' ? ` de ${D(a.data)}` : ''}`],
  ];
  return `<details><summary>${marca(a)} ${esc(a.nome)} · ${ou(a.bruto)}</summary><dl>${linhas.map(([n, v]) => `<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${a.incompleto ? `<a class="mini" href="#carteira" data-completar="${a.indice}">Completar</a>` : ''}</details>`;
}

const cartoesPorInstituicao = (grupos) => `<div class="insts">${grupos.map((g) => `<article class="card inst"><h2>${esc(g.nome)} · ${g.itens.length} título(s)</h2>
<div class="comp"><div><small>Aplicado</small><b>${g.temAplicado ? R(g.aplicado) : '—'}</b></div><div><small>Bruto</small><b>${g.temBruto ? R(g.bruto) : '—'}</b></div><div><small>Líquido</small><b>${g.semLiquido === g.itens.length ? '—' : R(g.liquido)}</b></div></div>
${g.semLiquido ? `<p class="leg atencao">${g.semLiquido} título(s) sem líquido (faltam dados): fora da soma do líquido.</p>` : ''}
<h3>Onde está o dinheiro (valor bruto)</h3>${composicao(g)}
<h3>Títulos</h3>${g.itens.map(detalhesDoTitulo).join('')}</article>`).join('')}</div>`;

const valeComparar = (itens) => {
  const abaixo = itens.filter((a) => a.cdi !== null && a.cdi <= 99.5);
  return `<p>${abaixo.length ? `<b class="atencao">Vale comparar com uma oferta:</b> ${abaixo.map((a) => `${a.n}. ${esc(a.nome)}`).join('; ')}. Antes de trocar, veja o imposto, o resgate permitido e o prazo em <a href="#comparacao">Comparação</a>.` : 'Nenhum título com dados completos está abaixo do CDI.'}</p>`;
};
const ranking = (grupos) => {
  const itens = grupos.flatMap((g) => g.itens);
  if (!itens.length) return '';
  return `<article class="card"><h2>Do melhor ao pior, contra o CDI</h2>${barrasCDI(itens, true)}${LEGENDA_CDI}${valeComparar(itens)}</article>`;
};

// ---------- Um gráfico para cada ativo ----------
// Linha do título no tempo, em % do CDI. Vazia quando faltam dados.
function linhaDoAtivo(a) {
  const t = a.incompleto ? undefined : titulos.find((o) => o.id === a.id);
  const p = !t && abertosParciais().find((o) => (o.nome ?? 'Sem nome') === a.nome && (o.inicio ?? null) === a.inicio && o.aplicado === a.aplicado);
  const pontos = t ? c.serie(t, hoje, indices, titulos) : p ? c.linhaParcial(p, hoje, indices) : null;
  return { pontos: pontos ? c.evolucaoCDI(pontos, a.aplicado, a.inicio, indices, a.data) : [], marcas: t ? [...(t.historico ?? []).map((x) => x.data), t.dataExtrato] : [] };
}

// Um ativo ao lado do outro: a barra sai da linha do CDI, para cima ou para baixo.
const COR_SITUACAO = { up: 'var(--up)', down: 'var(--down)', '': 'var(--ac)' };
function colunas(com) {
  const W = 340, H = 260, L = 34, TP = 30, B = 34;
  const v = com.map((l) => l.a.cdi);
  const { min, max } = escalaCDI(v, 4);
  const y = (n) => TP + (1 - (n - min) / (max - min)) * (H - TP - B);
  const passo = (W - L) / Math.max(com.length, 6), larg = Math.min(passo - 6, 30);
  const salto = Math.max(5, Math.ceil((max - min) / 30) * 5);
  let grade = '';
  for (let n = Math.ceil(min / salto) * salto; n <= max; n += salto) {
    if (n !== 100) grade += `<line class="grade-y" x1="${L}" x2="${W}" y1="${y(n)}" y2="${y(n)}"/><text x="${L - 5}" y="${y(n) + 3}" text-anchor="end">${n}%</text>`;
  }
  const barras = com.map(({ a }, k) => {
    const x = L + k * passo + (passo - larg) / 2, meio = x + larg / 2, sobe = a.cdi >= 100;
    const alto = Math.max(Math.abs(y(Math.max(a.cdi, min)) - y(100)), 2), r = Math.min(5, alto, larg / 2), d = sobe ? -1 : 1, base = y(100), ponta = base + d * alto;
    const cor = COR_SITUACAO[situacaoCDI(a.cdi).classe];
    // Canto arredondado só na ponta; a base encosta reta na linha do CDI.
    return `<g class="coluna" data-col="${k}"><title>${a.n}. ${esc(a.nome)}: ${a.cdi < 0 ? `perda de ${perdeu(a)}` : `${pctCDI(a.cdi)} do CDI`}</title><rect class="alvo" x="${L + k * passo}" y="0" width="${passo}" height="${H}"/>
<path fill="${cor}" d="M${x} ${base}V${ponta - d * r}Q${x} ${ponta} ${x + r} ${ponta}H${x + larg - r}Q${x + larg} ${ponta} ${x + larg} ${ponta - d * r}V${base}Z"/>
<text class="v" x="${meio}" y="${sobe ? ponta - 5 : a.cdi < 0 ? ponta - 4 : ponta + 12}" text-anchor="middle">${a.cdi < 0 ? 'perda' : `${Math.round(a.cdi)}${passo < 32 ? '' : '%'}`}</text>
<circle cx="${meio}" cy="${H - 12}" r="${Math.min(11, passo / 2 - 1)}" fill="none" stroke="${a.cor}" stroke-width="2.5"/><text class="n" x="${meio}" y="${H - 8.5}" text-anchor="middle">${a.n}</text></g>`;
  }).join('');
  const reais = (a) => `${a.acima >= 0 ? '+' : '−'}${R(Math.abs(a.acima))}`;
  return `<figure class="colunas"><figcaption><b>Quem rende mais e quem rende menos que o CDI</b>
<span class="chave"><i style="background:var(--up)"></i>acima do CDI</span><span class="chave"><i style="background:var(--ac)"></i>igual</span><span class="chave"><i style="background:var(--down)"></i>abaixo</span></figcaption>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(com.map(({ a }) => `${a.n}. ${a.nome}: ${a.cdi < 0 ? 'perda' : `${pctCDI(a.cdi)} do CDI`}`).join('; '))}">${grade}${barras}
<line class="ref" x1="${L}" x2="${W}" y1="${y(100)}" y2="${y(100)}"/><rect class="selo" x="0" y="${y(100) - 13}" width="${L - 3}" height="26" rx="5"/><text class="cdi-t" x="${(L - 3) / 2}" y="${y(100) - 2}" text-anchor="middle">CDI</text><text class="cdi-t" x="${(L - 3) / 2}" y="${y(100) + 9}" text-anchor="middle">100%</text></svg>
<p class="leg">O número em cada barra é a % do CDI; o do círculo é o do título, o mesmo nos outros quadros. Toque numa barra para destacar o título na lista. À direita, quanto ele deixou em reais a mais ou a menos que o CDI.</p>
<ol class="nomes">${com.map(({ a }, k) => { const classe = situacaoCDI(a.cdi).classe; return `<li data-col="${k}"><b class="bola" style="border-color:${a.cor}">${a.n}</b><span>${esc(a.nome)}<small>${esc(a.instituicao)}</small></span><em class="${classe}">${a.cdi < 0 ? `perda de ${perdeu(a)}` : reais(a)}</em></li>`; }).join('')}</ol></figure>`;
}

// Todos os quadros usam a mesma escala e o mesmo período: dá para comparar batendo o olho.
function quadro(a, linha, escala) {
  const W = 300, H = 110, L = 34, Rd = 8, TP = 8, B = 18;
  const T = (d) => Date.parse(d);
  const x = (d) => L + ((T(d) - escala.x0) / (escala.x1 - escala.x0 || 1)) * (W - L - Rd);
  const y = (v) => TP + (1 - (Math.max(v, escala.min) - escala.min) / (escala.max - escala.min)) * (H - TP - B);
  const s = situacaoCDI(a.cdi);
  const cor = { up: 'var(--up)', down: 'var(--down)', '': 'var(--ac)' }[s.classe];
  const caminho = linha.pontos.map(([d, v]) => `${x(d)},${y(v)}`).join(' ');
  const ultimo = linha.pontos.at(-1);
  const mes = (t) => new Date(t).toLocaleDateString('pt-BR', { month: '2-digit', year: '2-digit', timeZone: 'UTC' });
  const area = linha.pontos.length > 1 ? `<polygon fill="${cor}" opacity=".22" points="${x(linha.pontos[0][0])},${y(100)} ${caminho} ${x(ultimo[0])},${y(100)}"/>` : '';
  const salto = linha.marcas.includes(ultimo[0]) && Math.abs(ultimo[1] - (linha.pontos.at(-2)?.[1] ?? ultimo[1])) > 2;
  const patrimonio = `<small>Aplicado ${R(a.aplicado)} em ${D(a.inicio)} → líquido hoje ${R(a.liquido)}</small>`;
  const resumo = `${a.n}. ${a.nome}: ${a.cdi < 0 ? 'perda' : `${pctCDI(a.cdi)} do CDI`}, ${a.acima >= 0 ? 'R$ a mais' : 'R$ a menos'} ${R(Math.abs(a.acima))}`;
  return `<li class="quadro"><div class="rot">${marca(a)}<span class="nome"><b>${esc(a.nome)}</b><small>${esc(a.instituicao)}</small></span><strong class="${s.classe}">${pctCDI(a.cdi)}</strong></div>
${a.cdi < 0 ? `<p class="down">Perda de ${perdeu(a)} sobre o aplicado</p>` : ''}<p class="${s.classe}">${a.acima >= 0 ? '+' : '−'}${R(Math.abs(a.acima))} em relação ao CDI</p>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(resumo)}">${area}<line class="ref" x1="${L}" x2="${W - Rd}" y1="${y(100)}" y2="${y(100)}"/><text x="${L - 4}" y="${y(100) + 4}" text-anchor="end">CDI</text>
<polyline fill="none" stroke="${cor}" stroke-width="2.5" stroke-linejoin="round" points="${caminho}"/>${linha.pontos.filter((p) => p === ultimo || linha.marcas.includes(p[0])).map(([d, v]) => `<circle r="4" fill="${cor}" cx="${x(d)}" cy="${y(v)}"/>`).join('')}
<text x="${L}" y="${H - 4}">${mes(escala.x0)}</text><text x="${W - Rd}" y="${H - 4}" text-anchor="end">${mes(escala.x1)}</text></svg>${patrimonio}${salto ? '<small class="salto">O salto no fim é a diferença entre a estimativa e o valor do extrato, não uma perda ou ganho de um dia só.</small>' : ''}</li>`;
}

function evolucao(grupos) {
  const itens = grupos.flatMap((g) => g.itens);
  if (!itens.length) return '';
  const linhas = itens.map((a) => ({ a, ...(a.cdi === null ? { pontos: [] } : linhaDoAtivo(a)) }));
  const com = linhas.filter((l) => l.pontos.length).sort((p, q) => q.a.cdi - p.a.cdi);
  const fora = linhas.filter((l) => !l.pontos.length);
  const deFora = fora.length ? `<p class="leg"><span class="atencao">${fora.length} título(s) fora dos gráficos por falta de dados.</span> <a href="#carteira" data-completar>Completar na Carteira</a>.</p>` : '';
  let quadros = '';
  if (com.length) {
    const valores = com.flatMap((l) => l.pontos.map((p) => p[1]));
    const escala = { ...escalaCDI(valores, 1),
      x0: Math.min(...com.map((l) => Date.parse(l.pontos[0][0]))), x1: Math.max(...com.map((l) => Date.parse(l.pontos.at(-1)[0]))) };
    const grupo = (titulo, classe, filtro) => {
      const deste = com.filter((l) => filtro(l.a.cdi));
      return deste.length ? `<h3 class="${classe}">${titulo} (${deste.length})</h3><ol class="quadros">${deste.map((l) => quadro(l.a, l, escala)).join('')}</ol>` : '';
    };
    quadros = `${colunas(com)}
<p class="leg">A linha tracejada é o CDI: um CDB de 100% do CDI, já sem imposto. <b>Acima dela, o título rende mais; abaixo, rende menos.</b> Os quadros vão do melhor ao pior e usam a mesma escala (${escala.min}% a ${escala.max}%), para comparar entre eles.</p>
${grupo('▲ Rendem mais que o CDI: candidatos a reforçar', 'up', (v) => v >= 100.5)}
${grupo('= Empatam com o CDI', '', (v) => v > 99.5 && v < 100.5)}
${grupo('▼ Rendem menos que o CDI: avaliar substituição', 'down', (v) => v <= 99.5)}
<p class="leg">Os pontos são valores dos seus extratos; entre eles a linha é estimada. É o rendimento até hoje, não uma promessa: antes de reforçar ou trocar, veja em <a href="#comparacao">Comparação</a> o que o banco oferece agora, o imposto, o prazo e o limite do FGC.</p>`;
  }
  return `<article class="card"><h2>Evolução de cada ativo contra o CDI</h2>${quadros}${deFora}</article>`;
}

// ---------- Patrimônio total mês a mês ----------
const emMil = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2).replace('.', ',')} mi` : v >= 1000 ? `${Math.round(v / 1000)} mil` : String(Math.round(v)));

const semCentavos = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
function cartaoPatrimonio() {
  const meses = c.evolucaoPatrimonio(titulos, hoje, indices).slice(-12);
  if (!meses.length) return '';
  const W = 340, H = 220, TP = 20, B = 22;
  const maximo = Math.max(...meses.map((m) => Math.max(m.bruto, m.aplicado))) || 1;
  const y = (v) => TP + (1 - v / maximo) * (H - TP - B);
  const passo = W / Math.max(meses.length, 6), larg = Math.min(passo - 6, 40);
  const barras = meses.map((m, k) => {
    const x = k * passo + (passo - larg) / 2, meio = x + larg / 2, base = Math.min(m.aplicado, m.bruto);
    const estimado = m.doExtrato < m.titulos;
    // Com muitos meses os rótulos se atropelam no celular: um sim, um não, sempre com o de hoje.
    const rotulo = meses.length <= 7 || (meses.length - 1 - k) % 2 === 0;
    // Nas pontas o texto encosta na borda, para não sair cortado.
    const [ancora, xt] = meio > W - 20 ? ['end', W] : meio < 20 ? ['start', 0] : ['middle', meio];
    return `<g opacity="${estimado ? 0.65 : 1}"><title>${nomeDoMes(m.data)}: ${R(m.bruto)}</title><rect x="${x}" y="${y(base)}" width="${larg}" height="${H - B - y(base)}" fill="var(--borda)"/>
${m.bruto > m.aplicado ? `<rect x="${x}" y="${y(m.bruto)}" width="${larg}" height="${Math.max(y(base) - y(m.bruto), 2)}" fill="var(--up)"/>` : ''}</g>
${rotulo ? `<text class="v" x="${xt}" y="${y(Math.max(m.bruto, base)) - 5}" text-anchor="${ancora}">${m.titulos ? emMil(m.bruto) : '—'}</text><text x="${xt}" y="${H - 7}" text-anchor="${ancora}">${nomeDoMes(m.data)}</text>` : ''}`;
  }).join('');
  const fora = abertosParciais().length, futuros = dados.abertas.filter((l) => l.futura).length;
  const atual = meses.at(-1);
  return `<article class="card patrimonio"><h2>Evolução do patrimônio, mês a mês (valor bruto)</h2>
<p class="chaves-p"><span class="chave"><i style="background:var(--borda)"></i>aplicado</span><span class="chave"><i style="background:var(--up)"></i>ganho</span></p>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(meses.map((m) => `${nomeDoMes(m.data)}: ${R(m.bruto)}`).join('; '))}">${barras}<line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="var(--bd)"/></svg>
<table class="meses"><thead><tr><th>Mês</th><th>Aplicado</th><th>Patrimônio</th><th>Ganho bruto</th></tr></thead><caption>em reais, sem os centavos</caption><tbody>${[...meses].reverse().map((m) => `<tr><td>${nomeDoMes(m.data)}<small${m.antigo ? ' class="atencao"' : ''}>${origemDoMes(m)}</small></td>${(m.titulos ? [m.aplicado, m.bruto, m.ganho].map(semCentavos) : ['—', '—', '—']).map((v, k) => `<td>${k === 1 ? `<b>${v}</b>` : v}</td>`).join('')}</tr>`).join('')}</tbody></table>
${atual.antigo ? aviso(`O valor de hoje usa extrato ou preço antigo (o mais velho é de ${D(atual.antigo)}). Importe um extrato novo para atualizar.`) : ''}
<p class="leg">A barra cresce com o rendimento e também com o dinheiro novo aplicado. Quando um título vence ou é resgatado, ele sai da soma e a barra cai: isso não é perda.</p>
<p class="leg">“Ganho bruto” é o patrimônio menos o aplicado, antes do imposto e da custódia. Por isso é diferente do “Quanto ganhei”, que já desconta os dois.</p>
<p class="leg">Barras mais claras têm valores estimados. Entre dois valores conhecidos, a diferença é distribuída aos poucos; depois do último extrato de um título em aberto, o valor fica parado nele, como no total lá de cima.</p>
<p class="leg">Títulos com dados faltando ou com aplicação no futuro não entram no gráfico${fora || futuros ? ` (${fora + futuros} hoje), embora possam somar no total lá de cima` : ''}.</p></article>`;
}

// ---------- Parecer técnico ----------
const ACOES = {
  substituir: ['down', '▼ Substituir'], avaliar: ['atencao', '◆ Avaliar antes de vender'], naoRenovar: ['down', '▼ Não renovar no vencimento'], reserva: ['atencao', '◆ Manter só o que for reserva'],
  reaplicar: ['atencao', '◷ Vence logo: decidir a reaplicação'], manter: ['up', '▲ Manter'], semDados: ['', '? Sem avaliação'],
};
const pct = (f) => `${Math.round(f * 100)}%`;
function motivo({ item: a, acao, falta }) {
  const quanto = a.cdi === null ? '' : `${a.cdi < 0 ? `Perda de ${perdeu(a)}` : `${pctCDI(a.cdi)} do CDI`} (${a.acima >= 0 ? '+' : '−'}${R(Math.abs(a.acima))}${a.cdi < 0 ? ' em relação ao CDI' : ''}).`;
  const prazo = falta === null ? '' : falta <= 0 ? ' Já venceu.' : ` Faltam ${falta} dia(s) para o vencimento.`;
  const resgatar = a.carencia > hoje ? ` Em carência: ainda não dá para resgatar (só a partir de ${D(a.carencia)}).` : a.liquidez === true ? ' Permite resgate antes.' : a.liquidez === false ? ' Não permite resgate antes.' : ' Confirme no banco se permite resgate antes.';
  if (acao === 'substituir') return `${quanto} Rende abaixo do mercado e tem resgate: procure uma aplicação que pague mais.${prazo}`;
  if (acao === 'avaliar') return `${quanto} Rende abaixo do mercado, mas atenção: vender antes do vencimento pode dar perda, porque o preço muda todo dia. Confira o preço de venda antes de decidir; levando até o vencimento, vale a taxa contratada.${prazo}`;
  if (acao === 'naoRenovar') return `${quanto} Rende abaixo do mercado.${resgatar}${prazo} No vencimento, leve o dinheiro para outra aplicação.`;
  if (acao === 'reserva') return `${quanto} A diferença é esperada no Tesouro Selic: custódia da B3 e preço de resgate. Em troca, há liquidez diária e o risco do governo federal. Guarde como reserva de emergência; o que passar disso pode ir para algo que renda mais.`;
  if (acao === 'reaplicar') return `${quanto} Rendeu bem, mas vence em breve.${prazo} Compare as ofertas antes: a taxa nova pode ser diferente.`;
  return `${quanto} Acompanha ou supera o mercado: não há razão técnica para trocar.${prazo}`;
}

function cartaoParecer(grupos) {
  const itens = grupos.flatMap((g) => g.itens);
  if (!itens.length) return '';
  const { titulos: avaliados, geral: g } = c.parecer(itens, hoje);
  const quais = (acao) => avaliados.filter((t) => t.acao === acao);
  const trocar = [...quais('substituir'), ...quais('naoRenovar')];
  const nomes = (lista) => lista.map((t) => `${t.item.n ? `${t.item.n}. ` : ''}${esc(t.item.nome)} (${esc(t.item.instituicao)})`).join('; ');
  const veredito = g.cdi === null ? 'Ainda não há dados suficientes para comparar a carteira com o CDI.'
    : `Desde ${D(g.desde)}, o que pôde ser comparado (${R(g.aplicado)} aplicados) vale ${R(g.liquido)} líquidos: <b>${g.cdi < 0 ? `perda de ${R(g.aplicado - g.comparado)}` : `${pctCDI(g.cdi)} do CDI`}</b>, ${g.acima >= 0 ? `${R(g.acima)} acima` : `${R(-g.acima)} abaixo`} da referência.`;
  const avaliar = quais('avaliar').length ? `<b class="atencao">Avaliar com cuidado (vender antes pode dar perda):</b> ${nomes(quais('avaliar'))}.` : '';
  const conclusao = trocar.length ? `<b class="down">Substituir ou não renovar:</b> ${nomes(trocar)}.${avaliar ? ` ${avaliar}` : ''}`
    : avaliar || (quais('reserva').length ? 'Nenhum título precisa ser substituído já; o que está abaixo do CDI é Tesouro Selic, que serve de reserva.' : 'Nenhum título com dados está abaixo do mercado.');
  const riscos = [
    g.vencendo.quantos ? `<b>Reaplicação:</b> ${pct(g.vencendo.fracao)} do dinheiro (${g.vencendo.quantos} título(s)) vence em até ${c.DIAS_DE_AVISO} dias. Escolha o destino antes, para não ficar parado na conta.` : `<b>Prazos:</b> nada vence nos próximos ${c.DIAS_DE_AVISO} dias.`,
    `<b>Liquidez:</b> ${pct(g.diario)} do dinheiro está em títulos com resgate antecipado confirmado.`,
    g.maiorEmissor ? `<b>Concentração:</b> o maior emissor é ${esc(g.maiorEmissor.nome)}, com ${pct(g.maiorEmissor.fracao)}.` : '',
    dados.fgc.acimaDoLimite.length || dados.fgcVencimento.length ? `<b class="atencao">FGC:</b> ${nomesFGC(dados.fgc, dados.fgcVencimento).map(esc).join(', ')} passa do limite de ${R(REGRAS.fgc.porInstituicao)} (hoje ou no vencimento). Não aumente a posição nesse emissor.` : `<b>FGC:</b> nenhum emissor passa de ${R(REGRAS.fgc.porInstituicao)}.`,
  ].filter(Boolean);
  return `<article class="card parecer"><h2>Parecer técnico · renda fixa</h2>
<p>${veredito}</p><p>${conclusao}</p>
<h3>Título por título</h3><ol class="pareceres">${avaliados.filter((t) => t.acao !== 'semDados').map((t) => { const [classe, rotulo] = ACOES[t.acao]; return `<li><p class="${classe}"><b>${rotulo}</b></p><p>${marca(t.item)} <b>${esc(t.item.nome)}</b> <small>${esc(t.item.instituicao)}</small></p><p>${motivo(t)}</p>${t.ir ? `<p class="atencao">Em ${t.ir.dias} dia(s) o IR cai para ${PT(t.ir.aliquota)}: resgatar antes disso custa cerca de ${R(t.ir.economia)} a mais.</p>` : ''}</li>`; }).join('')}</ol>${quais('semDados').length ? `<p class="leg atencao">${quais('semDados').length} título(s) sem avaliação por falta de dados.</p>` : ''}
<h3>Riscos da carteira</h3><ul>${riscos.map((r) => `<li>${r}</li>`).join('')}</ul>
<h3>Régua para escolher o substituto (prazo de 1 a 2 anos)</h3><ul><li>CDB: pelo menos <b>100% do CDI</b>.</li><li>LCI ou LCA nova (paga ${PT(REGRAS.lciLca.aliquotaDepois)} de IR): pelo menos <b>${PT(c.equivalenteIsento(1, 361))} do CDI</b>.</li><li>Prazo e resgate precisam combinar com quando você vai usar o dinheiro.</li></ul>
<p class="leg">Este parecer é feito por regras automáticas, com os critérios de um analista de renda fixa: rendimento líquido contra o CDI (a referência do mercado), imposto, resgate, prazo e FGC. Ele não conhece as ofertas de hoje dos bancos (digite uma em <a href="#comparacao">Comparação</a>), mede o passado, não promete o futuro e não substitui um profissional certificado.</p></article>`;
}

// ---------- Conferência da importação ----------
let pendente = null; // o que foi lido e ainda não foi gravado
let fila = [], total = 0; // outros arquivos escolhidos juntos, ainda por conferir

const ROTULOS = { nome: 'Nome', tipo: 'Tipo', instituicao: 'Instituição (onde está)', emissor: 'Emissor (quem criou o título)', aplicado: 'Aplicado (R$)', inicio: 'Data da aplicação', vencimento: 'Vencimento', indexador: 'Rendimento', taxa: 'Taxa (%)', adicional: 'Taxa extra ao ano (%), ex.: Selic + 0,05', emissao: 'Data de emissão (LCI/LCA, se houver)', liquidez: 'Resgate antecipado', carencia: 'Carência (resgate só a partir de)', valorExtrato: 'Valor no extrato (R$)', dataExtrato: 'Data desse valor', quantidade: 'Quantidade (Tesouro)', codigo: 'Código no extrato' };

function campo(linha, k, nome, marca = `data-linha="${k}"`) {
  const valor = linha[nome];
  const falta = faltando(linha).includes(nome) ? ' class="falta"' : '';
  const escolha = (opcoes) => `<select ${marca} name="${nome}"${falta}><option value="">— não lido —</option>${opcoes.map(([v, t]) => `<option value="${v}"${String(valor) === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  let controle;
  if (nome === 'tipo') controle = escolha(TIPOS.map((t) => [t, t]));
  else if (nome === 'indexador') controle = escolha([['pre', 'Prefixado (% ao ano)'], ['cdi', '% do CDI'], ['selic', '% da Selic'], ['ipca', 'IPCA + (% ao ano)']]);
  else if (nome === 'liquidez') controle = escolha([['true', 'Permite'], ['false', 'Não permite']]);
  else {
    const tipo = ['inicio', 'vencimento', 'emissao', 'carencia', 'dataExtrato', 'resgatado'].includes(nome) ? 'date' : ['aplicado', 'taxa', 'adicional', 'valorExtrato', 'quantidade'].includes(nome) ? 'number' : 'text';
    const mostrado = valor === undefined ? '' : ['taxa', 'adicional'].includes(nome) ? +(valor * 100).toFixed(4) : valor;
    const extras = { number: ' step="any" inputmode="decimal"', date: ` min="${c.DATA_MINIMA}" max="${c.DATA_MAXIMA}"`, text: '' }[tipo];
    controle = `<input ${marca} name="${nome}" type="${tipo}"${extras} value="${esc(mostrado)}"${falta}>`;
  }
  return `<label>${ROTULOS[nome] ?? 'Data do resgate (se já resgatou)'}${controle}</label>`;
}

// O nome nem sempre diz se o título paga juros semestrais: a pessoa responde.
function campoJuros(linha, k, marca = `data-linha="${k}"`) {
  const falta = faltando(linha).includes('juros') ? ' class="falta"' : '';
  const opcao = (v, t) => `<option value="${v}"${String(linha.juros) === v ? ' selected' : ''}>${t}</option>`;
  return `<label${perguntaJuros(linha) || !marca ? '' : ' hidden'}>Paga juros semestrais?${marca ? '' : ' (Tesouro IPCA+ e Prefixado)'}<select ${marca} name="juros"${falta}><option value="">— responda —</option>${opcao('false', 'Não')}${opcao('true', 'Sim')}</select></label>`;
}

// Texto digitado em um campo → valor guardado (vazio ou inválido fica sem valor).
function converter(nome, texto) {
  const valor = texto.trim() === '' ? undefined : texto.trim();
  if (valor === undefined) return undefined;
  if (['aplicado', 'valorExtrato', 'quantidade'].includes(nome)) return Number(valor) > 0 ? Number(valor) : undefined;
  if (nome === 'taxa') return Number(valor) > 0 ? Number(valor) / 100 : undefined;
  if (nome === 'adicional') return Number(valor) ? Number(valor) / 100 : undefined;
  if (['liquidez', 'juros'].includes(nome)) return valor === 'true';
  return valor;
}

// Taxa extra só vale para CDI e Selic.
const limpas = (linhas) => linhas.map((l) => (['cdi', 'selic'].includes(l.indexador) ? l : { ...l, adicional: undefined }));

// As linhas com o número de cada uma na tela; as com juros semestrais não são gravadas.
const numeradas = () => { const meus = guardado().titulos; return limpas(pendente.linhas).map((l, k) => ({ ...completarComGuardado(l, meus), posicao: k + 1 })); };

// Quando pode ser um título já guardado, a pessoa escolhe: atualizar ou criar outro.
function perguntaMesmo(detalhe, linha, k) {
  if (!detalhe.candidatos.length) return '';
  const opcao = (v, t) => `<option value="${esc(v)}"${linha.mesmoTitulo === v ? ' selected' : ''}>${t}</option>`;
  return `<label>É o mesmo título de um já guardado?<select data-linha="${k}" name="mesmoTitulo"${detalhe.aResponder ? ' class="falta"' : ''}><option value="">— responda —</option>${detalhe.candidatos.map((t) => opcao(t.id, `Sim, atualizar: ${esc(t.nome)} · ${esc(t.instituicao)} · ${R(t.aplicado)} · ${D(t.inicio)}`)).join('')}${opcao('novo', 'Não: é outro título')}</select></label>`;
}

// As linhas que ficam sem dados (menos as que já foram completadas antes).
function faltantes(dentro, meus) {
  const pares = dentro.filter((l) => faltando(l).length).map((l) => [l, guardarIncompleto(l)]).filter(([, t]) => !jaCompletado(meus.titulos, t));
  return { lista: pares.map(([l]) => l), incompletos: pares.map(([, t]) => t) };
}

// O que fica guardado, com as respostas dadas na conferência.
const guardando = (meus, r, lista, incompletos, completas) => juntarImportacao(meus.separados.map((s) => s.titulo), r, incompletos,
  lista.map((l) => l.respostaIncompleto), completas.map((l) => l.respostaIncompleto === 'dois'));

function perguntaDois(linha, k, opcoes, falta) {
  const vazia = opcoes.some(([v]) => v === '') ? [] : [['', '— responda —']];
  return `<label>É o mesmo título do incompleto já guardado?<select data-linha="${k}" name="respostaIncompleto"${falta ? ' class="falta"' : ''}>${[...vazia, ...opcoes]
    .map(([v, t]) => `<option value="${esc(v)}"${(linha.respostaIncompleto ?? '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
}

// O que muda enquanto você corrige: avisos, situação de cada título e o botão.
function estado() {
  const { extrato, recusados } = pendente;
  const linhas = numeradas();
  const dentro = linhas.filter((l) => !deFora(l));
  const completas = dentro.filter((l) => !faltando(l).length);
  const meus = guardado();
  // Simula a gravação para mostrar o que é novo e o que muda.
  let r = { titulos: meus.titulos, detalhes: [] }, erro = null;
  try { if (completas.length) r = mesclar(meus.titulos, completas); } catch (e) { erro = e.message; }
  const { detalhes } = r;
  const { lista, incompletos } = faltantes(dentro, meus);
  const junto = guardando(meus, r, lista, incompletos, completas);
  const aResponderFaltantes = junto.linhas.filter((j) => j.acao === 'perguntar').length;
  const parecidos = (quantos, nome) => `há ${quantos} registro(s) incompleto(s) parecido(s) com "${nome}" já guardado(s). Se forem repetição, apague na Carteira.`;
  const dosIncompletos = [
    ...junto.absorvidos.map((a) => `Título ${completas[a.detalhe].posicao}: toma o lugar do registro incompleto "${a.nome}" já guardado (mesmo banco, tipo, valor e vencimento), para não contar em dobro.`),
    ...junto.parecidos.map((a) => `Título ${completas[a.detalhe].posicao}: ${parecidos(a.quantos, a.nome)}`),
    ...junto.linhas.flatMap((j, k) => (j.outros ? [`Título ${lista[k].posicao}: ${parecidos(j.outros, incompletos[k].nome)}`] : [])),
  ];
  const confirmacoes = detalhes.flatMap((d, k) => d.confirmar.map((texto) => `Título ${completas[k].posicao}: ${texto}`));
  const repetidos = detalhes.filter((d) => d.aResponder).length;
  const aResponder = repetidos + aResponderFaltantes;
  const naoLido = (l) => (l.naoLidos ? aviso(esc(`O arquivo traz informação que o painel não entendeu: ${l.naoLidos.join(', ')}. Confira no extrato e preencha.`)) : '');
  const situacao = linhas.map((l, k) => {
    if (deFora(l)) return { titulo: 'fica de fora', texto: aviso('O painel não calcula Tesouro com juros semestrais. Este título não será gravado.') };
    if (faltando(l).length) {
      if (jaCompletado(meus.titulos, guardarIncompleto(l))) return { titulo: 'já foi completado: fica como está', texto: '' };
      const { acao, opcoes } = junto.linhas[lista.indexOf(l)];
      const pergunta = opcoes ? perguntaDois(l, k, [...opcoes.map((v) => [String(v), `É o mesmo (guardado com ${R(v)}): vale o valor deste arquivo`]), ['novo', 'São dois títulos diferentes']], acao === 'perguntar') : '';
      if (acao === 'perguntar') return { titulo: 'responda se é o mesmo título', texto: naoLido(l) + aviso('Já há um título igual guardado com outro valor nesta mesma data de extrato.') + pergunta };
      if (acao === 'igual') return { titulo: 'já está guardado igual: não entra de novo', texto: '' };
      if (acao === 'antigo') return { titulo: 'incompleto: já há um mais novo guardado, que continua valendo', texto: naoLido(l) };
      const repetido = l.codigo && meus.titulos.some((t) => t.codigo === l.codigo);
      return { titulo: acao === 'atualiza' ? 'incompleto: atualiza o que já estava guardado, sem repetir' : 'incompleto: fica fora das contas', texto: pergunta + naoLido(l) + aviso(esc(`${textoFalta(l)} Preencha agora ou grave assim e complete depois, na Carteira.`))
        + (repetido ? aviso('Já há um título com este código nas contas. Se for o mesmo, preencha os campos para atualizar.') : '') };
    }
    const d = detalhes[completas.indexOf(l)];
    if (!d) return { titulo: 'confira', texto: '' };
    const doAnterior = l.doGuardado?.length ? `<p class="leg">Usado o que já estava guardado: ${esc(l.doGuardado.map((n) => ROTULOS[n]).join(', '))}.</p>` : '';
    const n = completas.indexOf(l);
    const trocaLugar = [...junto.absorvidos, ...junto.mantidos].some((a) => a.detalhe === n)
      ? perguntaDois(l, k, [['', 'É o mesmo: toma o lugar do incompleto'], ['dois', 'São dois títulos diferentes']]) : '';
    const confira = trocaLugar + doAnterior + naoLido(l) + d.confirmar.map((texto) => aviso(esc(`Confirme: ${texto}`))).join('') + perguntaMesmo(d, l, k);
    if (d.aResponder) return { titulo: 'responda se é o mesmo título', texto: confira };
    if (d.acao === 'novo') {
      return { titulo: 'novo', texto: confira + (d.codigoRepetido ? aviso('Há um título guardado com o mesmo código, mas outra data de aplicação. Este entra como outra compra e o antigo continua.') : '') };
    }
    if (d.antigo) return { titulo: 'já existe: fica como está (o gravado é mais novo)', texto: confira };
    const muda = mudancas(d.antes, d.depois);
    return { titulo: 'já existe: será atualizado, sem duplicar', texto: `${confira}${muda.length ? `<p class="leg">Muda:</p><ul class="muda">${muda.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : '<p class="leg">Nada muda.</p>'}${d.depois.resgatado ? '<p class="leg">Está marcado como resgatado e continua assim.</p>' : ''}` };
  });
  return {
    erro,
    avisos: [...avisosImportacao(extrato, linhas), ...confirmacoes, ...dosIncompletos, ...(erro ? [erro] : []),
      ...(meus.separados.some((s) => !s.incompleto) ? ['Há títulos guardados com problema, fora das contas. Se algum estiver neste extrato, entraria de novo: corrija-o antes, na Carteira.'] : []),
      ...(recusados.length && extrato.totalAplicado ? ['O total do extrato inclui os títulos que ficaram de fora.'] : [])],
    incompletas: dentro.length - completas.length,
    aResponder,
    gravaveis: dentro.length,
    pode: dentro.length > 0 && !erro && !aResponder,
    situacao,
  };
}
const htmlAvisos = (avisos) => avisos.map((a) => aviso(esc(a))).join('');
const textoFaltam = (n, responder) => [n ? `${n} título(s) incompleto(s): serão guardados fora das contas.` : '',
  responder ? `Responda se é o mesmo título em ${responder} título(s).` : ''].filter(Boolean).join(' ');

function conferencia() {
  const { extrato, linhas, recusados } = pendente;
  const { avisos, incompletas, aResponder, situacao, pode, gravaveis } = estado();
  return `<article class="card" id="conferencia"><h2>Conferência · ${total > 1 ? `arquivo ${total - fila.length} de ${total} · ` : ''}${esc(extrato.instituicao ?? 'instituição não lida')}${extrato.data ? ` · extrato de ${D(extrato.data)}` : ' · extrato sem data'}</h2>
<p>Compare cada campo com o extrato antes de gravar. Campo vazio não foi lido.</p>
${fila.length ? aviso(`Faltam ${fila.length} arquivo(s) depois deste. Só entra nas contas o que você gravar.`) : ''}
${recusados.map((r) => aviso(`Ficou de fora: <b>${esc(r.nome)}</b>. Motivo: ${r.motivo}.`)).join('')}
<div id="conf-avisos">${htmlAvisos(avisos)}</div>
${linhas.map((l, k) => `<fieldset><legend>Título ${k + 1} · ${esc(situacao[k].titulo)}</legend><div class="detalhe">${situacao[k].texto}</div><form class="grade">${Object.keys(ROTULOS).map((n) => campo(l, k, n) + (n === 'tipo' ? campoJuros(l, k) : '')).join('')}</form></fieldset>`).join('')}
${ficticia && linhas.length ? '<p class="leg">Ao gravar, a carteira fictícia sai e ficam só os títulos importados.</p>' : ''}
<div class="botoes">${linhas.length ? `<button class="acao" id="gravar"${pode ? '' : ' disabled'}>Gravar ${gravaveis} título(s)${fila.length ? ' e ver o próximo arquivo' : ''}</button>` : ''}<button class="acao" id="descartar">${total > 1 ? 'Pular este arquivo' : 'Descartar'}</button></div>
<p class="leg" id="conf-faltam">${textoFaltam(incompletas, aResponder)}</p></article>`;
}

async function abrirImportacao(arquivos) {
  const lidos = [], falhas = [];
  for (const arquivo of arquivos) {
    try {
      let conteudo;
      try { conteudo = JSON.parse(await arquivo.text()); } catch { throw new Error('O arquivo está incompleto ou não é o que o Claude gerou. Peça para gerar de novo.'); }
      lidos.push({ ...lerImportacao(conteudo), arquivo: arquivo.name });
    } catch (erro) {
      falhas.push(arquivos.length > 1 ? `${arquivo.name}: ${erro.message}` : erro.message);
    }
  }
  if (lidos.length) {
    // Arquivos novos se somam aos que ainda não foram gravados; nada é descartado.
    const antes = pendente ? fila.length + 1 : 0;
    if (pendente) fila = ordenarPorData([...fila, ...lidos]);
    else [pendente, ...fila] = ordenarPorData(lidos);
    total = (antes ? total : 0) + lidos.length;
    gravados = antes ? `O que já estava carregado (${antes} arquivo(s)) continua na lista, junto com o novo.` : '';
    mostrar();
    document.getElementById('gravar-tudo')?.scrollIntoView();
  }
  if (falhas.length) erroDeImportacao(`Não foi possível importar. ${falhas.join(' ')}`);
}

// Gravado ou pulado: passa para o próximo arquivo escolhido.
function proximoArquivo() {
  pendente = fila.shift() ?? null;
  if (!pendente) total = 0;
  mostrar();
  if (pendente) document.getElementById('conferencia')?.scrollIntoView();
}

// Logo abaixo do campo do arquivo, e rola até lá: no fim da tela ficaria atrás do menu.
function erroDeImportacao(texto) {
  const onde = document.getElementById('recado-importar');
  onde.textContent = texto;
  onde.scrollIntoView({ block: 'center' });
}

function corrigir(controle) {
  const linha = pendente.linhas[Number(controle.dataset.linha)];
  const { name, value } = controle;
  const valor = converter(name, value);
  linha[name] = valor;
  if (name === 'valorExtrato') {
    linha.dataExtrato = valor ? linha.dataExtrato ?? pendente.extrato.data : undefined;
    controle.form.elements.dataExtrato.value = linha.dataExtrato ?? '';
  }
  // Atualiza só o necessário: redesenhar a tela tiraria o foco do próximo campo.
  const { avisos, incompletas, aResponder, situacao, pode, gravaveis } = estado();
  tela.querySelectorAll('[name=juros]').forEach((e) => { e.parentElement.hidden = !perguntaJuros(pendente.linhas[Number(e.dataset.linha)]); });
  tela.querySelectorAll('[data-linha]').forEach((e) => e.classList.toggle('falta', faltando(pendente.linhas[Number(e.dataset.linha)]).includes(e.name)));
  tela.querySelectorAll('legend').forEach((e, k) => { e.textContent = `Título ${k + 1} · ${situacao[k].titulo}`; });
  tela.querySelectorAll('.detalhe').forEach((e, k) => { e.innerHTML = situacao[k].texto; });
  tela.querySelector('#conf-avisos').innerHTML = htmlAvisos(avisos);
  tela.querySelector('#conf-faltam').textContent = textoFaltam(incompletas, aResponder);
  if (['mesmoTitulo', 'respostaIncompleto'].includes(name)) tela.querySelector(`[data-linha="${controle.dataset.linha}"][name=${name}]`)?.focus();
  tela.querySelector('#gravar').disabled = !pode;
  tela.querySelector('#gravar').textContent = `Gravar ${gravaveis} título(s)${fila.length ? ' e ver o próximo arquivo' : ''}`;
}

// Grava o arquivo em conferência. Devolve null se ele ainda precisa de resposta, ou se você não confirmar os avisos.
function gravarPendente() {
  const { avisos, pode } = estado();
  if (!pode) return null;
  const nome = pendente.extrato.instituicao ?? 'arquivo sem instituição';
  if (avisos.length && !confirm(`${nome}: ainda há aviso(s):\n\n${avisos.join('\n')}\n\nGravar mesmo assim?`)) return null;
  if (ilegivel) throw new Error('Os dados guardados não puderam ser lidos; nada foi gravado por cima deles.');
  const meus = guardado();
  const dentro = numeradas().filter((l) => !deFora(l));
  const completas = dentro.filter((l) => !faltando(l).length);
  const r = completas.length ? mesclar(meus.titulos, completas) : { titulos: meus.titulos, novos: 0, atualizados: 0, detalhes: [] };
  const { lista, incompletos } = faltantes(dentro, meus);
  const junto = guardando(meus, r, lista, incompletos, completas);
  gravar(loja, meus, { titulos: junto.titulos, separados: junto.separados });
  const quantos = (acao) => junto.linhas.filter((l) => l.acao === acao).length;
  return { novos: r.novos, atualizados: r.atualizados, incompletos: quantos('novo'), incompletosAtualizados: quantos('atualiza'), substituidos: junto.absorvidos.length };
}

const textoGravado = (r) => `Gravado: ${r.novos} novo(s), ${r.atualizados} atualizado(s)${r.incompletos ? `, ${r.incompletos} incompleto(s) (ver na Carteira)` : ''}${r.incompletosAtualizados ? `, ${r.incompletosAtualizados} incompleto(s) atualizado(s)` : ''}${r.substituidos ? `, ${r.substituidos} incompleto(s) trocado(s) pelo título completo` : ''}.`;

function gravarImportacao() {
  try {
    const r = gravarPendente();
    if (!r) { if (!estado().pode) mostrar(); return; } // algo mudou em outra aba: confira de novo
    proximoArquivo();
    document.getElementById('recado').textContent = textoGravado(r);
  } catch (erro) {
    erroDeImportacao(`Não foi possível gravar. ${erro.message}`);
  }
}

// Um toque grava todos os que dá; os outros continuam carregados, com o motivo.
let gravados = '';
const nomeDoArquivo = (a) => `${a.arquivo} (${a.extrato.instituicao ?? 'instituição não lida'})`;
function gravarTodos() {
  const soma = { arquivos: 0, novos: 0, atualizados: 0, incompletos: 0, incompletosAtualizados: 0, substituidos: 0 };
  const carregados = ordenarPorData([pendente, ...fila]);
  const ficaram = [], vazios = [];
  fila = [];
  for (const [k, arquivo] of carregados.entries()) {
    pendente = arquivo;
    try {
      const { gravaveis, aResponder, erro } = estado();
      if (!gravaveis) { // nada entra: diz por quê
        const motivos = [...arquivo.recusados, ...numeradas().filter(deFora).map((l) => ({ nome: l.nome ?? `Título ${l.posicao}`, motivo: 'marcado como pagando juros semestrais, que o painel não calcula' }))];
        vazios.push([arquivo, motivos.map((m) => `${m.nome}: ${semPontoFinal(m.motivo)}`).join('; ')]);
        continue;
      }
      const r = gravarPendente();
      if (!r) { ficaram.push([arquivo, aResponder ? 'responda se é o mesmo título' : erro ?? 'você não confirmou os avisos']); continue; }
      soma.arquivos += 1;
      for (const chave of Object.keys(soma).slice(1)) soma[chave] += r[chave];
    } catch (erro) {
      ficaram.push(...carregados.slice(k).map((a) => [a, `não foi possível gravar: ${erro.message}`]));
      break;
    }
  }
  [pendente = null, ...fila] = ficaram.map(([a]) => a);
  total = ficaram.length;
  gravados = [`${soma.arquivos} arquivo(s) gravado(s). ${textoGravado(soma)}`,
    vazios.length ? `Sem nada para gravar: ${vazios.map(([a, motivo]) => `${nomeDoArquivo(a)}${motivo ? ` — ${motivo}` : ''}`).join('; ')}.` : '',
    ficaram.length ? `Ainda por gravar: ${ficaram.map(([a, motivo]) => `${nomeDoArquivo(a)} — ${semPontoFinal(motivo)}`).join('; ')}. Confira abaixo.` : ''].filter(Boolean).join(' ');
  mostrar();
  document.getElementById('gravar-tudo')?.scrollIntoView();
}

// No começo da tela: o que foi carregado e um botão só para gravar.
function caixaGravar() {
  if (!pendente) return gravados ? `<article class="card" id="gravar-tudo"><p role="status"><b>✓ ${esc(gravados)}</b></p><a class="mini" href="#resumo">Ver o Resumo</a></article>` : '';
  const arquivos = [pendente, ...fila];
  return `<article class="card" id="gravar-tudo"><h2>${arquivos.length} arquivo(s) carregado(s), ainda não gravado(s)</h2>
<ul class="arquivos">${arquivos.map((a) => `<li><span><b>${esc(a.extrato.instituicao ?? 'instituição não lida')}</b><small>${esc(a.arquivo)} · ${a.linhas.length} título(s)${a.extrato.data ? ` · extrato de ${D(a.extrato.data)}` : ''}</small></span></li>`).join('')}</ul>
${gravados ? `<p class="atencao" role="status">${esc(gravados)}</p>` : ''}
<button class="acao" id="gravar-todos">Gravar todos os arquivos</button>
<p class="leg">Quer conferir antes? Os títulos de cada arquivo estão mais abaixo.</p></article>`;
}

// ---------- Telas ----------
const TELAS = {
  resumo() {
    const t = dados.totais;
    const grupos = ativos();
    return `${cabecalho('Resumo')}
${resumoRapido()}
${semAbertos() || `<article class="card"><h2>Quanto ganhei · líquido estimado se resgatar hoje</h2>${totalInvestido()}${t.aplicado ? `<div class="xl${R(t.liquido).length > 15 ? ' longo' : ''}">${R(t.liquido)}</div><p>${delta(t.liquido - t.aplicado)} sobre ${R(t.aplicado)} aplicados${dados.foraDoTotal.quantos ? ' (só os títulos com cálculo)' : ''}</p>` : '<div class="xl">—</div><p>Nenhum título tem dados para calcular o líquido.</p>'}${foraDoNumero()}
<div class="comp"><div><small>Bruto${dados.foraDoTotal.bruto ? ' (só os com cálculo)' : ''}</small><b>${somado(t.bruto)}</b></div><div><small>Imposto</small><b>${somado(t.imposto)}</b></div><div><small>Custódia</small><b>${somado(t.custodia)}</b></div><div><small>No vencimento (estimativa)${abertosParciais().some((l) => l.noVencimento === null) ? ', sem os de dados faltando' : ''}</small><b>${dados.abertas.length || abertosParciais().some((l) => l.noVencimento !== null) ? R(t.noVencimento) : '—'}</b></div></div></article>
<article class="card vence"><h2>O que vence logo</h2>${venceLogo()}</article>
<article class="card troca"><h2>Devo trocar algum?</h2>${cartaoTroca()}</article>
${evolucao(grupos)}
${cartaoPatrimonio()}
${avisoEncerrados()}
${avisosDosTitulos()}
${alertaFGC()}
${cartoesPorInstituicao(grupos)}
${graficoPontos(grupos)}
${cartaoParecer(grupos)}`}`;
  },

  carteira() {
    return `${cabecalho('Carteira')}${avisosDosTitulos()}${alertaFGC()}${formCorrecao()}<article class="card">${totalInvestido()}${tabela(true)}</article>
<p class="leg">“No vencimento” é uma projeção: supõe que CDI, Selic e IPCA ficam como estão. A custódia do Tesouro é estimada.</p>
${listaEncerrados()}${listaSeparados()}`;
  },

  vencimentos() {
    const lista = comVencimento().sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const anos = [...new Set(lista.map((l) => l.vencimento.slice(0, 4)))];
    const semData = abertosParciais().filter((l) => !l.venc);
    return `${cabecalho('Vencimentos')}<p class="leg">Aparece como “vence logo” quando faltam ${REGRAS.avisoVencimentoDias} dias ou menos. Os valores são o líquido estimado no vencimento.</p>
${semAbertos()}${anos.map((a) => `<article class="card"><h2>${a}</h2>${listaVencimentos(lista.filter((l) => l.vencimento.startsWith(a)))}</article>`).join('')}${semData.length ? `<article class="card"><h2>Sem data de vencimento</h2><ul>${semData.map((l) => `<li>${esc(l.nome ?? 'Sem nome')} (${esc(l.instituicao ?? 'Não informada')}): o vencimento não veio no arquivo. <a href="#carteira" data-completar="${dados.parciais.indexOf(l)}">Completar</a></li>`).join('')}</ul></article>` : ''}${avisoEncerrados()}`;
  },

  comparacao() {
    const { oferta, erro } = ofertaGuardada();
    const o = oferta ?? { tipo: 'CDB', instituicao: '', indexador: 'cdi', taxa: '', vencimento: '' };
    const sel = (valor, atual, texto) => `<option value="${valor}"${valor === atual ? ' selected' : ''}>${texto}</option>`;
    const r = comparacoes();
    const valor = (v) => (v === null ? '—' : R(v));
    const grupos = ativos();
    const porId = new Map(grupos.flatMap((g) => g.itens).map((a) => [a.id, a]));
    const resultados = r ? `<article class="card"><h2>Manter ou trocar, na data de vencimento de cada título (estimativa)</h2><table class="tb"><thead><tr><th>Título</th><th>Manter</th><th>Trocar</th><th>Diferença</th></tr></thead><tbody>${r.linhas.map((l) => `<tr><td>${porId.has(l.id) ? `${marca(porId.get(l.id))} ` : ''}<b>${esc(l.nome)}</b><small>${esc(l.instituicao)} · ${D(l.vencimento)}</small>${l.avisos.length ? `<ul class="avisos">${l.avisos.map((a) => `<li>⚠ ${esc(a)}</li>`).join('')}</ul>` : ''}</td><td data-l="Manter">${R(l.manter)}</td><td data-l="Trocar">${valor(l.trocar)}</td><td data-l="Diferença">${l.diferenca === null ? 'não comparável' : delta(l.diferenca)}</td></tr>`).join('')}</tbody></table><p class="leg">“Trocar” resgata hoje, paga o imposto e aplica na oferta no próximo dia útil, até a mesma data.</p></article>` : '';
    return `${cabecalho('Comparação')}
${ranking(grupos)}
<article class="card"><h2>Oferta que você viu</h2>${oferta ? descricaoOferta(oferta) : ''}${erro ? aviso(`A oferta guardada não pôde ser usada. ${esc(erro)}`) : ''}<form id="oferta">
<label>Instituição<input name="instituicao" required value="${esc(o.instituicao)}"></label>
<label>Tipo<select name="tipo">${sel('CDB', o.tipo, 'CDB')}${sel('LCI', o.tipo, 'LCI')}${sel('LCA', o.tipo, 'LCA')}</select></label>
<label>Rendimento<select name="indexador">${sel('cdi', o.indexador, '% do CDI')}${sel('selic', o.indexador, '% da Selic')}${sel('pre', o.indexador, 'Prefixado (% ao ano)')}${sel('ipca', o.indexador, 'IPCA + (% ao ano)')}</select></label>
<label>Taxa (número)<input name="taxa" required type="number" step="0.01" min="0" max="200" inputmode="decimal" value="${o.taxa === '' ? '' : +(o.taxa * 100).toFixed(2)}"></label>
<label>Vencimento da oferta<input name="vencimento" required type="date" min="${hoje}" max="${c.DATA_MAXIMA}" value="${esc(o.vencimento)}"></label>
<button class="acao">Comparar</button></form><p id="erro-oferta" class="atencao" role="alert"></p></article>
${oferta && !vencidaAOferta(oferta) ? venceHoje() : ''}
${resultados}
${dados.parciais.length ? `<p class="leg">${dados.parciais.length} título(s) com dados faltando não entram nas comparações nem nos gráficos.</p>` : ''}`;
  },

  importar() {
    return `${cabecalho('Importar')}
${caixaGravar()}
<article class="card"><h2>Importar extrato</h2><p>Envie o extrato ao Claude junto com o pedido pronto (botão abaixo) e abra aqui os arquivos que ele gerar (pode escolher vários; cada um é conferido em sua vez). Antes de enviar, cubra CPF, número de conta e nome. Nada é gravado antes da sua conferência.</p>
<div class="botoes"><button class="acao" id="copiar-pedido">Copiar pedido</button>${campoArquivo('importar-arquivo', 'Arquivos de importação', true)}</div>
<p id="recado-importar" class="atencao" role="alert"></p>
<p id="recado-pedido" role="status"></p></article>
${pendente ? conferencia() : ''}
<article class="card"><h2>Cópia de segurança</h2><p>Seus dados ficam só neste aparelho. A cópia é um arquivo com os seus títulos: guarde em local privado e nunca no GitHub.</p>
<div class="botoes">${ficticia ? '<p class="leg">Ainda não há dados seus para copiar (a carteira fictícia não é copiada).</p>' : '<button class="acao" id="salvar">Salvar cópia</button>'}${campoArquivo('restaurar', 'Restaurar cópia')}
${ficticia ? '' : '<button class="acao" id="apagar">Apagar meus dados deste aparelho</button>'}</div><p id="recado" role="status"></p></article>`;
  },
};

// Há dados guardados, mas ilegíveis: nada de números, e nada é gravado por cima sem você mandar.
const telaIlegivel = () => `<header><h1>Seus dados não puderam ser lidos</h1></header>
${aviso(`Há dados guardados neste aparelho, mas eles estão com problema. Nada foi apagado. ${esc(ilegivel.erro)}`)}
<article class="card"><p>Primeiro salve o que está guardado. Depois restaure uma cópia boa ou apague para começar de novo.</p>
<div class="botoes"><button class="acao" id="salvar-ilegivel">Salvar o que está guardado</button>${campoArquivo('restaurar', 'Restaurar cópia')}<button class="acao" id="apagar">Apagar e começar de novo</button></div><p id="recado" role="status"></p></article>`;

const GLOSSARIO = () => `<details><summary>O que significam CDI, IPCA, Selic, FGC e custódia</summary><ul>
<li><b>CDI:</b> taxa de juros usada entre os bancos; muitos CDB, LCI e LCA rendem uma porcentagem dela.</li>
<li><b>Selic:</b> a taxa básica de juros do país, definida pelo Banco Central.</li>
<li><b>IPCA:</b> o índice oficial da inflação.</li>
<li><b>FGC:</b> Fundo Garantidor de Créditos. Garante CDB, LCI e LCA até ${R(REGRAS.fgc.porInstituicao)} por instituição, com um teto de ${R(REGRAS.fgc.tetoGlobal)} no total a cada ${REGRAS.fgc.anosDoTeto} anos. Não cobre o Tesouro.</li>
<li><b>Custódia:</b> taxa da B3 pela guarda dos títulos do Tesouro Direto.</li>
<li><b>Estimativa:</b> conta feita pelo painel. O valor oficial é o do banco ou da corretora.</li></ul></details>`;

const regras = () => `<details><summary>Regras usadas (fonte e data da conferência)</summary><ul>${[
  ['Imposto de Renda', 'ir'], ['LCI e LCA', 'lciLca'], ['IOF', 'iof'], ['Custódia do Tesouro', 'custodiaTesouro'], ['FGC', 'fgc'], ['Prazo mínimo de LCI e LCA', 'prazoMinimo'], ['Calendário de dias úteis', 'calendario'], ['Feriado de 20 de novembro', 'feriado'],
].map(([nome, k]) => [nome, k === 'feriado' ? REGRAS.calendario.feriadosDesde : REGRAS[k]]).map(([nome, r]) => `<li><b>${nome}:</b> ${r.url ? `<a href="${r.url}" rel="noopener">${r.fonte}</a>` : r.fonte}${r.conferido ? ` · conferido em ${r.conferido}` : ''}</li>`).join('')}</ul><p>O painel mostra números e comparações. Não substitui orientação profissional.</p></details>`;

async function entregar(nome, texto) {
  const arquivo = new File([texto], nome, { type: 'application/json' });
  // No iPhone, instalado, o menu de compartilhar é mais confiável que o download.
  if (navigator.canShare?.({ files: [arquivo] }) && /iPhone|iPad/.test(navigator.userAgent)) {
    await navigator.share({ files: [arquivo] }).catch(() => {});
    return;
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(arquivo), download: nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function salvarCopia() {
  // Lê de novo: outra aba pode ter mudado o que está guardado.
  const meus = guardado();
  if (meus.estado !== 'ok') return mostrar(); // nunca copia a carteira fictícia no lugar dos seus dados
  entregar(`copia-painel-${hoje}.json`, JSON.stringify({ versao: 1, titulos: meus.titulos, oferta: ofertaGuardada().oferta,
    ...(meus.separados.length && { separados: meus.separados.map((s) => s.titulo) }) }, null, 2));
}

async function restaurarCopia(arquivo) {
  const recado = document.getElementById('recado');
  try {
    let copia;
    try { copia = JSON.parse(await arquivo.text()); } catch { throw new Error('O arquivo está incompleto ou não é uma cópia do painel.'); }
    const lida = lerCopia(copia);
    let oferta = null, sobra = '';
    if (copia.oferta) {
      try { oferta = c.validarOferta(copia.oferta); } catch { sobra = ' A oferta da cópia tinha dados inválidos e ficou de fora.'; }
    }
    const comProblema = lida.separados.length ? ` Mais ${lida.separados.length} com problema fica(m) guardado(s) à parte, para corrigir.` : '';
    const agora = guardado();
    const haHoje = agora.estado === 'ruim' ? ' Os dados guardados hoje não puderam ser lidos e serão substituídos.'
      : ` Hoje há ${agora.titulos.length} título(s) seu(s) neste aparelho.`;
    const ficam = agora.separados.length ? ` Os ${agora.separados.length} com problema que já estão no aparelho continuam guardados à parte.` : '';
    if (!confirm(`Substituir os dados deste aparelho por ${lida.titulos.length} título(s) da cópia?${haHoje}${comProblema}${ficam}`)) return;
    const meus = guardado();
    // O arquivo "o que está guardado" só tem títulos: a oferta atual fica.
    restaurar(loja, meus, { titulos: lida.titulos, separados: juntar(meus.separados.map((s) => s.titulo), lida.separados) },
      Array.isArray(copia) ? undefined : oferta);
    mostrar();
    const depois = document.getElementById('recado');
    if (depois) depois.textContent = `Cópia restaurada.${sobra}`;
  } catch (erro) {
    if (recado.isConnected) mostrar(); // a tela mostra o que ficou guardado de verdade
    const onde = document.getElementById('recado') ?? recado;
    onde.textContent = `Não foi possível restaurar. ${erro.message}`;
  }
}

// ---------- Resgatar, desfazer e apagar um título ----------
function mudarTitulo(id, acao) {
  const antes = guardado();
  const meus = antes.titulos;
  const titulo = meus.find((t) => t.id === id);
  if (!titulo) return;
  const quem = `"${titulo.nome}" (${titulo.instituicao}, ${R(titulo.aplicado)}, vence ${D(titulo.vencimento)})`;
  if (acao === 'resgatar' && !confirm(`Marcar ${quem} como já resgatado? Ele sai dos totais. Dá para desfazer mais abaixo, nesta tela.`)) return;
  if (acao === 'excluir' && !confirm(`Apagar ${quem} de vez? Sem uma cópia, não há como recuperar.${meus.length === 1 && !antes.separados.length ? ' É o seu último título: a carteira fictícia volta a aparecer.' : ''}`)) return;
  const novos = acao === 'excluir' ? meus.filter((t) => t !== titulo)
    : meus.map((t) => (t !== titulo ? t : { ...t, resgatado: acao === 'resgatar' ? hoje : undefined }));
  try { gravar(loja, antes, { titulos: novos }); } catch (erro) { alert(erro.message); }
  mostrar();
}

// O título com problema é achado pelo conteúdo: a posição pode ter mudado em outra aba.
const MUDOU = 'Este título mudou em outra aba. Confira a lista de novo.';

function corrigirGuardado(form) {
  const titulo = separados[Number(form.dataset.separado)]?.titulo;
  const antes = guardado();
  const k = posicaoSeparado(antes, titulo);
  if (k < 0) { alert(MUDOU); return mostrar(); }
  const novo = { ...antes.separados[k]?.titulo };
  for (const [nome, texto] of new FormData(form)) {
    const valor = converter(nome, texto);
    if (valor === undefined) delete novo[nome]; else novo[nome] = valor;
  }
  if (!['cdi', 'selic'].includes(novo.indexador)) delete novo.adicional;
  // Histórico estragado não aparece no formulário: sai, para a correção poder ser salva.
  if (c.erroIncompleto({ historico: novo.historico })) delete novo.historico;
  const erroEm = form.parentElement.querySelector('[role=alert]');
  if (novo.incompleto) {
    const motivo = perguntaJuros(novo) && novo.juros === undefined ? 'diga se paga juros semestrais'
      : deFora(novo) ? 'o painel não calcula Tesouro com juros semestrais' : c.naoSuportado(novo);
    if (motivo) { erroEm.textContent = `Não dá para salvar: ${motivo}.`; return; }
  }
  // Lembra do que veio no arquivo, para importar de novo não criar outro incompleto.
  if (novo.incompleto) novo.completadoDe = JSON.stringify(antes.separados[k].titulo);
  delete novo.incompleto;
  delete novo.juros;
  try {
    const mudanca = corrigirSeparado(antes, k, novo);
    const igual = igualGuardado(antes.titulos, mudanca.titulos.at(-1));
    if (igual && !confirm(`Já há nas contas um título parecido: "${igual.nome}" (${igual.instituicao}, ${R(igual.aplicado)}). Se for o mesmo, cancele e apague o que está com problema, para não somar em dobro. Somar os dois mesmo assim?`)) return;
    gravar(loja, antes, mudanca);
    mostrar();
  } catch (erro) {
    erroEm.textContent = erro.message.replace(/^Título 1: /, '');
  }
}

function apagarGuardado(posicao) {
  const titulo = separados[posicao]?.titulo;
  if (!confirm(`Apagar "${titulo?.nome ?? 'Sem nome'}" (${titulo?.instituicao ?? 'sem instituição'}) de vez? Sem uma cópia, não há como recuperar.`)) return;
  const antes = guardado();
  const k = posicaoSeparado(antes, titulo);
  if (k < 0) { alert(MUDOU); return mostrar(); }
  try { gravar(loja, antes, { separados: antes.separados.filter((_, i) => i !== k).map((s) => s.titulo) }); } catch (erro) { alert(erro.message); }
  mostrar();
}

// O texto é buscado antes do toque: o iPhone só deixa copiar na hora do toque.
let pedido = '';
const buscarPedido = () => fetch('PEDIDO-IMPORTACAO.md').then((r) => (r.ok ? r.text() : ''))
  .then((texto) => { pedido = pedidoParaCopiar(texto); }).catch(() => {});
function copiarPedido() {
  const recado = document.getElementById('recado-pedido');
  if (!pedido) {
    // Não carregou antes: tenta de novo; copiar fica para o próximo toque.
    recado.textContent = 'Carregando o pedido…';
    buscarPedido().then(() => { recado.textContent = pedido ? 'Pedido carregado. Toque de novo em “Copiar pedido”.' : 'O pedido não pôde ser carregado. Tente de novo com internet.'; });
    return;
  }
  const falhou = () => {
    recado.innerHTML = 'Não deu para copiar sozinho. Selecione o texto abaixo e copie:<textarea readonly rows="8"></textarea>';
    recado.querySelector('textarea').value = pedido;
  };
  if (!navigator.clipboard) return falhou();
  navigator.clipboard.writeText(pedido).then(() => { recado.textContent = 'Pedido copiado. Cole na conversa com o Claude, junto com o extrato.'; }, falhou);
}

// O navegador não deixa nem ler: nada de carteira fictícia, para não parecer que os dados sumiram.
const telaBloqueada = () => `<header><h1>O armazenamento está bloqueado</h1></header>
${aviso('Este navegador não deixa o painel ler os dados guardados neste aparelho. Nada foi apagado.')}
<article class="card"><p>Saia da navegação privada ou libere os dados de sites nos ajustes do navegador e abra o painel de novo.</p></article>`;

function mostrar() {
  if (!indices) return; // trocou de tela antes de os dados chegarem: a chegada deles desenha
  const nome = TELAS[location.hash.slice(1)] ? location.hash.slice(1) : 'resumo';
  recalcular();
  tela.innerHTML = bloqueado ? telaBloqueada() : ilegivel ? telaIlegivel() : TELAS[nome]() + avisoFaltas() + GLOSSARIO() + regras();
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.hash === `#${nome}`));
}

// "Completar": abre o formulário daquele título e rola até ele.
let completar = null;
function abrirCompletar() {
  const bloco = tela.querySelectorAll('[data-incompleto]')[completar];
  completar = null;
  if (!bloco) return;
  bloco.querySelector('details').open = true;
  bloco.scrollIntoView();
}

tela.addEventListener('click', (e) => {
  const col = e.target.closest('[data-col]');
  if (col) {
    const fig = col.closest('figure'), ja = fig.dataset.foco === col.dataset.col;
    fig.dataset.foco = ja ? '' : col.dataset.col;
    fig.querySelectorAll('[data-col]').forEach((el) => { el.classList.toggle('sel', !ja && el.dataset.col === col.dataset.col); el.classList.toggle('apagado', !ja && el.dataset.col !== col.dataset.col); });
  }
  if (e.target.dataset.completar !== undefined) { e.preventDefault(); completar = Number(e.target.dataset.completar); if (location.hash !== '#carteira') location.hash = 'carteira'; else abrirCompletar(); }
  if (e.target.dataset.editar !== undefined) { corrigindo = e.target.dataset.editar; mostrar(); document.getElementById('corrigir')?.scrollIntoView(); }
  if (e.target.id === 'cancelar-correcao') { corrigindo = null; mostrar(); }
  for (const acao of ['resgatar', 'desfazer', 'excluir']) if (e.target.dataset[acao]) mudarTitulo(e.target.dataset[acao], acao);
  if (e.target.id === 'salvar') salvarCopia();
  if (e.target.id === 'salvar-ilegivel') {
    const meus = guardado();
    if (meus.estado === 'ruim') entregar(`copia-ilegivel-${hoje}.json`, paraSalvarIlegivel(meus, ofertaGuardada().oferta)); else mostrar();
  }
  if (e.target.id === 'copiar-pedido') copiarPedido();
  if (e.target.id === 'gravar') gravarImportacao();
  if (e.target.id === 'gravar-todos') gravarTodos();
  if (e.target.id === 'descartar') proximoArquivo();
  if (e.target.id === 'remover-oferta') { remover(CHAVES.oferta); mostrar(); }
  if (e.target.dataset.apagarSeparado !== undefined) apagarGuardado(Number(e.target.dataset.apagarSeparado));
  if (e.target.id === 'apagar-incompletos' && confirm(textoApagarIncompletos(separados.filter((s) => s.incompleto).map((s) => s.titulo)))) {
    try { apagarIncompletos(loja, guardado()); mostrar(); } catch (erro) { alert(erro.message); }
  }
  if (e.target.id === 'apagar' && confirm('Apagar os seus títulos deste aparelho? Sem uma cópia, não há como recuperar.')) {
    remover(CHAVES.titulos, CHAVES.separados, CHAVES.oferta);
    mostrar();
  }
});
tela.addEventListener('change', (e) => {
  if (e.target.id === 'restaurar' && e.target.files[0]) restaurarCopia(e.target.files[0]);
  if (e.target.id === 'importar-arquivo' && e.target.files[0]) abrirImportacao([...e.target.files]);
  if (e.target.dataset.linha !== undefined) corrigir(e.target);
  // Na correção, a pergunta dos juros só aparece quando o tipo passa a pedir.
  const juros = e.target.name === 'tipo' && e.target.form?.dataset.correcao !== undefined && e.target.form.elements.juros;
  if (juros) juros.parentElement.hidden = !perguntaJuros({ tipo: e.target.value });
});
tela.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.dataset.separado !== undefined) corrigirGuardado(e.target);
  if (e.target.dataset.correcao !== undefined) salvarCorrecao(e.target);
  if (e.target.id !== 'oferta') return;
  const f = Object.fromEntries(new FormData(e.target));
  try {
    const oferta = c.validarOferta({ ...f, taxa: Number(f.taxa) / 100, digitadaEm: hoje });
    try { loja.setItem(CHAVES.oferta, JSON.stringify(oferta)); } catch { throw new Error(SEM_GRAVAR); }
    mostrar();
  } catch (erro) {
    document.getElementById('erro-oferta').textContent = erro.message;
  }
});

addEventListener('hashchange', () => { gravados = ''; corrigindo = null; mostrar(); scrollTo(0, 0); if (completar !== null) abrirCompletar(); });
async function buscarDados() {
  // Arquivo ausente, cortado ou sem os campos conta como "não veio".
  const completo = (d) => c.dataValida(d?.data) && (typeof d.titulos === 'object' && d.titulos !== null
    || [d.cdi, d.selic, d.ipca].every(Number.isFinite) && c.dataValida(d.ipcaData));
  const abrirJson = async (arquivo) => {
    try {
      const resposta = await fetch(arquivo);
      const lido = resposta.ok ? await resposta.json() : null;
      return completo(lido) ? lido : undefined;
    } catch {
      return undefined;
    }
  };
  const [dos, precos] = await Promise.all([abrirJson('dados/indices.json'), abrirJson('dados/precos.json')]);
  // Sem as taxas não há conta; sem os preços, o painel abre assim mesmo.
  if (!dos) throw new Error('as taxas (CDI, Selic e IPCA) não puderam ser lidas');
  return { ...dos, precos };
}

// Painel que ficou aberto: ao voltar (ou virar o dia), usa a data e os dados de agora.
let assinatura = '';
const assinar = (i) => `${i.data}|${i.precos?.data}`;
const digitando = () => tela.contains(document.activeElement) && document.activeElement.matches('input, select, textarea');
// Mudou em outra aba: redesenha (sem atrapalhar quem está digitando; gravar e salvar leem de novo).
addEventListener('storage', () => { if (indices && !digitando()) mostrar(); });
async function atualizar() {
  if (document.hidden || !indices) return;
  const novos = await buscarDados().catch(() => null);
  if (novos) novos.precos ??= indices.precos; // falhou só agora: fica com os que já tinha
  const mudou = novos && assinar(novos) !== assinatura;
  // Não redesenha enquanto você digita ou escolhe um arquivo.
  if ((!mudou && hojeLocal() === hoje) || digitando()) return;
  if (mudou) { indices = novos; assinatura = assinar(novos); }
  mostrar();
}
document.addEventListener('visibilitychange', atualizar);
addEventListener('pageshow', atualizar);
setInterval(() => { if (indices && hojeLocal() !== hoje) atualizar(); }, 60000);

try {
  indices = await buscarDados();
  assinatura = assinar(indices);
  mostrar();
} catch (erro) {
  tela.textContent = `Não foi possível abrir o painel: ${erro.message}. Verifique a internet e abra de novo.`;
}
buscarPedido();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
