// Delivr guarded enrichment engine:
// - Launches strictly OFF (zero provider requests, $0 spend).
// - Connecting MakeLark or Caleb project enables capture_only for eligible future visits without redeployment.
// - Earlier anonymous visits are labeled "site_history_only" ("site history only") and never eligible.
// - Purchasing requires separate activation, selected eligible sessions, displayed payer + max charge, and atomic Worker budget enforcement.

import {
  checkScopedIdempotency,
  cleanId,
  getIntegrationConfig,
  hashPayload,
  nowIso,
  SERVICE_TOPICS
} from './db.mjs';
import { encryptSecrets, resolveProviderSecrets } from './secrets.mjs';

export const DELIVR_DISCLOSED_FIELDS = ['session_id', 'page_path', 'service_topic', 'occurred_at'];
export const DELIVR_PAYERS = ['makelark', 'caleb'];

export async function getDelivrState(db) {
  const cfg = (await getIntegrationConfig(db, 'delivr')) || {
    mode: 'off',
    enabled: false,
    config: { project_owner: null, project_id: '', pixel_id: '', disclosed_fields: DELIVR_DISCLOSED_FIELDS },
    secretHints: {},
    connected_at: null,
    updated_at: null
  };
  const budget = (await db.prepare('SELECT * FROM delivr_budget WHERE id = 1').first()) || {
    cap_cents: 0,
    spent_cents: 0,
    reserved_cents: 0,
    default_payer: 'makelark',
    purchase_enabled: 0
  };
  return {
    mode: cfg.mode || 'off',
    enabled: Boolean(cfg.enabled) && cfg.mode !== 'off',
    project_owner: cfg.config.project_owner || null,
    project_id: cfg.config.project_id || '',
    pixel_id: cfg.config.pixel_id || '',
    disclosed_fields: DELIVR_DISCLOSED_FIELDS,
    connected_at: cfg.connected_at || null,
    secret_hints: cfg.secretHints || {},
    budget: {
      cap_cents: Number(budget.cap_cents || 0),
      spent_cents: Number(budget.spent_cents || 0),
      reserved_cents: Number(budget.reserved_cents || 0),
      remaining_cents: Math.max(0, Number(budget.cap_cents || 0) - Number(budget.spent_cents || 0) - Number(budget.reserved_cents || 0)),
      default_payer: budget.default_payer || 'makelark',
      purchase_enabled: Boolean(budget.purchase_enabled)
    }
  };
}

export function isSessionEligibleForDelivrCapture(session, delivrState) {
  if (!session || !delivrState) return false;
  if (!delivrState.enabled || !['capture_only', 'purchase_enabled'].includes(delivrState.mode)) return false;
  if (!delivrState.connected_at || !delivrState.pixel_id) return false;
  if (session.created_at < delivrState.connected_at) return false;
  if (session.traffic_class !== 'verified') return false;
  if (session.consent_matching !== 'granted') return false;
  if (Number(session.gpc) === 1) return false;
  return true;
}

export function clientDelivrConfig(session, delivrState) {
  if (!isSessionEligibleForDelivrCapture(session, delivrState)) {
    return {
      enabled: false,
      mode: delivrState?.mode || 'off',
      pixel_id: '',
      disclosed_fields: []
    };
  }
  return {
    enabled: true,
    mode: delivrState.mode,
    pixel_id: delivrState.pixel_id,
    disclosed_fields: DELIVR_DISCLOSED_FIELDS
  };
}

export function sanitizeDelivrCapturePayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const keys = Object.keys(raw);
  const allowed = new Set([...DELIVR_DISCLOSED_FIELDS, 'capture_id']);
  for (const key of keys) {
    if (!allowed.has(key)) return null;
  }
  const capture_id = cleanId(raw.capture_id, 128);
  const page_path = typeof raw.page_path === 'string' && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(raw.page_path) ? raw.page_path : '';
  const service_topic = SERVICE_TOPICS.includes(raw.service_topic) ? raw.service_topic : 'general';
  if (!capture_id || !page_path) return null;
  return { capture_id, page_path, service_topic };
}

export async function updateDelivrConfig(db, env, actorEmail, input, now = nowIso()) {
  const current = await getIntegrationConfig(db, 'delivr');
  const currentConfig = current?.config || {
    project_owner: null,
    project_id: '',
    pixel_id: '',
    disclosed_fields: DELIVR_DISCLOSED_FIELDS
  };

  const mode = input.mode ?? current?.mode ?? 'off';
  if (!['off', 'capture_only', 'purchase_enabled'].includes(mode)) {
    return { ok: false, status: 400, error: 'Unsupported Delivr mode.' };
  }

  const project_owner = input.project_owner !== undefined ? input.project_owner : currentConfig.project_owner;
  if (mode !== 'off' && !DELIVR_PAYERS.includes(project_owner)) {
    return { ok: false, status: 400, error: 'Select MakeLark or Caleb as the connected Delivr project owner.' };
  }

  const project_id = input.project_id !== undefined ? cleanId(input.project_id, 128) : currentConfig.project_id || '';
  const pixel_id = input.pixel_id !== undefined ? cleanId(input.pixel_id, 128) : currentConfig.pixel_id || '';
  if (mode !== 'off' && (!project_id || !pixel_id)) {
    return { ok: false, status: 400, error: 'Delivr project ID and pixel ID are required to enable capture.' };
  }

  // Handle server-side encrypted API keys (separate keys for MakeLark and Caleb projects).
  let ciphertext = current?.secrets_ciphertext || '';
  let iv = current?.secrets_iv || '';
  let hints = current?.secretHints || {};

  if (input.secrets && typeof input.secrets === 'object') {
    const existingSecrets = await resolveProviderSecrets(db, env, 'delivr', {});
    const merged = { ...existingSecrets };
    for (const key of ['makelark_api_key', 'caleb_api_key']) {
      if (input.secrets[key] === null) delete merged[key];
      else if (typeof input.secrets[key] === 'string' && input.secrets[key].trim()) {
        merged[key] = input.secrets[key].trim();
      }
    }
    try {
      const enc = await encryptSecrets(env, 'delivr', merged);
      ciphertext = enc.ciphertext;
      iv = enc.iv;
      hints = enc.hints;
    } catch (err) {
      return { ok: false, status: 503, error: err.message, code: err.code || 'encryption_error' };
    }
  }

  const wasOff = !current || current.mode === 'off' || !current.connected_at;
  const connected_at = mode === 'off' ? null : wasOff ? now : current.connected_at;
  const enabled = mode === 'off' ? 0 : 1;

  const budgetRow = (await db.prepare('SELECT * FROM delivr_budget WHERE id = 1').first()) || {
    cap_cents: 0,
    spent_cents: 0,
    reserved_cents: 0,
    default_payer: 'makelark',
    purchase_enabled: 0
  };

  let purchaseEnabled = mode === 'purchase_enabled' ? 1 : 0;
  if (input.purchase_enabled !== undefined) {
    purchaseEnabled = input.purchase_enabled && mode !== 'off' ? 1 : 0;
  }
  const effectiveMode = mode === 'off' ? 'off' : purchaseEnabled ? 'purchase_enabled' : 'capture_only';

  const capCents = input.budget_cap_cents !== undefined ? Math.floor(Number(input.budget_cap_cents)) : Number(budgetRow.cap_cents || 0);
  if (!Number.isFinite(capCents) || capCents < 0) {
    return { ok: false, status: 400, error: 'Budget cap must be a non-negative amount in cents.' };
  }
  if (purchaseEnabled && capCents <= 0) {
    return { ok: false, status: 400, error: 'Purchasing activation requires a positive budget cap.' };
  }
  const defaultPayer = input.default_payer !== undefined ? input.default_payer : budgetRow.default_payer || project_owner || 'makelark';
  if (!DELIVR_PAYERS.includes(defaultPayer)) {
    return { ok: false, status: 400, error: 'Payer must be makelark or caleb.' };
  }

  const nextConfig = {
    project_owner: effectiveMode === 'off' ? null : project_owner,
    project_id: effectiveMode === 'off' ? '' : project_id,
    pixel_id: effectiveMode === 'off' ? '' : pixel_id,
    disclosed_fields: DELIVR_DISCLOSED_FIELDS
  };

  const statements = [
    db
      .prepare(
        `UPDATE integration_config
         SET mode = ?, enabled = ?, config_json = ?, secrets_ciphertext = ?, secrets_iv = ?, secret_hints_json = ?,
             connected_at = ?, updated_by = ?, updated_at = ?
         WHERE provider = 'delivr'`
      )
      .bind(
        effectiveMode,
        enabled,
        JSON.stringify(nextConfig),
        ciphertext,
        iv,
        JSON.stringify(hints),
        connected_at,
        actorEmail,
        now
      ),
    db
      .prepare(
        `UPDATE delivr_budget
         SET cap_cents = ?, default_payer = ?, purchase_enabled = ?, updated_by = ?, updated_at = ?
         WHERE id = 1`
      )
      .bind(capCents, defaultPayer, purchaseEnabled, actorEmail, now),
    db
      .prepare(
        `INSERT INTO integration_audit_log (id, provider, action, actor_email, summary_json, created_at)
         VALUES (?, 'delivr', 'update_config', ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        actorEmail,
        JSON.stringify({ mode: effectiveMode, project_owner: nextConfig.project_owner, purchase_enabled: Boolean(purchaseEnabled), cap_cents: capCents, default_payer: defaultPayer }),
        now
      )
  ];

  // When transitioning from OFF to capture_only, explicitly label all prior anonymous sessions "site_history_only".
  if (wasOff && connected_at) {
    statements.push(
      db
        .prepare(`UPDATE analytics_sessions SET delivr_status = 'site_history_only' WHERE created_at < ? AND delivr_status != 'purchased'`)
        .bind(connected_at)
    );
  }

  await db.batch(statements);
  return { ok: true, status: 200, state: await getDelivrState(db) };
}

export async function executeDelivrPurchase(db, env, { operatorEmail, sessionIds, payer, maxChargeCents, transactionId, now = nowIso() }) {
  const txId = cleanId(transactionId, 128);
  if (!txId) return { ok: false, status: 400, error: 'A scoped transaction_id is required for Delivr purchases.' };
  if (!DELIVR_PAYERS.includes(payer)) return { ok: false, status: 400, error: 'Payer must be makelark or caleb.' };
  const maxCents = Math.floor(Number(maxChargeCents));
  if (!Number.isFinite(maxCents) || maxCents <= 0) {
    return { ok: false, status: 400, error: 'Maximum charge must be a positive amount in cents.' };
  }
  const normalizedIds = Array.isArray(sessionIds)
    ? [...new Set(sessionIds.map((id) => cleanId(id, 128)).filter(Boolean))].sort()
    : [];
  if (!normalizedIds.length) {
    return { ok: false, status: 400, error: 'Select at least one eligible captured session.' };
  }

  const canonicalPayload = { payer, max_charge_cents: maxCents, session_ids: normalizedIds };
  const requestHash = await hashPayload(canonicalPayload);

  // Scoped idempotency: identical retry returns original receipt (preserving payer & idempotency key);
  // reusing transaction_id with a different payer, session set, or max charge fails 409.
  const idem = await checkScopedIdempotency(db, 'delivr.purchase', txId, requestHash);
  if (idem.hit) {
    if (idem.conflict) {
      return {
        ok: false,
        status: 409,
        error: 'This transaction_id was already used for a Delivr purchase with different payer or session details.',
        code: 'transaction_id_mismatch'
      };
    }
    return { ok: true, status: idem.status, body: idem.body, replayed: true };
  }

  const state = await getDelivrState(db);
  if (state.mode !== 'purchase_enabled' || !state.budget.purchase_enabled) {
    return {
      ok: false,
      status: 403,
      error: 'Delivr purchasing is not activated. Separate activation and budget configuration are required.',
      code: 'purchase_not_enabled'
    };
  }

  // Verify every selected session is eligible, verified, consented for matching, captured, and post-connection.
  const verifiedSessions = [];
  for (const sid of normalizedIds) {
    const row = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
    if (!row) return { ok: false, status: 404, error: `Session not found: ${sid}` };
    if (row.delivr_status === 'site_history_only' || (state.connected_at && row.created_at < state.connected_at)) {
      return { ok: false, status: 422, error: `Session ${sid} is site history only and cannot be purchased.` };
    }
    if (row.traffic_class !== 'verified') {
      return { ok: false, status: 422, error: `Session ${sid} is ${row.traffic_class} and excluded from paid enrichment.` };
    }
    if (row.consent_matching !== 'granted' || Number(row.gpc) === 1) {
      return { ok: false, status: 422, error: `Session ${sid} has not granted matching permission.` };
    }
    if (row.delivr_status !== 'captured' || !row.delivr_capture_id) {
      return { ok: false, status: 422, error: `Session ${sid} does not have an unpurchased Delivr capture.` };
    }
    verifiedSessions.push(row);
  }

  // Atomic Worker budget reservation check BEFORE committing purchase or calling provider.
  const reserve = await db
    .prepare(
      `UPDATE delivr_budget
       SET reserved_cents = reserved_cents + ?, updated_by = ?, updated_at = ?
       WHERE id = 1 AND purchase_enabled = 1 AND (spent_cents + reserved_cents + ?) <= cap_cents`
    )
    .bind(maxCents, operatorEmail, now, maxCents)
    .run();

  if (!reserve?.meta?.changes) {
    return {
      ok: false,
      status: 402,
      error: 'Delivr budget cap would be exceeded by this purchase.',
      code: 'budget_exceeded',
      budget: state.budget
    };
  }

  const purchaseId = crypto.randomUUID();
  const receipt = {
    state: 'queued',
    purchase_id: purchaseId,
    transaction_id: txId,
    idempotency_key: txId,
    payer,
    max_charge_cents: maxCents,
    session_ids: normalizedIds,
    requested_by: operatorEmail,
    created_at: now
  };

  const jobPayload = {
    purchase_id: purchaseId,
    payer,
    project_id: state.project_id,
    max_charge_cents: maxCents,
    idempotency_key: txId,
    captures: verifiedSessions.map((s) => ({ session_id: s.session_id, capture_id: s.delivr_capture_id }))
  };

  try {
    const batch = [
      db
        .prepare(
          `INSERT INTO idempotency_keys (scope, transaction_id, request_hash, response_status, response_body, entity_id, created_at)
           VALUES ('delivr.purchase', ?, ?, 202, ?, ?, ?)`
        )
        .bind(txId, requestHash, JSON.stringify(receipt), purchaseId, now),
      db
        .prepare(
          `INSERT INTO delivr_purchases (id, idempotency_key, payer, session_ids_json, max_charge_cents, status, requested_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
        )
        .bind(purchaseId, txId, payer, JSON.stringify(normalizedIds), maxCents, operatorEmail, now, now),
      db
        .prepare(
          `INSERT INTO outbound_jobs (id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
           VALUES (?, 'delivr_purchase', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), 'delivr:' + txId, purchaseId, JSON.stringify(jobPayload), txId, now, now, now),
      db
        .prepare(
          `INSERT INTO integration_audit_log (id, provider, action, actor_email, summary_json, created_at)
           VALUES (?, 'delivr', 'purchase_requested', ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), operatorEmail, JSON.stringify({ purchase_id: purchaseId, payer, max_charge_cents: maxCents, sessions: normalizedIds.length }), now)
    ];

    await db.batch(batch);
    return { ok: true, status: 202, body: receipt, replayed: false };
  } catch (err) {
    // Release budget reservation if race hit PK constraint; check idempotency replay.
    await db
      .prepare('UPDATE delivr_budget SET reserved_cents = MAX(0, reserved_cents - ?), updated_at = ? WHERE id = 1')
      .bind(maxCents, now)
      .run();
    const retryCheck = await checkScopedIdempotency(db, 'delivr.purchase', txId, requestHash);
    if (retryCheck.hit && !retryCheck.conflict) {
      return { ok: true, status: retryCheck.status, body: retryCheck.body, replayed: true };
    }
    if (retryCheck.hit && retryCheck.conflict) {
      return { ok: false, status: 409, error: 'Transaction ID conflict on Delivr purchase.', code: 'transaction_id_mismatch' };
    }
    throw err;
  }
}
