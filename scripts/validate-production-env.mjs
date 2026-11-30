const required = ["DATABASE_URL", "SESSION_SECRET", "NEXT_PUBLIC_APP_URL"];
const errors = [];
if (process.env.TRUST_PROXY_HEADERS && !["true", "false"].includes(process.env.TRUST_PROXY_HEADERS)) {
  errors.push("TRUST_PROXY_HEADERS must be exactly true or false");
}
for (const name of required) {
  if (!process.env[name]) errors.push(`${name} is required`);
}
if (process.env.SESSION_SECRET && Buffer.byteLength(process.env.SESSION_SECRET, "utf8") < 32) {
  errors.push("SESSION_SECRET must be at least 32 bytes");
}
if (process.env.FOLHAAGENDA_ADMIN_PASSWORD && Buffer.byteLength(process.env.FOLHAAGENDA_ADMIN_PASSWORD, "utf8") < 24) {
  errors.push("FOLHAAGENDA_ADMIN_PASSWORD must be at least 24 bytes when configured");
}
if (process.env.NODE_ENV === "production") {
  if (process.env.TRUST_PROXY_HEADERS !== "true") errors.push("TRUST_PROXY_HEADERS must be true behind the production reverse proxy");
  if (!process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")) errors.push("NEXT_PUBLIC_APP_URL must use HTTPS in production");
  if (!process.env.NEXT_PUBLIC_SITE_URL && !process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")) errors.push("NEXT_PUBLIC_APP_URL or NEXT_PUBLIC_SITE_URL must use HTTPS in production");
  if (process.env.TRUST_PROXY_HEADERS === "true" && !process.env.NEXT_PUBLIC_APP_URL) errors.push("trusted proxy configuration requires an explicit application origin");
  if (process.env.TRUST_PROXY_HEADERS === "true" && !process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")) errors.push("trusted proxy configuration requires an HTTPS application origin");
  if (process.env.CSRF_ALLOWED_ORIGINS) {
    for (const origin of process.env.CSRF_ALLOWED_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean)) {
      try {
        const parsed = new URL(origin);
        if (!["https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== "/" && parsed.pathname !== "") {
          errors.push(`CSRF_ALLOWED_ORIGINS contains an invalid production origin: ${origin}`);
        }
      } catch {
        errors.push(`CSRF_ALLOWED_ORIGINS contains an invalid origin: ${origin}`);
      }
    }
  }
  if (/postgres(ql)?:\/\/[^:]+:(postgres|password|changeme|change_me)@/i.test(process.env.DATABASE_URL || "")) errors.push("DATABASE_URL uses a known/default password");
  if (!process.env.ASAAS_API_KEY || process.env.ASAAS_API_KEY.startsWith("mock_")) errors.push("ASAAS_API_KEY must be a real credential");
  if (process.env.ASAAS_BASE_URL !== "https://api.asaas.com/v3") errors.push("ASAAS_BASE_URL must be the Asaas production URL in production");
  if (!process.env.ASAAS_API_KEY?.startsWith("$aact_prod_")) errors.push("ASAAS_API_KEY must be a Production credential in production");
  if (!process.env.ASAAS_WEBHOOK_TOKEN || process.env.ASAAS_WEBHOOK_TOKEN.startsWith("mock_")) errors.push("ASAAS_WEBHOOK_TOKEN must be configured");
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_API_KEY.startsWith("re_")) errors.push("RESEND_API_KEY must be configured");
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || "";
  const senderAddress = fromEmail.replace(/^.*<([^<>]+)>$/, "$1");
  if (!fromEmail) errors.push("RESEND_FROM_EMAIL must be configured with a sender on a verified domain");
  else if (!/^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(senderAddress) || /@resend\.dev$/i.test(senderAddress)) {
    errors.push("RESEND_FROM_EMAIL must be a valid sender address on your verified domain");
  }
  if (!process.env.EVOLUTION_API_KEY || process.env.EVOLUTION_API_KEY.startsWith("mock_")) errors.push("EVOLUTION_API_KEY must be configured");
  if (!process.env.TURNSTILE_SECRET_KEY || !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) errors.push("Turnstile must be configured in production");
  for (const name of ["APP_ENCRYPTION_KEY", "CLUB_ASAAS_ENCRYPTION_KEY", "EVOLUTION_WEBHOOK_SECRET", "INTERNAL_CRON_SECRET"]) {
    const value = process.env[name] || "";
    if (Buffer.byteLength(value, "utf8") < 32) errors.push(`${name} must be configured with at least 32 bytes in production`);
  }
  // Cloudflare's documented always-pass test credentials must never ship to production.
  for (const name of ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"]) {
    if (/^[123]x0000000000000000000000000000000(?:AA|BB|CC)?$/i.test(process.env[name] || "") || /^[123]x0{10,}/i.test(process.env[name] || "")) {
      errors.push(`${name} uses a Cloudflare testing credential`);
    }
  }

}
if (errors.length) {
  console.error("Production environment validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log("Production environment validation: PASS");
