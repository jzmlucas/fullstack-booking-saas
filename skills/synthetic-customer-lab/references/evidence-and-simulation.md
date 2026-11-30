# Evidência, simulação e confiança

## Etiquetas obrigatórias

- `VERIFIED_SOURCE`: fato observável em fonte primária, com URL e data; não confirma adoção nem satisfação.
- `REPO_IMPLEMENTATION`: comportamento/capacidade encontrada no código ou documentação do repositório; não implica que foi exercitada em runtime.
- `TEST_OBSERVATION`: ação e resultado observados em ambiente explicitamente não produtivo; inclua ambiente, data, passos e evidência.
- `SYNTHETIC_OPINION`: saída de persona criada/modelada; nunca contar como entrevista, lead, demanda, aceitação ou disposição real de pagar.
- `HYPOTHESIS`: explicação testável ainda não validada.

## Grau de confiança

Use alto apenas para código ou preço diretamente verificável e com fonte atual, médio quando há evidência parcial/ambígua, baixo para inferências, marketing de fornecedor, pesquisa de um só mercado local ou simulações. Declare cobertura, data de coleta e limitações ao lado de cada conclusão. Não agregue falas simuladas para criar percentuais que pareçam comportamento observado.

## Entrevistas e preço

Faça perguntas abertas sobre comportamento passado, último episódio e alternativa atual antes de mostrar conceito ou preço. Nas simulações, mantenha objeções como material exploratório e marque-as como artificiais. Para pesquisa real, não induza compra; valide interesse com ações observáveis e consentidas (ex.: convite para teste sem cobrança ou compromisso) e reporte amostra, recrutamento e taxa de resposta com denominadores reais.

## Navegador e efeitos externos

Use Playwright/UI apenas com URL, dados e credenciais de teste que estejam claramente identificados como não produtivos. Prefira fluxo local/staging. Não complete compras/cobranças, não dispare WhatsApp, SMS ou e-mail real e não crie contas em produção. Pare antes de qualquer efeito externo. Caso não haja ambiente seguro, faça inspeção estática e reporte a lacuna.

## Relatórios

Produza `viability-report.md` e `viability-report.json`. Preserve itens não conhecidos como `null` ou `not_tested`; não preencha com valores plausíveis. Inclua inventário implementado, fontes concorrentes, observações de jornada, objeções simuladas, hipóteses por etapa do funil, experimento real, risco/oportunidade, prioridade, critério de decisão e confiança.
