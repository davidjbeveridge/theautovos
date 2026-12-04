// Cloudflare Access JWT verification and role allowlist for Caleb (owner) and David (admin).
// Fails closed on missing/invalid JWTs or non-allowlisted emails.

import { parseCookies } from './db.mjs';

const jwksCache = new Map();

function base64UrlToBytes(input) {
  const padded = String(input).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (String(input).length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function parseEmailList(raw, fallback) {
  const source = typeof raw === 'string' && raw.trim() ? raw : fallback;
  return new Set(
    String(source || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function bootstrapOperators(env = {}) {
  const owners = parseEmailList(env.OWNER_EMAILS, 'theautovos@gmail.com');
  const admins = parseEmailList(env.ADMIN_EMAILS, 'admin@makelark.com');
  return [
    ...[...admins].map((email) => ({ email, role: 'admin', name: email === 'admin@makelark.com' ? 'David' : email })),
    ...[...owners].filter((email) => !admins.has(email))
      .map((email) => ({ email, role: 'owner', name: email === 'theautovos@gmail.com' ? 'Caleb' : email }))
  ];
}

export function resolveOperatorRole(email, env = {}) {
  const normalized = String(email || '').trim().toLowerCase();
  return bootstrapOperators(env).find((operator) => operator.email === normalized) || null;
}

export async function resolveDashboardOperator(email, env) {
  const existing = resolveOperatorRole(email, env);
  if (existing) return existing;
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !env.DB) return null;
  const added = await env.DB.prepare('SELECT email FROM dashboard_users WHERE email = ? AND access_ready = 1')
    .bind(normalized).first();
  return added ? { email: added.email, role: 'admin', name: added.email } : null;
}

async function fetchJwks(teamDomain, fetcher = fetch, force = false) {
  const key = String(teamDomain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!key) throw new Error('CF_ACCESS_TEAM_DOMAIN missing');
  const cached = jwksCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < 300_000) return cached.keys;
  const response = await fetcher(`https://${key}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Unable to fetch Cloudflare Access JWKS');
  const body = await response.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  jwksCache.set(key, { keys, fetchedAt: Date.now() });
  return keys;
}

export async function verifyAccessJwt(token, env, { fetcher = fetch, jwksOverride = null, nowSeconds = Math.floor(Date.now() / 1000) } = {}) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch {
    return null;
  }

  if (header?.alg !== 'RS256') return null;

  const aud = env?.CF_ACCESS_AUD;
  const teamDomain = env?.CF_ACCESS_TEAM_DOMAIN;
  if (!aud || !teamDomain) {
    const err = new Error('Cloudflare Access is not configured');
    err.code = 'access_unconfigured';
    throw err;
  }

  const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audList.includes(aud)) return null;

  const expectedIss = `https://${String(teamDomain).replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  if (typeof payload.iss !== 'string' || payload.iss.replace(/\/+$/, '') !== expectedIss) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > nowSeconds + 60) return null;

  let keys = Array.isArray(jwksOverride) ? jwksOverride : await fetchJwks(teamDomain, fetcher, false);
  let jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && k.kty === 'RSA');
  if (!jwk && !jwksOverride) {
    keys = await fetchJwks(teamDomain, fetcher, true);
    jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && k.kty === 'RSA');
  }
  if (!jwk) return null;

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToBytes(parts[2]);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!valid) return null;

  return payload;
}

export async function authenticateAdminRequest(request, env, options = {}) {
  if (!env?.CF_ACCESS_AUD || !env?.CF_ACCESS_TEAM_DOMAIN) {
    return { ok: false, status: 503, error: 'Cloudflare Access is not configured for this environment.' };
  }
  const cookies = parseCookies(request);
  const token = request.headers.get('cf-access-jwt-assertion') || cookies.CF_Authorization || '';
  if (!token) {
    return { ok: false, status: 401, error: 'Cloudflare Access authentication required.' };
  }
  let claims = null;
  try {
    if (typeof options.verifyJwt === 'function') {
      claims = await options.verifyJwt(token, env);
    } else {
      claims = await verifyAccessJwt(token, env, options);
    }
  } catch (err) {
    if (err.code === 'access_unconfigured') {
      return { ok: false, status: 503, error: 'Cloudflare Access is not configured.' };
    }
    return { ok: false, status: 401, error: 'Unable to verify Cloudflare Access token.' };
  }
  if (!claims || typeof claims.email !== 'string') {
    return { ok: false, status: 401, error: 'Invalid or expired Cloudflare Access session.' };
  }
  const operator = await resolveDashboardOperator(claims.email, env).catch(() => null);
  if (!operator) {
    return { ok: false, status: 403, error: 'This email is not authorized for the Auto Vos dashboard.' };
  }
  return { ok: true, operator, claims };
}
