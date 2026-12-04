import { resolveDashboardOperator } from './access.mjs';
import { presets, scopes, selectedScopes } from './admin-scopes.mjs';
import { jsonResponse, readBoundedJson, readBoundedText } from './db.mjs';
import { later, mintOauthGrant, randomSecret, secretHash } from './mcp-grants.mjs';

export const authorizePath = '/admin/mcp/authorize';
export const protectedResourcePath = '/.well-known/oauth-protected-resource/mcp';
const issuerPath = '/.well-known/oauth-authorization-server';
const tokenPath = '/mcp/oauth/token';
const registrationPath = '/mcp/oauth/register';
const authMethods = ['none', 'client_secret_post', 'client_secret_basic'];
const geminiCallbacks = ['oauth-redirect', 'oauth-redirect-test', 'oauth-redirect-sandbox']
  .map((subdomain) => 'https://' + subdomain + '.googleusercontent.com');
const authorizationScope = 'dashboard';
const secretPattern = /^[\w-]{43}$/;
const verifierPattern = /^[a-zA-Z0-9._~-]{43,128}$/;
const headers = { 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' };
const oauthJson = (status, data) => jsonResponse(status, data, headers);
const oauthError = (error, description, status = 400) => oauthJson(status, { error, error_description: description });
const htmlHeaders = {
  ...headers, 'cache-control': 'no-store', 'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff'
};

function siteOrigin(request, env) {
  return new URL(env.SITE_ORIGIN || request.url).origin;
}

function redirectLabel(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password || url.hash || url.search || url.href !== value) return null;
  if (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.port) return 'Local MCP client';
  if (url.origin === 'https://chatgpt.com' &&
      (url.pathname === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[\w-]+$/.test(url.pathname))) return 'ChatGPT';
  if (url.origin === 'https://claude.ai' && url.pathname === '/api/mcp/auth_callback') return 'Claude';
  if (geminiCallbacks.includes(url.origin) && /^\/[ra]\/[a-zA-Z0-9._~-]+$/.test(url.pathname)) return 'Gemini';
  return null;
}

async function registeredClient(db, id, now) {
  if (typeof id !== 'string' || !/^[\w-]{36}$/.test(id)) return null;
  return db.prepare(`SELECT c.id, c.label, c.redirect_uris_json, a.auth_method, a.secret_hash
    FROM mcp_oauth_clients c LEFT JOIN mcp_oauth_client_auth a ON a.client_id = c.id
    WHERE c.id = ? AND c.expires_at > ?`)
    .bind(id, now).first();
}

async function registerClient(request, db, now) {
  let input;
  try { input = await readBoundedJson(request, 8192); } catch { return oauthError('invalid_client_metadata', 'Send JSON client metadata.'); }
  const uris = input?.redirect_uris;
  const label = Array.isArray(uris) && uris.length > 0 ? redirectLabel(uris[0]) : null;
  if (!label || uris.length > 8 || uris.some((uri) => redirectLabel(uri) !== label)) {
    return oauthError('invalid_redirect_uri', 'Use a supported ChatGPT, Claude, Gemini or local client callback.');
  }
  const method = input.token_endpoint_auth_method ?? 'none';
  if ((input.grant_types && (!Array.isArray(input.grant_types) ||
       !input.grant_types.includes('authorization_code') ||
       input.grant_types.some((type) => !['authorization_code', 'refresh_token'].includes(type)))) ||
      (input.response_types && (!Array.isArray(input.response_types) ||
       input.response_types.length !== 1 || input.response_types[0] !== 'code')) ||
      !authMethods.includes(method)) {
    return oauthError('invalid_client_metadata', 'Use an authorization-code client with PKCE.');
  }
  const id = crypto.randomUUID();
  const expiresAt = later(now, 365 * 86400);
  const secret = method === 'none' ? null : randomSecret();
  const statements = [db.prepare('INSERT INTO mcp_oauth_clients (id, label, redirect_uris_json, expires_at) VALUES (?, ?, ?, ?)')
    .bind(id, label, JSON.stringify(uris), expiresAt)];
  if (secret) statements.push(db.prepare('INSERT INTO mcp_oauth_client_auth (client_id, auth_method, secret_hash) VALUES (?, ?, ?)')
    .bind(id, method, await secretHash(secret)));
  await db.batch(statements);
  return oauthJson(201, {
    client_id: id, client_id_issued_at: Math.floor(Date.parse(now) / 1000), client_name: label,
    redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    token_endpoint_auth_method: method, scope: authorizationScope,
    ...(secret ? { client_secret: secret, client_secret_expires_at: Math.floor(Date.parse(expiresAt) / 1000) } : {})
  });
}

async function readForm(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')) throw new Error('form required');
  return new URLSearchParams(await readBoundedText(request, 8192));
}

function validResource(value, origin) {
  return !value || value === origin + '/mcp';
}

async function authenticateClient(request, db, fields, now) {
  const auth = request.headers.get('authorization');
  let id = fields.get('client_id');
  let secret = fields.get('client_secret');
  let method = secret === null ? 'none' : 'client_secret_post';
  if (auth) {
    const encoded = auth.match(/^Basic ([a-zA-Z0-9+/=]{1,256})$/i)?.[1];
    if (!encoded || secret !== null) return null;
    let decoded;
    try { decoded = atob(encoded); } catch { return null; }
    const separator = decoded.indexOf(':');
    if (separator === -1 || (id !== null && id !== decoded.slice(0, separator))) return null;
    id = decoded.slice(0, separator);
    secret = decoded.slice(separator + 1);
    method = 'client_secret_basic';
  }
  const client = await registeredClient(db, id, now);
  if (!client || (client.auth_method || 'none') !== method) return null;
  if (method !== 'none' && (!secretPattern.test(secret) || await secretHash(secret) !== client.secret_hash)) return null;
  return client;
}

async function exchangeToken(request, env, origin, now) {
  let fields;
  try { fields = await readForm(request); } catch { return oauthError('invalid_request', 'Send an encoded token request.'); }
  const db = env.DB;
  const client = await authenticateClient(request, db, fields, now);
  if (!client) return oauthError('invalid_client', 'Invalid client credentials.');
  if (!validResource(fields.get('resource'), origin)) return oauthError('invalid_target', 'Select the Auto Vos MCP endpoint.');
  const grantType = fields.get('grant_type');
  let grant;
  let hash;
  if (grantType === 'authorization_code') {
    const code = fields.get('code') || '';
    const verifier = fields.get('code_verifier') || '';
    if (!secretPattern.test(code) || !verifierPattern.test(verifier)) return oauthError('invalid_grant', 'Invalid code or PKCE verifier.');
    hash = await secretHash(code);
    grant = await db.prepare(`SELECT owner_email, scopes_json FROM mcp_oauth_codes
      WHERE code_hash = ? AND client_id = ? AND redirect_uri = ? AND challenge = ? AND expires_at > ?`)
      .bind(hash, client.id, fields.get('redirect_uri'), await secretHash(verifier), now).first();
  } else if (grantType === 'refresh_token') {
    const refresh = fields.get('refresh_token') || '';
    if (!/^avr_[\w-]{43}$/.test(refresh)) return oauthError('invalid_grant', 'Invalid refresh token.');
    hash = await secretHash(refresh);
    grant = await db.prepare(`SELECT owner_email, scopes_json FROM mcp_grants
      WHERE refresh_hash = ? AND client_id = ? AND revoked_at IS NULL AND refresh_expires_at > ?`)
      .bind(hash, client.id, now).first();
  } else {
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }
  if (!grant || !await resolveDashboardOperator(grant.owner_email, env)) {
    return oauthError('invalid_grant', 'The connection is expired, invalid or revoked.');
  }
  if (fields.get('scope') && fields.get('scope') !== authorizationScope) return oauthError('invalid_scope', 'Only dashboard scope is supported.');
  const tokens = await mintOauthGrant(db, {
    email: grant.owner_email, label: client.label, clientId: client.id,
    permissions: JSON.parse(grant.scopes_json), now,
    ...(grantType === 'authorization_code' ? { codeHash: hash } : {
      refreshHash: hash,
      // Google Account Linking keeps the refresh credential it received on first consent.
      persistentRefresh: client.label === 'Gemini' ? fields.get('refresh_token') : null
    })
  });
  return tokens ? oauthJson(200, tokens) : oauthError('invalid_grant', 'This code or refresh token has already been used.');
}

const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function consentPage(client, fields, operator) {
  const preserved = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope']
    .map((name) => '<input type="hidden" name="' + name + '" value="' + escape(fields.get(name) || '') + '">').join('');
  const options = Object.entries(presets).map(([id, preset]) =>
    '<option value="' + id + '">' + escape(preset.label) + '</option>').join('');
  const permissions = Object.values(presets).map((preset) =>
    '<dt>' + escape(preset.label) + '</dt><dd>' + escape(preset.scopes.map((scope) => scopes[scope]).join(', ')) + '</dd>').join('');
  const callbackOrigin = new URL(fields.get('redirect_uri')).origin;
  const policy = htmlHeaders['content-security-policy'] + ' ' + callbackOrigin;
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Connect to Auto Vos</title><link rel="stylesheet" href="/site/tokens.css"><link rel="stylesheet" href="/admin/app.css">
    <body><main class="adm-card-glass adm-consent"><div class="adm-card-body">
      <h1>Connect ${escape(client.label)} to Auto Vos</h1><p>Signed in as ${escape(operator.email)}.</p>
      <form action="${authorizePath}" method="post">
        ${preserved}<label for="preset">Permissions</label> <select id="preset" name="preset">${options}</select>
        <details><summary>What each preset allows</summary><dl>${permissions}</dl></details>
        <div class="adm-dialog-actions"><button class="adm-btn" name="decision" value="deny">Cancel</button>
        <button class="adm-btn adm-btn--blue" name="decision" value="allow">Connect</button></div>
      </form></div></main></body></html>`, { headers: { ...htmlHeaders, 'content-security-policy': policy } });
}

export async function authorizeMcp(request, env, operator, { now }) {
  const url = new URL(request.url);
  const origin = siteOrigin(request, env);
  if (!env.DB || url.origin !== origin) return oauthError('invalid_request', 'Use the canonical dashboard.');
  if (!['GET', 'POST'].includes(request.method)) return oauthError('invalid_request', 'Use GET or POST.', 405);
  if (request.method === 'POST' && request.headers.get('origin') !== origin) {
    return oauthError('invalid_request', 'Open the authorization page from the dashboard.', 403);
  }
  let fields;
  try { fields = request.method === 'GET' ? url.searchParams : await readForm(request); }
  catch { return oauthError('invalid_request', 'Invalid authorization form.'); }
  const client = await registeredClient(env.DB, fields.get('client_id'), now);
  const redirect = fields.get('redirect_uri');
  if (!client || !JSON.parse(client.redirect_uris_json).includes(redirect)) return oauthError('invalid_request', 'Invalid client or redirect URI.');
  const state = fields.get('state') || '';
  if (fields.get('response_type') !== 'code' || fields.get('code_challenge_method') !== 'S256' ||
      !secretPattern.test(fields.get('code_challenge') || '') || !state || state.length > 2048 ||
      !validResource(fields.get('resource'), origin) || (![null, '', authorizationScope].includes(fields.get('scope')))) {
    return oauthError('invalid_request', 'The connection requires a code request with S256 PKCE.');
  }
  if (request.method === 'GET') return consentPage(client, fields, operator);

  const callback = new URL(redirect);
  callback.searchParams.set('state', state);
  callback.searchParams.set('iss', origin);
  if (fields.get('decision') === 'deny') {
    callback.searchParams.set('error', 'access_denied');
  } else {
    const preset = fields.get('preset');
    const permissions = Object.hasOwn(presets, preset) && selectedScopes(presets[preset].scopes);
    if (fields.get('decision') !== 'allow' || !permissions) return oauthError('invalid_request', 'Select a valid preset.');
    const code = randomSecret();
    await env.DB.prepare(`INSERT INTO mcp_oauth_codes (code_hash, client_id, owner_email, redirect_uri, challenge, scopes_json, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(await secretHash(code), client.id, operator.email, redirect,
      fields.get('code_challenge'), JSON.stringify(permissions), later(now, 5 * 60)).run();
    callback.searchParams.set('code', code);
  }
  return new Response(null, {
    status: 303, headers: { ...headers, 'cache-control': 'no-store', location: callback.href }
  });
}

export async function handleMcpOAuth(request, env, { now }) {
  const url = new URL(request.url);
  const origin = siteOrigin(request, env);
  if (url.origin !== origin) return null;
  if (request.method === 'GET' && [protectedResourcePath, '/.well-known/oauth-protected-resource'].includes(url.pathname)) {
    return oauthJson(200, {
      resource: origin + '/mcp', resource_name: 'Auto Vos dashboard', authorization_servers: [origin],
      bearer_methods_supported: ['header'], scopes_supported: [authorizationScope]
    });
  }
  if (request.method === 'GET' && url.pathname === issuerPath) {
    return oauthJson(200, {
      issuer: origin, authorization_endpoint: origin + authorizePath, token_endpoint: origin + tokenPath,
      registration_endpoint: origin + registrationPath, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: authMethods,
      authorization_response_iss_parameter_supported: true,
      scopes_supported: [authorizationScope]
    });
  }
  if (![tokenPath, registrationPath].includes(url.pathname)) return null;
  if (request.method !== 'POST') return oauthError('invalid_request', 'Use POST.', 405);
  if (!env.DB) return oauthError('temporarily_unavailable', 'The authorization service is unavailable.', 503);
  const caller = request.headers.get('cf-connecting-ip') || 'unknown';
  if (env.MCP_RATE_LIMITER && !(await env.MCP_RATE_LIMITER.limit({ key: url.pathname + ':' + caller })).success) {
    return oauthError('temporarily_unavailable', 'Too many authorization requests. Try again shortly.', 429);
  }
  return url.pathname === registrationPath ? registerClient(request, env.DB, now) : exchangeToken(request, env, origin, now);
}

export async function purgeExpiredMcpOAuth(db, now) {
  await db.batch([
    db.prepare('DELETE FROM mcp_oauth_access_tokens WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM mcp_oauth_codes WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM mcp_oauth_client_auth WHERE client_id IN (SELECT id FROM mcp_oauth_clients WHERE expires_at <= ?)').bind(now),
    db.prepare('DELETE FROM mcp_oauth_clients WHERE expires_at <= ?').bind(now)
  ]);
}
