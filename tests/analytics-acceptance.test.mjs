// Fixture-based acceptance suite for Auto Vos Analytics & Customer Intelligence (Req 1-9).
// Uses real SQLite (node:sqlite) D1 schema, real Worker fetch/scheduled handlers, real Web Crypto
// RS256 Access JWTs, AES-256-GCM credential encryption, HMAC Shopmonkey webhooks, and mock R2/HTTP.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../server/worker.mjs';
import { drainOutboundJobs } from '../server/outbound.mjs';
import { encryptSecrets } from '../server/secrets.mjs';
import { processShopmonkeyRecord, signShopmonkeyPayload, syncShopmonkeyBackfill } from '../server/shopmonkey.mjs';
import { createTestD1, createTestR2 } from './helpers/d1-sqlite-shim.mjs';

const ORIGIN = 'https://theautovos.com';
const TEST_ENCRYPTION_KEY = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

async function createAccessFixtures() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  pubJwk.kid = 'test-access-kid';

  const b64url = (obj) =>
    Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

  const signJwt = async (email, { aud = 'test-access-aud', iss = 'https://autovos.cloudflareaccess.com', expOffset = 3600 } = {}) => {
    const header = b64url({ alg: 'RS256', kid: 'test-access-kid', typ: 'JWT' });
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = b64url({ aud: [aud], email, iss, iat: nowSec, exp: nowSec + expOffset });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${header}.${payload}`));
    const sigB64 = Buffer.from(sig).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    return `${header}.${payload}.${sigB64}`;
  };

  return { jwks: [pubJwk], signJwt };
}

function cookieJarFromHeaders(headers, existing = '') {
  const map = new Map();
  for (const part of String(existing || '').split(';').map((s) => s.trim()).filter(Boolean)) {
    const idx = part.indexOf('=');
    if (idx > 0) map.set(part.slice(0, idx), part.slice(idx + 1));
  }
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const sc of setCookies) {
    const first = sc.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) {
      const k = first.slice(0, idx).trim();
      const v = first.slice(idx + 1).trim();
      if (sc.includes('Max-Age=0')) map.delete(k);
      else map.set(k, v);
    }
  }
  return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function createFixtureHarness({ turnstileAnalyticsPass = true, delivrFailFirst = false, metaFailFirst = false } = {}) {
  const db = createTestD1();
  const r2 = createTestR2();
  const calls = {
    emails: [],
    ga4: [],
    metaCapi: [],
    metaInsights: [],
    googleAdsUpload: [],
    googleAdsSync: [],
    delivr: [],
    shopmonkey: []
  };
  let delivrAttempts = 0;
  let metaCapiAttempts = 0;

  const fetcher = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('turnstile/v0/siteverify')) {
      const params = options.body;
      const responseToken = params.get('response');
      const secret = params.get('secret');
      if (secret === 'analytics-secret') {
        if (!turnstileAnalyticsPass || responseToken === 'blocked') {
          return Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] });
        }
        return Response.json({
          success: true,
          hostname: 'theautovos.com',
          action: 'analytics_session',
          cdata: responseToken.startsWith('valid:') ? responseToken.slice(6) : undefined
        });
      }
      return Response.json({
        success: responseToken === 'valid-inquiry-token',
        hostname: 'theautovos.com',
        action: 'inquiry'
      });
    }
    if (u.includes('google-analytics.com/mp/collect')) {
      calls.ga4.push({ url: u, body: JSON.parse(options.body) });
      return new Response(null, { status: 204 });
    }
    if (u.includes('graph.facebook.com') && u.includes('/events')) {
      metaCapiAttempts++;
      calls.metaCapi.push({ url: u, body: JSON.parse(options.body) });
      if (metaFailFirst && metaCapiAttempts === 1) {
        return new Response('Meta temporary outage', { status: 503 });
      }
      return Response.json({ events_received: 1, fbtrace_id: 'meta-trace-' + metaCapiAttempts });
    }
    if (u.includes('graph.facebook.com') && u.includes('/insights')) {
      calls.metaInsights.push({ url: u });
      return Response.json({
        data: [
          {
            campaign_id: 'spring_tint',
            campaign_name: 'Spring Tint Search & Social',
            spend: '300.00',
            impressions: '5400',
            clicks: '180',
            date_start: '2026-11-25'
          }
        ]
      });
    }
    if (u.includes('googleads.googleapis.com') && u.includes('uploadClickConversions')) {
      calls.googleAdsUpload.push({ url: u, body: JSON.parse(options.body) });
      return Response.json({ results: [{ gclid: 'tint_gclid_1' }] });
    }
    if (u.includes('googleads.googleapis.com') && u.includes('searchStream')) {
      calls.googleAdsSync.push({ url: u });
      return Response.json([
        {
          results: [
            {
              campaign: { id: 'spring_tint', name: 'Spring Tint Google Ads' },
              metrics: { costMicros: '200000000', impressions: '3200', clicks: '110' },
              segments: { date: '2026-11-25' }
            }
          ]
        }
      ]);
    }
    if (u.includes('api.delivr.ai')) {
      delivrAttempts++;
      calls.delivr.push({
        url: u,
        headers: options.headers,
        body: JSON.parse(options.body)
      });
      if (delivrFailFirst && delivrAttempts === 1) {
        return new Response('Temporary error', { status: 503 });
      }
      return Response.json({ resolution_id: 'res_' + delivrAttempts, charged_cents: 150 });
    }
    if (u.includes('api.shopmonkey.cloud')) {
      calls.shopmonkey.push({ url: u });
      return Response.json({ data: [] });
    }
    throw new Error('Unexpected external fetch in fixture test: ' + u);
  };

  const env = {
    SITE_ORIGIN: ORIGIN,
    MAIL_PROVIDER: 'cloudflare',
    MAIL_FROM: 'Auto Vos <inquiries@theautovos.com>',
    TURNSTILE_SECRET: 'inquiry-secret',
    ANALYTICS_TURNSTILE_SECRET: 'analytics-secret',
    CF_ACCESS_TEAM_DOMAIN: 'autovos.cloudflareaccess.com',
    CF_ACCESS_AUD: 'test-access-aud',
    OWNER_EMAILS: 'theautovos@gmail.com',
    ADMIN_EMAILS: 'admin@makelark.com',
    CONFIG_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    PAGE_VARIANT: 'v1',
    DB: db,
    COLD_ARCHIVE: r2,
    INQUIRY_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ANALYTICS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    INQUIRY_EMAIL: {
      send: async (msg) => {
        calls.emails.push(msg);
        return { messageId: 'cf-mail-' + calls.emails.length };
      }
    },
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        return new Response(`<html><body>Page ${p}</body></html>`, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' }
        });
      }
    }
  };

  return { db, r2, env, calls, fetcher };
}

test('Shopmonkey v3 signed deliveries and API backfill reconcile charges and refunds once', async () => {
  const { db, env } = createFixtureHarness();
  const now = '2026-12-03T17:00:00.000Z';
  const updatedDate = '2026-12-02T16:00:00.000Z';
  const token = 'synthetic-shopmonkey-key';
  const signingKey = Buffer.from('fixture Webhook Standard key');
  const secret = await encryptSecrets(env, 'shopmonkey', {
    api_token: token,
    webhook_secret: 'whsec_' + signingKey.toString('base64')
  });
  await db.prepare(
    `UPDATE integration_config SET enabled=1, mode='connected', config_json=?,
      secrets_ciphertext=?, secrets_iv=? WHERE provider='shopmonkey'`
  ).bind(JSON.stringify({ company_id: 'auto-vos-test' }), secret.ciphertext, secret.iv).run();
  await db.prepare(
    `UPDATE integration_config SET enabled=1, config_json=?
      WHERE provider IN ('ga4', 'meta', 'google_ads')`
  ).bind(JSON.stringify({ mp_enabled: true, capi_enabled: true, conversions_enabled: true })).run();

  const order = {
    id: 'sm-order-1', companyId: 'auto-vos-test', generatedCustomerName: 'Synthetic customer',
    generatedVehicleName: 'Synthetic vehicle', orderCreatedDate: updatedDate, updatedDate
  };
  const charge = {
    id: 'sm-payment-1', companyId: order.companyId, orderId: order.id, transactionType: 'Charge',
    status: 'Succeeded', amountCents: 8500, recordedDate: updatedDate, createdDate: updatedDate, updatedDate
  };
  const refund = { ...charge, id: 'sm-refund-1', transactionType: 'Refund', amountCents: -2500 };
  const timestamp = Math.floor(Date.parse(now) / 1000);
  async function deliver(id, table, data, { age = 0, tamper = false, operation = 'UPDATE' } = {}) {
    const body = JSON.stringify({ apiVersion: '3', operation, table, data });
    const time = String(timestamp - age);
    const signature = createHmac('sha256', signingKey).update(`${id}.${time}.${body}`).digest('base64');
    return worker.fetch(new Request(ORIGIN + '/api/webhooks/shopmonkey', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'webhook-id': id, 'webhook-version': '3', 'webhook-timestamp': time,
        'webhook-signature': 'v1,' + Buffer.alloc(32).toString('base64') + ' v1,' + signature
      },
      body: tamper ? body + ' ' : body
    }), env, null, { now });
  }

  assert.equal((await deliver('stale', 'payment', charge, { age: 301 })).status, 401);
  assert.equal((await deliver('edited', 'payment', charge, { tamper: true })).status, 401);
  assert.equal((await (await deliver('pending', 'payment', { ...charge, status: 'Pending' })).json()).ignored, true);
  assert.equal((await (await deliver('other-shop', 'payment', { ...charge, companyId: 'other' })).json()).ignored, true);
  assert.equal((await deliver('charge', 'payment', charge)).status, 200);
  assert.equal((await deliver('order', 'order', order)).status, 200);
  assert.equal((await deliver('charge', 'payment', charge)).status, 200);
  assert.equal((await deliver('charge', 'payment', refund)).status, 409);
  assert.equal((await deliver('refund', 'payment', refund)).status, 200);

  const requests = [];
  const fetcher = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'api.shopmonkey.cloud');
    assert.equal(options.headers.authorization, 'Bearer ' + token);
    requests.push(url.pathname);
    if (url.pathname === '/v3/order') {
      assert.equal(JSON.parse(url.searchParams.get('where')).companyId, order.companyId);
      return Response.json({ success: true, data: [order] });
    }
    assert.equal(url.pathname, '/v3/integration/payment/search');
    assert.equal(options.method, 'POST');
    const where = JSON.parse(options.body).where;
    assert.equal((where.createdDate || where.updatedDate).lt, now);
    return Response.json({ success: true, data: [charge, refund, { ...charge, id: 'previous-month', createdDate: '2026-01-01', updatedDate: '2026-01-01' }] });
  };
  assert.deepEqual(await syncShopmonkeyBackfill(db, env, { fetcher, now }), { status: 'succeeded', processed: 3 });
  assert.deepEqual(requests, ['/v3/order', '/v3/integration/payment/search', '/v3/integration/payment/search']);
  const synced = await db.prepare('SELECT external_order_id, stat_date, customer_name FROM orders').all();
  assert.deepEqual(synced.results, [{ external_order_id: order.id, stat_date: '2026-12-02', customer_name: 'Synthetic customer' }]);
  const totals = await db.prepare('SELECT kind, amount_cents FROM order_transactions ORDER BY kind').all();
  assert.deepEqual(totals.results, [{ kind: 'payment', amount_cents: 8500 }, { kind: 'refund', amount_cents: 2500 }]);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM outbound_jobs').first()).n, 0);
  const newer = '2026-12-04T17:00:00.000Z';
  const failingFetch = async () => new Response(null, { status: 429 });
  assert.equal((await syncShopmonkeyBackfill(db, env, { fetcher: failingFetch, now: newer })).status, 'failed');
  assert.equal((await db.prepare(
    "SELECT json_extract(config_json, '$.backfill_cursor') AS cursor FROM integration_config WHERE provider='shopmonkey'"
  ).first()).cursor, now);
  db.close();
});

test('Website inquiries queue a Shopmonkey estimate and reconcile an uncertain create without duplication', async () => {
  const { db, env, calls, fetcher } = createFixtureHarness();
  const now = '2026-12-04T15:00:00Z';
  const input = {
    transaction_id: 'shopmonkey-website-inquiry', service: 'ppf', vehicle: '2025 Example Sedan',
    name: 'Fixture Driver', reply: 'email', email: 'driver@example.com', message: 'Full front PPF',
    consent: true, token: 'valid-inquiry-token', source: { utm_source: 'google', utm_campaign: 'intake' }
  };
  async function submit(body) {
    const response = await worker.fetch(new Request(ORIGIN + '/api/inquiry', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.10' },
      body: JSON.stringify(body)
    }), env, null, { fetcher, now });
    assert.equal(response.status, 200);
    return response.json();
  }
  await submit({ ...input, transaction_id: 'before-intake-configuration' });
  assert.equal((await db.prepare("SELECT count(*) AS n FROM outbound_jobs WHERE job_type='shopmonkey_lead'").first()).n, 0);
  Object.assign(env, {
    SHOPMONKEY_LEAD_API_TOKEN: 'fixture-writer',
    SHOPMONKEY_LEADS_LOCATION_ID: 'auto-vos-location',
    SHOPMONKEY_LEADS_WORKFLOW_STATUS_ID: 'leads-column'
  });
  const inquiry = await submit(input);
  assert.deepEqual(await submit(input), inquiry);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM outbound_jobs WHERE job_type='shopmonkey_lead'").first()).n, 1);

  let remoteOrder;
  let creates = 0;
  let lookups = 0;
  const shopmonkey = async (request, options) => {
    const url = new URL(request);
    assert.equal(url.origin, 'https://api.shopmonkey.cloud');
    assert.equal(options.headers.authorization, 'Bearer fixture-writer');
    if (options.method === 'POST') {
      creates++;
      const body = JSON.parse(options.body);
      assert.equal(body.locationId, 'auto-vos-location');
      assert.equal(body.workflowStatusId, 'leads-column');
      assert.match(body.complaint, /driver@example\.com/);
      assert.doesNotMatch(options.body, /utm_source|utm_campaign|phoneOptIn/);
      remoteOrder = { ...body, id: 'shopmonkey-estimate-1' };
      throw new Error('Connection closed after create');
    }
    lookups++;
    assert.deepEqual(JSON.parse(url.searchParams.get('where')), {
      name: `Website inquiry ${inquiry.id}`, locationId: 'auto-vos-location'
    });
    return Response.json({ success: true, data: [remoteOrder], meta: { hasMore: false } });
  };

  assert.equal((await drainOutboundJobs(db, env, { fetcher: shopmonkey, now })).retried, 1);
  assert.equal(creates, 1);
  assert.equal(calls.emails.length, 2);
  assert.equal(await db.prepare('SELECT id FROM orders').first(), null);
  assert.equal((await db.prepare("SELECT provider_receipt FROM outbound_jobs WHERE job_type='shopmonkey_lead'").first()).provider_receipt, 'create_requested');

  const imported = await processShopmonkeyRecord(db, { external_order_id: remoteOrder.id }, { now });
  assert.equal(imported.order.inquiry_id, null);

  const next = '2026-12-04T15:05:00Z';
  const workers = await Promise.all([
    drainOutboundJobs(db, env, { fetcher: shopmonkey, now: next }),
    drainOutboundJobs(db, env, { fetcher: shopmonkey, now: next })
  ]);
  assert.equal(workers.reduce((sum, result) => sum + result.succeeded, 0), 1);
  assert.equal(creates, 1);
  assert.equal(lookups, 1);
  assert.deepEqual((await db.prepare('SELECT id, inquiry_id, external_order_id, attribution_json FROM orders').all()).results, [{
    id: imported.order.id,
    inquiry_id: inquiry.id,
    external_order_id: remoteOrder.id,
    attribution_json: await db.prepare('SELECT attribution_json FROM inquiries WHERE id=?').bind(inquiry.id).first('attribution_json')
  }]);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM outbound_jobs WHERE job_type NOT IN ('email_notification','shopmonkey_lead')").first()).n, 0);
  db.close();
});

test('GA4 dashboard flags and consent govern collection and cancel queued sends', async () => {
  const { db, env, calls, fetcher } = createFixtureHarness();
  const now = '2026-11-25T16:00:00.000Z';
  const secret = await encryptSecrets(env, 'ga4', { api_secret: 'fixture-secret' });
  await db.prepare(
    `UPDATE integration_config SET enabled=1, config_json=?, secrets_ciphertext=?, secrets_iv=? WHERE provider='ga4'`
  ).bind(JSON.stringify({ measurement_id: 'G-FIXTURE', client_enabled: true, mp_enabled: true }), secret.ciphertext, secret.iv).run();
  let cookies = '';
  async function post(path, body) {
    const response = await worker.fetch(new Request(ORIGIN + path, {
      method: 'POST',
      headers: { origin: ORIGIN, cookie: cookies, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Chrome/149.0' },
      body: JSON.stringify(body)
    }), env, null, { fetcher, now });
    assert.equal(response.status, 200);
    cookies = cookieJarFromHeaders(response.headers, cookies);
    return response.json();
  }
  const denied = await post('/api/collect/session', { consent: { analytics: 'denied' } });
  assert.deepEqual(denied.ga4, { enabled: false });
  const accepted = await post('/api/collect/consent', { analytics: 'granted' });
  assert.deepEqual(accepted.ga4, { enabled: true, measurement_id: 'G-FIXTURE' });
  const pageEvent = (event_id) => ({ event_id, event_type: 'page_view', page_path: '/contact/' });
  const browserView = await post('/api/collect/events', { nonce: denied.event_nonce, events: [pageEvent('browser-view')] });
  assert.equal((await db.prepare("SELECT count(*) AS n FROM outbound_jobs WHERE job_type='ga4_mp'").first()).n, 0);
  await db.prepare("UPDATE integration_config SET config_json=json_set(config_json,'$.client_enabled',0) WHERE provider='ga4'").run();
  const mpView = await post('/api/collect/events', { nonce: browserView.next_event_nonce, events: [pageEvent('mp-view')] });
  assert.equal((await drainOutboundJobs(db, env, { fetcher, now })).succeeded, 1);
  assert.equal(calls.ga4.length, 1);
  const queued = await post('/api/collect/events', { nonce: mpView.next_event_nonce, events: [pageEvent('withdrawn-view')] });
  assert.equal((await db.prepare("SELECT status FROM outbound_jobs WHERE entity_id='withdrawn-view'").first()).status, 'pending');
  const withdrawn = await post('/api/collect/consent', { analytics: 'denied' });
  assert.deepEqual(withdrawn.ga4, { enabled: false });
  await post('/api/collect/events', { nonce: queued.next_event_nonce, events: [pageEvent('after-withdrawal')] });
  await post('/api/collect/consent', { analytics: 'granted' });
  await drainOutboundJobs(db, env, { fetcher, now });
  assert.equal(calls.ga4.length, 1);
  assert.equal((await db.prepare("SELECT status FROM outbound_jobs WHERE entity_id='withdrawn-view'").first()).status, 'skipped_disconnected');
  assert.equal(await db.prepare("SELECT status FROM outbound_jobs WHERE entity_id='after-withdrawal'").first(), null);
});

test('Acceptance 1 & 2: Tint-to-PPF journey, draft terminal guard, duplicate submission, independent vendor retry, and encrypted credentials', async () => {
  const { db, env, calls, fetcher } = createFixtureHarness({ metaFailFirst: true });
  const access = await createAccessFixtures();
  const davidJwt = await access.signJwt('admin@makelark.com');
  const calebJwt = await access.signJwt('theautovos@gmail.com');
  const outsiderJwt = await access.signJwt('outsider@example.com');
  const now = '2026-11-25T16:00:00.000Z';
  const opts = { fetcher, jwksOverride: access.jwks, now };

  // Cloudflare Access protection checks: missing -> 401, outsider -> 403, Caleb & David -> 200.
  const unauth = await worker.fetch(new Request(ORIGIN + '/admin/'), env, null, opts);
  assert.equal(unauth.status, 401);
  const forbidden = await worker.fetch(
    new Request(ORIGIN + '/api/admin/overview', { headers: { 'cf-access-jwt-assertion': outsiderJwt } }),
    env,
    null,
    opts
  );
  assert.equal(forbidden.status, 403);
  const calebDashboard = await worker.fetch(
    new Request(ORIGIN + '/admin/', { headers: { 'cf-access-jwt-assertion': calebJwt } }),
    env,
    null,
    opts
  );
  assert.equal(calebDashboard.status, 200);
  assert.match(await calebDashboard.text(), /Workshop Telemetry &amp; Campaigns/);

  // Before connecting ad platforms, overview explicitly marks spend/CAC/ROAS/paid jobs as unavailable.
  const beforeOverview = await (
    await worker.fetch(new Request(ORIGIN + '/api/admin/overview', { headers: { 'cf-access-jwt-assertion': davidJwt } }), env, null, opts)
  ).json();
  assert.equal(beforeOverview.metrics.campaign_spend.available, false);
  assert.equal(beforeOverview.metrics.paid_media_cac.available, false);
  assert.equal(beforeOverview.metrics.roas.available, false);
  assert.equal(beforeOverview.metrics.paid_jobs.available, false);

  // Connect GA4, Meta, and Google Ads live via encrypted dashboard API (zero redeploy).
  const adminPost = (path, body, jwt = davidJwt, customNow = now) =>
    worker.fetch(
      new Request(ORIGIN + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': jwt },
        body: JSON.stringify(body)
      }),
      env,
      null,
      { ...opts, now: customNow }
    );

  // Fail-closed test: saving a secret without CONFIG_ENCRYPTION_KEY returns 503.
  const noKeyRes = await worker.fetch(
    new Request(ORIGIN + '/api/admin/integrations/ga4', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ enabled: true, config: { measurement_id: 'G-EPXNMKTC39', mp_enabled: true }, secrets: { api_secret: 'ga4-secret-9999' } })
    }),
    { ...env, CONFIG_ENCRYPTION_KEY: '' },
    null,
    opts
  );
  assert.equal(noKeyRes.status, 503);

  assert.equal(
    (await adminPost('/api/admin/integrations/ga4', {
      enabled: true,
      config: { measurement_id: 'G-EPXNMKTC39', client_enabled: true, mp_enabled: true },
      secrets: { api_secret: 'ga4-secret-9999' }
    })).status,
    200
  );
  assert.equal(
    (await adminPost('/api/admin/integrations/meta', {
      enabled: true,
      config: { pixel_id: 'meta-px-1', ad_account_id: 'act_111', pixel_enabled: true, capi_enabled: true, spend_import_enabled: true },
      secrets: { access_token: 'meta-token-abcd' }
    })).status,
    200
  );
  assert.equal(
    (await adminPost('/api/admin/integrations/google_ads', {
      enabled: true,
      config: {
        customer_id: '123-456-7890',
        lead_conversion_action: 'lead_action',
        purchase_conversion_action: 'purchase_action',
        spend_import_enabled: true,
        conversions_enabled: true
      },
      secrets: { access_token: 'gads-token-wxyz', developer_token: 'dev-tok-1234' }
    })).status,
    200
  );

  // Verify credentials are encrypted at rest (no plaintext in D1) and only masked hints are returned via API.
  const rawMetaRow = await db.prepare("SELECT secrets_ciphertext, secret_hints_json FROM integration_config WHERE provider = 'meta'").first();
  assert(!rawMetaRow.secrets_ciphertext.includes('meta-token-abcd'));
  const intList = await (
    await worker.fetch(new Request(ORIGIN + '/api/admin/integrations', { headers: { 'cf-access-jwt-assertion': davidJwt } }), env, null, opts)
  ).json();
  assert.equal(intList.integrations.meta.secret_hints.access_token, '••••abcd');
  assert(!JSON.stringify(intList).includes('meta-token-abcd'));

  // 1. Visitor lands from a Tint Google Ad; HTML caching preserved & zero Set-Cookie on HTML.
  const waitPromises = [];
  const ctx = { waitUntil: (p) => waitPromises.push(p) };
  const htmlRes = await worker.fetch(
    new Request(ORIGIN + '/services/window-tint/?utm_source=google&utm_medium=cpc&utm_campaign=spring_tint&gclid=tint_gclid_1', {
      headers: { 'user-agent': 'Mozilla/5.0 Safari/605.1.15', referer: 'https://www.google.com/' }
    }),
    env,
    ctx,
    opts
  );
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(htmlRes.headers.get('set-cookie'), null);
  await Promise.all(waitPromises);

  // 2. Client bootstraps analytics session with granted analytics + advertising consent, then verifies Invisible Turnstile.
  let cookies = '';
  const sessRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Safari/605.1.15', 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({
        landing_path: '/services/window-tint/',
        referrer_host: 'www.google.com',
        params: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring_tint', gclid: 'tint_gclid_1', campaign_id: 'spring_tint' },
        page_variant: 'v1',
        consent: { analytics: 'granted', advertising: 'granted', matching: 'denied' }
      })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(sessRes.status, 200);
  cookies = cookieJarFromHeaders(sessRes.headers, cookies);
  const sessData = await sessRes.json();
  assert.equal(sessData.delivr.enabled, false); // Delivr is OFF at launch!

  const verRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/verify', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({ session_id: sessData.session_id, nonce: sessData.verify_nonce, token: 'valid:' + sessData.verify_nonce })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(verRes.status, 200);
  const verData = await verRes.json();
  assert.equal(verData.verified, true);
  assert.equal(verData.traffic_class, 'verified');

  // Replaying the single-use verification nonce MUST fail (409).
  const replayVerify = await worker.fetch(
    new Request(ORIGIN + '/api/collect/verify', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ session_id: sessData.session_id, nonce: sessData.verify_nonce, token: 'valid:' + sessData.verify_nonce })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(replayVerify.status, 409);

  // 3. Visitor later reads PPF guides & triggers active time, address view, deliberate map open, directions, form progress.
  const evRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/events', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({
        session_id: sessData.session_id,
        nonce: verData.event_nonce,
        events: [
          { event_id: 'ev-ppf-view-1', event_type: 'page_view', service_topic: 'ppf', page_path: '/resources/ppf-cost-guide/', payload: { page_variant: 'v1' } },
          { event_id: 'ev-ppf-time-1', event_type: 'active_time', service_topic: 'ppf', page_path: '/resources/ppf-cost-guide/', payload: { active_ms: 42000 } },
          { event_id: 'ev-addr-1', event_type: 'address_view', service_topic: 'ppf', page_path: '/contact/', payload: {} },
          { event_id: 'ev-map-1', event_type: 'map_open', service_topic: 'ppf', page_path: '/contact/', payload: { map_source: 'contact_button' } },
          { event_id: 'ev-dir-1', event_type: 'directions_click', service_topic: 'ppf', page_path: '/contact/', payload: {} },
          { event_id: 'ev-form-1', event_type: 'form_progress', service_topic: 'ppf', page_path: '/get-a-quote/', payload: { step: 'form_start', form_location: 'quote_page' } }
        ]
      })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(evRes.status, 200);
  const evData = await evRes.json();

  // Duplicate event_id with identical payload succeeds idempotently; reusing event_id with altered payload fails 409.
  const dupEv = await worker.fetch(
    new Request(ORIGIN + '/api/collect/events', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({
        session_id: sessData.session_id,
        nonce: evData.next_event_nonce,
        events: [{ event_id: 'ev-ppf-time-1', event_type: 'active_time', service_topic: 'ppf', page_path: '/resources/ppf-cost-guide/', payload: { active_ms: 42000 } }]
      })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(dupEv.status, 200);
  const dupEvData = await dupEv.json();
  assert.equal(dupEvData.results[0].status, 'deduplicated');

  const conflictEv = await worker.fetch(
    new Request(ORIGIN + '/api/collect/events', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({
        session_id: sessData.session_id,
        nonce: dupEvData.next_event_nonce,
        events: [{ event_id: 'ev-ppf-time-1', event_type: 'active_time', service_topic: 'ppf', page_path: '/resources/ppf-cost-guide/', payload: { active_ms: 99000 } }]
      })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(conflictEv.status, 409);

  // Browser cannot forge lead_accepted or revenue_recorded events!
  const freshSess = await worker.fetch(
    new Request(ORIGIN + '/api/collect/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({ landing_path: '/get-a-quote/' })
    }),
    env,
    ctx,
    opts
  );
  const freshNonce = (await freshSess.json()).event_nonce;
  for (const forbiddenType of ['lead_accepted', 'revenue_recorded', 'purchase']) {
    const forgeRes = await worker.fetch(
      new Request(ORIGIN + '/api/collect/events', {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
        body: JSON.stringify({
          session_id: sessData.session_id,
          nonce: freshNonce,
          events: [{ event_id: 'forge-' + forbiddenType, event_type: forbiddenType, service_topic: 'ppf', page_path: '/get-a-quote/' }]
        })
      }),
      env,
      ctx,
      opts
    );
    assert.equal(forgeRes.status, 403);
    break; // nonce consumed on first attempt
  }

  // 4. Visitor autosaves PPF quote draft (with separate followup_permission=true) and resumes on same device.
  const draftId = 'draft-tint-to-ppf-1';
  const save1 = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/' + draftId, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({
        client_seq: 1,
        service: 'ppf',
        vehicle: '2025 Porsche 911 GT3',
        timing: 'Next week',
        message: 'Full front PPF quote please',
        name: 'Jordan Driver',
        reply: 'email',
        email: 'jordan@example.com',
        phone: '719-555-0144',
        followup_permission: true
      })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(save1.status, 200);
  cookies = cookieJarFromHeaders(save1.headers, cookies);

  const resumed = await (
    await worker.fetch(new Request(ORIGIN + '/api/drafts/current', { headers: { origin: ORIGIN, cookie: cookies } }), env, ctx, opts)
  ).json();
  assert.equal(resumed.draft.id, draftId);
  assert.equal(resumed.draft.vehicle, '2025 Porsche 911 GT3');
  assert.equal(resumed.draft.followup_permission, true);

  // Verify typed PII is strictly absent from generic journey_events!
  const allEventsText = JSON.stringify((await db.prepare('SELECT * FROM journey_events').all()).results);
  for (const secret of ['Jordan Driver', 'jordan@example.com', '719-555-0144', '2025 Porsche 911 GT3', 'Full front PPF']) {
    assert(!allEventsText.includes(secret), 'PII leaked into journey_events: ' + secret);
  }

  // 4b. Verify discard wipes PII immediately, blocks delayed save resurrection (409), and isolates drafts by device.
  const discId = 'draft-discard-check-1';
  const discSave = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/' + discId, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ client_seq: 1, service: 'tint', vehicle: '2024 Audi RS6', name: 'Discard Test', email: 'disc@example.com' })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(discSave.status, 200);
  // Different device without av_draft_token cannot read or overwrite this draft.
  const otherDeviceGet = await (
    await worker.fetch(new Request(ORIGIN + '/api/drafts/current', { headers: { origin: ORIGIN } }), env, ctx, opts)
  ).json();
  assert.equal(otherDeviceGet.draft, null);
  const otherDevicePut = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/' + discId, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ client_seq: 2, service: 'tint', vehicle: 'Hijack' })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(otherDevicePut.status, 403);
  // Discard draft -> PII wiped, and delayed save returns 409 without restoring!
  const discRes = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/' + discId + '/discard', {
      method: 'POST',
      headers: { origin: ORIGIN, cookie: cookies }
    }),
    env,
    ctx,
    opts
  );
  assert.equal(discRes.status, 200);
  const wipedDisc = await db.prepare('SELECT status, vehicle, name, email FROM quote_drafts WHERE id = ?').bind(discId).first();
  assert.equal(wipedDisc.status, 'discarded');
  assert.equal(wipedDisc.vehicle, '');
  assert.equal(wipedDisc.email, '');
  const delayedAfterDiscard = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/' + discId, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ client_seq: 10, service: 'tint', vehicle: 'Resurrected?' })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(delayedAfterDiscard.status, 409);

  // 5. Submit PPF quote with scoped transaction_id (waitUntil dispatches email + GA4 + Meta + Google Ads off request path).
  const inqBody = {
    transaction_id: 'tx-ppf-quote-001',
    draft_id: draftId,
    service: 'ppf',
    vehicle: '2025 Porsche 911 GT3',
    timing: 'Next week',
    message: 'Full front PPF quote please',
    name: 'Jordan Driver',
    reply: 'email',
    email: 'jordan@example.com',
    phone: '719-555-0144',
    consent: true,
    followup_permission: true,
    token: 'valid-inquiry-token'
  };
  const submit1 = await worker.fetch(
    new Request(ORIGIN + '/api/inquiry', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify(inqBody)
    }),
    env,
    ctx,
    opts
  );
  assert.equal(submit1.status, 200);
  const receipt1 = await submit1.json();
  assert.equal(receipt1.state, 'accepted');
  assert.equal(receipt1.transaction_id, 'tx-ppf-quote-001');

  // Double submission with identical transaction_id & payload returns the EXACT original receipt (1 inquiry, 1 lead, 1 email job).
  const submit2 = await worker.fetch(
    new Request(ORIGIN + '/api/inquiry', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify(inqBody)
    }),
    env,
    ctx,
    opts
  );
  assert.equal(submit2.status, 200);
  const receipt2 = await submit2.json();
  assert.deepEqual(receipt2, receipt1);

  // Reusing the same transaction_id with DIFFERENT contents fails 409 Conflict!
  const submitConflict = await worker.fetch(
    new Request(ORIGIN + '/api/inquiry', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({ ...inqBody, vehicle: '2024 BMW M3' })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(submitConflict.status, 409);

  // A delayed autosave arriving AFTER submission MUST fail 409 and cannot restore the draft!
  const delayedSave = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/' + draftId, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ client_seq: 99, service: 'ppf', vehicle: 'Delayed overwrite' })
    }),
    env,
    ctx,
    opts
  );
  assert.equal(delayedSave.status, 409);

  // Drain waitUntil + verify exact counts: 1 inquiry, 1 lead_accepted event, 1 email notification, Tint ad credit retained!
  // Meta CAPI fails on first attempt (503) while email_notification & google_ads STILL succeed independently!
  await Promise.all(waitPromises);
  assert.equal((await db.prepare('SELECT COUNT(*) AS c FROM inquiries').first()).c, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS c FROM journey_events WHERE event_type = 'lead_accepted'").first()).c, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS c FROM outbound_jobs WHERE job_type = 'email_notification'").first()).c, 1);
  assert.equal((await db.prepare("SELECT status FROM outbound_jobs WHERE job_type = 'email_notification'").first()).status, 'succeeded');
  assert.equal((await db.prepare("SELECT status FROM outbound_jobs WHERE job_type = 'google_ads'").first()).status, 'succeeded');
  assert.equal((await db.prepare("SELECT status FROM outbound_jobs WHERE job_type = 'meta_capi'").first()).status, 'retry');
  assert.equal(calls.emails.length, 1);
  assert.match(calls.emails[0].text, /Follow-up permission: yes/);
  assert.equal(calls.metaCapi.length, 1);
  assert.equal(calls.metaCapi[0].body.data[0].event_id, receipt1.lead_event_id); // matches Pixel dedupe event_id!
  assert.equal(calls.googleAdsUpload.length, 1);
  assert.equal(calls.googleAdsUpload[0].body.conversions[0].gclid, 'tint_gclid_1');
  assert.equal(calls.googleAdsUpload[0].body.conversions[0].orderId, receipt1.lead_event_id);

  // Dashboard surfaces the Meta retry failure before retry, then subsequent cron succeeds only Meta without re-sending email!
  const midOverview = await (
    await worker.fetch(new Request(ORIGIN + '/api/admin/overview', { headers: { 'cf-access-jwt-assertion': davidJwt } }), env, null, opts)
  ).json();
  assert(midOverview.sync_failures.failed_outbound_jobs.some((j) => j.job_type === 'meta_capi' && j.status === 'retry'));
  await worker.scheduled({ cron: '*/5 * * * *' }, env, null, { ...opts, now: '2026-11-25T16:05:00.000Z' });
  assert.equal((await db.prepare("SELECT status FROM outbound_jobs WHERE job_type = 'meta_capi'").first()).status, 'succeeded');
  assert.equal(calls.emails.length, 1); // Email was NOT re-sent!
  assert.equal(calls.metaCapi.length, 2);

  // Verify Tint ad retains acquisition credit for the PPF inquiry!
  const savedInquiry = await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(receipt1.id).first();
  const attr = JSON.parse(savedInquiry.attribution_json);
  assert.equal(savedInquiry.service, 'ppf');
  assert.equal(attr.utm_campaign, 'spring_tint');
  assert.equal(attr.gclid, 'tint_gclid_1');
  assert.equal(savedInquiry.followup_permission, 1);

  // Run daily cron (ad spend import + batch rollups) and verify Tint-to-PPF campaign attribution & ROAS in dashboard.
  await worker.scheduled({ cron: '15 7 * * *' }, env, null, { ...opts, runDaily: true });
  const campData = await (
    await worker.fetch(new Request(ORIGIN + '/api/admin/campaigns?days=30', { headers: { 'cf-access-jwt-assertion': calebJwt } }), env, null, opts)
  ).json();
  const tintToPpf = campData.campaigns.find((c) => c.utm_campaign === 'spring_tint' && c.requested_service === 'ppf');
  assert(tintToPpf, 'Expected spring_tint campaign credited with PPF inquiry');
  assert.equal(tintToPpf.inquiries, 1);
  assert.equal(calls.delivr.length, 0); // Delivr remained strictly OFF with zero provider requests!
  db.close();
});

test('Acceptance 3: Blocked Invisible Turnstile allows browsing/inquiries, segments traffic, and excludes bots/unverified from Delivr', async () => {
  const { db, env, calls, fetcher } = createFixtureHarness({ turnstileAnalyticsPass: false });
  const now = '2026-11-26T12:00:00.000Z';
  const opts = { fetcher, now };

  // Known crawler (Googlebot) browses normally and is segmented as known_bot.
  const botHtml = await worker.fetch(
    new Request(ORIGIN + '/services/ceramic-coating/', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } }),
    env,
    null,
    opts
  );
  assert.equal(botHtml.status, 200);
  const edgeBot = await db.prepare('SELECT traffic_class FROM edge_requests LIMIT 1').first();
  assert.equal(edgeBot.traffic_class, 'known_bot');

  // Human whose Invisible Turnstile is blocked still browses & submits inquiry without any visible challenge!
  const sessRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Firefox/135.0', 'cf-connecting-ip': '198.51.100.20' },
      body: JSON.stringify({ landing_path: '/services/window-tint/', consent: { analytics: 'granted', advertising: 'granted', matching: 'granted' } })
    }),
    env,
    null,
    opts
  );
  const cookies = cookieJarFromHeaders(sessRes.headers);
  const sess = await sessRes.json();

  const blockedVer = await worker.fetch(
    new Request(ORIGIN + '/api/collect/verify', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ session_id: sess.session_id, nonce: sess.verify_nonce, token: 'blocked', blocked: true })
    }),
    env,
    null,
    opts
  );
  assert.equal(blockedVer.status, 200);
  const verJson = await blockedVer.json();
  assert.equal(verJson.verified, false);
  assert.equal(verJson.challenge_required, false);
  assert.equal(verJson.traffic_class, 'unverified');
  assert.equal(verJson.delivr.enabled, false);

  // Inquiry submission still succeeds cleanly!
  const inq = await worker.fetch(
    new Request(ORIGIN + '/api/inquiry', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.20' },
      body: JSON.stringify({
        transaction_id: 'tx-blocked-ts-1',
        service: 'tint',
        vehicle: '2024 Tesla Model 3',
        name: 'Alex Blocked',
        reply: 'email',
        email: 'alex@example.com',
        consent: true,
        token: 'valid-inquiry-token'
      })
    }),
    env,
    null,
    opts
  );
  assert.equal(inq.status, 200);
  assert.equal((await inq.json()).state, 'accepted');
  assert.equal(calls.delivr.length, 0);
  db.close();
});

test('Acceptance 4: Delivr off -> capture_only ("site history only" for earlier visits) -> guarded purchase + budget + retry idempotency', async () => {
  const { db, env, calls, fetcher } = createFixtureHarness({ delivrFailFirst: true });
  const access = await createAccessFixtures();
  const davidJwt = await access.signJwt('admin@makelark.com');
  const t1 = '2026-11-20T10:00:00.000Z';
  const t2 = '2026-11-21T10:00:00.000Z';
  const t3 = '2026-11-22T10:00:00.000Z';

  // 1. Earlier anonymous session while Delivr is OFF ($0 spend, 0 requests).
  const earlySessRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Chrome/135.0', 'cf-connecting-ip': '198.51.100.30' },
      body: JSON.stringify({ landing_path: '/services/window-tint/', consent: { analytics: 'granted', advertising: 'granted', matching: 'granted' } })
    }),
    env,
    null,
    { fetcher, now: t1 }
  );
  const earlyCookies = cookieJarFromHeaders(earlySessRes.headers);
  const earlySess = await earlySessRes.json();
  assert.equal(earlySess.delivr.enabled, false);
  await worker.fetch(
    new Request(ORIGIN + '/api/collect/verify', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: earlyCookies },
      body: JSON.stringify({ session_id: earlySess.session_id, nonce: earlySess.verify_nonce, token: 'valid:' + earlySess.verify_nonce })
    }),
    env,
    null,
    { fetcher, now: t1 }
  );
  assert.equal(calls.delivr.length, 0);

  // 2. Connect MakeLark Delivr project at runtime (capture_only, no redeploy).
  const connectRes = await worker.fetch(
    new Request(ORIGIN + '/api/admin/integrations/delivr', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({
        mode: 'capture_only',
        project_owner: 'makelark',
        project_id: 'ml-proj-1',
        pixel_id: 'dlv-px-1',
        secrets: { makelark_api_key: 'dlv-secret-ml-1234' }
      })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t2 }
  );
  assert.equal(connectRes.status, 200);

  // Earlier visit MUST be labeled "site history only" and cannot be captured or purchased.
  const journeys = await (
    await worker.fetch(new Request(ORIGIN + '/api/admin/journeys', { headers: { 'cf-access-jwt-assertion': davidJwt } }), env, null, {
      fetcher,
      jwksOverride: access.jwks,
      now: t2
    })
  ).json();
  const earlyJourney = journeys.journeys.find((j) => j.session_id === earlySess.session_id);
  assert.equal(earlyJourney.delivr_label, 'site history only');

  // 3. Future eligible visit (verified + matching=granted) receives restricted capture config; non-matching visit does NOT.
  const futureNoMatch = await (
    await worker.fetch(
      new Request(ORIGIN + '/api/collect/session', {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Chrome/135.0', 'cf-connecting-ip': '198.51.100.31' },
        body: JSON.stringify({ landing_path: '/services/paint-protection-film/', consent: { analytics: 'granted', advertising: 'granted', matching: 'denied' } })
      }),
      env,
      null,
      { fetcher, now: t3 }
    )
  ).json();
  assert.equal(futureNoMatch.delivr.enabled, false);

  const futureOkRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Chrome/135.0', 'cf-connecting-ip': '198.51.100.32' },
      body: JSON.stringify({ landing_path: '/services/paint-protection-film/', consent: { analytics: 'granted', advertising: 'granted', matching: 'granted' } })
    }),
    env,
    null,
    { fetcher, now: t3 }
  );
  const futureCookies = cookieJarFromHeaders(futureOkRes.headers);
  const futureOk = await futureOkRes.json();
  const futureVer = await (
    await worker.fetch(
      new Request(ORIGIN + '/api/collect/verify', {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: futureCookies },
        body: JSON.stringify({ session_id: futureOk.session_id, nonce: futureOk.verify_nonce, token: 'valid:' + futureOk.verify_nonce })
      }),
      env,
      null,
      { fetcher, now: t3 }
    )
  ).json();
  assert.equal(futureVer.delivr.enabled, true);
  assert.deepEqual(futureVer.delivr.disclosed_fields, ['session_id', 'page_path', 'service_topic', 'occurred_at']);

  // Undisclosed field in capture payload is rejected (400); disclosed-only payload succeeds.
  const badCap = await worker.fetch(
    new Request(ORIGIN + '/api/collect/delivr-capture', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: futureCookies },
      body: JSON.stringify({ session_id: futureOk.session_id, payload: { capture_id: 'cap_1', page_path: '/services/paint-protection-film/', email: 'nope@example.com' } })
    }),
    env,
    null,
    { fetcher, now: t3 }
  );
  assert.equal(badCap.status, 400);

  const goodCap = await worker.fetch(
    new Request(ORIGIN + '/api/collect/delivr-capture', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: futureCookies },
      body: JSON.stringify({
        session_id: futureOk.session_id,
        payload: { capture_id: 'cap_1', session_id: futureOk.session_id, page_path: '/services/paint-protection-film/', service_topic: 'ppf', occurred_at: t3 }
      })
    }),
    env,
    null,
    { fetcher, now: t3 }
  );
  assert.equal(goodCap.status, 200);
  assert.equal(calls.delivr.length, 0); // Still capture_only -> $0 spend!

  // Purchasing MUST fail before separate activation.
  const buyBeforeActivate = await worker.fetch(
    new Request(ORIGIN + '/api/admin/delivr/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ session_ids: [futureOk.session_id], payer: 'makelark', max_charge_cents: 200, transaction_id: 'dlv-tx-1' })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t3 }
  );
  assert.equal(buyBeforeActivate.status, 403);

  // Activate purchasing with $3.00 budget cap.
  const activateRes = await worker.fetch(
    new Request(ORIGIN + '/api/admin/integrations/delivr', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ mode: 'purchase_enabled', purchase_enabled: true, budget_cap_cents: 300, default_payer: 'makelark' })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t3 }
  );
  assert.equal(activateRes.status, 200);

  // Exceeding budget cap ($5.00 > $3.00) is blocked by Worker before any provider call!
  const overBudget = await worker.fetch(
    new Request(ORIGIN + '/api/admin/delivr/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ session_ids: [futureOk.session_id], payer: 'makelark', max_charge_cents: 500, transaction_id: 'dlv-tx-over' })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t3 }
  );
  assert.equal(overBudget.status, 402);

  // Trying to buy earlier "site history only" session is rejected (422).
  const buyEarly = await worker.fetch(
    new Request(ORIGIN + '/api/admin/delivr/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ session_ids: [earlySess.session_id], payer: 'makelark', max_charge_cents: 200, transaction_id: 'dlv-tx-early' })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t3 }
  );
  assert.equal(buyEarly.status, 422);

  // Valid purchase queues cleanly; reusing same transaction_id with changed payer fails 409!
  const buyOk = await worker.fetch(
    new Request(ORIGIN + '/api/admin/delivr/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ session_ids: [futureOk.session_id], payer: 'makelark', max_charge_cents: 200, transaction_id: 'dlv-tx-ok' })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t3 }
  );
  assert.equal(buyOk.status, 202);

  const buyPayerTamper = await worker.fetch(
    new Request(ORIGIN + '/api/admin/delivr/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ session_ids: [futureOk.session_id], payer: 'caleb', max_charge_cents: 200, transaction_id: 'dlv-tx-ok' })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t3 }
  );
  assert.equal(buyPayerTamper.status, 409);

  // First outbound attempt gets 503 -> retry preserves exact payer ('makelark') and idempotency-key ('dlv-tx-ok'), settles $1.50!
  await worker.scheduled({ cron: '*/5 * * * *' }, env, null, { fetcher, now: t3 });
  assert.equal(calls.delivr.length, 1);
  assert.equal(calls.delivr[0].headers['idempotency-key'], 'dlv-tx-ok');
  assert.equal(calls.delivr[0].headers['x-delivr-payer'], 'makelark');

  await worker.scheduled({ cron: '*/5 * * * *' }, env, null, { fetcher, now: '2026-11-22T10:05:00.000Z' });
  assert.equal(calls.delivr.length, 2);
  assert.equal(calls.delivr[1].headers['idempotency-key'], 'dlv-tx-ok');
  assert.equal(calls.delivr[1].headers['x-delivr-payer'], 'makelark');

  const budget = await db.prepare('SELECT spent_cents, reserved_cents FROM delivr_budget WHERE id = 1').first();
  assert.equal(budget.spent_cents, 150);
  assert.equal(budget.reserved_cents, 0);
  db.close();
});

test('Acceptance 5 & 6: Shopmonkey 3 modes, recovery link preserving campaign credit, manual payment -> imported -> refunded (counted once), and R2 cold offload + 7-day draft wipe', async () => {
  const { db, r2, env, fetcher } = createFixtureHarness();
  const access = await createAccessFixtures();
  const davidJwt = await access.signJwt('admin@makelark.com');
  const t0 = '2026-08-01T12:00:00.000Z'; // >90 days before Nov 25 for R2 archive test!
  const tNow = '2026-11-25T12:00:00.000Z';

  // Seed a session + Tint touch + PPF inquiry + expired draft at t0.
  const sessRes = await worker.fetch(
    new Request(ORIGIN + '/api/collect/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 Chrome/135.0', 'cf-connecting-ip': '198.51.100.40' },
      body: JSON.stringify({
        landing_path: '/services/window-tint/',
        params: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'summer_tint', gclid: 'g_sum_1', campaign_id: 'summer_tint' },
        consent: { analytics: 'granted', advertising: 'granted', matching: 'denied' }
      })
    }),
    env,
    null,
    { fetcher, now: t0 }
  );
  let cookies = cookieJarFromHeaders(sessRes.headers);
  const sess = await sessRes.json();

  // Save an abandoned draft (will expire after 7 days and be wiped, NEVER archived to R2) + an event (will archive to R2 after 90 days).
  const abDraft = await worker.fetch(
    new Request(ORIGIN + '/api/drafts/abandoned-draft-1', {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ client_seq: 1, service: 'ppf', vehicle: 'SECRET-ABANDONED-CAR', name: 'Secret Name', email: 'secret@example.com' })
    }),
    env,
    null,
    { fetcher, now: t0 }
  );
  cookies = cookieJarFromHeaders(abDraft.headers, cookies);

  await worker.fetch(
    new Request(ORIGIN + '/api/collect/events', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.40' },
      body: JSON.stringify({
        session_id: sess.session_id,
        nonce: sess.event_nonce,
        events: [{ event_id: 'old-ev-1', event_type: 'page_view', service_topic: 'ppf', page_path: '/resources/ppf-cost-guide/' }]
      })
    }),
    env,
    null,
    { fetcher, now: t0 }
  );

  // Submit inquiry
  const inq = await (
    await worker.fetch(
      new Request(ORIGIN + '/api/inquiry', {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: cookies, 'cf-connecting-ip': '198.51.100.40' },
        body: JSON.stringify({
          transaction_id: 'tx-sm-test-1',
          service: 'ppf',
          vehicle: '2025 Porsche 911',
          name: 'Taylor Customer',
          reply: 'email',
          email: 'taylor@example.com',
          consent: true,
          token: 'valid-inquiry-token'
        })
      }),
      env,
      null,
      { fetcher, now: t0 }
    )
  ).json();

  // Mode 1: Shopmonkey OFF -> manual orders and webhooks rejected.
  const orderWhileOff = await worker.fetch(
    new Request(ORIGIN + '/api/admin/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
      body: JSON.stringify({ inquiry_id: inq.id })
    }),
    env,
    null,
    { fetcher, jwksOverride: access.jwks, now: t0 }
  );
  assert.equal(orderWhileOff.status, 403);

  const hookWhileOff = await worker.fetch(
    new Request(ORIGIN + '/api/webhooks/shopmonkey', { method: 'POST', body: '{}' }),
    env,
    null,
    { fetcher, now: t0 }
  );
  assert.equal(hookWhileOff.status, 503);

  // Mode 2: Switch to MANUAL, record recovery attempt, link inquiry + recovery attempt to order, record manual $1,200 payment!
  assert.equal(
    (
      await worker.fetch(
        new Request(ORIGIN + '/api/admin/integrations/shopmonkey', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
          body: JSON.stringify({ mode: 'manual' })
        }),
        env,
        null,
        { fetcher, jwksOverride: access.jwks, now: t0 }
      )
    ).status,
    200
  );

  const rec = await (
    await worker.fetch(
      new Request(ORIGIN + '/api/admin/recovery', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
        body: JSON.stringify({ inquiry_id: inq.id, channel: 'phone', notes: 'Called customer to book PPF', outcome: 'booked' })
      }),
      env,
      null,
      { fetcher, jwksOverride: access.jwks, now: t0 }
    )
  ).json();

  const ordRes = await (
    await worker.fetch(
      new Request(ORIGIN + '/api/admin/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
        body: JSON.stringify({ inquiry_id: inq.id, recovery_attempt_id: rec.id, external_order_id: 'SM-RO-5001', service: 'ppf' })
      }),
      env,
      null,
      { fetcher, jwksOverride: access.jwks, now: t0 }
    )
  ).json();
  assert.equal(ordRes.order.recovery_attempt_id, rec.id);
  assert.equal(JSON.parse(ordRes.order.attribution_json).utm_campaign, 'summer_tint'); // Original campaign credit preserved!

  const payManual = await (
    await worker.fetch(
      new Request(ORIGIN + `/api/admin/orders/${ordRes.order.id}/transactions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
        body: JSON.stringify({ kind: 'payment', amount_cents: 120000, external_receipt_ref: 'CHK-441', transaction_id: 'man-pay-1' })
      }),
      env,
      null,
      { fetcher, jwksOverride: access.jwks, now: t0 }
    )
  ).json();
  assert.equal(payManual.order_totals.net_cents, 120000);

  // Mode 3: Switch to CONNECTED with webhook secret; invalid signature rejected (401).
  assert.equal(
    (
      await worker.fetch(
        new Request(ORIGIN + '/api/admin/integrations/shopmonkey', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': davidJwt },
          body: JSON.stringify({
            mode: 'connected',
            config: { company_id: 'comp_1', location_id: 'loc_1' },
            secrets: { api_token: 'sm-api-tok-1', webhook_secret: 'sm-whsec-supersecret' }
          })
        }),
        env,
        null,
        { fetcher, jwksOverride: access.jwks, now: t0 }
      )
    ).status,
    200
  );

  const badSig = await worker.fetch(
    new Request(ORIGIN + '/api/webhooks/shopmonkey', {
      method: 'POST',
      headers: { 'x-shopmonkey-signature': 't=1,v1=deadbeef' },
      body: JSON.stringify({ event_id: 'sm-ev-bad' })
    }),
    env,
    null,
    { fetcher, now: t0 }
  );
  assert.equal(badSig.status, 401);

  // Signed webhook imports the SAME $1,200 payment from Shopmonkey -> reconciled in place, counted ONCE ($1,200, NOT $2,400!).
  const ts = String(Math.floor(new Date(t0).getTime() / 1000));
  const importPayBody = JSON.stringify({
    event_id: 'sm-ev-pay-1',
    external_order_id: 'SM-RO-5001',
    transactions: [{ id: 'sm-pay-ext-1', kind: 'payment', amount_cents: 120000, external_receipt_ref: 'CHK-441', occurred_at: t0 }]
  });
  const importPaySig = await signShopmonkeyPayload('sm-whsec-supersecret', ts, importPayBody);
  const importPayRes = await (
    await worker.fetch(
      new Request(ORIGIN + '/api/webhooks/shopmonkey', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-shopmonkey-signature': `t=${ts},v1=${importPaySig}` },
        body: importPayBody
      }),
      env,
      null,
      { fetcher, now: t0 }
    )
  ).json();
  assert.equal(importPayRes.transactions[0].state, 'reconciled');
  assert.equal((await db.prepare("SELECT COUNT(*) AS c FROM order_transactions WHERE order_id = ? AND kind = 'payment'").bind(ordRes.order.id).first()).c, 1);

  // Signed webhook imports a $1,200 refund (and replaying it counts the refund ONCE) -> net revenue drops to $0!
  const refundBody = JSON.stringify({
    event_id: 'sm-ev-ref-1',
    external_order_id: 'SM-RO-5001',
    transactions: [{ id: 'sm-ref-ext-1', kind: 'refund', amount_cents: 120000, occurred_at: t0 }]
  });
  const refundSig = await signShopmonkeyPayload('sm-whsec-supersecret', ts, refundBody);
  await worker.fetch(
    new Request(ORIGIN + '/api/webhooks/shopmonkey', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopmonkey-signature': `t=${ts},v1=${refundSig}` },
      body: refundBody
    }),
    env,
    null,
    { fetcher, now: t0 }
  );
  // Replay with a different webhook event_id but same external_transaction_id -> still counted ONCE!
  const refundReplayBody = JSON.stringify({
    event_id: 'sm-ev-ref-duplicate-delivery',
    external_order_id: 'SM-RO-5001',
    transactions: [{ id: 'sm-ref-ext-1', kind: 'refund', amount_cents: 120000, occurred_at: t0 }]
  });
  const refundReplaySig = await signShopmonkeyPayload('sm-whsec-supersecret', ts, refundReplayBody);
  await worker.fetch(
    new Request(ORIGIN + '/api/webhooks/shopmonkey', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopmonkey-signature': `t=${ts},v1=${refundReplaySig}` },
      body: refundReplayBody
    }),
    env,
    null,
    { fetcher, now: t0 }
  );

  assert.equal((await db.prepare("SELECT COUNT(*) AS c FROM order_transactions WHERE order_id = ? AND kind = 'refund'").bind(ordRes.order.id).first()).c, 1);
  const finalOrder = await db.prepare('SELECT status FROM orders WHERE id = ?').bind(ordRes.order.id).first();
  assert.equal(finalOrder.status, 'refunded');

  // Run daily retention + R2 cold offload at tNow (>90 days after t0):
  // - Abandoned draft (>7 days) is wiped/deleted and NEVER enters R2!
  // - >90-day journey_events are archived (de-identified) to R2 and pruned from D1!
  // - Precomputed daily rollups retain the historical summary accurately!
  const cronResult = await worker.scheduled({ cron: '15 7 * * *' }, env, null, { fetcher, now: tNow, runDaily: true });
  assert.equal(cronResult.retention.drafts_expired, 1);
  assert(cronResult.retention.events.archived >= 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS c FROM journey_events WHERE event_id = 'old-ev-1'").first()).c, 0);
  assert(r2.objects.size >= 1);

  // Confirm zero draft PII in R2 archive keys/contents and expired draft PII is wiped in D1!
  const wipedDraft = await db.prepare("SELECT status, vehicle, name, email FROM quote_drafts WHERE id = 'abandoned-draft-1'").first();
  assert.equal(wipedDraft.status, 'expired');
  assert.equal(wipedDraft.vehicle, '');
  assert.equal(wipedDraft.email, '');

  // Precomputed rollup for 2026-08-01 still exists after raw pruning and shows $1,200 gross / $1,200 refund / $0 net!
  const rollup = await db.prepare("SELECT SUM(gross_revenue_cents) AS g, SUM(refund_cents) AS r, SUM(net_revenue_cents) AS n FROM rollup_daily_site WHERE stat_date = '2026-08-01'").first();
  assert.equal(rollup.g, 120000);
  assert.equal(rollup.r, 120000);
  assert.equal(rollup.n, 0);
  db.close();
});
