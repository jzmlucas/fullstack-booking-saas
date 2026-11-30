import { expect, test } from "@playwright/test";

test("cadastro e agendamento público", async ({ page }) => {
  test.skip(process.env.E2E_FULL_FLOW !== "1", "Fluxo mutável completo exige E2E_FULL_FLOW=1 e configuração de antiabuso/e-mail no ambiente isolado.");
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slug = `e2e-${suffix}`;
  const email = `e2e-${suffix}@example.com`;

  await page.goto("/cadastro");
  await page.getByLabel("Nome do negócio").fill("FolhaAgenda E2E");
  await page.getByLabel("Link da sua agenda").fill(slug);
  await page.getByLabel("Seu nome").fill("Cliente E2E");
  await page.getByLabel("WhatsApp").fill("(12) 99999-9999");
  await page.getByLabel("E-mail de acesso").fill(email);
  await page.getByLabel("Senha").fill("E2E-Senha-Segura-2026!");
  await page.getByRole("button", { name: "Criar minha conta" }).click();

  await expect(page).toHaveURL(/\/verificar-email/);

  await page.goto(`/${slug}`);
  await expect(page.getByText("Data e horário")).toBeVisible();
  await expect(page.getByText("Atendimento Inicial")).toBeVisible();

  const firstSlot = page.locator("button").filter({ hasText: /\d{2}:\d{2}/ }).first();
  await expect(firstSlot).toBeVisible({ timeout: 30_000 });
  await firstSlot.click();

  await expect(page.getByText("Horário segurado para você")).toBeVisible();
  await page.getByLabel("Seu nome completo").fill("Cliente de Teste");
  await page.getByLabel("Seu WhatsApp (para confirmação)").fill("(12) 98888-7777");
  await page.getByLabel("Aceito receber confirmações e lembretes por WhatsApp.").uncheck();
  await page.getByRole("button", { name: "Confirmar agora" }).click();

  await expect(page.getByText("Agendamento confirmado!")).toBeVisible({
    timeout: 30_000,
  });
});
