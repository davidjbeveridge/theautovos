// Acceptance tests for Phase B:
// 1. Multi-channel Campaign Control Plane (Paid Search, Paid Social, Organic Social, Content, GBP, Print/QR)
//    + automatic UTM / handoff kit + automatic matching of incoming touches, inquiries & orders
// 2. Retroactive Historical Matching & Backfill (preview + apply + rollup/timeseries recomputation)
// 3. Tier 3 Paid Ad Authoring & Publishing to Meta Marketing API & Google Ads API
//    (dry-run preview, PAUSED default, explicit ACTIVE opt-in, scoped idempotency, auto external_campaign_id rule, remote pause/resume)
// 4. Redesigned Dashboard UI (/admin/, /admin/app.css, /admin/charts.js, /admin/app.js)
//    (Cloudflare Access gate, valid JS syntax, SVG charts, collapsed <details> tables, safety <dialog>, QR generator)

import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../server/worker.mjs';
import { createTestD1 } from './helpers/d1-sqlite-shim.mjs';

const ORIGIN = 'https://theautovos.com';
const AES_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

function makeEnv(db, extra = {}) {
  return {
    DB: db,
    SITE_ORIGIN: ORIGIN,
    CONFIG_ENCRYPTION_KEY: AES_KEY,
    TURNSTILE_SECRET: 'turnstile-inquiry-secret',
    ANALYTICS_TURNSTILE_SECRET: 'turnstile-invisible-secret',
    RESEND_API_KEY: 're_test_key',
    MAIL_FROM: 'inquiries@theautovos.com',
    CF_ACCESS_TEAM_DOMAIN: 'makelark.cloudflareaccess.com',
    CF_ACCESS_AUD: 'aud-test-autovos',
    INQUIRY_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response('<html><body>ok</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }) },
    ...extra
  };
}

function adminOpts(extra = {}) {
  return {
    verifyAccessJwt: async () => ({ email: 'theautovos@gmail.com', sub: 'caleb-owner' }),
    ...extra
  };
}

async function adminReq(env, method, path, body = null, extraOpts = {}) {
  const headers = { 'cf-access-jwt-assertion': 'valid.jwt.token' };
  if (body !== null) headers['content-type'] = 'application/json';
  const req = new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const res = await worker.fetch(req, env, null, adminOpts(extraOpts));
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, data };
}

test('Campaign Control Plane: multi-channel CRUD, auto tracking kit, and auto-matching of new touches -> inquiries -> orders', async () => {
  const db = createTestD1();
  const env = makeEnv(db);
  const t0 = '2026-06-10T15:00:00.000Z';

  // Enable Shopmonkey manual mode so we can link an order and verify cross-service campaign revenue.
  await adminReq(env, 'POST', '/api/admin/integrations/shopmonkey', { mode: 'manual' }, { now: t0 });

  // 1. Create an Organic Social campaign and a Print/QR campaign with manual spend.
  const socialRes = await adminReq(
    env,
    'POST',
    '/api/admin/managed-campaigns',
    {
      name: 'June Porsche PPF Reel',
      channel_type: 'organic_social',
      target_service: 'ppf',
      landing_path: '/services/paint-protection-film/',
      manual_spend_cents: 15000,
      notes: 'Instagram reel showcasing full-front XPEL stealth install'
    },
    { now: t0 }
  );
  assert.equal(socialRes.status, 201);
  const camp = socialRes.data.campaign;
  assert.equal(camp.channel_type, 'organic_social');
  assert.equal(camp.utm_source, 'instagram');
  assert.equal(camp.utm_medium, 'social');
  assert.equal(camp.utm_campaign, 'june_porsche_ppf_reel');
  assert.ok(camp.tracking_kit.tracked_url.includes('utm_campaign=june_porsche_ppf_reel'));
  assert.ok(camp.tracking_kit.meta_url_tags.includes('campaign_id={{campaign.id}}'));
  assert.ok(camp.tracking_kit.google_final_url_suffix.includes('campaign_id={campaignid}'));
  assert.equal(camp.rules.length, 1);
  assert.equal(camp.rules[0].rule_type, 'utm_campaign');

  const qrRes = await adminReq(
    env,
    'POST',
    '/api/admin/managed-campaigns',
    {
      name: 'Showroom Counter Flyer QR',
      channel_type: 'print_qr',
      target_service: 'tint',
      manual_spend_cents: 8000
    },
    { now: t0 }
  );
  assert.equal(qrRes.status, 201);
  assert.equal(qrRes.data.campaign.utm_source, 'print');
  assert.equal(qrRes.data.campaign.utm_medium, 'qr');

  // 2. Simulate a verified visitor arriving via the Organic Social tracked link and requesting a Ceramic quote (cross-service!).
  const fetcher = async (url) => {
    if (String(url).includes('turnstile')) {
      return new Response(JSON.stringify({ success: true, hostname: 'theautovos.com', action: 'inquiry' }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: 'resend-1' }), { status: 200 });
  };

  const bootRes = await worker.fetch(
    new Request(`${ORIGIN}/api/collect/session`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0 Safari/537.36'
      },
      body: JSON.stringify({
        landing_path: '/services/paint-protection-film/',
        params: { utm_source: 'instagram', utm_medium: 'social', utm_campaign: 'june_porsche_ppf_reel' },
        consent: { analytics: 'granted', advertising: 'denied', matching: 'denied' }
      })
    }),
    env,
    null,
    { fetcher, now: t0 }
  );
  assert.equal(bootRes.status, 200);
  const cookies = bootRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  const inqRes = await worker.fetch(
    new Request(`${ORIGIN}/api/inquiry`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10', cookie: cookies },
      body: JSON.stringify({
        transaction_id: 'tx-social-inq-1',
        token: 'turnstile-ok',
        name: 'Jordan Miles',
        service: 'ceramic',
        reply: 'email',
        email: 'jordan@example.com',
        vehicle: '2024 Porsche 911 GTS',
        consent: true
      })
    }),
    env,
    null,
    { fetcher, now: '2026-06-10T15:10:00.000Z' }
  );
  assert.equal(inqRes.status, 200);
  const inqBody = await inqRes.json();

  // Verify managed_campaign_id propagated to touch and inquiry!
  const inqRow = await db.prepare('SELECT managed_campaign_id FROM inquiries WHERE id = ?').bind(inqBody.id).first();
  assert.equal(inqRow.managed_campaign_id, camp.id);

  // Link order and record $1,500 payment -> verify order inherits managed_campaign_id & campaign ROAS = 10.0x!
  const ordRes = await adminReq(
    env,
    'POST',
    '/api/admin/orders',
    { inquiry_id: inqBody.id, customer_name: 'Jordan Miles', vehicle: '2024 Porsche 911 GTS', service: 'ceramic' },
    { now: '2026-06-11T16:00:00.000Z' }
  );
  assert.equal(ordRes.status, 201);
  assert.equal(ordRes.data.order.managed_campaign_id, camp.id);

  const payRes = await adminReq(
    env,
    'POST',
    `/api/admin/orders/${ordRes.data.order.id}/transactions`,
    { kind: 'payment', amount_cents: 150000, transaction_id: 'tx-pay-social-1' },
    { now: '2026-06-11T18:00:00.000Z' }
  );
  assert.equal(payRes.status, 201);

  const listRes = await adminReq(env, 'GET', '/api/admin/managed-campaigns?days=30', null, { now: '2026-06-12T12:00:00.000Z' });
  const updatedCamp = listRes.data.campaigns.find((c) => c.id === camp.id);
  assert.equal(updatedCamp.metrics.visits, 1);
  assert.equal(updatedCamp.metrics.inquiries, 1);
  assert.equal(updatedCamp.metrics.paid_jobs, 1);
  assert.equal(updatedCamp.metrics.net_revenue_cents, 150000);
  assert.equal(updatedCamp.metrics.spend_cents, 15000);
  assert.equal(updatedCamp.metrics.roas, 10);
  assert.deepEqual(updatedCamp.metrics.service_breakdown, { ceramic: 1 });

  db.close();
});

test('Retroactive Campaign Backfill: previews and links pre-existing historical touches, ad spend, inquiries & orders', async () => {
  const db = createTestD1();
  const env = makeEnv(db);
  const tOld = '2026-05-15T14:00:00.000Z';
  const tNow = '2026-06-01T12:00:00.000Z';

  // Seed historical records BEFORE any managed campaign exists.
  await db.batch([
    db
      .prepare(
        `INSERT INTO attribution_touches (
          touch_id, visitor_id, session_id, occurred_at, stat_date, landing_path, referrer_host,
          utm_source, utm_medium, utm_campaign, campaign_id, platform, page_variant, is_direct, traffic_class, eligible
        ) VALUES ('touch-hist-1', 'v-hist-1', 's-hist-1', ?, '2026-05-15', '/services/window-tint/', 'l.instagram.com',
          'meta', 'paid_social', 'legacy_spring_tint', 'meta_camp_999', 'meta', 'default', 0, 'verified', 1)`
      )
      .bind(tOld),
    db
      .prepare(
        `INSERT INTO ad_campaign_daily (platform, account_id, campaign_id, campaign_name, stat_date, spend_cents, impressions, clicks, synced_at)
         VALUES ('meta', 'act_1', 'meta_camp_999', 'Legacy Spring Tint', '2026-05-15', 45000, 12000, 310, ?)`
      )
      .bind(tOld),
    db
      .prepare(
        `INSERT INTO inquiries (
          id, transaction_id, session_id, visitor_id, service, vehicle, name, reply, email,
          reply_consent, attributed_touch_id, attribution_json, traffic_class, stat_date, created_at
        ) VALUES ('inq-hist-1', 'tx-hist-1', 's-hist-1', 'v-hist-1', 'tint', '2023 BMW M3', 'Alex Chen', 'email', 'alex@example.com',
          1, 'touch-hist-1', ?, 'verified', '2026-05-15', ?)`
      )
      .bind(JSON.stringify({ platform: 'meta', utm_campaign: 'legacy_spring_tint', campaign_id: 'meta_camp_999' }), tOld),
    db
      .prepare(
        `INSERT INTO orders (
          id, external_source, inquiry_id, attributed_touch_id, attribution_json, status, customer_name, vehicle, service, stat_date, created_at, updated_at
        ) VALUES ('ord-hist-1', 'manual', 'inq-hist-1', 'touch-hist-1', ?, 'paid', 'Alex Chen', '2023 BMW M3', 'tint', '2026-05-15', ?, ?)`
      )
      .bind(JSON.stringify({ platform: 'meta', utm_campaign: 'legacy_spring_tint', campaign_id: 'meta_camp_999' }), tOld, tOld),
    db
      .prepare(
        `INSERT INTO order_transactions (
          id, order_id, kind, amount_cents, currency, occurred_at, stat_date, source, status, recorded_by, created_at
        ) VALUES ('tx-hist-pay-1', 'ord-hist-1', 'payment', 90000, 'USD', ?, '2026-05-15', 'manual', 'posted', 'theautovos@gmail.com', ?)`
      )
      .bind(tOld, tOld)
  ]);

  // Create managed campaign retroactively with matching UTM + external_campaign_id rule.
  const createRes = await adminReq(
    env,
    'POST',
    '/api/admin/managed-campaigns',
    {
      name: 'Retroactive Spring Tint',
      channel_type: 'paid_social',
      target_service: 'tint',
      utm_campaign: 'legacy_spring_tint',
      rules: [{ rule_type: 'external_campaign_id', match_value: 'meta_camp_999' }]
    },
    { now: tNow }
  );
  assert.equal(createRes.status, 201);
  const campId = createRes.data.campaign.id;

  // 1. Preview first (must NOT mutate DB yet).
  const previewRes = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/backfill`,
    { preview: true },
    { now: tNow }
  );
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.data.backfill.preview, true);
  assert.equal(previewRes.data.backfill.matched_touches, 1);
  assert.equal(previewRes.data.backfill.matched_spend_rows, 1);
  assert.equal(previewRes.data.backfill.matched_spend_cents, 45000);
  assert.equal(previewRes.data.backfill.matched_inquiries, 1);
  assert.equal(previewRes.data.backfill.matched_orders, 1);

  const beforeTouch = await db.prepare('SELECT managed_campaign_id FROM attribution_touches WHERE touch_id = ?').bind('touch-hist-1').first();
  assert.equal(beforeTouch.managed_campaign_id, null);

  // 2. Apply backfill -> links all 4 tables and recomputes rollups + timeseries!
  const applyRes = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/backfill`,
    { preview: false },
    { now: tNow }
  );
  assert.equal(applyRes.status, 200);
  assert.equal(applyRes.data.backfill.preview, false);

  const afterTouch = await db.prepare('SELECT managed_campaign_id FROM attribution_touches WHERE touch_id = ?').bind('touch-hist-1').first();
  const afterOrder = await db.prepare('SELECT managed_campaign_id FROM orders WHERE id = ?').bind('ord-hist-1').first();
  assert.equal(afterTouch.managed_campaign_id, campId);
  assert.equal(afterOrder.managed_campaign_id, campId);

  const detailRes = await adminReq(env, 'GET', `/api/admin/managed-campaigns/${campId}?days=30`, null, { now: tNow });
  assert.equal(detailRes.data.campaign.metrics.api_spend_cents, 45000);
  assert.equal(detailRes.data.campaign.metrics.net_revenue_cents, 90000);
  assert.equal(detailRes.data.campaign.metrics.roas, 2);

  const tsRes = await adminReq(env, 'GET', '/api/admin/timeseries?days=30', null, { now: tNow });
  assert.equal(tsRes.status, 200);
  const may15 = tsRes.data.series.find((d) => d.stat_date === '2026-05-15');
  assert.equal(may15.inquiries, 1);
  assert.equal(may15.spend_cents, 45000);
  assert.equal(may15.net_revenue_cents, 90000);

  db.close();
});

test('Tier 3 Ad Publishing: Meta & Google Ads dry-run, PAUSED default, scoped idempotency, auto rule binding, and remote pause/resume', async () => {
  const db = createTestD1();
  const env = makeEnv(db);
  const t0 = '2026-06-15T15:00:00.000Z';

  // Configure Meta & Google Ads encrypted credentials in DB.
  await adminReq(
    env,
    'POST',
    '/api/admin/integrations/meta',
    {
      enabled: true,
      config: { pixel_id: 'pix_1', ad_account_id: 'act_777', page_id: 'page_555', spend_import_enabled: true },
      secrets: { access_token: 'meta-secret-token-xyz' }
    },
    { now: t0 }
  );
  await adminReq(
    env,
    'POST',
    '/api/admin/integrations/google_ads',
    {
      enabled: true,
      config: { customer_id: '123-456-7890', spend_import_enabled: true },
      secrets: { access_token: 'gads-oauth-token', developer_token: 'gads-dev-token' }
    },
    { now: t0 }
  );

  const createRes = await adminReq(
    env,
    'POST',
    '/api/admin/managed-campaigns',
    {
      name: 'Summer Ceramic Tint Push',
      channel_type: 'paid_social',
      target_service: 'tint',
      landing_path: '/services/window-tint/',
      budget_cents: 4000
    },
    { now: t0 }
  );
  const campId = createRes.data.campaign.id;

  // 1. Meta Dry Run (makes zero external HTTP calls)
  let externalCalls = [];
  const mockFetcher = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(init.body) : {};
    externalCalls.push({ url: u, body });
    if (u.endsWith('/campaigns')) return new Response(JSON.stringify({ id: 'meta_camp_101' }), { status: 200 });
    if (u.endsWith('/adsets')) return new Response(JSON.stringify({ id: 'meta_adset_202' }), { status: 200 });
    if (u.endsWith('/adcreatives')) return new Response(JSON.stringify({ id: 'meta_creative_303' }), { status: 200 });
    if (u.endsWith('/ads')) return new Response(JSON.stringify({ id: 'meta_ad_404' }), { status: 200 });
    if (u.endsWith('/meta_camp_101')) return new Response(JSON.stringify({ success: true }), { status: 200 });
    if (u.includes('/campaignBudgets:mutate')) return new Response(JSON.stringify({ results: [{ resourceName: 'customers/1234567890/campaignBudgets/b1' }] }), { status: 200 });
    if (u.includes('/campaigns:mutate')) return new Response(JSON.stringify({ results: [{ resourceName: 'customers/1234567890/campaigns/g_camp_888' }] }), { status: 200 });
    if (u.includes('/campaignCriteria:mutate')) return new Response(JSON.stringify({ results: [{ resourceName: 'customers/1234567890/campaignCriteria/c1' }] }), { status: 200 });
    if (u.includes('/adGroups:mutate')) return new Response(JSON.stringify({ results: [{ resourceName: 'customers/1234567890/adGroups/ag1' }] }), { status: 200 });
    if (u.includes('/adGroupCriteria:mutate')) return new Response(JSON.stringify({ results: [{ resourceName: 'customers/1234567890/adGroupCriteria/k1' }] }), { status: 200 });
    if (u.includes('/adGroupAds:mutate')) return new Response(JSON.stringify({ results: [{ resourceName: 'customers/1234567890/adGroupAds/ad1' }] }), { status: 200 });
    return new Response(JSON.stringify({ error: { message: 'unexpected url ' + u } }), { status: 500 });
  };

  const dryRes = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/publish`,
    { platform: 'meta', dry_run: true, daily_budget_cents: 3500 },
    { fetcher: mockFetcher, now: t0 }
  );
  assert.equal(dryRes.status, 200);
  assert.equal(dryRes.data.dry_run, true);
  assert.equal(dryRes.data.spec.status, 'PAUSED');
  assert.equal(externalCalls.length, 0);

  // 2. Meta Live Push: even if launch_status is ACTIVE without confirm_live_spend=true, MUST default to PAUSED!
  const metaPayload = {
    platform: 'meta',
    objective: 'OUTCOME_LEADS',
    daily_budget_cents: 3500,
    launch_status: 'ACTIVE',
    confirm_live_spend: false,
    transaction_id: 'tx-meta-push-1',
    targeting: { radius_miles: 20, interests: ['Porsche', 'Tesla'] },
    creative: { headline: 'Colorado Springs Ceramic Tint', primary_text: 'Stay cool all summer.' }
  };
  const metaPush = await adminReq(env, 'POST', `/api/admin/managed-campaigns/${campId}/publish`, metaPayload, {
    fetcher: mockFetcher,
    now: t0
  });
  assert.equal(metaPush.status, 201);
  assert.equal(metaPush.data.channel_status, 'paused');
  assert.equal(metaPush.data.external_campaign_id, 'meta_camp_101');
  assert.equal(externalCalls.length, 4);
  assert.equal(externalCalls[0].body.status, 'PAUSED');
  assert.ok(externalCalls[2].body.url_tags.includes('utm_campaign=summer_ceramic_tint_push'));

  // 3. Scoped Idempotency: exact retry replays original receipt with ZERO extra Meta API calls!
  const replay = await adminReq(env, 'POST', `/api/admin/managed-campaigns/${campId}/publish`, metaPayload, {
    fetcher: mockFetcher,
    now: t0
  });
  assert.equal(replay.status, 201);
  assert.equal(replay.data.replayed, true);
  assert.equal(replay.data.external_campaign_id, 'meta_camp_101');
  assert.equal(externalCalls.length, 4);

  // Conflict check: same transaction_id with different budget -> 409!
  const conflict = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/publish`,
    { ...metaPayload, daily_budget_cents: 9900 },
    { fetcher: mockFetcher, now: t0 }
  );
  assert.equal(conflict.status, 409);

  // Auto-bound external_campaign_id rule check
  const detailAfterMeta = await adminReq(env, 'GET', `/api/admin/managed-campaigns/${campId}`, null, { now: t0 });
  assert.ok(detailAfterMeta.data.campaign.rules.some((r) => r.rule_type === 'external_campaign_id' && r.match_value === 'meta_camp_101'));

  // 4. Remote Resume on Meta channel
  const resumeRes = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/channels/${metaPush.data.channel_id}/status`,
    { action: 'resume' },
    { fetcher: mockFetcher, now: t0 }
  );
  assert.equal(resumeRes.status, 200);
  assert.equal(resumeRes.data.channel_status, 'active');

  // 5. Google Ads Full 6-step Push with explicit ACTIVE confirmation!
  externalCalls = [];
  const gadsPush = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/publish`,
    {
      platform: 'google_ads',
      advertising_channel: 'SEARCH',
      daily_budget_cents: 4500,
      launch_status: 'ACTIVE',
      confirm_live_spend: true,
      transaction_id: 'tx-gads-push-1',
      targeting: {
        radius_miles: 25,
        cpc_bid_cents: 350,
        keywords: [{ text: 'window tint colorado springs', match_type: 'PHRASE' }],
        negative_keywords: ['diy']
      },
      creative: {
        headlines: ['Colorado Springs Tint', 'Auto Vos XPEL', 'Request Quote'],
        descriptions: ['Ceramic window tint by appointment.', 'Clean edges and clear pricing.']
      }
    },
    { fetcher: mockFetcher, now: t0 }
  );
  assert.equal(gadsPush.status, 201);
  assert.equal(gadsPush.data.channel_status, 'active');
  assert.equal(gadsPush.data.external_campaign_id, 'g_camp_888');
  assert.equal(externalCalls.length, 6);
  assert.equal(externalCalls[1].body.operations[0].create.status, 'ENABLED');
  assert.ok(externalCalls[1].body.operations[0].create.finalUrlSuffix.includes('utm_campaign=summer_ceramic_tint_push'));

  // Remote Pause on Google Ads channel
  const pauseGads = await adminReq(
    env,
    'POST',
    `/api/admin/managed-campaigns/${campId}/channels/${gadsPush.data.channel_id}/status`,
    { action: 'pause' },
    { fetcher: mockFetcher, now: t0 }
  );
  assert.equal(pauseGads.status, 200);
  assert.equal(pauseGads.data.channel_status, 'paused');

  db.close();
});

test('Redesigned Dashboard Assets: Access protection, chart-first markup, collapsed <details>, modal <dialog>, and valid JS + QR code generation', async () => {
  const db = createTestD1();
  const env = makeEnv(db);

  // Unauthenticated request to /admin/ and /admin/charts.js must fail closed (401).
  const unauthHtml = await worker.fetch(new Request(`${ORIGIN}/admin/`), env, null, {});
  assert.equal(unauthHtml.status, 401);
  const unauthCharts = await worker.fetch(new Request(`${ORIGIN}/admin/charts.js`), env, null, {});
  assert.equal(unauthCharts.status, 401);

  // Authenticated assets return 200 with noindex + nosniff + DENY headers.
  const htmlRes = await adminReq(env, 'GET', '/admin/');
  assert.equal(htmlRes.status, 200);
  assert.ok(htmlRes.headers.get('x-robots-tag').includes('noindex'));
  assert.ok(htmlRes.data.includes('/site/tokens.css'));
  assert.ok(htmlRes.data.includes('/admin/charts.js'));
  assert.ok(htmlRes.data.includes('id="tab-campaigns" aria-controls="panel-campaigns" aria-selected="true"'));
  assert.ok(htmlRes.data.includes('id="campaign-comparison-chart"'));
  assert.ok(htmlRes.data.includes('<details class="adm-data-drawer">'));
  assert.ok(htmlRes.data.includes('<dialog id="publish-dialog"'));
  assert.ok(htmlRes.data.includes('id="pub-confirm-live"'));

  const cssRes = await adminReq(env, 'GET', '/admin/app.css');
  assert.equal(cssRes.status, 200);
  assert.ok(cssRes.data.includes('--av-color-ink'));
  assert.ok(cssRes.data.includes('@container (width < 640px)'));

  const chartsRes = await adminReq(env, 'GET', '/admin/charts.js');
  assert.equal(chartsRes.status, 200);
  // Syntax check + execute QR generator in a minimal sandboxed window shim!
  const win = {};
  new Function('window', 'document', chartsRes.data)(win, {});
  assert.equal(typeof win.AVCharts.renderQrSvgString, 'function');
  const qrSvg = win.AVCharts.renderQrSvgString('https://theautovos.com/services/window-tint/?utm_source=print&utm_medium=qr&utm_campaign=showroom');
  assert.ok(qrSvg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(qrSvg.includes('<path d="M'));

  const appJsRes = await adminReq(env, 'GET', '/admin/app.js');
  assert.equal(appJsRes.status, 200);
  // Verify app.js parses with zero syntax errors.
  assert.doesNotThrow(() => new Function(appJsRes.data));

  db.close();
});
