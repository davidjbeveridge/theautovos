import { bootstrapOperators } from './access.mjs';

const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

export async function listDashboardUsers(db, env) {
  const users = new Map(bootstrapOperators(env).map(({ email }) => [email, { email, ready: true }]));
  const { results } = await db.prepare('SELECT email, added_by, added_at, access_ready FROM dashboard_users ORDER BY added_at DESC').all();
  for (const { access_ready, ...row } of results) {
    if (!users.has(row.email)) users.set(row.email, { ...row, ready: Boolean(access_ready) });
  }
  return { users: [...users.values()], invitations_available: Boolean(accessPolicyUrl(env)) };
}

function accessPolicyUrl(env) {
  if (!env.CF_ACCESS_POLICY_TOKEN || !/^[\da-f]{32}$/.test(env.CF_ACCESS_ACCOUNT_ID || '') ||
      !/^[\da-f-]{36}$/.test(env.CF_ACCESS_APP_ID || '')) return null;
  return 'https://api.cloudflare.com/client/v4/accounts/' + env.CF_ACCESS_ACCOUNT_ID +
    '/access/apps/' + env.CF_ACCESS_APP_ID + '/policies';
}

async function grantEdgeAccess(url, token, email, fetcher) {
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const name = 'Auto Vos dashboard — ' + email;
  const get = await fetcher(url + '?per_page=50', { headers, redirect: 'error', signal: AbortSignal.timeout(6000) });
  const policies = await get.json();
  if (!get.ok || !policies.success || !Array.isArray(policies.result)) return false;
  if (policies.result.some((policy) =>
    policy.name === name && policy.decision === 'allow' && policy.include?.length === 1 && policy.include[0]?.email?.email === email &&
    !policy.require?.length && !policy.exclude?.length
  )) return true;
  if (policies.result_info?.total_pages > 1) return false;
  const created = await fetcher(url, {
    method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(6000),
    body: JSON.stringify({ name, decision: 'allow', include: [{ email: { email } }] })
  });
  return created.ok && (await created.json()).success === true;
}

export async function addDashboardUser(db, env, actorEmail, input, { fetcher, now }) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (email.length > 254 || !emailPattern.test(email)) return { status: 400, error: 'Enter a valid sign-in email address.' };
  if (bootstrapOperators(env).some((operator) => operator.email === email)) return { status: 200, user: { email, ready: true } };
  const url = accessPolicyUrl(env);
  if (!url) return { status: 503, error: 'Dashboard invitations need a Cloudflare Access policy credential.' };

  // Reserve this email while updating the edge allowlist. A failed or interrupted request can be retried.
  const lease = crypto.randomUUID();
  const until = new Date(Date.parse(now) + 30_000).toISOString();
  const reserved = await db.prepare(
    `INSERT INTO dashboard_users (email, added_by, added_at, access_lease_id, access_lease_until) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET access_lease_id = excluded.access_lease_id, access_lease_until = excluded.access_lease_until
     WHERE access_ready = 0 AND (access_lease_until IS NULL OR access_lease_until <= excluded.added_at)
     RETURNING email`
  ).bind(email, actorEmail, now, lease, until).first();
  if (!reserved) {
    const existing = await db.prepare('SELECT access_ready FROM dashboard_users WHERE email = ?').bind(email).first();
    return existing?.access_ready ? { status: 200, user: { email, ready: true } }
      : { status: 409, error: 'An invitation for this email is already in progress.' };
  }
  let ready = false;
  try {
    ready = await grantEdgeAccess(url, env.CF_ACCESS_POLICY_TOKEN, email, fetcher);
  } catch {
    // Provider details may contain credentials or identity data.
  }
  await db.prepare(
    'UPDATE dashboard_users SET access_ready = ?, access_lease_id = NULL, access_lease_until = NULL WHERE email = ? AND access_lease_id = ?'
  ).bind(ready ? 1 : 0, email, lease).run();
  return ready ? { status: 201, user: { email, ready: true } }
    : { status: 502, error: 'Cloudflare Access could not confirm the invitation. Retry the same email.' };
}
