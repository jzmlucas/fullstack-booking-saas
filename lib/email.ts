const DEFAULT_FROM = "FolhaAgenda <onboarding@resend.dev>";

function getApiKey(): string {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !apiKey.startsWith("re_")) {
    throw new Error("RESEND_API_KEY não configurada. Substitua re_xxxxxxxxx pela sua chave real do Resend.");
  }
  return apiKey;
}

export async function sendEmail(params: { to: string; subject: string; html: string }) {
  const mailpitUrl = process.env.MAILPIT_API_URL?.replace(/\/+$/, "");
  if (mailpitUrl) {
    const sender = getFrom();
    const senderMatch = sender.match(/^(.*?)\s*<([^<>]+)>$/);
    const response = await fetch(`${mailpitUrl}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: senderMatch
          ? { Email: senderMatch[2], Name: senderMatch[1].trim() }
          : { Email: sender },
        To: [{ Email: params.to }],
        Subject: params.subject,
        HTML: params.html,
      }),
      cache: "no-store",
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Mailpit respondeu com HTTP ${response.status}.`);
    }
    return data;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: getFrom(), to: [params.to], subject: params.subject, html: params.html }),
    cache: "no-store",
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.message === "string" ? data.message : `Resend respondeu com HTTP ${response.status}.`);
  }
  return data;
}

function getFrom(): string {
  const configured = process.env.RESEND_FROM_EMAIL?.trim();
  if (process.env.NODE_ENV === "production" && !configured) {
    throw new Error("RESEND_FROM_EMAIL deve apontar para um domínio verificado em produção.");
  }
  return configured || DEFAULT_FROM;
}

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function emailShell(title: string, content: string, buttonLabel: string, buttonUrl: string) {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f5f7f6;font-family:Arial,Helvetica,sans-serif;color:#17211d"><div style="max-width:600px;margin:0 auto;padding:40px 20px"><div style="background:#fff;border:1px solid #e4ebe7;border-radius:20px;padding:36px"><div style="font-size:22px;font-weight:800;margin-bottom:28px">Folha<span style="color:#0db88d">Agenda</span></div><h1 style="font-size:26px;line-height:1.2;margin:0 0 14px">${title}</h1>${content}<a href="${buttonUrl}" style="display:inline-block;margin-top:22px;background:#0db88d;color:#fff;text-decoration:none;font-weight:700;padding:14px 20px;border-radius:12px">${buttonLabel}</a><p style="font-size:12px;line-height:1.6;color:#718078;margin-top:28px">Se você não solicitou esta ação, ignore este e-mail. Nunca compartilhe links de segurança.</p></div><p style="font-size:12px;color:#87928d;text-align:center;margin-top:20px">© ${new Date().getFullYear()} FolhaAgenda</p></div></body></html>`;
}

export async function sendVerificationEmail(params: { to: string; name: string; token: string }) {
  const url = `${appUrl()}/verificar-email?token=${encodeURIComponent(params.token)}`;
  return sendEmail({
    to: params.to,
    subject: "Confirme seu e-mail no FolhaAgenda",
    html: emailShell(
      "Confirme seu e-mail",
      `<p style="font-size:15px;line-height:1.7;color:#52615a">Olá, ${escapeHtml(params.name)}! Falta apenas confirmar seu e-mail para ativar sua conta do FolhaAgenda.</p><p style="font-size:14px;line-height:1.7;color:#52615a">Este link é válido por 24 horas e pode ser usado uma única vez.</p>`,
      "Confirmar meu e-mail",
      url
    ),
  });
}

export async function sendPasswordResetEmail(params: { to: string; name: string; token: string }) {
  const url = `${appUrl()}/redefinir-senha?token=${encodeURIComponent(params.token)}`;
  return sendEmail({
    to: params.to,
    subject: "Redefina sua senha do FolhaAgenda",
    html: emailShell(
      "Redefina sua senha",
      `<p style="font-size:15px;line-height:1.7;color:#52615a">Olá, ${escapeHtml(params.name)}! Recebemos uma solicitação para criar uma nova senha para sua conta.</p><p style="font-size:14px;line-height:1.7;color:#52615a">Este link é válido por 1 hora e pode ser usado uma única vez. Ao trocar a senha, suas outras sessões serão encerradas.</p>`,
      "Criar nova senha",
      url
    ),
  });
}

export async function sendWhatsAppQuotaAlertEmail(params: { to: string; name: string; used: number; limit: number; renewalDate: string; percent: 80 | 100; tenantSlug?: string; tenantName?: string }) {
  return sendEmail({
    to: params.to,
    subject: params.percent === 100 ? "Limite de WhatsApp atingido no FolhaAgenda" : "Você atingiu 80% do limite de WhatsApp",
    html: emailShell(
      params.percent === 100 ? "Limite de mensagens atingido" : "Você está em 80% do limite",
      `<p style="font-size:15px;line-height:1.7;color:#52615a">Olá, ${escapeHtml(params.name)}! Seu estabelecimento já utilizou <strong>${params.used}</strong> de <strong>${params.limit}</strong> mensagens de WhatsApp neste ciclo.</p><p style="font-size:14px;line-height:1.7;color:#52615a">A renovação do ciclo acontece em <strong>${escapeHtml(params.renewalDate)}</strong>. ${params.percent === 100 ? "Novas mensagens automáticas serão bloqueadas até a renovação ou upgrade." : "O saldo restante deve ser acompanhado no painel."}</p>`,
      "Ver consumo no painel",
      `${appUrl()}/painel${params.tenantSlug ? `/${encodeURIComponent(params.tenantSlug)}` : ""}/configuracoes`
    ),
  });
}

export type BillingLifecycleEmailType = "trial_d7" | "trial_d3" | "trial_d1" | "trial_expired" | "past_due_d0" | "past_due_d3" | "past_due_d6" | "suspended";

export async function sendBillingLifecycleEmail(params: {
  to: string;
  name: string;
  type: BillingLifecycleEmailType;
  tenantSlug?: string;
  tenantName?: string;
}) {
  const messages: Record<typeof params.type, { subject: string; title: string; body: string }> = {
    trial_d7: {
      subject: "Seu teste do FolhaAgenda termina em 7 dias",
      title: "Seu teste termina em 7 dias",
      body: "Você pode contratar um plano durante o teste. Confira a data do primeiro vencimento informada no fluxo da assinatura. Sem contratação até o fim do período, sua página pública deixa de aceitar novos agendamentos; o painel continua acessível para reativação.",
    },
    trial_d3: {
      subject: "Seu teste do FolhaAgenda termina em 3 dias",
      title: "Seu teste está chegando ao fim",
      body: "Você pode contratar um plano durante o teste. Confira a data do primeiro vencimento informada no fluxo da assinatura. Sem contratação até o fim do período, sua página pública deixa de aceitar novos agendamentos; o painel continua acessível para reativação.",
    },
    trial_d1: {
      subject: "Seu teste do FolhaAgenda termina amanhã",
      title: "Seu teste termina amanhã",
      body: "Se quiser manter a página pública aceitando novos agendamentos, contrate um plano até o fim do teste. Confira a data do primeiro vencimento no fluxo da assinatura.",
    },
    trial_expired: {
      subject: "Seu teste do FolhaAgenda terminou",
      title: "Seu período de teste terminou",
      body: "Sua página pública deixou de aceitar novos agendamentos. O painel continua acessível para você contratar um plano e reativar a conta.",
    },
    past_due_d0: {
      subject: "Pagamento pendente no FolhaAgenda",
      title: "Seu pagamento está pendente",
      body: "O pagamento do plano está pendente. Durante o período de tolerância, a página pública continua aceitando agendamentos. Consulte Plano e cobrança para ver o status e as opções de regularização.",
    },
    past_due_d3: {
      subject: "Seu pagamento está em atraso há 3 dias",
      title: "Regularize seu pagamento",
      body: "O pagamento continua pendente. A página pública permanece ativa durante o período de tolerância. Consulte Plano e cobrança para verificar o status e regularizar o pagamento.",
    },
    past_due_d6: {
      subject: "A página pública pode ser suspensa em breve",
      title: "O pagamento do plano continua pendente",
      body: "Regularize o pagamento em Plano e cobrança para manter a página pública aceitando novos agendamentos. O painel continua acessível para consultar a cobrança.",
    },
    suspended: {
      subject: "Seu estabelecimento FolhaAgenda foi suspenso",
      title: "Seu estabelecimento foi suspenso",
      body: "Sua página pública está suspensa e não aceita novos agendamentos. O painel continua acessível para consultar a cobrança e regularizar o plano.",
    },
  };
  const message = messages[params.type];
  return sendEmail({
    to: params.to,
    subject: params.tenantName ? `${params.tenantName} — ${message.subject}` : message.subject,
    html: emailShell(
      message.title,
      `<p style="font-size:15px;line-height:1.7;color:#52615a">Olá, ${escapeHtml(params.name)}!</p><p style="font-size:15px;line-height:1.7;color:#52615a">${message.body}</p>`,
      "Abrir plano e cobrança",
      `${appUrl()}/painel${params.tenantSlug ? `/${encodeURIComponent(params.tenantSlug)}` : ""}/plano`
    ),
  });
}
