import { test, expect } from "@playwright/test";

// Tests run against the isolated PostgreSQL database; no external payments are issued.
test("health: application and database respond", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe("ok");
  expect(body.database).toBe("ok");
});

test("anonymous users cannot read or change private appointments", async ({ request }) => {
  const read = await request.get("/api/painel/appointments");
  expect([401, 403]).toContain(read.status());
  const write = await request.post("/api/painel/appointments", {
    data: { tenantId: "00000000-0000-0000-0000-000000000000" },
  });
  expect([401, 403]).toContain(write.status());
});

test("public catalog shows the seeded service and professional", async ({ request }) => {
  const response = await request.get("/api/public/fixture-concurrency-valid/catalog");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.tenant.slug).toBe("fixture-concurrency-valid");
  expect(body.services.some(s => s.name === "Serviço Concorrência")).toBe(true);
  expect(body.professionals.some(p => p.name === "Profissional Concorrência")).toBe(true);
});

test("suspended establishment cannot expose booking catalog", async ({ request }) => {
  const response = await request.get("/api/public/fixture-concurrency/catalog");
  expect(response.status()).toBe(402);
  expect((await response.json()).code).toBe("SUBSCRIPTION_INACTIVE");
});

test("landing page and login render without browser errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();
  await page.goto("/painel/login");
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test("mobile: landing, login and signup have no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/painel/login", "/cadastro"]) {
    await page.goto(path);
    await expect(page.locator("body")).toBeVisible();
    const width = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
    expect(width.content, `Horizontal overflow on ${path}`).toBeLessThanOrEqual(width.viewport + 1);
  }
});
