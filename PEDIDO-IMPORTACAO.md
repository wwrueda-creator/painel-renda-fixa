# Pedido para importar extratos

Use nos próximos meses: abra uma sessão do Claude Code neste repositório, anexe os extratos (PDF ou imagem) e cole o texto abaixo.

Antes de anexar, apague ou cubra CPF, número de conta e nome. O que você anexa é enviado ao Claude.

```text
Leia os extratos anexados e gere, para cada um, um arquivo de importação do painel (JSON),
seguindo o formato abaixo. Regras:
- Me envie cada arquivo para baixar. Não publique nem guarde em repositório meu extrato ou dado.
- Só escreva o que está legível no extrato. Campo que não deu para ler, ou que não aparece,
  fica null. Nunca deduza nem complete.
- O painel não calcula Tesouro com juros semestrais, Renda+ e Educa+: não os converta em
  outro tipo nem os coloque no arquivo. Apenas me diga quais ficaram de fora.
- Escreva o nome completo do título, como está no extrato.
- `instituicao` é onde o dinheiro está (o banco ou a corretora do aplicativo); `emissor` é quem criou o título. Em título do Tesouro, `emissor` é null.
- Use o nome da instituição sempre do mesmo jeito, mês após mês.
- Use exatamente os nomes de campo do formato abaixo. Números com ponto decimal e sem "R$"; datas como AAAA-MM-DD.
- `valorExtrato` é o valor atualizado (bruto) que o extrato mostra. Se ele não mostrar a data dessa posição, deixe a data null.
- `carencia` é a data a partir da qual dá para resgatar, quando aparecer.
- Não inclua CPF, número de conta nem nome de pessoa.
- No fim, liste os campos que ficaram vazios.
```

## Formato

```json
{
  "formato": "painel-importacao",
  "versao": 1,
  "extrato": { "instituicao": "Banco Exemplo", "data": "2026-12-31", "totalAplicado": 1000.00 },
  "titulos": [
    {
      "codigo": "código do título no extrato, se houver",
      "nome": "CDB 100% CDI",
      "tipo": "CDB",
      "instituicao": "Banco Exemplo",
      "emissor": "Banco Exemplo",
      "aplicado": 1000.00,
      "inicio": "2026-01-02",
      "vencimento": "2028-01-03",
      "indexador": "cdi",
      "taxa": 1.00,
      "liquidez": true,
      "carencia": null,
      "adicional": null,
      "emissao": null,
      "valorExtrato": 1100.00,
      "quantidade": 0.55
    }
  ]
}
```

- `tipo`: CDB, LCI, LCA, Tesouro Selic, Tesouro IPCA+ ou Tesouro Prefixado.
- `indexador`: `pre`, `cdi`, `selic` ou `ipca`.
- `taxa`: em decimal. 100% do CDI = `1.00`; 92% = `0.92`; 12% ao ano = `0.12`; IPCA + 7% = `0.07`.
- `adicional`: só quando o extrato mostra índice mais taxa (ex.: "Selic + 0,05%": `indexador` `selic`, `taxa` `1.00`, `adicional` `0.0005`). Senão, `null`.
- `emissao`: data de emissão da LCI ou LCA, se aparecer (ela decide o imposto). Senão, `null`.
- `extrato.data`: a data do extrato. O `valorExtrato` só vale junto com ela; se não houver, o painel vai pedir.
- `carencia`: data de carência para resgate, se aparecer. Senão, `null`.
- `liquidez`: `true` se permite resgate antes do vencimento.
- `totalAplicado`: o total escrito no extrato (serve para conferir a soma). Se não houver, `null`.
- `quantidade`: só para o Tesouro, a quantidade de títulos (permite usar o preço oficial do dia). Se não aparecer, `null`.
