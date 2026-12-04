import { resolveDashboardOperator } from './access.mjs';
import { presets, scopes, selectedScopes } from './admin-scopes.mjs';

const grantFields = 'id, owner_email, label, scopes_json, kind, created_at, access_expires_at, refresh_expires_at, claim_by, revoked_at, revoked_by';
export const later = (now, seconds) => new Date(Date.parse(now) + seconds * 1000).toISOString();

export function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomSecret() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function secretHash(secret) {
  return base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
}

const newToken = () => 'avm_' + randomSecret();

function publicGrant({ scopes_json, ...row }) {
  return { ...row, scopes: JSON.parse(scopes_json) };
}

export async function listMcpGrants(db, now) {
  const { results } = await db.prepare(
    `SELECT ${grantFields} FROM mcp_grants WHERE revoked_at IS NULL OR revoked_at >= ? ORDER BY created_at DESC`
  ).bind(later(now, -30 * 86400)).all();
  return { tokens: results.map(publicGrant), scopes, presets };
}

export async function createMcpGrant(db, email, input, now, parentScopes) {
  const permissions = selectedScopes(input.scopes);
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!permissions || !label || label.length > 80) return { status: 400, error: 'Enter a name and select valid permissions.' };
  if (parentScopes && !permissions.every((scope) => parentScopes.includes(scope))) {
    return { status: 403, error: 'A connection can only delegate permissions it already has.' };
  }
  const token = parentScopes ? null : newToken();
  const row = await db.prepare(
    `INSERT INTO mcp_grants (id, owner_email, label, scopes_json, kind, access_hash, claim_by, created_at)
     VALUES (?, ?, ?, ?, 'token', ?, ?, ?) RETURNING ${grantFields}`
  ).bind(crypto.randomUUID(), email, label, JSON.stringify(permissions), token ? await secretHash(token) : null,
    token ? null : later(now, 15 * 60), now).first();
  return token ? { status: 201, token, connection: publicGrant(row) } :
    { status: 201, connection: publicGrant(row), claim_path: '/admin/#connections' };
}

export async function claimMcpGrant(db, id, email, now) {
  const token = newToken();
  const row = await db.prepare(
    `UPDATE mcp_grants SET access_hash = ?, claim_by = NULL
     WHERE id = ? AND owner_email = ? AND access_hash IS NULL AND revoked_at IS NULL AND claim_by > ?
     RETURNING ${grantFields}`
  ).bind(await secretHash(token), id, email, now).first();
  return row ? { status: 200, token, connection: publicGrant(row) } :
    { status: 404, error: 'This token cannot be revealed. Create a new token.' };
}

export async function revokeMcpGrant(db, id, email, now) {
  const row = await db.prepare(
    `UPDATE mcp_grants SET revoked_at = COALESCE(revoked_at, ?), revoked_by = COALESCE(revoked_by, ?),
     access_hash = NULL, refresh_hash = NULL, claim_by = NULL
     WHERE id = ? RETURNING ${grantFields}`
  ).bind(now, email, id).first();
  return row ? { status: 200, connection: publicGrant(row) } : { status: 404, error: 'Connection not found.' };
}

export async function authenticateMcp(request, env, now) {
  const secret = request.headers.get('authorization')?.match(/^Bearer (avm_[\w-]{43})$/i)?.[1];
  if (!secret || !env.DB) return null;
  const grant = await env.DB.prepare(
    `SELECT id, owner_email, scopes_json FROM mcp_grants
     WHERE revoked_at IS NULL AND ((access_hash = ?1 AND (access_expires_at IS NULL OR access_expires_at > ?2))
       OR id = (SELECT grant_id FROM mcp_oauth_access_tokens WHERE access_hash = ?1 AND expires_at > ?2))`
  ).bind(await secretHash(secret), now).first();
  if (!grant) return null;
  const operator = await resolveDashboardOperator(grant.owner_email, env);
  return operator ? { operator, scopes: selectedScopes(JSON.parse(grant.scopes_json)) || [] } : null;
}

export async function mintOauthGrant(db, { email, label, clientId, permissions, now, codeHash, refreshHash, persistentRefresh }) {
  const accessToken = newToken();
  const refreshToken = persistentRefresh || 'avr_' + randomSecret();
  const accessHash = await secretHash(accessToken);
  const nextRefreshHash = await secretHash(refreshToken);
  const accessExpires = later(now, 3600);
  const refreshExpires = later(now, 90 * 86400);
  const permissionJson = JSON.stringify(permissions);

  let result;
  if (codeHash) {
    // Consume the authorization code and create the grant together.
    result = await db.batch([
      db.prepare(`INSERT INTO mcp_grants (id, owner_email, label, scopes_json, kind, client_id,
        access_hash, refresh_hash, access_expires_at, refresh_expires_at, created_at)
        SELECT ?, ?, ?, ?, 'oauth', ?, ?, ?, ?, ?, ? FROM mcp_oauth_codes WHERE code_hash = ? AND expires_at > ?`)
        .bind(crypto.randomUUID(), email, label, permissionJson, clientId, accessHash, nextRefreshHash, accessExpires, refreshExpires, now, codeHash, now),
      db.prepare('DELETE FROM mcp_oauth_codes WHERE code_hash = ?').bind(codeHash)
    ]);
  } else if (persistentRefresh) {
    // Concurrent Gemini refreshes may each receive a short-lived access token for this one grant.
    result = await db.batch([
      db.prepare(`INSERT INTO mcp_oauth_access_tokens (access_hash, grant_id, expires_at)
        SELECT ?, id, ? FROM mcp_grants WHERE refresh_hash = ? AND client_id = ? AND revoked_at IS NULL AND refresh_expires_at > ?`)
        .bind(accessHash, accessExpires, refreshHash, clientId, now),
      db.prepare(`UPDATE mcp_grants SET refresh_expires_at = ?
        WHERE refresh_hash = ? AND client_id = ? AND revoked_at IS NULL AND refresh_expires_at > ?`)
        .bind(refreshExpires, refreshHash, clientId, now)
    ]);
  } else {
    result = [await db.prepare(`UPDATE mcp_grants SET access_hash = ?, refresh_hash = ?, access_expires_at = ?
      WHERE refresh_hash = ? AND client_id = ? AND revoked_at IS NULL AND refresh_expires_at > ?`)
      .bind(accessHash, nextRefreshHash, accessExpires, refreshHash, clientId, now).run()];
  }
  return result[0].meta.changes === 1
    ? { access_token: accessToken, token_type: 'Bearer', expires_in: 3600, refresh_token: refreshToken, scope: 'dashboard' }
    : null;
}
