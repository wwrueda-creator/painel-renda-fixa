// Impede que extratos e dados pessoais sejam enviados ao GitHub.
// Uso: node scripts/bloqueio.mjs commit | push | claude | ci [commit-base]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FONTE_INDICES, FONTE_PRECOS } from './atualizar-dados.mjs';

const ICONES = ['icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png'];
const JSON_LIBERADOS = ['package.json', '.claude/settings.json', 'dados/indices.json', 'dados/precos.json'];
// Só estes arquivos podem ir para o GitHub. Criou um arquivo novo no projeto? Acrescente aqui.
const PERMITIDOS = [...ICONES, ...JSON_LIBERADOS,
  '.claude/agents/revisor-design.md', '.claude/agents/revisor-financeiro.md', '.claude/agents/revisor-funcionamento.md', '.claude/agents/revisor-seguranca.md',
  '.githooks/pre-commit', '.githooks/pre-push', '.github/workflows/bloqueio.yml', '.github/workflows/dados.yml', '.github/workflows/publicar.yml', '.gitignore', '.nojekyll',
  'CLAUDE.md', 'PEDIDO-IMPORTACAO.md', 'README.md', 'app.js', 'armazenamento.js', 'calculos.js', 'carteira-ficticia.js', 'estilo.css', 'importacao.js', 'index.html',
  'manifest.webmanifest', 'regras.js', 'scripts/atualizar-dados.mjs', 'scripts/bloqueio.mjs', 'scripts/publicar.mjs', 'sw.js', 'textos.js',
  'tests/bloqueio.test.js', 'tests/calculos.test.js', 'tests/correcoes-34-49.test.js', 'tests/correcoes-calculos.test.js', 'tests/correcoes-importacao.test.js',
  'tests/correcoes-painel.test.js',
  'tests/dados.test.js', 'tests/importacao.test.js', 'tests/incompletos.test.js', 'tests/jornadas.test.js', 'tests/leva-a.test.js', 'tests/instituicoes.test.js', 'tests/leitura.test.js', 'tests/leva-b.test.js', 'tests/painel.test.js', 'tests/parciais.test.js', 'tests/protecao.test.js', 'tests/textos.test.js'];
const EXTENSOES = /\.(pdf|png|jpe?g|heic|webp|gif|bmp|tiff?|csv|xlsx?|ods|ofx|qif|docx?|zip|7z|rar|json)$/i;
const ASSINATURAS = [['%PDF', 'PDF'], ['\x89PNG', 'imagem PNG'], ['\xff\xd8\xff', 'imagem JPEG'], ['GIF8', 'imagem GIF'], ['PK\x03\x04', 'arquivo compactado ou planilha']];

// Confere os dois dígitos verificadores, para não confundir qualquer número com CPF.
function cpfValido(numero) {
  const d = numero.replace(/\D/g, '').split('').map(Number);
  const digito = (n) => ((d.slice(0, n).reduce((s, v, k) => s + v * (n + 1 - k), 0) * 10) % 11) % 10;
  return new Set(d).size > 1 && digito(9) === d[9] && digito(10) === d[10];
}
const temCPF = (texto) => /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/.test(texto)
  || (texto.match(/(?<![\d.])\d{3}[. ]?\d{3}[. ]?\d{3}[-. ]?\d{2}(?!\d)/g) ?? []).some(cpfValido);

// Os dois JSON de dados só podem ter o que a tarefa automática grava: datas, números e nomes do Tesouro.
const numero = (v) => Number.isFinite(v);
const dia = (v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v);
const serie = (chave) => (o) => Object.getPrototypeOf(o ?? 0) === Object.prototype && Object.entries(o).every(([k, v]) => chave.test(k) && numero(v));
const FORMATOS = {
  'dados/indices.json': { exemplo: (v) => typeof v === 'boolean', data: dia, ipcaData: dia, cdi: numero, selic: numero, ipca: numero,
    cdiDiario: serie(/^\d{4}-\d{2}-\d{2}$/), selicDiario: serie(/^\d{4}-\d{2}-\d{2}$/), ipcaMensal: serie(/^\d{4}-\d{2}$/), fonte: (v) => v === FONTE_INDICES },
  'dados/precos.json': { data: dia, titulos: serie(/^Tesouro [A-Za-z0-9+ ]{1,50}\|\d{4}-\d{2}-\d{2}$/), fonte: (v) => v === FONTE_PRECOS },
};
function dadosNoFormato(formato, texto) {
  try {
    const dados = JSON.parse(texto);
    // Fora os espaços, o texto tem de ser exatamente o que foi lido: chave repetida não esconde nada.
    if (texto.replace(/("(?:\\.|[^"\\])*")|\s+/g, (_, aspas) => aspas ?? '') !== JSON.stringify(dados)) return false;
    return Object.getPrototypeOf(dados) === Object.prototype && Object.entries(dados).every(([k, v]) => Object.hasOwn(formato, k) && formato[k](v));
  } catch {
    return false;
  }
}

// PNG quadrado do tamanho que o nome diz, pequeno, só com os blocos de imagem e nada depois do fim.
function iconeBom(caminho, b) {
  const lado = Number(caminho.match(/(\d+)\.png$/)[1]);
  if (b.length > 60000 || b.subarray(0, 8).toString('latin1') !== '\x89PNG\r\n\x1a\n') return false;
  for (let i = 8; i + 12 <= b.length;) {
    const tamanho = b.readUInt32BE(i), tipo = b.toString('latin1', i + 4, i + 8);
    if (i === 8 && (tipo !== 'IHDR' || tamanho !== 13 || b.readUInt32BE(16) !== lado || b.readUInt32BE(20) !== lado)) return false;
    if (!['IHDR', 'PLTE', 'tRNS', 'sRGB', 'gAMA', 'cHRM', 'pHYs', 'sBIT', 'bKGD', 'IDAT', 'IEND'].includes(tipo)) return false;
    i += 12 + tamanho;
    if (tipo === 'IEND') return i === b.length;
  }
  return false;
}

export function motivo(caminho, conteudo) {
  if (ICONES.includes(caminho)) return iconeBom(caminho, conteudo) ? null : 'não é o ícone PNG do tamanho indicado no nome';
  if (/extrato/i.test(caminho)) return 'o nome indica um extrato';
  if (EXTENSOES.test(caminho) && !JSON_LIBERADOS.includes(caminho)) return 'tipo de arquivo não permitido no repositório';
  const inicio = conteudo.subarray(0, 8).toString('latin1');
  const achado = ASSINATURAS.find(([marca]) => inicio.startsWith(marca));
  if (achado) return `o conteúdo é de ${achado[1]}`;
  const texto = conteudo.toString('utf8');
  const exemplo = caminho.startsWith('tests/') || caminho === 'PEDIDO-IMPORTACAO.md';
  if (temCPF(texto) && !caminho.startsWith('tests/')) return 'contém um número de CPF';
  if (/"aplicado"\s*:\s*\d/.test(texto) && !exemplo) return 'parece uma carteira (cópia de segurança ou importação)';
  if (!PERMITIDOS.includes(caminho)) return 'não está na lista de arquivos do projeto (scripts/bloqueio.mjs)';
  if (FORMATOS[caminho] && !dadosNoFormato(FORMATOS[caminho], texto)) return 'não está no formato que a tarefa de dados grava';
  return null;
}

// Comandos que pulariam o bloqueio. O comando é lido como o terminal lê (aspas aos pares, da esquerda
// para a direita), e as regras só valem para o que executa git. Na dúvida, barra.
const SHELLS = /^(bash|sh|zsh|dash|ksh|eval|source|xargs|\.)$/;
// Só mostram ou gravam o texto que recebem: citar o git neles não é executar.
const SO_TEXTO = /^(grep|egrep|fgrep|rg|echo|printf|cat|tee|head|tail|wc|ls)$/;
// Programas que rodam outro: "sudo bash" e "env bash" também executam o que chega pelo "|".
const ENVOLTORIOS = /^(sudo|doas|su|env|nohup|command|exec|nice|ionice|setsid|stdbuf|timeout|time)$/;
const PALAVRAS_DE_LIGACAO = /^(if|then|else|elif|while|until|do|!|\{|time)$/;
const MARCADOR = /^<<(-?)[ \t]*\\?(["']?)([A-Za-z_]\w*)\2/;
const nomeDe = (palavra) => palavra.split('/').pop();

// Onde termina o bloco de um heredoc que começa na linha depois da posição "de". -1 se não terminar.
function fimDoHeredoc(texto, de, { marcador, semTab }) {
  let inicio = de + 1;
  while (inicio <= texto.length) {
    let fim = texto.indexOf('\n', inicio);
    if (fim < 0) fim = texto.length;
    const linha = texto.slice(inicio, fim);
    if ((semTab ? linha.replace(/^\t+/, '') : linha) === marcador) return { corpo: texto.slice(de + 1, inicio), fim };
    inicio = fim + 1;
  }
  return -1;
}

// Posição do ")" que fecha o trecho começado em "de", sem contar o que está em aspas ou heredoc.
function fechaParenteses(texto, de) {
  let nivel = 1, aspa = null;
  const heredocs = [];
  for (let j = de; j < texto.length; j += 1) {
    const l = texto[j];
    if (l === '\\' && aspa !== "'") j += 1;
    else if (aspa) { if (l === aspa) aspa = null; }
    else if (l === '"' || l === "'") aspa = l;
    else if (l === '<' && texto[j + 1] === '<' && texto[j + 2] !== '<') {
      const achado = texto.slice(j).match(MARCADOR);
      if (achado) { heredocs.push({ semTab: achado[1] === '-', marcador: achado[3] }); j += achado[0].length - 1; } else j += 1;
    } else if (l === '\n') {
      for (const h of heredocs.splice(0)) { const r = fimDoHeredoc(texto, j, h); if (r !== -1) j = r.fim; }
    } else if (l === '(') nivel += 1;
    else if (l === ')' && !(nivel -= 1)) return j;
  }
  return texto.length;
}

// Separa o texto em comandos. Cada um tem palavras, entradas (heredoc e <<<), saídas para arquivo
// e os comandos escondidos dentro dele: $( ), crases e <( ).
function separarComandos(texto) {
  const comandos = [];
  const novo = (ligado) => ({ palavras: [], entradas: [], saidas: [], dentro: [], ligado });
  let i = 0, atual = novo(false), palavra = null, destino = null;
  const pendentes = []; // heredocs que começam na próxima linha
  const juntar = (t) => { palavra = (palavra ?? '') + t; };
  const fecharPalavra = () => {
    if (palavra === null) return;
    if (destino === 'saida') atual.saidas.push(palavra);
    else if (destino === 'texto') atual.entradas.push(palavra);
    else if (destino?.heredoc) pendentes.push({ marcador: palavra, comando: atual, ...destino });
    else if (destino !== 'ignorar') atual.palavras.push(palavra);
    palavra = null;
    destino = null;
  };
  const fecharComando = (ligado = false) => {
    fecharPalavra();
    if (atual.palavras.length || atual.entradas.length || atual.dentro.length) comandos.push(atual);
    atual = novo(ligado);
  };
  const escondido = () => {
    const crase = texto[i] === '`';
    let fim = crase ? texto.indexOf('`', i + 1) : fechaParenteses(texto, i + 2);
    if (fim < 0) fim = texto.length;
    atual.dentro.push(texto.slice(i + (crase ? 1 : 2), fim));
    juntar('$');
    i = fim;
  };
  const corpoDosHeredocs = () => {
    for (const heredoc of pendentes.splice(0)) {
      const achado = fimDoHeredoc(texto, i, heredoc);
      if (achado === -1) continue; // sem o fim: lê como comandos (lado seguro)
      heredoc.comando.entradas.push(achado.corpo);
      // Sem aspas no marcador, o terminal executa o que estiver em $( ) e crases.
      if (!heredoc.citado) for (const m of achado.corpo.matchAll(/\$\(([^)]*)\)|`([^`]*)`/g)) heredoc.comando.dentro.push(m[1] ?? m[2]);
      i = achado.fim;
    }
  };
  // Devolve false se as aspas não fecham.
  const aspasDuplas = () => {
    const volta = { i, palavra };
    juntar('');
    for (i += 1; i < texto.length; i += 1) {
      if (texto[i] === '"') return true;
      if (texto[i] === '\\' && '"\\$`\n'.includes(texto[i + 1])) { if (texto[i + 1] !== '\n') juntar(texto[i + 1]); i += 1; }
      else if (texto[i] === '`' || (texto[i] === '$' && texto[i + 1] === '(')) escondido();
      else juntar(texto[i]);
    }
    ({ i, palavra } = volta);
    return false;
  };
  for (; i < texto.length; i += 1) {
    const l = texto[i], prox = texto[i + 1];
    if (l === '\\') { if (prox !== '\n') juntar(prox ?? ''); i += 1; }
    else if (l === "'") {
      const fim = texto.indexOf("'", i + 1);
      if (fim < 0) continue; // aspa sem par: ignorada, e o resto é lido como comando
      juntar(texto.slice(i + 1, fim));
      i = fim;
    } else if (l === '"') aspasDuplas();
    else if (l === '`' || ('$<>'.includes(l) && prox === '(')) escondido();
    else if (l === '#' && palavra === null) { while (i + 1 < texto.length && texto[i + 1] !== '\n') i += 1; }
    else if (l === ' ' || l === '\t') fecharPalavra();
    else if (l === '\n') { fecharComando(); corpoDosHeredocs(); }
    else if (l === '|' && prox === '|') { fecharComando(); i += 1; }
    else if (l === '|') { fecharComando(true); if (prox === '&') i += 1; }
    else if (';|()'.includes(l) || (l === '&' && prox !== '>')) fecharComando();
    else if ('<>&'.includes(l)) {
      if (palavra !== null && /^\d+$/.test(palavra)) palavra = null; // o "2" de 2>&1
      fecharPalavra();
      const sinal = texto.slice(i).match(/^(<<<|<<-|<<|<&|<|&>>|&>|>>|>&|>\||>)/)[0];
      const depois = texto.slice(i + sinal.length);
      i += sinal.length - 1;
      if (sinal === '<<<') destino = 'texto';
      else if (sinal.startsWith('<<')) destino = { heredoc: true, semTab: sinal === '<<-', citado: /^[ \t]*[\\'"]/.test(depois) };
      else if (['<', '<&', '>&'].includes(sinal)) destino = 'ignorar';
      else destino = 'saida';
    } else juntar(l);
  }
  fecharComando();
  return comandos;
}

// As regras, aplicadas às palavras que vêm depois de "git".
function regraDoGit(antes, args, nivel) {
  const opcoes = [];
  const tem = (nome) => opcoes.includes(nome);
  const pulaCommit = (a) => tem('commit') && /^-[a-zA-Z]/.test(a) && a.slice(1).split(/[mFCct]/)[0].includes('n');
  for (let k = 0; k < args.length; k += 1) {
    const a = args[k];
    if (pulaCommit(a)) return '"git commit -n" pula o bloqueio';
    // Texto de mensagem não é opção.
    if (['commit', 'tag', 'merge', 'notes', 'stash'].some(tem)) {
      if (/^(--message|--file|-[a-zA-Z]*[mF])$/.test(a)) { k += 1; continue; }
      if (/^--(message|file)=|^-[a-zA-Z]*[mF]./.test(a)) continue;
    }
    if (tem('add') && (/^-[a-zA-Z]*f/.test(a) || /^--fo/.test(a))) return '"git add -f" inclui arquivos ignorados';
    // Comandos que o próprio git executa (rebase -x, apelidos com "!").
    if (['-x', '--exec'].includes(args[k - 1]) || /^--exec=|(^|=)!./.test(a)) {
      const porque = analisar(a.replace(/^--exec=|^[^!]*!/, ''), nivel + 1, true);
      if (porque) return porque;
    }
    // Apelido e "submodule foreach" guardam um comando para o git rodar depois.
    const apelido = tem('config') && /^alias\./i.test(args[k - 1] ?? '') ? a : a.match(/^alias\.[^=\s]+=([\s\S]*)$/i)?.[1];
    if (apelido !== undefined && !apelido.startsWith('!')) {
      const porque = analisar(`git ${apelido}`, nivel + 1);
      if (porque) return porque;
    }
    if (a === 'foreach' && tem('submodule')) {
      const resto = args.slice(k + 1);
      while (resto[0]?.startsWith('-')) resto.shift();
      const porque = analisar(resto.join(' '), nivel + 1);
      if (porque) return porque;
    }
    opcoes.push(a);
  }
  if (opcoes.some((a) => /^--no-veri/.test(a))) return '--no-verify pula o bloqueio';
  const caminho = /core\.hookspath/i;
  const soLigar = /^(-C \S+ )?config (--get )?core\.hooksPath( \.githooks)?$/i.test(opcoes.join(' '));
  if (antes.some((a) => caminho.test(a)) || (!soLigar && opcoes.some((a) => caminho.test(a)))) return 'mudar core.hooksPath desliga o bloqueio';
  return null;
}

// "executado": o texto será executado por outro programa, então nada nele é tratado como só texto.
function analisar(texto, nivel = 0, executado = false) {
  if (nivel > 5) return /\bgit\b/.test(texto) ? 'há comandos demais um dentro do outro para conferir' : null;
  const comandos = separarComandos(texto);
  const nome = (c) => nomeDe(c.palavras.find((p) => !/^\w+=/.test(p) && !PALAVRAS_DE_LIGACAO.test(p)) ?? '');
  const executa = (c) => SHELLS.test(nome(c)) || (ENVOLTORIOS.test(nome(c))
    && (c.palavras.some((p) => /^(bash|sh|zsh|dash|ksh)$/.test(nomeDe(p))) || (/^(sudo|doas|su)$/.test(nome(c)) && (nome(c) === 'su' || c.palavras.some((p) => /^-[a-zA-Z]*[si]$/.test(p))))));
  // Arquivo gravado aqui e usado por um programa na mesma linha.
  const usado = (arquivo) => comandos.some((c) => !SO_TEXTO.test(nome(c)) && nome(c) !== 'git' && c.palavras.some((p) => nomeDe(p) === nomeDe(arquivo)));
  for (let k = 0; k < comandos.length; k += 1) {
    const c = comandos[k];
    const comando = nome(c);
    let paraShell = false;
    for (let j = k + 1; comandos[j]?.ligado; j += 1) paraShell ||= executa(comandos[j]);
    for (const dentro of c.dentro) {
      const porque = analisar(dentro, nivel + 1, executado || paraShell || SHELLS.test(comando));
      if (porque) return porque;
    }
    if (SO_TEXTO.test(comando) && !executado && !paraShell && !c.saidas.some(usado)) continue;
    // Uma variável no lugar do programa ($G commit) conta como git.
    const onde = c.palavras.findIndex((p) => nomeDe(p) === 'git' || (p.startsWith('$') && nomeDe(p) === comando));
    if (onde >= 0) {
      const porque = regraDoGit(c.palavras.slice(0, onde), c.palavras.slice(onde + 1), nivel);
      if (porque) return porque;
      if (nomeDe(c.palavras[onde]) === 'git') continue;
    }
    // Outros programas podem executar o que recebem: bash -c, eval, heredoc para um interpretador.
    for (const recebido of [...c.palavras.filter((p) => /\s/.test(p)), ...c.entradas]) {
      const porque = /\bgit\b/.test(recebido) && analisar(recebido, nivel + 1, true);
      if (porque) return porque;
    }
  }
  return null;
}

// Devolve o motivo, ou null.
export const comandoProibido = (comando) => analisar(comando.replace(/\r\n/g, '\n'));

// Ferramentas que enviam arquivos direto ao GitHub, sem passar pelo git: confere o que elas levam.
export function enviosProibidos(entrada) {
  const arquivos = entrada?.files ?? [entrada];
  if (!Array.isArray(arquivos) || !arquivos.length || !arquivos.every((a) => typeof a?.path === 'string' && typeof a?.content === 'string')) {
    throw new Error('não deu para ler os arquivos do envio');
  }
  return arquivos.map((a) => [a.path, motivo(a.path.replace(/^\/+/, ''), Buffer.from(a.content))]).filter(([, porque]) => porque);
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const lista = (saida) => saida.toString('utf8').split('\0').filter(Boolean);

function olhador() {
  const achados = new Map();
  const olhar = (revisao, caminho) => {
    const porque = motivo(caminho, git('cat-file', 'blob', `${revisao}:${caminho}`));
    if (porque) achados.set(caminho, porque);
  };
  // Cada commit: apagar o arquivo depois não o tira do histórico.
  const olharCommits = (...faixa) => {
    for (const commit of git('rev-list', ...faixa).toString().split('\n').filter(Boolean)) {
      const arquivos = lista(git('diff-tree', '-r', '-m', '--root', '--no-commit-id', '--name-only', '--diff-filter=ACMRT', '-z', commit));
      for (const caminho of new Set(arquivos)) olhar(commit, caminho);
    }
  };
  return { achados, olhar, olharCommits };
}

function problemas(comPush) {
  const { achados, olhar, olharCommits } = olhador();
  // O que está preparado para o próximo commit.
  for (const caminho of lista(git('diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z'))) olhar('', caminho);
  // Cada commit ainda não enviado.
  if (comPush) olharCommits('HEAD', '--branches', '--tags', '--not', '--remotes');
  return [...achados];
}

// No GitHub: todos os arquivos atuais e cada commit novo (desde "base").
function problemasNoGitHub(base) {
  const { achados, olhar, olharCommits } = olhador();
  for (const caminho of lista(git('ls-tree', '-r', '--name-only', '-z', 'HEAD'))) olhar('HEAD', caminho);
  if (!base) return [...achados];
  const existe = (revisao) => { try { git('cat-file', '-e', `${revisao}^{commit}`); return true; } catch { return false; } };
  if (!/^0+$/.test(base) && existe(base)) olharCommits(`${base}..HEAD`);
  else {
    // Branch nova, ou o commit base sumiu (push forçado): confere tudo o que não está na main.
    // Se nada ficar de fora dela (push forçado na própria main), confere o histórico inteiro.
    const main = ['origin/main', 'main'].find(existe);
    const foraDaMain = main && git('rev-list', 'HEAD', '--not', main).length;
    olharCommits('HEAD', ...(foraDaMain ? ['--not', main] : []));
  }
  return [...achados];
}

function principal(modo) {
  let comPush = modo === 'push';
  if (modo === 'claude') {
    const chamada = JSON.parse(readFileSync(0, 'utf8'));
    if (chamada.tool_name?.startsWith('mcp__')) return recusar(enviosProibidos(chamada.tool_input), 2);
    const comando = chamada.tool_input?.command ?? '';
    const proibido = comandoProibido(comando);
    if (proibido) {
      console.error(`BLOQUEADO: ${proibido}.`);
      return 2;
    }
    if (!/\bgit\b[^\n;&|]*\b(push|commit)\b/.test(comando)) return 0;
    comPush = /\bpush\b/.test(comando);
  }
  const achados = modo === 'ci' ? problemasNoGitHub(process.argv[3]) : problemas(comPush);
  return recusar(achados, modo === 'claude' ? 2 : 1);
}

function recusar(achados, codigo) {
  if (!achados.length) return 0;
  console.error('BLOQUEADO: estes arquivos não podem ir para o GitHub:');
  for (const [caminho, porque] of achados) console.error(`  - ${caminho}: ${porque}`);
  return codigo;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const modo = process.argv[2];
  try {
    process.exitCode = principal(modo);
  } catch (erro) {
    // Se a conferência falhar, bloqueia.
    console.error(`BLOQUEADO: a conferência falhou (${erro.message}).`);
    process.exitCode = modo === 'claude' ? 2 : 1;
  }
}
