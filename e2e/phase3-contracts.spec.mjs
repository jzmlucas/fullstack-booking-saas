import { test, expect } from '@playwright/test';

// Phase 3: additional real HTTP contracts. Never call external payment providers,
// create successful bookings, or mutate the developer's primary database.
const active = 'fixture-concurrency-valid';
const suspended = 'fixture-concurrency';
const missing = 'e2e-tenant-that-does-not-exist';
const fakeUuid = '00000000-0000-4000-8000-000000000001';
const fakeToken = 'a'.repeat(64);

const get = (request, path) => request.get(path);
const post = (request, path, data) => request.post(path, { data });

test('catalog contains valid tenant identifiers and linked professionals/services', async ({request}) => {
  const r = await get(request, `/api/public/${active}/catalog`);
  expect(r.status()).toBe(200);
  const b = await r.json();
  expect(b.tenant.id).toMatch(/^[a-f\d-]{36}$/i);
  expect(b.tenant.slug).toBe(active);
  expect(b.services.length).toBeGreaterThan(0);
  expect(b.professionals.length).toBeGreaterThan(0);
  expect(b.services.every(s => /^[a-f\d-]{36}$/i.test(s.id))).toBe(true);
});

test('slot query accepts a real service and valid ISO date', async ({request}) => {
  const catalog = await (await get(request, `/api/public/${active}/catalog`)).json();
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0,10);
  const r = await get(request, `/api/public/${active}/slots?serviceId=${catalog.services[0].id}&date=${date}`);
  expect(r.status()).toBe(200);
  const b = await r.json();
  expect(b.date).toBe(date);
  expect(Array.isArray(b.slots)).toBe(true);
  expect(b.tenant.slug).toBe(active);
});

test('slot query rejects invalid professional ID', async ({request}) => {
  const r = await get(request, `/api/public/${active}/slots?serviceId=${fakeUuid}&date=2026-11-15&professionalId=invalid`);
  expect(r.status()).toBe(400);
});

test('slot query rejects absent date', async ({request}) => {
  const r = await get(request, `/api/public/${active}/slots?serviceId=${fakeUuid}`);
  expect(r.status()).toBe(400);
});

test('next-available rejects malformed service and date', async ({request}) => {
  const r = await get(request, `/api/public/${active}/next-available?serviceId=invalid&from=invalid`);
  expect(r.status()).toBe(400);
});

test('suspended establishment cannot query slots or next availability', async ({request}) => {
  for (const endpoint of ['slots','next-available']) {
    const r = await get(request, `/api/public/${suspended}/${endpoint}`);
    expect(r.status(), endpoint).toBe(402);
    expect((await r.json()).code).toBe('SUBSCRIPTION_INACTIVE');
  }
});

test('unknown establishment cannot query slots or availability', async ({request}) => {
  for (const endpoint of ['slots','next-available']) {
    const r = await get(request, `/api/public/${missing}/${endpoint}`);
    expect(r.status(), endpoint).toBe(404);
  }
});

test('management endpoint does not reveal a nonexistent booking with a well-formed token', async ({request}) => {
  const r = await get(request, `/api/public/${active}/manage?token=${fakeToken}`);
  expect(r.status()).toBe(404);
});

test('management endpoint rejects missing token', async ({request}) => {
  const r = await get(request, `/api/public/${active}/manage`);
  expect(r.status()).toBe(400);
});

test('management mutation rejects empty payload', async ({request}) => {
  const r = await post(request, `/api/public/${active}/manage`, {});
  expect(r.status()).toBe(400);
});

test('management mutation rejects unsupported action', async ({request}) => {
  const r = await post(request, `/api/public/${active}/manage`, {token:fakeToken, action:'change-price'});
  expect(r.status()).toBe(400);
});

test('club plan catalog rejects invalid slug', async ({request}) => {
  const r = await get(request, '/api/clubes/portal/catalogo?slug=INVALID%20SLUG');
  expect(r.status()).toBe(400);
});

test('club plan catalog returns 404 for missing tenant', async ({request}) => {
  const r = await get(request, `/api/clubes/portal/catalogo?slug=${missing}`);
  expect(r.status()).toBe(404);
});

test('club plan catalog returns a list for an existing tenant', async ({request}) => {
  const r = await get(request, `/api/clubes/portal/catalogo?slug=${active}`);
  expect(r.status()).toBe(200);
  const b = await r.json();
  expect(Array.isArray(b.plans)).toBe(true);
  expect(typeof b.establishment).toBe('string');
});

test('anonymous client cannot view club benefits', async ({request}) => {
  const r = await get(request, `/api/clubes/portal/beneficios?slug=${active}`);
  expect(r.status()).toBe(401);
});

test('club membership card rejects malformed subscription ID', async ({request}) => {
  const r = await post(request, '/api/clubes/portal/carteirinha', {subscriptionId:'invalid'});
  expect(r.status()).toBe(400);
});

test('club membership card cannot be issued for a nonexistent subscription', async ({request}) => {
  const r = await post(request, '/api/clubes/portal/carteirinha', {subscriptionId:fakeUuid});
  expect(r.status()).toBe(404);
});

test('club payment lookup rejects invalid subscription ID', async ({request}) => {
  const r = await get(request, '/api/clubes/portal/pagamento?assinatura=invalid');
  expect(r.status()).toBe(400);
});

test('club payment lookup does not reveal nonexistent subscription', async ({request}) => {
  const r = await get(request, `/api/clubes/portal/pagamento?assinatura=${fakeUuid}`);
  expect(r.status()).toBe(404);
});

test('club Asaas webhook rejects requests without credentials', async ({request}) => {
  const r = await post(request, '/api/webhooks/clubes/asaas', {event:'PAYMENT_CONFIRMED'});
  expect(r.status()).toBe(401);
});

test('private financial and club administration endpoints reject anonymous clients', async ({request}) => {
  for (const endpoint of [
    '/api/painel/clubes/creditos', '/api/painel/clubes/assinantes',
    '/api/painel/clubes/relatorios',
    '/api/painel/clubes/reconciliacao', '/api/painel/billing/profile',
     '/api/painel/security/sessions',
  ]) {
    const r = await get(request, endpoint);
    expect([401,403], `${endpoint}: ${r.status()}`).toContain(r.status());
  }
});

test('club check-in rejects anonymous POST requests', async ({request}) => {
  const r = await post(request, '/api/painel/clubes/checkin', {});
  expect([401, 403], `Anonymous POST /api/painel/clubes/checkin: ${r.status()}`).toContain(r.status());
});


test('anonymous clients cannot cancel billing subscriptions', async ({request}) => {
  const response = await request.delete('/api/painel/billing/subscription');

  expect(
    [401, 403],
    `Anonymous DELETE /api/painel/billing/subscription returned ${response.status()}`
  ).toContain(response.status());
});

test('unauthenticated panel session is rejected', async ({request}) => {
  const r = await get(request, '/api/painel/auth');
  expect(r.status()).toBe(401);
});

test('booking page renders seeded tenant without runtime browser errors', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const r = await page.goto(`/${active}`);
  expect(r?.status()).toBe(200);
  await expect(page.locator('body')).toBeVisible();
  expect(errors).toEqual([]);
});

test('club portal and marketing page render without runtime browser errors', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  for (const url of ['/clubes/portal','/clubes-para-negocios']) {
    const r = await page.goto(url);
    expect(r?.status(), url).toBe(200);
    await expect(page.locator('body')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('mobile club portal and marketing page have no horizontal overflow', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  for (const url of ['/clubes/portal','/clubes-para-negocios']) {
    await page.goto(url);
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth,document.documentElement.clientWidth]);
    expect(widths[0], `Horizontal overflow: ${url}`).toBeLessThanOrEqual(widths[1]+1);
  }
});
