#!/usr/bin/env python3
"""Create a deterministic synthetic exploration set and starter viability reports."""
from __future__ import annotations

import argparse
import json
import random
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

BUSINESSES = ["manicure", "barbearia", "salao", "nail_studio", "estetica"]
REGIONS = ["Sudeste", "Sul", "Nordeste", "Centro-Oeste", "Norte"]
CITIES = {
    "Sudeste": ["São Paulo", "Belo Horizonte", "Rio de Janeiro", "Campinas"],
    "Sul": ["Curitiba", "Porto Alegre", "Florianópolis", "Londrina"],
    "Nordeste": ["Recife", "Salvador", "Fortaleza", "João Pessoa"],
    "Centro-Oeste": ["Brasília", "Goiânia", "Cuiabá", "Campo Grande"],
    "Norte": ["Manaus", "Belém", "Palmas", "Porto Velho"],
}
NAMES = [
    "Ana", "Bruna", "Camila", "Daniela", "Ester", "Fernanda", "Gabriela", "Helena", "Isabela", "Joana",
    "Karina", "Larissa", "Mariana", "Nádia", "Olívia", "Patrícia", "Quitéria", "Renata", "Sabrina", "Talita",
    "Ursula", "Vanessa", "Wesley", "Yara", "Zélia", "André", "Breno", "Caio", "Diego", "Eduardo",
    "Fábio", "Gil", "Hugo", "Igor", "Júlio", "Kauã", "Lucas", "Marcos", "Nicolas", "Otávio",
]
SEGMENTS = {
    "potential_buyer": {"need": "entender se o link de agenda reduz a troca manual de mensagens", "objection": "não saberia se os clientes adotariam outro fluxo", "price": "compara o valor mensal com o tempo que já gasta respondendo clientes", "task": "configurar um serviço e compartilhar o link"},
    "solo_professional": {"need": "organizar a agenda individual sem aumentar trabalho administrativo", "objection": "o plano pode parecer caro para uma operação de uma pessoa", "price": "precisa enxergar utilidade diária antes de pagar", "task": "cadastrar um serviço, disponibilidade e um horário"},
    "small_team_owner": {"need": "coordenar horários e disponibilidade de profissionais", "objection": "migração e adesão da equipe podem consumir tempo", "price": "avalia custo por pessoa e mensagens incluídas", "task": "adicionar profissional e associá-lo a um serviço"},
    "technology_resistant": {"need": "manter controle sem depender de configurações difíceis", "objection": "prefere WhatsApp ou papel porque já conhece o processo", "price": "quer entender cobrança, suporte e como voltar atrás", "task": "encontrar a agenda do dia e marcar um atendimento"},
    "competitor_customer": {"need": "resolver uma fricção concreta sem perder histórico", "objection": "não vê razão para migrar se o sistema atual funciona", "price": "compara recursos que já usa e custo total da troca", "task": "encontrar configurações equivalentes às do sistema atual"},
    "price_sensitive": {"need": "evitar custo fixo que não se pague em meses fracos", "objection": "receia limite de WhatsApp ou upgrade inesperado", "price": "pergunta por teste, cancelamento e custo total", "task": "entender o plano adequado antes de iniciar cadastro"},
    "whatsapp_dependent": {"need": "continuar atendendo pelo canal habitual e automatizar lembretes", "objection": "tem receio de perder o tom pessoal ou a conversa com clientes", "price": "quer saber como contam mensagens e o que acontece ao atingir a cota", "task": "configurar lembrete e confirmar que o canal está conectado"},
    "growth_seeking": {"need": "aumentar retorno de clientes e visibilidade da marca", "objection": "não sabe se automação vai trazer retorno mensurável", "price": "paga por um ganho comprovável, não apenas por mais recursos", "task": "configurar identidade pública e mensagem de retorno"},
    "churn_risk": {"need": "voltar a perceber valor frequente ou resolver uma falha recorrente", "objection": "pode cancelar se o setup e o uso não compensarem", "price": "compara renovação com frequência real de uso", "task": "localizar suporte, consumo de WhatsApp e cancelamento"},
    "multi_unit_operator": {"need": "ter visibilidade e consistência entre unidades", "objection": "pode precisar de permissões e consolidação não demonstradas", "price": "avalia custo total por unidade e governança", "task": "verificar se unidades e papéis atendem a operação"},
}
DEVICES = ["celular Android", "iPhone", "computador compartilhado", "tablet", "celular básico"]
BOOKING = ["WhatsApp manual", "caderno de papel", "planilha", "produto concorrente", "agenda online"]
COMFORT = ["baixo", "medio", "alto"]
TASKS = ["marcação de horário", "remarcação", "cadastro de cliente", "configuração de serviço", "organização da equipe"]

PLANS = [
    {"name": "Essencial", "monthly_brl": 29, "professionals": 1, "whatsapp_messages_per_month": 300, "features": ["página pública", "serviços ilimitados", "confirmações/lembretes WhatsApp", "cancelamento e reagendamento pelo cliente", "clientes", "1 ponto QR/NFC"]},
    {"name": "Profissional", "monthly_brl": 69, "professionals": 5, "whatsapp_messages_per_month": 1250, "features": ["recursos Essencial", "logo/nome/tema/endereço", "mensagem pós-atendimento", "retorno automático", "coleta opcional de e-mail", "10 pontos de divulgação", "5 planos de clube"]},
    {"name": "Equipe", "monthly_brl": 139, "professionals": 15, "whatsapp_messages_per_month": 3750, "features": ["recursos Profissional", "e-mail obrigatório", "pontos de divulgação ilimitados", "20 planos de clube"]},
]

COMPETITORS = [
    {"name": "Booksy Biz", "price_brl_monthly": 99.99, "conditions": "+ impostos; +R$ 20/mês por agenda adicional; 7 dias de teste; sem fidelidade", "positioning": "gestão de agenda/clientes e marketplace; recursos incluídos no plano", "source_url": "https://biz.booksy.com/pt-br/precos", "source_date": "2026-10-12", "source_type": "página oficial de preços", "caveat": "Preço/regra sujeitos a mudança; marketplace e recursos são afirmações do fornecedor."},
    {"name": "Trinks", "price_brl_monthly": 76, "conditions": "página apresenta R$ 76 para 1–2 profissionais; grupos maiores sob consulta; 5 dias de teste", "positioning": "plano por tamanho da equipe, agenda online, treinamento e suporte via WhatsApp para grupos maiores", "source_url": "https://negocios.trinks.com/planos/", "source_date": "2026-10-12", "source_type": "página oficial de planos", "caveat": "A página oferece mensal/semestral/anual; regras de cancelamento e preço podem variar pelo prazo contratado. Confirme diretamente antes da proposta."},
    {"name": "Simples Agenda", "price_brl_monthly": 39.90, "conditions": "página mostra equivalentes mensais de R$ 39,90 (1), R$ 69,90 (3), R$ 89,90 (5) e R$ 119,90 (10); mensal/semestral/anual selecionáveis; 35 dias de teste", "positioning": "agenda, WhatsApp, pacotes, anamnese e financeiro para estética; migração gratuita anunciada", "source_url": "https://www.simplesagenda.com.br/site/novo-sistema-clinica-de-estetica.php", "source_date": "2026-10-12", "source_type": "página oficial de produto", "caveat": "A página apresenta totais anuais e condições de parcelamento; confirme o preço do ciclo escolhido. Claims de escala/resultado são do fornecedor."},
]


def make_personas(config: dict) -> list[dict]:
    rng = random.Random(config["seed"])
    personas: list[dict] = []
    index = 1
    for group in config["allocation"]:
        for _ in range(group["count"]):
            region = rng.choice(REGIONS)
            segment = group["segment"]
            profile = SEGMENTS[segment]
            team = 1 if segment in {"solo_professional", "technology_resistant"} else rng.choice([1, 2, 3, 5, 8, 15])
            display_name = rng.choice(NAMES)
            personas.append({
                "id": f"SYN-{index:03d}",
                "evidence_label": "SYNTHETIC_OPINION",
                "is_real_person": False,
                "segment": segment,
                "display_name": display_name,
                "business_type": rng.choice(BUSINESSES),
                "city": rng.choice(CITIES[region]),
                "region": region,
                "team_size": team,
                "digital_comfort": rng.choice(COMFORT),
                "device": rng.choice(DEVICES),
                "current_booking_method": "produto concorrente" if segment == "competitor_customer" else rng.choice(BOOKING),
                "current_task_pain": rng.choice(TASKS),
                "discovery_need": profile["need"],
                "likely_objection_to_explore": profile["objection"],
                "pricing_question_to_explore": profile["price"],
                "usability_task_to_test": profile["task"],
                "synthetic_only": True,
            })
            index += 1
    rng.shuffle(personas)
    for i, persona in enumerate(personas, 1):
        persona["id"] = f"SYN-{i:03d}"
        persona["display_name"] = f"{persona['display_name']} {i:03d} (perfil fictício)"
    return personas


def simulations(personas: list[dict]) -> list[dict]:
    rows = []
    for p in personas:
        rows.append({
            "persona_id": p["id"],
            "evidence_label": "SYNTHETIC_OPINION",
            "discovery_prompt": f"Conte como você resolve hoje: {p['current_task_pain']}.",
            "simulated_exploration": f"Este perfil fictício tende a explorar {p['discovery_need']}; pergunte por um episódio recente, frequência e alternativa atual antes de apresentar o produto.",
            "commercial_objection_prompt": p["likely_objection_to_explore"],
            "pricing_question_prompt": p["pricing_question_to_explore"],
            "usability_task": p["usability_task_to_test"],
            "purchase_intent": None,
            "conversion": None,
            "interpretation_limit": "Roteiro exploratório gerado a partir do segmento; não é fala de pessoa real nem sinal de demanda ou disposição de pagar.",
        })
    return rows


def report(personas: list[dict]) -> dict:
    return {
        "report_schema_version": 1,
        "product": "FolhaAgenda",
        "generated_on": date.today().isoformat(),
        "decision": {"status": "inconclusive_pending_real_customer_validation", "confidence": "low", "reason": "Implementação e concorrentes foram inspecionados, mas ainda faltam teste em ambiente seguro e validação com clientes reais."},
        "evidence_legend": ["VERIFIED_SOURCE", "REPO_IMPLEMENTATION", "TEST_OBSERVATION", "SYNTHETIC_OPINION", "HYPOTHESIS"],
        "implemented_product": {
            "evidence_label": "REPO_IMPLEMENTATION",
            "source_files": ["lib/types.ts:23-35", "lib/tenant-settings.ts:66-114", "docs/planos-e-pagamentos.md:5-12,48-74", "components/features/marketing/pricing-table/PricingTable.tsx:37-63", "app/painel/layout.tsx:267-319", "components/features/booking/public-booking/PublicBookingClient.tsx:46-85,101-130", "app/painel/[tenantSlug]/whatsapp/page.tsx", "app/painel/[tenantSlug]/clubes/page.tsx"],
            "capabilities": ["agendamento público por estabelecimento/slug e escolha de profissional/horário", "serviços e cadastro/histórico de clientes", "agenda e gestão de profissionais", "lembretes e confirmações de WhatsApp sujeitos a integração e cotas", "configurações de cancelamento/remarcação", "branding por plano", "divulgação por QR/NFC", "clube de assinatura para clientes finais", "painel de métricas e ajuda", "cobrança recorrente via Asaas e gestão de planos"],
            "plans": PLANS,
            "billing_notes": ["14 dias de teste sem cartão, com até 100 mensagens WhatsApp (copy da tabela de preços)", "cobrança mensal; downgrade no fim do período pago; upgrade de conta paga exige proporcional confirmado", "pagamento recorrente no Asaas; verifique formas disponíveis na página atual antes de orientar cliente"],
            "known_scope_gaps": ["não foi comprovada descoberta do negócio por marketplace de consumidores", "multiunidade não foi comprovada como capacidade; não inferir a partir de múltiplos estabelecimentos da conta", "conexão WhatsApp depende de configuração/integração; não assumir envio ativo em todo tenant"],
        },
        "competitor_analysis": {"evidence_label": "VERIFIED_SOURCE", "access_date": date.today().isoformat(), "comparators": COMPETITORS, "comparison_caution": "Preços variam por condição, impostos, periodicidade e equipe. Não comparar anual com mensal sem normalizar e identificar o compromisso."},
        "plan_comparison": {
            "method": "Compare preços/limites publicados; recursos não listados como iguais devem ser confirmados na fonte oficial.",
            "rows": [
                {"alternative": "FolhaAgenda Essencial", "price_brl_monthly": 29, "team_size": "1 profissional", "whatsapp": "300 mensagens/mês", "notable": "agenda pública, WhatsApp, QR/NFC básico", "label": "REPO_IMPLEMENTATION"},
                {"alternative": "FolhaAgenda Profissional", "price_brl_monthly": 69, "team_size": "até 5", "whatsapp": "1.250 mensagens/mês", "notable": "branding, retorno, mensagem pós-atendimento, clubes e divulgação ampliada", "label": "REPO_IMPLEMENTATION"},
                {"alternative": "FolhaAgenda Equipe", "price_brl_monthly": 139, "team_size": "até 15", "whatsapp": "3.750 mensagens/mês", "notable": "branding, e-mail obrigatório, pontos ilimitados, mais planos de clube", "label": "REPO_IMPLEMENTATION"},
                {"alternative": "Booksy Biz", "price_brl_monthly": 99.99, "team_size": "base + R$ 20 por agenda adicional", "whatsapp": "não equiparado nesta coleta", "notable": "marketplace e recursos de gestão incluídos segundo fornecedor", "label": "VERIFIED_SOURCE"},
                {"alternative": "Trinks", "price_brl_monthly": 76, "team_size": "1–2 profissionais; maiores sob consulta", "whatsapp": "suporte via WhatsApp anunciado para algumas faixas; automação não equiparada", "notable": "agenda online, estoque, relatórios, app profissional; prazos podem implicar fidelidade/multa", "label": "VERIFIED_SOURCE"},
                {"alternative": "Simples Agenda", "price_brl_monthly": 39.90, "team_size": "R$39,90 (1), R$69,90 (3), R$89,90 (5), R$119,90 (10); valores mensais equivalentes publicados", "whatsapp": "automação anunciada", "notable": "foco em estética, pacotes, anamnese, finanças e importação de dados anunciada", "label": "VERIFIED_SOURCE"}
            ],
            "caveat": "Faixas diferentes, preços promocionais/periódicos e escopo de funcionalidades impedem concluir superioridade só por preço. Revalidar antes de usar comercialmente."
        },
        "candidate_differentiators": [
            {"item": "Integração de agenda compartilhável, WhatsApp e limites de mensagens por plano", "evidence": "REPO_IMPLEMENTATION", "market_comparison": "concorrentes também anunciam WhatsApp; a combinação/execução não foi comparada tecnicamente", "claim_strength": "candidato, exclusividade não demonstrada"},
            {"item": "Clubes de assinatura e gestão de benefícios/assinantes", "evidence": "REPO_IMPLEMENTATION", "market_comparison": "Booksy anuncia assinaturas e pacotes; diferencial de FolhaAgenda não comprovado", "claim_strength": "capacidade implementada; diferenciação depende do fluxo e do segmento"},
            {"item": "Pontos de divulgação QR/NFC com limites por plano", "evidence": "REPO_IMPLEMENTATION", "market_comparison": "não avaliado em todos os comparadores", "claim_strength": "potencial nicho a testar; sem alegação de exclusividade"},
            {"item": "Branding da página pública segmentado por plano", "evidence": "REPO_IMPLEMENTATION", "market_comparison": "Booksy também oferece perfil público personalizável", "claim_strength": "paridade possível; valor precisa de validação"}
        ],
        "commercial_assessment": {
            "verdict": "Não há evidência suficiente para concluir viabilidade comercial; há um produto implementado com proposta plausível e pesquisa de mercado ainda incompleta.",
            "confidence": "low",
            "opportunities": ["plano de entrada acessível a profissional solo", "teste de 14 dias sem cartão conforme página", "link público com capacidade de reserva e compartilhamento em canal próprio", "recursos adicionais para equipe: automação de retorno, branding, clubes e QR/NFC"],
            "risks": ["sem marketplace de descoberta de clientes confirmado: aquisição pode depender de divulgação do estabelecimento", "valor diferencial em relação a concorrentes que também anunciam reserva, WhatsApp, clubes/pacotes e branding ainda não demonstrado", "muitas capacidades e limites de plano podem aumentar custo de compreensão e suporte", "WhatsApp depende de integração e cota; cobrança depende de ciclos, estados e regras que usuário precisa entender", "não há dados fornecidos sobre aquisição, ativação, uso, churn, CAC, margem ou receita"],
            "decision_gate": ["fazer ao menos 12 entrevistas de comportamento passado com perfis diversos e reportar as evidências sem extrapolar amostra", "fazer teste moderado com 6 potenciais usuários em ambiente seguro; corrigir qualquer bloqueio crítico observado antes de escalar aquisição", "testar compreensão de planos/preço com 8 participantes; revisar a página se 2 ou mais não conseguirem explicar preço, periodicidade e cota após leitura", "rodar piloto de 30 dias com 10–15 profissionais recrutados manualmente e consentidos; medir ativação definida antes do piloto e uso recorrente, sem inventar resultados", "só avançar para decisão de investimento depois de validar custo de aquisição, retenção por coorte, margem e motivo de cancelamento com dados reais"]
        },
        "simulations": {"label": "SYNTHETIC_OPINION", "persona_count": len(personas), "interview_runs": simulations(personas), "interpretation": "Exploração de roteiro apenas; os perfis são artificiais e não constituem pesquisa com usuários."},
        "usability": {"label": "REPO_IMPLEMENTATION", "status": "static_inspection_only", "observations": [
            {"area": "Planos", "finding": "A opção anual mostra 12 mensalidades sem desconto e informa que a cobrança permanece mensal; o rótulo 'Anual' pode sugerir pagamento anual e merece teste de compreensão.", "confidence": "medium", "test_status": "not_tested_in_browser"},
            {"area": "Onboarding", "finding": "O cadastro direciona para configuração do negócio após a conta; sequência e tempo até primeiro link agendável precisam ser observados com tarefas reais.", "confidence": "low", "test_status": "not_tested_in_browser"},
            {"area": "WhatsApp", "finding": "A capacidade depende de integração, status e cotas; testar como o painel apresenta conexão, consumo e falha de envio.", "confidence": "medium", "test_status": "not_tested_in_browser"},
            {"area": "Público", "finding": "Fluxo de reservas inclui escolha de serviço/profissional/horário e gestão via link; testar em celular e cenários sem disponibilidade.", "confidence": "medium", "test_status": "not_tested_in_browser"}
        ], "automated_browser": {"status": "not_run", "reason": "Nenhum ambiente de testes explicitamente identificado/fornecido."}},
        "commercial_objections": [{"label": "SYNTHETIC_OPINION", "objection": row["likely_objection_to_explore"], "segment": row["segment"], "how_to_validate": "perguntar sobre episódio passado e alternativa atual a participante real"} for row in personas[:20]],
        "pricing_hypotheses": [
            {"id": "P-01", "hypothesis": "A segmentação por número de profissionais pode ser um critério claro de escolha para autônomas e equipes pequenas.", "status": "HYPOTHESIS", "validation": "teste de compreensão com preços e limites reais, sem pergunta de intenção; observar plano escolhido e justificativa"},
            {"id": "P-02", "hypothesis": "As cotas mensais de WhatsApp podem gerar dúvidas sobre o que conta e sobre o comportamento ao atingir o limite.", "status": "HYPOTHESIS", "validation": "teste moderado de interpretação da página de preços e painel de consumo"},
            {"id": "P-03", "hypothesis": "O valor anual sem desconto pode ser confundido com faturamento anual antecipado.", "status": "HYPOTHESIS", "validation": "teste de compreensão da tabela de planos com participantes reais"}
        ],
        "growth_hypotheses": [
            {"stage": "acquisition", "hypothesis": "Link de agenda compartilhável por WhatsApp/Instagram facilita aquisição por indicação e canais próprios.", "metric_to_measure": "visitas identificadas por canal -> cadastros elegíveis", "status": "HYPOTHESIS"},
            {"stage": "activation", "hypothesis": "A ativação acontece quando estabelecimento publica link, cadastra serviço e habilita primeiro horário.", "metric_to_measure": "tempo até primeiro link ativo e primeiro agendamento de teste", "status": "HYPOTHESIS"},
            {"stage": "retention", "hypothesis": "Lembretes, retorno de clientes e clubes podem criar uso recorrente.", "metric_to_measure": "uso semanal das funcionalidades e retenção por coorte", "status": "HYPOTHESIS"},
            {"stage": "churn", "hypothesis": "Dificuldade inicial, interrupção de WhatsApp, baixo volume de agendamentos online ou limites de plano podem anteceder cancelamento.", "metric_to_measure": "motivo de cancelamento declarado + atividade e falhas anteriores", "status": "HYPOTHESIS"}
        ],
        "real_customer_validation": [
            {"id": "E-01", "question": "Como foi a última vez que organizou ou perdeu um horário?", "participants": "recrutar 8–12 profissionais em atividade, intencionalmente misturando autônomos e equipe; registrar amostra real", "method": "entrevista de 30 minutos sobre fluxo passado, sem pitch no primeiro bloco", "observable_signal": "descrição independente de problema recente e alternativa em uso", "decision_rule": "revisar hipótese se problema não surgir espontaneamente em pelo menos 4 conversas; isso é regra de pesquisa, não previsão de aceitação", "safety": "consentimento; sem comunicar clientes ou importar dados"},
            {"id": "E-02", "question": "A pessoa consegue configurar serviço, disponibilidade e compartilhar link?", "participants": "6 participantes reais, distintos dos simulados", "method": "teste moderado em staging com dados fictícios", "observable_signal": "conclusão sem ajuda, erros, desistências e tempo observado", "decision_rule": "tratar qualquer bloqueio crítico como necessário para corrigir antes de aumentar aquisição; é um critério de teste formativo, não meta de conversão", "safety": "sem checkout, WhatsApp real ou dados pessoais"},
            {"id": "E-03", "question": "Como potenciais usuários entendem preço, limites e cobrança?", "participants": "8 profissionais; diversificar porte e ferramenta atual", "method": "teste de compreensão com plano/condições atuais visíveis; depois escolha qualitativa e justificativa", "observable_signal": "capacidade de repetir preço, periodicidade, limite de profissionais e WhatsApp", "decision_rule": "revisar copy se 2 ou mais de 8 participantes não explicarem corretamente preço, periodicidade e cota depois da leitura; limiar definido para teste de clareza, não aceitação do produto"},
            {"id": "E-04", "question": "Qual é o motivo real de abandono após início do trial?", "participants": "convidar usuários reais com consentimento, inclusive ativados e não ativados", "method": "entrevista e análise agregada de eventos consentidos", "observable_signal": "etapa de abandono e motivo declarado, com denominadores e período", "decision_rule": "só priorizar padrão recorrente que tenha evidência triangulada; não inferir causalidade de correlação"}
        ],
        "roadmap": [
            {"priority": "P0", "item": "Testar compreensão do seletor mensal/anual e preço exibido", "why": "a visualização anual informa que a cobrança continua mensal; verificar se isso fica claro", "evidence": "inspeção estática", "success_measure": "pelo menos 7 de 8 explicam preço, periodicidade e cobrança corretamente; se não, revisar a copy"},
            {"priority": "P0", "item": "Observar onboarding até link público pronto", "why": "ativação não medida", "evidence": "lacuna de teste", "success_measure": "taxa e tempo observados com denominador em ambiente de teste"},
            {"priority": "P1", "item": "Tornar estado e cota de WhatsApp fáceis de entender", "why": "recurso sujeito a conexão e limites", "evidence": "implementação/cota confirmada; fricção ainda hipótese", "success_measure": "usuário entende estado, cota e próximo passo sem ajuda"},
            {"priority": "P1", "item": "Investigar migração e confiança frente ao concorrente atual", "why": "custo de troca pode bloquear aquisição", "evidence": "hipótese exploratória", "success_measure": "tarefas de migração/objeções observadas com prospects reais"},
            {"priority": "P2", "item": "Validar diferenciação de clubes, divulgação QR/NFC e automações", "why": "capacidades implementadas, valor diferencial não comprovado", "evidence": "código do produto; sem evidência de preferência", "success_measure": "uso e importância relatados/observados em contexto real"}
        ],
        "limitations": ["100 perfis e respostas são inteiramente sintéticos; nenhuma pessoa foi recrutada.", "Fontes concorrentes são páginas de fornecedores; preço e descrição podem mudar e claims não foram auditados independentemente.", "A inspeção de interface foi estática; nenhum fluxo real de navegador foi executado.", "Sem dados de clientes, vendas, churn, CAC, conversão ou receita, não é possível afirmar viabilidade comercial.", "Conclusão de decisão permanece inconclusiva; confiança global baixa."],
        "confidence": {"overall": "low", "why": "comparação documental inicial e inspeção estática; sem entrevistas reais, teste de jornada, evidência de aquisição, retenção ou economia unitária"},
    }


def render_markdown(data: dict, personas: list[dict]) -> str:
    counts = Counter(p["segment"] for p in personas)
    lines = [
        "# Relatório inicial de viabilidade — FolhaAgenda", "", f"Gerado em {data['generated_on']}. Estado: **inconclusivo** · confiança global **baixa**.", "",
        "> Este relatório não demonstra demanda ou intenção de compra. As 100 personas são sintéticas; a inspeção é estática; não houve teste em navegador nem entrevista real.", "",
        "## Implementação encontrada", "", "**REPO_IMPLEMENTATION** — evidência de código/documentação, não observação de runtime.", "",
        "FolhaAgenda oferece reservas públicas por estabelecimento, serviços, profissionais, gestão de clientes, agenda, integrações/configurações de WhatsApp, divulgação QR/NFC, clubes de assinatura, métricas, ajuda e cobrança recorrente.", "",
        "| Plano | Mensalidade | Profissionais | WhatsApp/mês |", "|---|---:|---:|---:|",
    ]
    for p in data["implemented_product"]["plans"]:
        lines.append(f"| {p['name']} | R$ {p['monthly_brl']} | até {p['professionals']} | {p['whatsapp_messages_per_month']:,} |".replace(",", "."))
    lines += ["", "Fontes internas principais: `lib/types.ts`, `lib/tenant-settings.ts`, `docs/planos-e-pagamentos.md`, `components/features/marketing/pricing-table/PricingTable.tsx`. Teste grátis indicado na página: 14 dias sem cartão e até 100 mensagens de WhatsApp. Confirmar a experiência atual na aplicação antes de publicar conclusões.", "",
        "## Concorrentes: evidência pública", "", "Acessado em 12/10/2026; valores são condições publicadas pelo fornecedor e podem mudar.", "",
        "| Concorrente | Preço público | Condições e posicionamento | Fonte |", "|---|---:|---|---|"]
    for c in data["competitor_analysis"]["comparators"]:
        lines.append(f"| {c['name']} | R$ {c['price_brl_monthly']:.2f}/mês (referência publicada) | {c['conditions']}; {c['positioning']} | [{c['source_type']}]({c['source_url']}) |")
    lines += ["", "Comparação não normalizada: Booksy cobra imposto e usuário adicional; Trinks apresenta faixa por equipe e tem condições selecionáveis; Simples Agenda divulga o preço inicial anual. Não concluir que um é mais barato sem comparar mesmo tamanho de equipe, periodicidade, impostos e complementos. Claims de fornecedor não são evidência independente de resultados.", "",
        "## Comparação de planos e candidatos a diferenciação", "", "Os preços FolhaAgenda vêm de `lib/types.ts`; concorrentes vêm das páginas oficiais citadas acima. A comparação de recursos é parcial e não prova superioridade:", "",
        "| Alternativa | Referência mensal | Equipe | WhatsApp | Observação |", "|---|---:|---|---|---|"]
    for row in data["plan_comparison"]["rows"]:
        price = f"R$ {row['price_brl_monthly']:.2f}" if row["price_brl_monthly"] is not None else "não informado"
        lines.append(f"| {row['alternative']} | {price} | {row['team_size']} | {row['whatsapp']} | {row['notable']} |")
    lines += ["", "Candidatos a diferenciação: integração com WhatsApp e cotas, clubes de assinatura, divulgação QR/NFC e branding da página pública. São capacidades encontradas no produto, mas exclusividade e preferência de clientes não foram demonstradas. Booksy também anuncia marketplace e assinaturas/pacotes; o FolhaAgenda não teve marketplace de descoberta confirmado nesta inspeção.", "",
        "## Exploração sintética", "", f"Foram gerados {len(personas)} perfis fictícios. Esta distribuição serve para amplitude de cenários, não para estimar mercado:", ""]
    for seg, count in sorted(counts.items()):
        lines.append(f"- `{seg}`: {count}")
    lines += ["", "Cada perfil tem roteiro de descoberta, objeção, pergunta de preço e tarefa de usabilidade; consulte o JSON em `simulations.interview_runs`. Nenhuma fala representa cliente real. `purchase_intent` e `conversion` permanecem nulos.", "",
        "## Síntese de viabilidade", "", f"**Veredito:** {data['commercial_assessment']['verdict']} Confiança: baixa.", "", "Oportunidades a validar: " + "; ".join(data['commercial_assessment']['opportunities']) + ".", "", "Riscos prioritários: " + "; ".join(data['commercial_assessment']['risks']) + ".", "",
        "## Usabilidade e teste", "", "**Inspeção estática (não é teste de usuário):** o seletor mensal/anual apresenta valor anual equivalente a 12 meses sem desconto e avisa que a cobrança permanece mensal. A palavra 'Anual' merece teste de compreensão. O agendamento permite escolher serviço, profissional e horário; configuração, erros e acessibilidade precisam ser observados em dispositivo real.", "",
        "Status da automação de navegador: **não executada** — nenhum ambiente não produtivo foi informado. Não foram efetuados cadastros, envios ou pagamentos.", "",
        "## Hipóteses de crescimento, preço e churn", ""]
    for item in data["growth_hypotheses"]:
        lines.append(f"- **{item['stage']} — HYPOTHESIS:** {item['hypothesis']} Medir: {item['metric_to_measure']}.")
    for item in data["pricing_hypotheses"]:
        lines.append(f"- **Preço — {item['id']} (HYPOTHESIS):** {item['hypothesis']} Validação: {item['validation']}.")
    lines += ["", "## Plano de validação real", ""]
    for exp in data["real_customer_validation"]:
        lines.append(f"- **{exp['id']}:** {exp['question']} {exp['method']}. Participantes: {exp['participants']}. Sinal observável: {exp['observable_signal']}. Critério: {exp['decision_rule']}.")
    lines += ["", "## Roadmap priorizado", "", "| Prioridade | Trabalho | Justificativa | Como decidir |", "|---|---|---|---|"]
    for item in data["roadmap"]:
        lines.append(f"| {item['priority']} | {item['item']} | {item['why']} | {item['success_measure']} |")
    lines += ["", "## Decisão e limitações", "", "**Não é possível declarar viabilidade comercial ainda.** Faltam comportamento de clientes reais, funil, retenção, churn, custos de aquisição, margem e teste de disposição a pagar. Use esta rodada como mapa de riscos e desenho de pesquisa, não como estimativa de aceitação.", "",
        "Confiança global: **baixa**. A comparação reflete páginas oficiais de fornecedores; o inventário reflete o repositório; os problemas de usabilidade são inspeções e hipóteses sem teste de navegador.", ""]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="reports", help="Diretório de saída, relativo à raiz da Skill ou absoluto")
    args = parser.parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = ROOT / out
    out.mkdir(parents=True, exist_ok=True)
    config = json.loads((ROOT / "config/persona-segments.json").read_text(encoding="utf-8"))
    personas = make_personas(config)
    data = report(personas)
    (out / "personas.json").write_text(json.dumps({"label": "SYNTHETIC_OPINION", "is_real_person": False, "seed": config["seed"], "personas": personas}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / "viability-report.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / "viability-report.md").write_text(render_markdown(data, personas), encoding="utf-8")
    print(f"Generated {len(personas)} synthetic personas and Markdown/JSON reports in {out}")


if __name__ == "__main__":
    main()
