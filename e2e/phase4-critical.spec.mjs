import { test, expect } from '@playwright/test';

// Read-only / invalid-input regression tests. Always run via npm run test:docker:e2e.
const active = 'fixture-concurrency-valid';
const suspended = 'fixture-concurrency';
const missing = 'e2e-tenant-that-does-not-exist';
const uuid = '00000000-0000-4000-8000-000000000001';
const token = 'b'.repeat(64);

const assertDenied = (response, route) => {
  expect([401, 403], `${route}: HTTP ${response.status()}`).toContain(response.status());
};

test('public catalog never leaks service or professional tenant ownership IDs', async ({request}) => {
  const r = await request.get(`/api/public/${active}/catalog`);
  expect(r.status()).toBe(200);
  const body = await r.json();
  expect(body.tenant.slug).toBe(active);
  for (const item of [...body.services, ...body.professionals]) {
    expect(item).not.toHaveProperty('tenant_id');
  }
});

test('public catalog provides booking policy flags', async ({request}) => {
  const r = await request.get(`/api/public/${active}/catalog`);
  expect(r.status()).toBe(200);
  const body = await r.json();
  for (const key of ['onlineBookingEnabled', 'allowCustomerCancellation', 'allowCustomerReschedule']) {
    expect(typeof body.tenant[key], key).toBe('boolean');
  }
});

test('public catalog refuses unknown tenants', async ({request}) => {
  expect((await request.get(`/api/public/${missing}/catalog`)).status()).toBe(404);
});

test('public catalog refuses invalid tenant slugs', async ({request}) => {
  expect((await request.get('/api/public/INVALID_SLUG/catalog')).status()).toBe(400);
});

test('suspended tenants cannot expose their public catalog', async ({request}) => {
  const r = await request.get(`/api/public/${suspended}/catalog`);
  expect(r.status()).toBe(402);
  expect((await r.json()).code).toBe('SUBSCRIPTION_INACTIVE');
});

test('hold creation rejects unknown tenant without making a reservation', async ({request}) => {
  const r = await request.post(`/api/public/${missing}/hold`, {data:{}});
  expect(r.status()).toBe(404);
});

test('booking confirmation rejects unknown tenant without making a reservation', async ({request}) => {
  const r = await request.post(`/api/public/${missing}/book`, {data:{}});
  expect(r.status()).toBe(404);
});

test('hold release rejects malformed identifiers', async ({request}) => {
  const r = await request.delete(`/api/public/${active}/hold`, {data:{holdId:'invalid'}});
  expect(r.status()).toBe(400);
});

test('hold release rejects an absent hold identifier', async ({request}) => {
  const r = await request.delete(`/api/public/${active}/hold`, {data:{}});
  expect(r.status()).toBe(400);
});

test('booking confirmation rejects malformed customer details', async ({request}) => {
  const r = await request.post(`/api/public/${active}/book`, {data:{holdId:uuid, customerName:'x',customerPhone:'invalid',consentMessages:false}});
  expect(r.status()).toBe(400);
});

test('booking confirmation rejects unexpected fields', async ({request}) => {
  const r = await request.post(`/api/public/${active}/book`, {data:{holdId:uuid,customerName:'Pessoa E2E',customerPhone:'12988887777',consentMessages:false,price_cents:0}});
  expect(r.status()).toBe(400);
});

test('management refuses reschedule without a new time', async ({request}) => {
  const r = await request.post(`/api/public/${active}/manage`, {data:{token,action:'reschedule'}});
  expect(r.status()).toBe(400);
});

test('management refuses unexpected fields on cancellation', async ({request}) => {
  const r = await request.post(`/api/public/${active}/manage`, {data:{token,action:'cancel',tenantId:uuid}});
  expect(r.status()).toBe(400);
});

test('management refuses malformed reschedule date', async ({request}) => {
  const r = await request.post(`/api/public/${active}/manage`, {data:{token,action:'reschedule',startAt:'tomorrow'}});
  expect(r.status()).toBe(400);
});

test('club account login rejects invalid payload', async ({request}) => {
  const r = await request.post('/api/clubes/portal/conta/entrar', {data:{cpf:'invalid',password:''}});
  expect(r.status()).toBe(400);
});

test('club account login rejects additional unexpected attributes', async ({request}) => {
  const r = await request.post('/api/clubes/portal/conta/entrar', {data:{cpf:'12345678901',password:'test',role:'admin'}});
  expect(r.status()).toBe(400);
});

test('club account identity is not authenticated without a cookie', async ({request}) => {
  const r = await request.get('/api/clubes/portal/conta/me');
  expect(r.status()).toBe(200);
  const body = await r.json();
  expect(body.authenticated).toBe(false);
  expect(body).not.toHaveProperty('cpf');
  expect(body).not.toHaveProperty('subscriptions');
});

test('anonymous subscription cancellation is forbidden using DELETE', async ({request}) => {
  const route = '/api/painel/billing/subscription';
  assertDenied(await request.delete(route), route);
});

test('anonymous check-in is forbidden using POST', async ({request}) => {
  const route = '/api/painel/clubes/checkin';
  assertDenied(await request.post(route, {data:{}}), route);
});

test('public booking pages are not indexable for unknown tenants', async ({page}) => {
  const r = await page.goto(`/${missing}`);
  expect(r?.status()).toBe(404);
});
