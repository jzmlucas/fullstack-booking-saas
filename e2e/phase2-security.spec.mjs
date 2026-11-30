import { test, expect } from '@playwright/test';

// Phase 2: deterministic HTTP integration contracts. These tests never contact a payment provider.
// The database is the dedicated folhaagenda_integration_test provisioned by test:docker:e2e.
const active = 'fixture-concurrency-valid';
const suspended = 'fixture-concurrency';

const privateEndpoints = [
  '/api/painel/services',
  '/api/painel/professionals',
  '/api/painel/customers',
  '/api/painel/clubes',
  '/api/painel/billing',
  '/api/painel/settings',
];

test('anonymous clients cannot read tenant-scoped management resources', async ({ request }) => {
  for (const endpoint of privateEndpoints) {
    const response = await request.get(endpoint);
    expect([401, 403], `${endpoint} returned ${response.status()}`).toContain(response.status());
  }
});

test('anonymous clients cannot create a club or professional', async ({ request }) => {
  for (const endpoint of ['/api/painel/clubes', '/api/painel/professionals']) {
    const response = await request.post(endpoint, { data: {} });
    expect([401, 403], `${endpoint} returned ${response.status()}`).toContain(response.status());
  }
});

test('club checkout rejects invalid input before any payment provider is called', async ({ request }) => {
  const response = await request.post('/api/clubes/portal/assinar', { data: {} });
  expect(response.status()).toBe(400);
});

test('public scheduling rejects malformed slot parameters', async ({ request }) => {
  const response = await request.get(`/api/public/${active}/slots?serviceId=invalid&date=not-a-date`);
  expect(response.status()).toBe(400);
});

test('public hold rejects malformed payload without inserting an appointment', async ({ request }) => {
  const response = await request.post(`/api/public/${active}/hold`, { data: {} });
  expect([400, 503]).toContain(response.status()); // 503 if production anti-abuse is not configured.
});

test('public booking rejects malformed payload without confirming a booking', async ({ request }) => {
  const response = await request.post(`/api/public/${active}/book`, { data: {} });
  expect(response.status()).toBe(400);
});

test('management token must have valid shape', async ({ request }) => {
  const response = await request.get(`/api/public/${active}/manage?token=invalid`);
  expect(response.status()).toBe(400);
});

test('suspended establishment cannot accept new public holds or bookings', async ({ request }) => {
  for (const endpoint of ['hold', 'book']) {
    const response = await request.post(`/api/public/${suspended}/${endpoint}`, { data: {} });
    expect(response.status(), `${endpoint} returned ${response.status()}`).toBe(402);
  }
});

test('unknown tenant cannot expose a booking catalog', async ({ request }) => {
  const response = await request.get('/api/public/e2e-tenant-that-does-not-exist/catalog');
  expect(response.status()).toBe(404);
});
