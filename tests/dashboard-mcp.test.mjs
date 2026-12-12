import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import worker from '../server/worker.mjs';
import { chatgptPermissionsPath } from '../server/admin-connections.mjs';
import { dashboardActions, matchDashboardAction } from '../server/admin-routes.mjs';
import { presets } from '../server/admin-scopes.mjs';
import { createTestD1 } from './helpers/d1-sqlite-shim.mjs';

const origin = 'https://theautovos.com';
const now = '2026-12-04T17:00:00.000Z';
const david = 'admin@makelark.com';
const caleb = 'theautovos@gmail.com';

function setup(t, fetcher = () => { throw new Error('Unexpected provider request'); }) {
  const db = createTestD1();
  t.after(() => db.close());
  const env = {
    DB: db, SITE_ORIGIN: origin, CF_ACCESS_TEAM_DOMAIN: 'makelark.cloudflareaccess.com',
    CF_ACCESS_AUD: 'test-aud', CF_ACCESS_POLICY_TOKEN: 'fixture',
    CF_ACCESS_ACCOUNT_ID: 'a'.repeat(32), CF_ACCESS_APP_ID: '50705235-ac71-4d4a-a179-c1b33aa201dc'
  };
  const send = (path, init, options = {}) => worker.fetch(new Request(origin + path, init), env, null, {
    now, verifyAccessJwt: async (email) => ({ email }), fetcher, ...options
  });
  const admin = (path, body, email = david) => send('/api/admin/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'cf-access-jwt-assertion': email, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const rpc = (token, method, params, extraHeaders = {}) => send('/mcp', {
    method: 'POST', headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'content-type': 'application/json', accept: 'application/json, text/event-stream', ...extraHeaders
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  const tool = async (token, name, args) => (await (await rpc(token, 'tools/call', { name, arguments: args })).json());
  const issue = async (label, scopes, email = david) => {
    const response = await admin('mcp-tokens', { label, scopes }, email);
    assert.equal(response.status, 201);
    return response.json();
  };
  return { admin, db, env, issue, rpc, send, tool };
}

test('the served dashboard script registers controls and starts fetching data', async (t) => {
  const { send } = setup(t);
  assert.equal((await send('/admin/app.js')).status, 401);
  const headers = { 'cf-access-jwt-assertion': caleb };
  const page = await (await send('/admin/', { headers })).text();
  const script = await send('/admin/app.js', { headers });
  assert.equal(script.status, 200);

  const controls = new Map();
  const getElementById = (id) => {
    assert.ok(page.includes('id="' + id + '"'), 'Missing dashboard element ' + id);
    if (!controls.has(id)) controls.set(id, new EventTarget());
    return controls.get(id);
  };
  const requests = [];
  runInNewContext(await script.text(), {
    document: {
      getElementById,
      querySelector: (selector) => getElementById(selector.slice(1)),
      querySelectorAll: () => []
    },
    location: { origin },
    fetch: async (path) => {
      requests.push(path);
      return Response.json({ error: 'Test fixture' }, { status: 503 });
    }
  }, { filename: 'admin/app.js' });
  assert.ok(requests.includes('/api/admin/overview?days=30'));

  requests.length = 0;
  getElementById('refresh-btn').dispatchEvent(new Event('click'));
  assert.ok(requests.includes('/api/admin/overview?days=30'));
});

test('the dashboard ChatGPT guide serves its screenshot only after Access sign-in', async (t) => {
  const { env, send } = setup(t);
  const bytes = await readFile(new URL('../server/assets/chatgpt-permissions.webp', import.meta.url));
  let assetRequests = 0;
  env.ASSETS = { fetch: async (request) => {
    assetRequests++;
    assert.equal(new URL(request.url).pathname, chatgptPermissionsPath);
    return new Response(request.method === 'HEAD' ? null : bytes, { headers: { 'content-type': 'image/webp' } });
  }};
  assert.equal((await send(chatgptPermissionsPath)).status, 401);
  assert.equal(assetRequests, 0);
  const headers = { 'cf-access-jwt-assertion': caleb };
  const page = await send('/admin/', { headers });
  const html = await page.text();
  assert.ok(html.includes('ChatGPT on the web') && html.includes('ChatGPT desktop app'));
  assert.ok(html.includes('src="' + chatgptPermissionsPath + '"'));
  const screenshot = await send(chatgptPermissionsPath, { headers });
  assert.equal(screenshot.status, 200);
  assert.equal(screenshot.headers.get('content-type'), 'image/webp');
  assert.equal(screenshot.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await screenshot.arrayBuffer()), bytes);
  const head = await send(chatgptPermissionsPath, { method: 'HEAD', headers });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('MCP uses a shared action registry and filters authenticated discovery and data', async (t) => {
  const { admin, db, issue, rpc, send, tool } = setup(t);
  assert.equal(new Set(dashboardActions.map((action) => action.name)).size, dashboardActions.length);
  for (const action of dashboardActions) {
    const path = action.template.replaceAll(/:([a-z_]+)/g, (_, key) => key === 'provider' ? 'meta' : 'placeholder-id');
    assert.equal(matchDashboardAction(action.method, path, action.fixed || {}).route.name, action.name);
  }

  const unauthenticated = await rpc(null, 'initialize', { protocolVersion: '2025-11-25' }, { 'cf-access-jwt-assertion': david });
  assert.equal(unauthenticated.status, 401);
  assert.match(unauthenticated.headers.get('www-authenticate'), /oauth-protected-resource\/mcp/);
  assert.equal((await rpc('avm_' + 'x'.repeat(43), 'tools/list')).status, 401);
  assert.equal((await send('/mcp?token=ignored')).status, 401);

  const { token } = await issue('Analytics', presets.analytics.scopes);
  assert.equal((await rpc(token, 'tools/list', {}, { origin: 'https://unauthorized.example' })).status, 403);
  const list = await (await rpc(token, 'tools/list')).json();
  assert.ok(list.result.tools.some((tool) => tool.name === 'get_analytics_overview'));
  assert.ok(list.result.tools.every((tool) => tool.annotations.readOnlyHint));
  assert.ok(!list.result.tools.some((tool) => tool.name === 'get_journey'));
  assert.equal((await tool(token, 'list_orders')).error.code, -32602);
  assert.equal((await tool(token, 'get_analytics_overview', { days: 400 })).error.code, -32602);
  const data = (await tool(token, 'get_analytics_overview', { days: 7 })).result.structuredContent;
  assert.equal(data.window_days, 7);
  assert.ok(data.metrics.visits);
  assert.ok(!('integrations' in data));
  assert.ok(!('sync_failures' in data));
  const ui = list.result.tools.find((tool) => tool.name === 'get_analytics_overview')._meta.ui;
  const resource = await (await rpc(token, 'resources/read', { uri: ui.resourceUri })).json();
  assert.equal(resource.result.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(resource.result.contents[0].text, /ui\/notifications\/tool-result/);
  assert.equal((await send('/api/admin/overview', { headers: { authorization: 'Bearer ' + token } })).status, 401);

  const { token: all } = await issue('Admin', presets.admin.scopes);
  assert.equal((await (await rpc(all, 'tools/list')).json()).result.tools.length, dashboardActions.length);
  const managed = await tool(all, 'create_managed_campaign', { name: 'Fixture campaign' });
  assert.equal(managed.result.structuredContent.campaign.name, 'Fixture campaign');
  const id = managed.result.structuredContent.campaign.id;
  const dashboard = await (await admin('managed-campaigns/' + id)).json();
  assert.equal(dashboard.campaign.name, 'Fixture campaign');
  assert.equal((await tool(token, 'preview_campaign_publish', { campaign_id: id, platform: 'meta' })).result.isError, undefined);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS count FROM campaign_publish_runs').get().count, 0);
  assert.equal((await tool(all, 'publish_campaign', { campaign_id: id, platform: 'meta', transaction_id: 'publish-fixture-123', launch_status: 'ACTIVE', confirmed: true })).error.code, -32602);
  assert.equal((await tool(all, 'purchase_delivr_profiles', { session_ids: ['session-fixture'], payer: 'caleb', max_charge_cents: 100, transaction_id: 'test-purchase', confirmed: true })).result.structuredContent.code, 'purchase_not_enabled');
  const { token: config } = await issue('Configuration', presets.configuration.scopes);
  const denied = await tool(config, 'update_integration', { provider: 'delivr', mode: 'purchase_enabled', budget_cap_cents: 500 });
  assert.equal(denied.result.structuredContent.status, 403);
});

test('tokens are account-bound, reveal once and can be revoked by another administrator', async (t) => {
  const { db, admin, issue, rpc, tool } = setup(t);
  const { token, connection } = await issue('Delegating', ['tokens:create', 'analytics:read']);
  const metadata = await (await admin('mcp-tokens', undefined, caleb)).text();
  assert.ok(!metadata.includes(token));
  assert.ok(!metadata.includes('access_hash'));
  assert.notEqual(db.sqlite.prepare('SELECT access_hash FROM mcp_grants WHERE id = ?').get(connection.id).access_hash, token);
  assert.equal((await tool(token, 'request_mcp_token', { label: 'Escalation', scopes: presets.admin.scopes })).result.structuredContent.status, 403);

  const pending = (await tool(token, 'request_mcp_token', { label: 'Another browser', scopes: ['analytics:read'] })).result.structuredContent;
  assert.ok(!pending.token);
  assert.ok(pending.claim_path);
  const claim = 'mcp-tokens/' + pending.connection.id + '/claim';
  assert.equal((await admin(claim, {}, caleb)).status, 404);
  const [first, second] = await Promise.all([admin(claim, {}), admin(claim, {})]);
  assert.deepEqual([first.status, second.status].sort(), [200, 404]);
  const child = await (first.ok ? first : second).json();
  assert.equal((await rpc(child.token, 'tools/list')).status, 200);
  assert.equal((await admin('mcp-tokens/' + child.connection.id + '/revoke', {}, caleb)).status, 200);
  assert.equal((await rpc(child.token, 'tools/list')).status, 401);
  assert.equal((await rpc(token, 'tools/list')).status, 200);
});

test('access invitations only activate the requested email after Cloudflare confirms', async (t) => {
  let providerHealthy = false;
  const calls = [];
  const candidate = 'new-admin@example.test';
  const { admin, issue, tool } = setup(t, async (url, init = {}) => {
    calls.push([url, init.method || 'GET']);
    if (!init.method) return Response.json({ success: true, result: [] });
    assert.deepEqual(JSON.parse(init.body).include, [{ email: { email: candidate } }]);
    return Response.json({ success: providerHealthy }, { status: providerHealthy ? 201 : 503 });
  });
  const { token } = await issue('Invitations', ['users:write', 'users:read']);
  assert.equal((await admin('me', undefined, candidate)).status, 403);
  assert.equal((await tool(token, 'add_dashboard_user', { email: candidate })).error.code, -32602);
  assert.equal(calls.length, 0);
  assert.equal((await tool(token, 'add_dashboard_user', { email: candidate, confirmed: true })).result.structuredContent.status, 502);
  assert.equal((await admin('me', undefined, candidate)).status, 403);
  assert.equal((await tool(token, 'list_dashboard_users')).result.structuredContent.users.find((user) => user.email === candidate).ready, false);
  providerHealthy = true;
  assert.equal((await tool(token, 'add_dashboard_user', { email: candidate, confirmed: true })).result.structuredContent.status, 201);
  assert.equal((await admin('me', undefined, candidate)).status, 200);
  assert.equal((await admin('me', undefined, 'someone-else@example.test')).status, 403);
  assert.equal((await admin('users', { email: candidate })).status, 200);
  assert.equal(calls.length, 4);
});

for (const clientType of ['ChatGPT', 'Gemini']) {
  test(clientType + ' OAuth requires Access, exact callbacks and PKCE', async (t) => {
    const { admin, db, rpc, send } = setup(t);
    const metadata = await (await send('/.well-known/oauth-authorization-server')).json();
    const path = (key) => new URL(metadata[key]).pathname;
    const gemini = clientType === 'Gemini';
    const redirect = gemini ? 'https://oauth-redirect.googleusercontent.com/r/auto-vos' : 'https://chatgpt.com/connector/oauth/test-connection';
    const register = (redirect_uri) => send(path('registration_endpoint'), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        redirect_uris: gemini && redirect_uri === redirect ? [redirect_uri, ...['test', 'sandbox'].flatMap((stage) =>
          ['r', 'a'].map((mode) => 'https://oauth-redirect-' + stage + '.googleusercontent.com/' + mode + '/auto-vos')),
          'https://oauth-redirect.googleusercontent.com/a/auto-vos'] : [redirect_uri],
        token_endpoint_auth_method: gemini ? 'client_secret_post' : 'none'
      })
    });
    assert.equal((await register('https://chatgpt.com.example.test/connector/oauth/test')).status, 400);
    const client = await (await register(redirect)).json();
    const verifier = 't'.repeat(64);
    const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(verifier))).toString('base64url');
    const fields = {
      client_id: client.client_id, response_type: 'code', redirect_uri: redirect, code_challenge: challenge,
      code_challenge_method: 'S256', state: 'state-fixture', resource: origin + '/mcp', scope: 'dashboard'
    };
    const authorization = path('authorization_endpoint');
    const authGet = authorization + '?' + new URLSearchParams(fields);
    assert.equal((await send(authGet)).status, 401);
    const accessHeaders = { 'cf-access-jwt-assertion': caleb };
    const page = await send(authGet, { headers: accessHeaders });
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes('Connect ' + clientType + ' to Auto Vos'));
    const authPost = (requestOrigin, overrides = {}) => send(authorization, {
      method: 'POST', headers: { ...accessHeaders, origin: requestOrigin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...fields, decision: 'allow', preset: 'read_only', ...overrides })
    });
    assert.equal((await authPost('https://example.test')).status, 403);
    assert.equal((await authPost(origin, { redirect_uri: redirect + '-wrong' })).status, 400);
    const response = await authPost(origin);
    assert.equal(response.status, 303);
    const callback = new URL(response.headers.get('location'));
    assert.equal(callback.searchParams.get('state'), fields.state);
    assert.equal(callback.searchParams.get('iss'), origin);
    const exchange = (params) => send(path('token_endpoint'), {
      method: 'POST', body: new URLSearchParams({ client_id: client.client_id, resource: origin + '/mcp',
        ...(gemini ? { client_secret: client.client_secret } : {}), ...params })
    });
    const codeFields = { grant_type: 'authorization_code', code: callback.searchParams.get('code'), code_verifier: verifier, redirect_uri: redirect };
    assert.equal((await exchange({ ...codeFields, code_verifier: 'b'.repeat(64) })).status, 400);
    assert.equal((await exchange({ ...codeFields, resource: origin + '/wrong' })).status, 400);
    if (gemini) assert.equal((await exchange({ ...codeFields, client_secret: 'invalid' })).status, 400);
    const [first, second] = await Promise.all([exchange(codeFields), exchange(codeFields)]);
    assert.deepEqual([first.status, second.status].sort(), [200, 400]);
    const issued = await (first.ok ? first : second).json();
    assert.equal((await rpc(issued.access_token, 'tools/list')).status, 200);
    const next = await exchange({ grant_type: 'refresh_token', refresh_token: issued.refresh_token });
    assert.equal(next.status, 200);
    const rotated = await next.json();
    assert.equal((await rpc(issued.access_token, 'tools/list')).status, gemini ? 200 : 401);
    assert.equal((await rpc(rotated.access_token, 'tools/list')).status, 200);
    if (gemini) {
      assert.equal(rotated.refresh_token, issued.refresh_token);
      const another = await (await exchange({ grant_type: 'refresh_token', refresh_token: issued.refresh_token })).json();
      assert.equal((await rpc(another.access_token, 'tools/list')).status, 200);
      assert.equal((await rpc(rotated.access_token, 'tools/list')).status, 200);
    } else {
      assert.equal((await exchange({ grant_type: 'refresh_token', refresh_token: issued.refresh_token })).status, 400);
    }
    const id = db.sqlite.prepare("SELECT id FROM mcp_grants WHERE kind = 'oauth'").get().id;
    assert.equal((await admin('mcp-tokens/' + id + '/revoke', {})).status, 200);
    assert.equal((await rpc(rotated.access_token, 'tools/list')).status, 401);
    assert.equal((await exchange({ grant_type: 'refresh_token', refresh_token: rotated.refresh_token })).status, 400);
  });
}
