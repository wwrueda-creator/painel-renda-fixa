// Telas do painel. As contas ficam em calculos.js; as regras, em regras.js.
import * as c from './calculos.js';
import { REGRAS } from './regras.js';
import { CARTEIRA_FICTICIA } from './carteira-ficticia.js';
import { TIPOS, lerImportacao, faltando, avisosImportacao, mesclar } from './importacao.js';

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
const ler = (chave) => { try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; } };
const gravar = (chave, valor) => localStorage.setItem(chave, JSON.stringify(valor));
function titulosGuardados() {
  try { return c.validarTitulos(ler('painel.titulos')); } catch { return null; }
}

let indices, titulos, ficticia, hoje, dados;
function recalcular() {
  const meus = titulosGuardados();
  ficticia = !meus;
  titulos = meus ?? CARTEIRA_FICTICIA;
  hoje = hojeLocal();
  dados = c.carteira(titulos, hoje, indices);
}

// ---------- Pedaços de tela ----------
const aviso = (texto) => `<div class="alerta">⚠ <span>${texto}</span></div>`;
function dataDosDados() {
  if (indices.exemplo) return aviso(`Taxas de exemplo (CDI ${P(indices.cdi * 100)}, Selic ${P(indices.selic * 100)}, IPCA ${P(indices.ipca * 100)} ao ano). Não são as taxas reais.`);
  const precos = indices.precos?.data;
  const velhos = [c.dadoVelho(indices.data, hoje) && 'CDI e Selic', precos && c.dadoVelho(precos, hoje) && 'preços do Tesouro',
    c.diasCorridos(indices.ipcaData, hoje) > 75 && 'IPCA'].filter(Boolean);
  return `<p class="leg">CDI e Selic de ${D(indices.data)} · IPCA de ${indices.ipcaData.slice(5, 7)}/${indices.ipcaData.slice(0, 4)}${precos ? ` · preços do Tesouro de ${D(precos)}` : ''}</p>
${velhos.length ? aviso(`Dados velhos: ${velhos.join(', ')}. Os valores podem estar desatualizados.`) : ''}`;
}
const cabecalho = (nome) => `<header><h1>${nome}</h1><p>Posição em ${D(hoje)}${ficticia ? ' · carteira fictícia' : ''}</p></header>
${dataDosDados()}`;

const alertaFGC = () => {
  const avisos = dados.fgc.acimaDoLimite.map((i) => `<div class="alerta">⚠ <span><b>FGC:</b> ${esc(i)} soma ${R(dados.fgc.porInstituicao[i])}, acima da garantia de ${R(REGRAS.fgc.porInstituicao)}.</span></div>`);
  if (dados.fgc.acimaDoTetoGlobal) avisos.push(`<div class="alerta">⚠ <span><b>FGC:</b> o total coberto passa de ${R(REGRAS.fgc.tetoGlobal)}.</span></div>`);
  return avisos.join('');
};

const listaVencimentos = (linhas) => `<ul class="linha">${linhas.map((l) => {
  const { dias, situacao } = l.venc;
  const texto = situacao === 'vencido' ? '⚠ vencido' : situacao === 'vence logo' ? `⚠ ${dias === 0 ? 'vence hoje' : `vence em ${dias} dias`}` : `faltam ${dias} dias`;
  return `<li class="${situacao === 'em dia' ? '' : 'urg'}"><time>${D(l.vencimento)}</time><span>${esc(l.nome)}<small>${esc(l.instituicao)} · ${texto}</small></span><b>${R(l.fim.liquido)}</b></li>`;
}).join('')}</ul>`;

const tabela = () => `<table class="tb"><thead><tr><th>Título</th><th>Aplicado</th><th>Bruto hoje</th><th>Imposto</th><th>Custódia</th><th>Líquido hoje</th><th>Ganho líquido</th><th>No vencimento</th></tr></thead><tbody>${dados.linhas.map((l) => `<tr><td><b>${esc(l.nome)}</b><small>${esc(l.instituicao)} · vence ${D(l.vencimento)}${l.hoje.fonte ? ` · ${l.hoje.fonte.origem} de ${D(l.hoje.fonte.data)}` : ''}</small></td><td data-l="Aplicado">${R(l.aplicado)}</td><td data-l="Bruto hoje">${R(l.hoje.bruto)}</td><td data-l="Imposto">${R(l.hoje.ir + l.hoje.iof)}</td><td data-l="Custódia">${R(l.hoje.custodia)}</td><td data-l="Líquido hoje"><b>${R(l.hoje.liquido)}</b></td><td data-l="Ganho líquido">${delta(l.ganho)}</td><td data-l="No vencimento">${R(l.fim.liquido)}</td></tr>`).join('')}</tbody></table>`;

const comparacoes = () => {
  const oferta = ler('painel.oferta');
  return oferta ? { oferta, linhas: c.compararOferta(dados.linhas, oferta, hoje, indices) } : null;
};

function cartaoTroca() {
  const r = comparacoes();
  if (!r) return '<p>Ainda não há uma oferta para comparar. <a href="#comparacao">Digite uma oferta</a> que você viu no banco.</p>';
  const possiveis = r.linhas.filter((l) => dados.linhas.find((o) => o.id === l.id).liquidez);
  if (!possiveis.length) return '<p>Nenhum título em aberto permite resgate antecipado.</p>';
  const m = possiveis.reduce((a, b) => (b.diferenca > a.diferenca ? b : a));
  return `<p>${m.diferenca > 0 ? 'Maior diferença a favor da troca' : 'A troca não rende mais em nenhum título. A menor perda seria'}: <b>${esc(m.nome)}</b> (${esc(m.instituicao)}), comparado em ${D(m.vencimento)}. A decisão é sua.</p>
<div class="comp"><div><small>Manter</small><b>${R(m.manter)}</b></div><div><small>Trocar</small><b>${R(m.trocar)}</b></div><div><small>Diferença</small><b>${delta(m.diferenca)}</b></div></div>
${m.avisos.length ? `<ul class="avisos">${m.avisos.map((a) => `<li>⚠ ${a}</li>`).join('')}</ul>` : ''}`;
}

function graficoPontos() {
  const itens = dados.linhas.map((l) => ({ ...l, aa: c.rendimentoAoAno(l.aplicado, l.hoje.liquido, l.dias) * 100 }))
    .filter((l) => l.dias > 0).sort((a, b) => b.aa - a.aa);
  if (!itens.length) return '';
  const lo = Math.floor(Math.min(...itens.map((l) => l.aa)) * 2) / 2 - 0.5;
  const hi = Math.ceil(Math.max(...itens.map((l) => l.aa)) * 2) / 2 + 0.5;
  const x = (v) => ((v - lo) / (hi - lo)) * 100;
  return `<article class="card graf"><h2>Comparação dos rendimentos (líquido, ao ano)</h2><ol>${itens.map((l, k) => `<li><div class="rot"><span><b>${k + 1}º ${esc(l.nome)}</b> · ${esc(l.instituicao)}</span><strong>${P(l.aa)} a.a.</strong></div><div class="trilho"><s style="width:${x(l.aa)}%"></s><em style="left:${x(l.aa)}%"></em></div><small>${delta(l.ganho)} · ${P((l.ganho / l.aplicado) * 100)} em ${l.dias} dias${k ? ` · ${(itens[0].aa - l.aa).toFixed(1).replace('.', ',')} ponto abaixo do 1º` : ' · maior rendimento'}</small></li>`).join('')}</ol><div class="eixo"><span>${P(lo)}</span><span>${P((lo + hi) / 2)}</span><span>${P(hi)}</span></div><p class="leg">Escala ampliada (não começa em zero) para mostrar a diferença.</p></article>`;
}

// ---------- Gráfico de linhas ----------
let series = [];
function cartaoLinhas() {
  // A cor acompanha o título (ordem em que foi guardado), não a posição na lista.
  series = titulos.map((t, k) => ({ nome: t.nome, instituicao: t.instituicao, cor: CORES[k] ?? '#8a8fb8', traco: TRACOS[k] ?? '3 6', pontos: c.serie(t, hoje, indices) }))
    .filter((s) => s.pontos.length > 1);
  if (!series.length) return '';
  return `<article class="card lin"><h2>Evolução do rendimento líquido acumulado (%)</h2><div class="plot"></div><div class="tip" hidden></div><div class="chaves">${series.map((s, k) => `<button data-k="${k}" aria-pressed="false"><svg width="30" height="10"><line x1="1" y1="5" x2="29" y2="5" stroke="${s.cor}" stroke-width="3" stroke-dasharray="${s.traco}"/></svg><span>${esc(s.nome)}<small>${esc(s.instituicao)}</small></span><b>${P(s.pontos.at(-1)[1])}</b></button>`).join('')}</div><p class="leg">Cada linha começa na data da aplicação. Toque no gráfico para ver os valores, ou num título para destacá-lo. Valores estimados.</p></article>`;
}

function desenhaLinhas() {
  const card = tela.querySelector('.lin');
  const box = card?.querySelector('.plot');
  if (!box?.clientWidth) return;
  const W = box.clientWidth, H = W < 500 ? 260 : 340, L = 38, Rd = 10, TP = 10, B = 26;
  const T = (d) => Date.parse(d);
  const valores = series.flatMap((s) => s.pontos.map((p) => p[1]));
  const MIN = Math.floor(Math.min(0, ...valores) / 5) * 5, MAX = Math.ceil(Math.max(1, ...valores) / 5) * 5;
  const X0 = Math.min(...series.map((s) => T(s.pontos[0][0]))), X1 = Math.max(...series.map((s) => T(s.pontos.at(-1)[0])));
  const x = (t) => L + ((t - X0) / (X1 - X0 || 1)) * (W - L - Rd);
  const y = (v) => TP + (1 - (v - MIN) / (MAX - MIN)) * (H - TP - B);
  const foco = card.dataset.foco;
  let g = '';
  for (let v = MIN; v <= MAX; v += 5) g += `<line class="gr" x1="${L}" x2="${W - Rd}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`;
  const rotulo = (t) => new Date(t).toLocaleDateString('pt-BR', { month: '2-digit', year: '2-digit', timeZone: 'UTC' });
  [[X0, 'start'], [(X0 + X1) / 2, 'middle'], [X1, 'end']].forEach(([t, a]) => { g += `<text x="${x(t)}" y="${H - 6}" text-anchor="${a}">${rotulo(t)}</text>`; });
  series.forEach((s, k) => {
    const opaco = foco === undefined || Number(foco) === k ? 1 : 0.15;
    const ultimo = s.pontos.at(-1);
    g += `<g opacity="${opaco}"><polyline fill="none" stroke="${s.cor}" stroke-width="2" stroke-linejoin="round" stroke-dasharray="${s.traco}" points="${s.pontos.map((p) => `${x(T(p[0]))},${y(p[1])}`).join(' ')}"/><circle r="4" fill="${s.cor}" cx="${x(T(ultimo[0]))}" cy="${y(ultimo[1])}"/></g>`;
  });
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Rendimento líquido acumulado de cada título">${g}<line class="cur" y1="${TP}" y2="${H - B}" visibility="hidden"/></svg>`;
  const tip = card.querySelector('.tip'), cur = box.querySelector('.cur');
  const datas = [...new Set(series.flatMap((s) => s.pontos.slice(1).map((p) => p[0])))];
  const mostra = (e) => {
    const t = X0 + ((e.clientX - box.getBoundingClientRect().left - L) / (W - L - Rd)) * (X1 - X0);
    const d = datas.reduce((a, b) => (Math.abs(T(b) - t) < Math.abs(T(a) - t) ? b : a));
    cur.setAttribute('x1', x(T(d))); cur.setAttribute('x2', x(T(d))); cur.setAttribute('visibility', 'visible');
    const v = series.map((s) => [s, s.pontos.find((p) => p[0] === d)]).filter((a) => a[1]).sort((a, b) => b[1][1] - a[1][1]);
    tip.innerHTML = `<b>${D(d)}</b>${v.map(([s, p]) => `<div><i style="background:${s.cor}"></i>${esc(s.nome)}<strong>${P(p[1])}</strong></div>`).join('')}`;
    tip.hidden = false;
    tip.style.left = `${x(T(d)) > W / 2 ? box.offsetLeft + 8 + L : box.offsetLeft + W - tip.offsetWidth - 8}px`;
    tip.style.top = `${box.offsetTop + 4}px`;
  };
  box.onpointermove = mostra;
  box.onpointerdown = mostra;
  box.onpointerleave = (e) => { if (e.pointerType === 'mouse') { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); } };
}

// ---------- Conferência da importação ----------
let pendente = null; // o que foi lido e ainda não foi gravado

const ROTULOS = { nome: 'Nome', tipo: 'Tipo', instituicao: 'Instituição', aplicado: 'Aplicado (R$)', inicio: 'Data da aplicação', vencimento: 'Vencimento', indexador: 'Rendimento', taxa: 'Taxa (%)', liquidez: 'Resgate antecipado', valorExtrato: 'Valor no extrato (R$)', quantidade: 'Quantidade (Tesouro)', codigo: 'Código no extrato' };

function campo(linha, k, nome) {
  const valor = linha[nome];
  const falta = faltando(linha).includes(nome) ? ' class="falta"' : '';
  const escolha = (opcoes) => `<select data-linha="${k}" name="${nome}"${falta}><option value="">— não lido —</option>${opcoes.map(([v, t]) => `<option value="${v}"${String(valor) === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  let controle;
  if (nome === 'tipo') controle = escolha(TIPOS.map((t) => [t, t]));
  else if (nome === 'indexador') controle = escolha([['pre', 'Prefixado (% ao ano)'], ['cdi', '% do CDI'], ['selic', '% da Selic'], ['ipca', 'IPCA + (% ao ano)']]);
  else if (nome === 'liquidez') controle = escolha([['true', 'Permite'], ['false', 'Não permite']]);
  else {
    const tipo = ['inicio', 'vencimento'].includes(nome) ? 'date' : ['aplicado', 'taxa', 'valorExtrato', 'quantidade'].includes(nome) ? 'number' : 'text';
    const mostrado = valor === undefined ? '' : nome === 'taxa' ? +(valor * 100).toFixed(4) : valor;
    controle = `<input data-linha="${k}" name="${nome}" type="${tipo}"${tipo === 'number' ? ' step="any" inputmode="decimal"' : ''} value="${esc(mostrado)}"${falta}>`;
  }
  return `<label>${ROTULOS[nome]}${controle}</label>`;
}

// O que muda enquanto você corrige: avisos, situação de cada título e o botão.
function estado() {
  const { extrato, linhas } = pendente;
  const guardados = titulosGuardados() ?? [];
  return {
    avisos: avisosImportacao(extrato, linhas),
    incompletas: linhas.filter((l) => faltando(l).length).length,
    // Simula a gravação para dizer quais títulos são novos.
    situacao: linhas.map((l) => {
      if (faltando(l).length) return 'preencha os campos marcados';
      try { return mesclar(guardados, [l]).novos ? 'novo' : 'já existe: será atualizado, sem duplicar'; } catch (erro) { return erro.message; }
    }),
  };
}
const htmlAvisos = (avisos) => avisos.map((a) => `<div class="alerta">⚠ <span>${esc(a)}</span></div>`).join('');
const textoFaltam = (n) => (n ? `Faltam campos em ${n} título(s).` : '');

function conferencia() {
  const { extrato, linhas } = pendente;
  const { avisos, incompletas, situacao } = estado();
  return `<article class="card"><h2>Conferência · ${esc(extrato.instituicao ?? 'instituição não lida')}${extrato.data ? ` · extrato de ${D(extrato.data)}` : ''}</h2>
<p>Compare cada campo com o extrato antes de gravar. Campo vazio não foi lido.</p>
<div id="conf-avisos">${htmlAvisos(avisos)}</div>
${linhas.map((l, k) => `<fieldset><legend>Título ${k + 1} · ${esc(situacao[k])}</legend><form class="grade">${Object.keys(ROTULOS).map((n) => campo(l, k, n)).join('')}</form></fieldset>`).join('')}
${ficticia ? '<p class="leg">Ao gravar, a carteira fictícia sai e ficam só os títulos importados.</p>' : ''}
<div class="botoes"><button class="acao" id="gravar"${incompletas ? ' disabled' : ''}>Gravar ${linhas.length} título(s)</button><button class="acao" id="descartar">Descartar</button></div>
<p class="leg" id="conf-faltam">${textoFaltam(incompletas)}</p></article>`;
}

async function abrirImportacao(arquivo) {
  try {
    pendente = lerImportacao(JSON.parse(await arquivo.text()));
    mostrar();
  } catch (erro) {
    document.getElementById('recado').textContent = `Não foi possível importar. ${erro.message}`;
  }
}

function corrigir(controle) {
  const linha = pendente.linhas[Number(controle.dataset.linha)];
  const { name, value } = controle;
  let valor = value.trim() === '' ? undefined : value.trim();
  if (valor !== undefined && ['aplicado', 'valorExtrato', 'quantidade'].includes(name)) valor = Number(valor) > 0 ? Number(valor) : undefined;
  if (valor !== undefined && name === 'taxa') valor = Number(valor) > 0 ? Number(valor) / 100 : undefined;
  if (valor !== undefined && name === 'liquidez') valor = valor === 'true';
  linha[name] = valor;
  if (name === 'valorExtrato') linha.dataExtrato = valor ? pendente.extrato.data ?? hoje : undefined;
  // Atualiza só o necessário: redesenhar a tela tiraria o foco do próximo campo.
  const { avisos, incompletas, situacao } = estado();
  tela.querySelectorAll('[data-linha]').forEach((e) => e.classList.toggle('falta', faltando(pendente.linhas[Number(e.dataset.linha)]).includes(e.name)));
  tela.querySelectorAll('legend').forEach((e, k) => { e.textContent = `Título ${k + 1} · ${situacao[k]}`; });
  tela.querySelector('#conf-avisos').innerHTML = htmlAvisos(avisos);
  tela.querySelector('#conf-faltam').textContent = textoFaltam(incompletas);
  tela.querySelector('#gravar').disabled = incompletas > 0;
}

function gravarImportacao() {
  const { avisos } = estado();
  if (avisos.length && !confirm(`Ainda há aviso(s):\n\n${avisos.join('\n')}\n\nGravar mesmo assim?`)) return;
  try {
    const r = mesclar(titulosGuardados() ?? [], pendente.linhas);
    gravar('painel.titulos', r.titulos);
    pendente = null;
    mostrar();
    document.getElementById('recado').textContent = `Gravado: ${r.novos} novo(s), ${r.atualizados} atualizado(s).`;
  } catch (erro) {
    document.getElementById('recado').textContent = `Não foi possível gravar. ${erro.message}`;
  }
}

// ---------- Telas ----------
const TELAS = {
  resumo() {
    const t = dados.totais;
    return `${cabecalho('Resumo')}
<div class="topo">
<article class="card"><h2>Quanto ganhei · líquido se resgatar hoje</h2><div class="xl">${R(t.liquido)}</div><p>${delta(t.liquido - t.aplicado)} sobre ${R(t.aplicado)} aplicados</p>
<div class="comp"><div><small>Bruto</small><b>${R(t.bruto)}</b></div><div><small>Imposto</small><b>${R(t.imposto)}</b></div><div><small>Custódia</small><b>${R(t.custodia)}</b></div><div><small>No vencimento</small><b>${R(t.noVencimento)}</b></div></div></article>
<article class="card troca"><h2>Devo trocar algum?</h2>${cartaoTroca()}</article>
<article class="card vence"><h2>O que vence logo</h2>${listaVencimentos(dados.linhas)}</article>
</div>
${alertaFGC()}
<article class="card"><h2>Carteira</h2>${tabela()}</article>
${cartaoLinhas()}
${graficoPontos()}`;
  },

  carteira() {
    return `${cabecalho('Carteira')}${alertaFGC()}<article class="card">${tabela()}</article>
<p class="leg">“No vencimento” é uma projeção: supõe que CDI, Selic e IPCA ficam como estão. A custódia do Tesouro é estimada.</p>`;
  },

  vencimentos() {
    const anos = [...new Set(dados.linhas.map((l) => l.vencimento.slice(0, 4)))];
    return `${cabecalho('Vencimentos')}<p class="leg">Aparece como “vence logo” quando faltam ${REGRAS.avisoVencimentoDias} dias ou menos. Os valores são o líquido estimado no vencimento.</p>
${anos.map((a) => `<article class="card"><h2>${a}</h2>${listaVencimentos(dados.linhas.filter((l) => l.vencimento.startsWith(a)))}</article>`).join('')}`;
  },

  comparacao() {
    const o = ler('painel.oferta') ?? { tipo: 'CDB', instituicao: '', indexador: 'cdi', taxa: '', vencimento: '' };
    const sel = (valor, atual, texto) => `<option value="${valor}"${valor === atual ? ' selected' : ''}>${texto}</option>`;
    const r = comparacoes();
    const resultados = r ? `<article class="card"><h2>Manter ou trocar, na data de vencimento de cada título</h2><table class="tb"><thead><tr><th>Título</th><th>Manter</th><th>Trocar</th><th>Diferença</th></tr></thead><tbody>${r.linhas.map((l) => `<tr><td><b>${esc(l.nome)}</b><small>${esc(l.instituicao)} · ${D(l.vencimento)}</small>${l.avisos.length ? `<ul class="avisos">${l.avisos.map((a) => `<li>⚠ ${esc(a)}</li>`).join('')}</ul>` : ''}</td><td data-l="Manter">${R(l.manter)}</td><td data-l="Trocar">${R(l.trocar)}</td><td data-l="Diferença">${delta(l.diferenca)}</td></tr>`).join('')}</tbody></table><p class="leg">“Trocar” resgata hoje, paga o imposto e aplica na oferta até a mesma data.</p></article>` : '';
    const cdi = (c.brutoPosFixado(1, indices.cdi, 1, REGRAS.calendario.diasUteisNoAno) - 1) * 100;
    return `${cabecalho('Comparação')}
<article class="card"><h2>Oferta que você viu</h2><form id="oferta">
<label>Instituição<input name="instituicao" required value="${esc(o.instituicao)}"></label>
<label>Tipo<select name="tipo">${sel('CDB', o.tipo, 'CDB')}${sel('LCI', o.tipo, 'LCI')}${sel('LCA', o.tipo, 'LCA')}</select></label>
<label>Rendimento<select name="indexador">${sel('cdi', o.indexador, '% do CDI')}${sel('pre', o.indexador, 'Prefixado (% ao ano)')}${sel('ipca', o.indexador, 'IPCA + (% ao ano)')}</select></label>
<label>Taxa (número)<input name="taxa" required type="number" step="0.01" min="0" max="400" inputmode="decimal" value="${o.taxa === '' ? '' : +(o.taxa * 100).toFixed(2)}"></label>
<label>Vencimento da oferta<input name="vencimento" required type="date" min="${hoje}" value="${esc(o.vencimento)}"></label>
<button class="acao">Comparar</button></form></article>
${resultados}
<article class="card"><h2>Cada título contra o CDI (${P(cdi)}) e o IPCA (${P(indices.ipca * 100)})</h2><ul class="linha">${dados.linhas.filter((l) => l.dias > 0).map((l) => {
    const aa = c.rendimentoAoAno(l.aplicado, l.hoje.liquido, l.dias) * 100;
    return `<li><b>${P(aa)}</b><span>${esc(l.nome)}<small>${esc(l.instituicao)} · líquido ao ano</small></span><small>${aa >= indices.ipca * 100 ? '▲ acima do IPCA' : '▼ abaixo do IPCA'}</small></li>`;
  }).join('')}</ul><p class="leg">O CDI mostrado é bruto; o rendimento dos títulos já está líquido.</p></article>`;
  },

  importar() {
    return `${cabecalho('Importar')}
<article class="card"><h2>Importar extrato</h2><p>Envie o extrato ao Claude com o pedido do arquivo PEDIDO-IMPORTACAO.md e abra aqui o arquivo que ele gerar. Nada é gravado antes da sua conferência.</p>
<div class="botoes"><label>Arquivo de importação<input type="file" id="importar-arquivo" accept="application/json,.json"></label></div></article>
${pendente ? conferencia() : ''}
<article class="card"><h2>Cópia de segurança</h2><p>Seus dados ficam só neste aparelho. A cópia é um arquivo com os seus títulos: guarde em local privado e nunca no GitHub.</p>
<div class="botoes"><button class="acao" id="salvar">Salvar cópia</button><label>Restaurar cópia<input type="file" id="restaurar" accept="application/json,.json"></label>
${ficticia ? '' : '<button class="acao" id="apagar">Apagar meus dados deste aparelho</button>'}</div><p id="recado" role="status"></p></article>`;
  },
};

const regras = () => `<details><summary>Regras usadas (fonte e data da conferência)</summary><ul>${[
  ['Imposto de Renda', 'ir'], ['LCI e LCA', 'lciLca'], ['IOF', 'iof'], ['Custódia do Tesouro', 'custodiaTesouro'], ['FGC', 'fgc'], ['Prazo mínimo de LCI e LCA', 'prazoMinimo'], ['Calendário de dias úteis', 'calendario'],
].map(([nome, k]) => `<li><b>${nome}:</b> ${REGRAS[k].url ? `<a href="${REGRAS[k].url}" rel="noopener">${REGRAS[k].fonte}</a>` : REGRAS[k].fonte}${REGRAS[k].conferido ? ` · conferido em ${REGRAS[k].conferido}` : ''}</li>`).join('')}</ul><p>O painel mostra números e comparações. Não substitui orientação profissional.</p></details>`;

async function salvarCopia() {
  const nome = `copia-painel-${hoje}.json`;
  const texto = JSON.stringify({ versao: 1, titulos, oferta: ler('painel.oferta') }, null, 2);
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

async function restaurarCopia(arquivo) {
  const recado = document.getElementById('recado');
  try {
    const copia = JSON.parse(await arquivo.text());
    const novos = c.validarTitulos(copia.titulos);
    if (!confirm(`Substituir os dados deste aparelho por ${novos.length} título(s) da cópia?`)) return;
    gravar('painel.titulos', novos);
    if (copia.oferta) gravar('painel.oferta', copia.oferta); else localStorage.removeItem('painel.oferta');
    mostrar();
    document.getElementById('recado').textContent = 'Cópia restaurada.';
  } catch (erro) {
    recado.textContent = `Não foi possível restaurar. ${erro.message}`;
  }
}

function mostrar() {
  const nome = TELAS[location.hash.slice(1)] ? location.hash.slice(1) : 'resumo';
  recalcular();
  tela.innerHTML = TELAS[nome]() + regras();
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.hash === `#${nome}`));
  desenhaLinhas();
}

tela.addEventListener('click', (e) => {
  const chave = e.target.closest('[data-k]');
  if (chave) {
    const card = chave.closest('.lin');
    const ligado = card.dataset.foco === chave.dataset.k;
    if (ligado) delete card.dataset.foco; else card.dataset.foco = chave.dataset.k;
    card.querySelectorAll('[data-k]').forEach((b) => b.setAttribute('aria-pressed', !ligado && b === chave));
    desenhaLinhas();
  }
  if (e.target.id === 'salvar') salvarCopia();
  if (e.target.id === 'gravar') gravarImportacao();
  if (e.target.id === 'descartar') { pendente = null; mostrar(); }
  if (e.target.id === 'apagar' && confirm('Apagar os seus títulos deste aparelho? Sem uma cópia, não há como recuperar.')) {
    localStorage.removeItem('painel.titulos');
    localStorage.removeItem('painel.oferta');
    mostrar();
  }
});
tela.addEventListener('change', (e) => {
  if (e.target.id === 'restaurar' && e.target.files[0]) restaurarCopia(e.target.files[0]);
  if (e.target.id === 'importar-arquivo' && e.target.files[0]) abrirImportacao(e.target.files[0]);
  if (e.target.dataset.linha !== undefined) corrigir(e.target);
});
tela.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id !== 'oferta') return;
  const f = Object.fromEntries(new FormData(e.target));
  gravar('painel.oferta', { ...f, taxa: Number(f.taxa) / 100 });
  mostrar();
});

addEventListener('hashchange', () => { mostrar(); scrollTo(0, 0); });
let largura = innerWidth;
addEventListener('resize', () => { if (innerWidth !== largura) { largura = innerWidth; desenhaLinhas(); } });

try {
  const abrir = async (arquivo) => (await fetch(arquivo)).json();
  indices = { ...await abrir('dados/indices.json'), precos: await abrir('dados/precos.json') };
  mostrar();
} catch (erro) {
  tela.textContent = `Não foi possível abrir o painel: ${erro.message}`;
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
