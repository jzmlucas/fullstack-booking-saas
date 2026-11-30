/**
 * Templates de mensagem do WhatsApp.
 *
 * Este módulo é compartilhado pelo painel (prévia) e pelo worker (envio).
 * Os textos padrão são somente o fallback; o texto efetivamente usado fica
 * persistido por estabelecimento em whatsapp_message_templates.
 */

export type TemplateVariableName =
  | "nome"
  | "dias"
  | "servico"
  | "profissional"
  | "estabelecimento"
  | "data"
  | "hora"
  | "valor"
  | "link"
  | "avaliacao";

export type WhatsAppTemplateKey =
  | "confirmation"
  | "reminder_24h"
  | "reminder"
  | "reschedule"
  | "cancellation"
  | "response_confirm"
  | "response_reschedule"
  | "response_cancellation"
  | "response_invalid"
  | "post_service"
  | "reengagement";

export const TEMPLATE_VARIABLES: ReadonlyArray<{
  name: TemplateVariableName;
  label: string;
  description: string;
}> = [
  { name: "nome", label: "Nome", description: "Nome do cliente" },
  { name: "servico", label: "Serviço", description: "Serviço do agendamento" },
  { name: "profissional", label: "Profissional", description: "Profissional responsável pelo atendimento" },
  { name: "estabelecimento", label: "Estabelecimento", description: "Nome do seu negócio" },
  { name: "data", label: "Data", description: "Data do atendimento" },
  { name: "hora", label: "Horário", description: "Horário do atendimento" },
  { name: "valor", label: "Valor", description: "Valor do serviço, já formatado em reais" },
  { name: "link", label: "Link do agendamento", description: "Link para consultar, reagendar, cancelar ou alterar a preferência de mensagens" },
  { name: "avaliacao", label: "Link de avaliação", description: "Link direto para avaliar o estabelecimento no Google Maps" },
  { name: "dias", label: "Dias", description: "Dias desde o último atendimento" },
];

const ALL_VARIABLES = new Set<string>(TEMPLATE_VARIABLES.map((variable) => variable.name));

export const DEFAULT_TEMPLATES: Record<WhatsAppTemplateKey, string> = {
  confirmation:
    "Olá {{nome}}! 😊 Seu agendamento na *{{estabelecimento}}* está confirmado.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n💰 *Valor:* {{valor}}\n\n🔗 Para consultar, reagendar ou cancelar:\n{{link}}\n\nPara parar de receber mensagens deste estabelecimento, abra o link e altere sua preferência.",
  reminder_24h:
    "Olá {{nome}}! 👋 Este é um lembrete de que você tem um atendimento amanhã na *{{estabelecimento}}*.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n\n🔗 Para consultar, reagendar ou cancelar:\n{{link}}\n\n1 - Confirmar\n2 - Reagendar\n3 - Cancelar\n\nPara parar de receber mensagens deste estabelecimento, abra o link e altere sua preferência.",
  reminder:
    "Olá {{nome}}! 👋 Lembrando que você tem um atendimento marcado na *{{estabelecimento}}*.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n\n🔗 Para consultar, reagendar ou cancelar:\n{{link}}\n\n1 - Confirmar\n2 - Reagendar\n3 - Cancelar\n\nPara parar de receber mensagens deste estabelecimento, abra o link e altere sua preferência.",
  reschedule:
    "Olá {{nome}}! 😊 Seu agendamento foi remarcado.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Nova data:* {{data}}\n⏰ *Novo horário:* {{hora}}\n\n🔗 Para reagendar novamente ou cancelar:\n{{link}}",
  cancellation:
    "Olá {{nome}}, seu agendamento de *{{servico}}* foi cancelado.\n\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n\nSe quiser marcar outro horário, acesse sua agenda:\n{{link}}",
  response_confirm:
    "Perfeito, {{nome}}! 😊 Seu agendamento está confirmado. Até lá!",
  response_reschedule:
    "Claro, {{nome}}! Para reagendar, acesse o link abaixo:\n{{link}}",
  response_cancellation:
    "Tudo certo, {{nome}}! Seu agendamento foi cancelado com sucesso.",
  response_invalid:
    "Não consegui entender sua resposta, {{nome}}. Por favor, responda com 1 - Confirmar, 2 - Reagendar ou 3 - Cancelar.",
  post_service:
    "Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.\n\nGostaríamos de saber como foi sua experiência com *{{servico}}*. Se puder, deixe sua avaliação sincera no Google Maps:\n{{avaliacao}}\n\nSua opinião nos ajuda a melhorar. Até a próxima!",
  reengagement:
    "Olá {{nome}}! 😊 Já faz {{dias}} dias desde seu último {{servico}} na *{{estabelecimento}}*.\n\nGostaria de agendar novamente?\n{{link}}",
};

export const TEMPLATE_DEFINITIONS: ReadonlyArray<{
  key: WhatsAppTemplateKey;
  label: string;
  description: string;
  variables: TemplateVariableName[];
}> = [
  { key: "confirmation", label: "Confirmação do agendamento", description: "Enviada quando o cliente conclui um novo agendamento.", variables: ["nome","estabelecimento","servico","profissional","data","hora","valor","link"] },
  { key: "reminder_24h", label: "Lembrete de 24 horas", description: "Enviada 24 horas antes quando a régua dupla está ativada.", variables: ["nome","estabelecimento","servico","profissional","data","hora","link"] },
  { key: "reminder", label: "Lembrete do atendimento", description: "Enviada 1 ou 2 horas antes, conforme a configuração.", variables: ["nome","estabelecimento","servico","profissional","data","hora","link"] },
  { key: "reschedule", label: "Agendamento remarcado", description: "Enviada quando o cliente ou estabelecimento remarca o horário.", variables: ["nome","servico","profissional","data","hora","link"] },
  { key: "cancellation", label: "Agendamento cancelado", description: "Enviada quando um agendamento é cancelado.", variables: ["nome","servico","data","hora","link"] },
  { key: "response_confirm", label: "Resposta: confirmar", description: "Resposta automática quando o cliente responde 1 no lembrete.", variables: ["nome"] },
  { key: "response_reschedule", label: "Resposta: reagendar", description: "Resposta automática quando o cliente responde 2 no lembrete.", variables: ["nome","link"] },
  { key: "response_cancellation", label: "Resposta: cancelar", description: "Resposta automática quando o cliente responde 3 no lembrete.", variables: ["nome"] },
  { key: "response_invalid", label: "Resposta: opção inválida", description: "Resposta automática quando a resposta ao lembrete não é reconhecida.", variables: ["nome"] },
  { key: "post_service", label: "Mensagem de avaliação no Google", description: "Personalize o convite enviado após o prazo configurado, contado da conclusão do atendimento.", variables: ["nome","estabelecimento","servico","avaliacao"] },
  { key: "reengagement", label: "Retorno do cliente", description: "Mensagem automática para clientes que estão há dias sem um novo atendimento.", variables: ["nome","dias","servico","estabelecimento","link"] },
];

export type TemplateValues = Record<TemplateVariableName, string>;

const VARIABLE_PATTERN = /{{\s*([a-zA-Z_]+)\s*}}/g;

/** Converte quebras escapadas herdadas das migrations antigas em quebras reais. */
export function normalizeWhatsAppTemplate(template: string): string {
  return template.replace(/\\r\\n|\\n|\\r/g, "\n");
}

export function renderTemplate(template: string, values: TemplateValues): string {
  return normalizeWhatsAppTemplate(template).replace(VARIABLE_PATTERN, (match, rawName: string) => {
    const name = rawName.toLowerCase();
    return ALL_VARIABLES.has(name)
      ? values[name as TemplateVariableName]
      : match;
  });
}

export function findUnknownVariables(template: string): string[] {
  const unknown = new Set<string>();
  for (const match of template.matchAll(VARIABLE_PATTERN)) {
    if (!ALL_VARIABLES.has(match[1].toLowerCase())) unknown.add(match[1]);
  }
  return [...unknown];
}
