// Impede que extratos e dados pessoais sejam enviados ao GitHub.
// Uso: node scripts/bloqueio.mjs commit | push | claude
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ICONES = ['icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png'];
const JSON_LIBERADOS = ['package.json', '.claude/settings.json', 'dados/indices.json', 'dados/precos.json'];
const EXTENSOES = /\.(pdf|png|jpe?g|heic|webp|gif|bmp|tiff?|csv|xlsx?|ods|ofx|qif|docx?|zip|7z|rar|json)$/i;
const ASSINATURAS = [['%PDF', 'PDF'], ['\x89PNG', 'imagem PNG'], ['\xff\xd8\xff', 'imagem JPEG'], ['GIF8', 'imagem GIF'], ['PK\x03\x04', 'arquivo compactado ou planilha']];

export function motivo(caminho, conteudo) {
  if (ICONES.includes(caminho)) return null;
  if (/extrato/i.test(caminho)) return 'o nome indica um extrato';
  if (EXTENSOES.test(caminho) && !JSON_LIBERADOS.includes(caminho)) return 'tipo de arquivo não permitido no repositório';
  const inicio = conteudo.subarray(0, 8).toString('latin1');
  const achado = ASSINATURAS.find(([marca]) => inicio.startsWith(marca));
  if (achado) return `o conteúdo é de ${achado[1]}`;
  if (/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/.test(conteudo.toString('utf8')) && !caminho.startsWith('tests/')) return 'contém um número de CPF';
  return null;
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const lista = (saida) => saida.toString('utf8').split('\0').filter(Boolean);

function problemas(comPush) {
  const achados = new Map();
  const olhar = (revisao, caminho) => {
    const porque = motivo(caminho, git('cat-file', 'blob', `${revisao}:${caminho}`));
    if (porque) achados.set(caminho, porque);
  };
  // O que está preparado para o próximo commit.
  for (const caminho of lista(git('diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z'))) olhar('', caminho);
  if (comPush) {
    // Cada commit ainda não enviado: apagar o arquivo depois não o tira do histórico.
    for (const commit of git('rev-list', 'HEAD', '--branches', '--tags', '--not', '--remotes').toString().split('\n').filter(Boolean)) {
      const arquivos = lista(git('diff-tree', '-r', '-m', '--root', '--no-commit-id', '--name-only', '--diff-filter=ACMRT', '-z', commit));
      for (const caminho of new Set(arquivos)) {
        try { olhar(commit, caminho); } catch { /* em commit de junção, o arquivo pode vir só do outro lado */ }
      }
    }
  }
  return [...achados];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const modo = process.argv[2];
  let comPush = modo === 'push';
  if (modo === 'claude') {
    let comando = '';
    try { comando = JSON.parse(readFileSync(0, 'utf8')).tool_input?.command ?? ''; } catch { process.exit(0); }
    if (!/\bgit\b[^\n;&|]*\b(push|commit)\b/.test(comando)) process.exit(0);
    comPush = /\bpush\b/.test(comando);
  }
  const achados = problemas(comPush);
  if (achados.length) {
    console.error('BLOQUEADO: estes arquivos não podem ir para o GitHub:');
    for (const [caminho, porque] of achados) console.error(`  - ${caminho}: ${porque}`);
    process.exit(modo === 'claude' ? 2 : 1);
  }
}
