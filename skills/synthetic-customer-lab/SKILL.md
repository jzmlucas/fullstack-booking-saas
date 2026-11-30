---
name: synthetic-customer-lab
description: Avalie viabilidade comercial e experiência de SaaS com inspeção de produto, pesquisa verificável de concorrentes e cenários de clientes sintéticos explicitamente separados de evidência real.
metadata:
  short-description: Pesquisa de produto e viabilidade com evidências e simulações identificadas
---

# Synthetic Customer Lab

Use esta Skill para avaliar um SaaS, organizar evidências de mercado e planejar validação com clientes. O foco inicial do pacote é o FolhaAgenda, plataforma brasileira para agendamento e gestão de negócios de beleza.

## Regras essenciais

- Inspecione o repositório e cite arquivos/linhas para capacidades implementadas. Diferencie código/documentação de comportamento testado.
- Para concorrentes, procure fontes oficiais atuais e registre preço, condições, recursos, URL e data de acesso. Fontes promocionais ou claims do fornecedor continuam sendo claims, não resultados independentes.
- Nunca apresente personas, respostas ou números simulados como dados de clientes, mercado, vendas, conversão ou intenção de compra. Não invente métricas de aceitação.
- Separe evidência verificada, observação de teste, opinião sintética e hipótese. Declare grau de confiança e limitações.
- Não altere produto de produção, não execute pagamentos e não envie comunicações reais. A automação de navegador requer ambiente e dados claramente não produtivos.
- Faça perguntas de descoberta sobre fatos passados; mantenha preço e proposta de valor para depois das perguntas não induzidas. Sugira experimentos reais com recrutamento, consentimento, passos e critérios objetivos, sem fingir resultados.

## Fluxo de trabalho

1. Leia referências do produto e inventarie apenas funcionalidades comprovadas no código ou em material do produto. Verifique limites e preços por fonte única interna, não por cópia antiga.
2. Pesquise alternativas concorrentes primariamente em páginas oficiais. Registre data de acesso, região, moeda, periodicidade, condições de promoção e recursos incluídos. Evite rankings de terceiros como fonte de preço quando a página oficial estiver disponível.
3. Gere/reutilize personas com `config/persona-segments.json` e `scripts/build_lab.py`. A distribuição é deliberadamente estratificada para explorar segmentos e não representa o tamanho de mercado.
4. Simule descoberta, objeções, preço e tarefas de uso como exploração qualitativa; rotule cada saída como `SYNTHETIC_OPINION`. Prefira respostas variadas por segmento e mencione incerteza. Não some a simulação em métricas de demanda.
5. Use automação de navegador somente em ambiente local/staging explicitamente seguro. Capture passos, resultado e limitações; pare antes de pagamento ou envio real. Sem ambiente seguro, registre `not_tested` e faça inspeção estática.
6. Compare os planos FolhaAgenda e as alternativas em preço/limites/recursos. Aponte diferenciais suportados por comparação, não por alegação.
7. Formule hipóteses de aquisição, ativação, retenção e churn; proponha testes com potenciais clientes reais, amostra recrutada, comportamento observável, janela e regras de decisão definidas antes do teste.
8. Gere os relatórios Markdown e JSON com os campos descritos em `references/evidence-and-simulation.md`. Preserve campos desconhecidos como `null`/`not_tested`.

## Execução do pacote

Na pasta da Skill:

```bash
python3 scripts/build_lab.py --out reports
```

Isso reproduz os 100 perfis de exploração e cria `reports/viability-report.md` e `reports/viability-report.json`. Edite e atualize os relatórios usando pesquisa atual e evidências específicas do produto; a geração de personas não substitui pesquisa de mercado ou entrevistas reais.

Consulte [evidence-and-simulation.md](references/evidence-and-simulation.md) para rótulos, confiança, entrevista, segurança de navegador e estrutura de relatório.
