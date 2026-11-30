import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

const { data, error } = await resend.emails.send({
  from: "FolhaAgenda <noreply@folhaagenda.com.br>",
  to: ["SEU_EMAIL@exemplo.com"],
  subject: "Teste de e-mail — FolhaAgenda",
  html: `
    <h1>FolhaAgenda</h1>
    <p>Este é um teste do sistema de envio de e-mails.</p>
    <p>Se você recebeu esta mensagem, o Resend está funcionando.</p>
  `,
});

if (error) {
  console.error(error);
  process.exit(1);
}

console.log("E-mail enviado:", data);
