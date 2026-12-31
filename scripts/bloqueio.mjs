// Impede que extratos e dados pessoais sejam enviados ao GitHub.
// Uso: node scripts/bloqueio.mjs commit | push | claude | ci [commit-base]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ICONES = ['icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png'];
const JSON_LIBERADOS = ['package.json', '.claude/settings.json', 'dados/indices.json', 'dados/precos.json'];
// Só estes arquivos podem ir para o GitHub. Criou um arquivo novo no projeto? Acrescente aqui.
const PERMITIDOS = [...ICONES, ...JSON_LIBERADOS,
  '.claude/agents/revisor-design.md', '.claude/agents/revisor-financeiro.md', '.claude/agents/revisor-funcionamento.md', '.claude/agents/revisor-seguranca.md',
  '.githooks/pre-commit', '.githooks/pre-push', '.github/workflows/bloqueio.yml', '.github/workflows/dados.yml', '.gitignore', '.nojekyll',
  'CLAUDE.md', 'PEDIDO-IMPORTACAO.md', 'README.md', 'app.js', 'calculos.js', 'carteira-ficticia.js', 'estilo.css', 'importacao.js', 'index.html',
  'manifest.webmanifest', 'regras.js', 'scripts/atualizar-dados.mjs', 'scripts/bloqueio.mjs', 'sw.js', 'textos.js',
  'tests/bloqueio.test.js', 'tests/calculos.test.js', 'tests/correcoes-calculos.test.js', 'tests/correcoes-importacao.test.js',
  'tests/dados.test.js', 'tests/importacao.test.js', 'tests/painel.test.js', 'tests/protecao.test.js', 'tests/textos.test.js'];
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

export function motivo(caminho, conteudo) {
  if (ICONES.includes(caminho)) return null;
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
  return null;
}

// Comandos que pulariam o bloqueio. Devolve o motivo, ou null.
export function comandoProibido(comando) {
  const junto = comando.replace(/\\\r?\n/g, ' ');
  // Sem as mensagens entre aspas, para "-n" escrito num texto não contar.
  const semTexto = junto.replace(/"[^"]*\s[^"]*"|'[^']*\s[^']*'/g, '""');
  const partes = (texto) => texto.replace(/["']/g, '').split(/[;&|\n()]+/).filter((p) => /\bgit\b/.test(p));
  for (const parte of partes(junto)) {
    if (/--no-veri/.test(parte)) return '--no-verify pula o bloqueio';
    if (/\badd\b.*\s(-[a-zA-Z]*f[a-zA-Z]*|--fo[a-z]*)(\s|$)/.test(parte)) return '"git add -f" inclui arquivos ignorados';
    if (/core\.hookspath/i.test(parte) && !/\bconfig\s+(--get\s+)?core\.hooksPath(\s+\.githooks)?\s*$/i.test(parte)) return 'mudar core.hooksPath desliga o bloqueio';
  }
  if (partes(semTexto).some((p) => /\bcommit\b.*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/.test(p))) return '"git commit -n" pula o bloqueio';
  return null;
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
  if (base && !/^0+$/.test(base)) olharCommits(`${base}..HEAD`);
  return [...achados];
}

function principal(modo) {
  let comPush = modo === 'push';
  if (modo === 'claude') {
    const comando = JSON.parse(readFileSync(0, 'utf8')).tool_input?.command ?? '';
    const proibido = comandoProibido(comando);
    if (proibido) {
      console.error(`BLOQUEADO: ${proibido}.`);
      return 2;
    }
    if (!/\bgit\b[^\n;&|]*\b(push|commit)\b/.test(comando)) return 0;
    comPush = /\bpush\b/.test(comando);
  }
  const achados = modo === 'ci' ? problemasNoGitHub(process.argv[3]) : problemas(comPush);
  if (!achados.length) return 0;
  console.error('BLOQUEADO: estes arquivos não podem ir para o GitHub:');
  for (const [caminho, porque] of achados) console.error(`  - ${caminho}: ${porque}`);
  return modo === 'claude' ? 2 : 1;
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
