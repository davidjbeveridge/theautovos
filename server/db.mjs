// Shared Worker / D1 utilities: canonical hashing, scoped idempotency, cookies, and route classification.

export const SERVICE_TOPICS = ['tint', 'ppf', 'ceramic', 'windshield', 'general'];
export const OWNED_HOSTS = new Set(['theautovos.com', 'www.theautovos.com', 'shop.theautovos.com', '7c4e9a.demos.beveridge.io']);
export const BROWSER_EVENT_ALLOWLIST = new Set([
  'page_view',
  'active_time',
  'cta_click',
  'phone_tap',
  'email_click',
  'shop_click',
  'address_view',
  'map_open',
  'directions_click',
  'form_progress'
]);
export const DISALLOWED_EVENT_TYPES = new Set([
  'lead_accepted',
  'generate_lead',
  'purchase',
  'revenue_recorded',
  'payment_recorded',
  'refund_recorded'
]);

export function nowIso(now) {
  if (now instanceof Date) return now.toISOString();
  if (typeof now === 'string' && now) return new Date(now).toISOString();
  return new Date().toISOString();
}

export function statDate(iso) {
  return String(iso || nowIso()).slice(0, 10);
}

export function addDaysIso(iso, days) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

export function addMsIso(iso, ms) {
  return new Date(new Date(iso).getTime() + ms).toISOString();
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

export async function sha256Hex(input) {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPayload(value) {
  return sha256Hex(canonicalJson(value));
}

export async function sha256NormalizedPii(value, kind = 'email') {
  if (typeof value !== 'string') return '';
  let normalized = value.trim().toLowerCase();
  if (kind === 'phone') {
    normalized = normalized.replace(/\D/g, '');
    if (normalized.length === 10) normalized = '1' + normalized;
  }
  if (!normalized) return '';
  return sha256Hex(normalized);
}

export function randomToken(bytes = 24) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseCookies(request) {
  const header = request.headers.get('cookie') || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function serializeCookie(name, value, { maxAge, httpOnly = true, secure = true, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (typeof maxAge === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  return parts.join('; ');
}

export function jsonResponse(status, data, extraHeaders = {}) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else if (v !== undefined && v !== null) {
      headers.set(k, String(v));
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export async function readBoundedJson(request, maxBytes = 32768) {
  return JSON.parse(await readBoundedText(request, maxBytes));
}

export async function readBoundedText(request, maxBytes = 32768) {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    const err = new Error('large');
    err.code = 'large';
    throw err;
  }
  const reader = request.body?.getReader();
  if (!reader) {
    const err = new Error('empty');
    err.code = 'empty';
    throw err;
  }
  let size = 0;
  const parts = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        const err = new Error('large');
        err.code = 'large';
        throw err;
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return new TextDecoder().decode(bytes);
}

export function normalizeCanonicalPath(input) {
  if (typeof input !== 'string') return '/';
  const raw = input.split('?')[0].split('#')[0].trim();
  if (!raw || !raw.startsWith('/')) return '/';
  if (!/^\/[a-zA-Z0-9/_-]{0,180}$/.test(raw) || raw.includes('..')) return '/';
  if (raw === '/') return '/';
  return raw.endsWith('/') ? raw : raw + '/';
}

export function topicForPath(pathname) {
  const p = String(pathname || '/').toLowerCase();
  if (p.includes('windshield')) return 'windshield';
  if (p.includes('window-tint') || p.includes('tint') || p.includes('targa')) return 'tint';
  if (p.includes('paint-protection') || p.includes('ppf') || p.includes('stealth') || p.includes('fender')) return 'ppf';
  if (p.includes('ceramic-coating') || p.includes('ceramic')) return 'ceramic';
  return 'general';
}

export function cleanSlug(value, max = 96) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return '';
  return /^[a-zA-Z0-9._:/-]{1,128}$/.test(trimmed) ? trimmed : '';
}

export function cleanId(value, max = 128) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return '';
  return /^[a-zA-Z0-9_.:-]{1,128}$/.test(trimmed) ? trimmed : '';
}

export function cleanHost(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const host = trimmed.includes('://') ? new URL(trimmed).hostname.toLowerCase() : trimmed;
    if (/^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(host)) return host;
  } catch {}
  return '';
}

export function isOwnedHost(host, siteOrigin = '') {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  if (OWNED_HOSTS.has(h)) return true;
  try {
    if (siteOrigin && new URL(siteOrigin).hostname.toLowerCase() === h) return true;
  } catch {}
  return false;
}

export async function checkScopedIdempotency(db, scope, transactionId, requestHash) {
  const existing = await db
    .prepare('SELECT request_hash, response_status, response_body, entity_id FROM idempotency_keys WHERE scope = ? AND transaction_id = ?')
    .bind(scope, transactionId)
    .first();
  if (!existing) return { hit: false };
  if (existing.request_hash !== requestHash) {
    return { hit: true, conflict: true };
  }
  return {
    hit: true,
    conflict: false,
    status: existing.response_status,
    body: JSON.parse(existing.response_body),
    entityId: existing.entity_id
  };
}

export function markDirtyDateStatement(db, dateStr, reason, now) {
  return db
    .prepare(
      'INSERT INTO rollup_dirty_dates (stat_date, reason, marked_at) VALUES (?, ?, ?) ON CONFLICT(stat_date) DO UPDATE SET reason = excluded.reason, marked_at = excluded.marked_at'
    )
    .bind(dateStr, reason, now);
}

export async function getIntegrationConfig(db, provider) {
  const row = await db
    .prepare('SELECT provider, mode, enabled, config_json, secrets_ciphertext, secrets_iv, secret_hints_json, connected_at, updated_by, updated_at FROM integration_config WHERE provider = ?')
    .bind(provider)
    .first();
  if (!row) return null;
  return {
    ...row,
    enabled: Boolean(row.enabled),
    config: JSON.parse(row.config_json || '{}'),
    secretHints: JSON.parse(row.secret_hints_json || '{}')
  };
}
