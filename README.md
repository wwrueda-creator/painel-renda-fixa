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

O painel avisa quando CDI, Selic ou preços têm mais de 3 dias úteis, ou o IPCA mais de 75 dias. A tarefa agendada só roda na branch principal, e o GitHub a pausa depois de 60 dias sem atividade no repositório.
