# painel-renda-fixa

Painel de Tesouro Direto, CDB, LCI e LCA. Os dados incluídos são **fictícios**.

- Testes: `npm test`
- Abrir no computador: `python3 -m http.server` e acessar http://localhost:8000
- Ativar o bloqueio de arquivos pessoais em uma cópia nova: `git config core.hooksPath .githooks`

## Dados públicos (índices e preços)

A tarefa `.github/workflows/dados.yml` roda em dias úteis, às 08:37 de Brasília, e grava:

- `dados/indices.json`: CDI, Selic e IPCA, do Banco Central (SGS).
- `dados/precos.json`: preço dos títulos do Tesouro, do [Tesouro Transparente](https://www.tesourotransparente.gov.br/ckan/dataset/taxas-dos-titulos-ofertados-pelo-tesouro-direto).

**Como o preço do Tesouro é obtido:** o Tesouro publica um arquivo CSV com o histórico de preços. A tarefa baixa o arquivo, fica com o dia mais recente e usa o **preço de venda da manhã** (o que se recebe ao vender). O painel multiplica esse preço pela quantidade de títulos. Sem a quantidade, usa o valor do extrato; sem os dois, estima pela taxa.

A tarefa também roda quando o script ou o workflow mudam na branch `main`.

A tarefa não grava (e fica vermelha no GitHub) se a resposta vier vazia, com valor fora dos limites, com data no futuro ou mais antiga que a gravada, com histórico menor, com preço que mudou mais de 1,5 vez ou com muitos títulos sumidos. Os limites ficam em `scripts/atualizar-dados.mjs`.

## Publicar o site

O workflow `.github/workflows/publicar.yml` publica no GitHub Pages depois de um envio para a `main` e depois da tarefa de dados. Vão só os arquivos do painel (lista em `scripts/publicar.mjs`), e só se a conferência de arquivos e `npm test` passarem. Para ligar: **Settings > Pages > Source: GitHub Actions**. Não use "Deploy from a branch", que publicaria o repositório inteiro.

## Bloqueio de arquivos pessoais

Só entram no repositório os arquivos da lista em `scripts/bloqueio.mjs` (criou um arquivo novo? acrescente na lista). A conferência roda no aparelho (hooks do git e do Claude) e de novo no GitHub (`.github/workflows/bloqueio.yml`). No GitHub o arquivo **já foi enviado**: se a tarefa falhar, apague-o também do histórico.

**O que o bloqueio não vê:** texto de extrato escrito dentro de um arquivo permitido (este README, um `.js`, um teste) passa. Dos dois JSON de `dados/` é conferido o formato, e dos ícones o tipo e o tamanho, não o desenho. O hook do Claude confere os arquivos enviados pelas ferramentas `push_files` e `create_or_update_file` do GitHub; outros caminhos (site do GitHub, outros programas e ferramentas) não são vigiados antes do envio. Leia o que vai enviar.

## Antes de publicar (pendente)

Os títulos ficam no armazenamento do navegador, que é dividido por **endereço**: todas as páginas publicadas em `sua-conta.github.io` poderiam ler a carteira. O código não resolve isso sozinho. Antes de publicar:

- não publique, na mesma conta do GitHub, outras páginas com código de terceiros; **ou**
- use um endereço só para o painel (domínio próprio ou outra conta).

O service worker apaga só os próprios caches (prefixo `painel-`).

O painel não calcula Tesouro com juros semestrais, Renda+ nem Educa+.

## Avisos

O painel avisa quando CDI, Selic ou preços têm mais de 3 dias úteis, ou o IPCA mais de 75 dias. A tarefa agendada só roda na branch principal, e o GitHub a pausa depois de 60 dias sem atividade no repositório.
