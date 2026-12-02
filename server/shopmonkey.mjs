// Shopmonkey 3-mode integration (off | manual | connected), recovery linking,
// signed webhooks, scheduled backfill, and deduplicated payment/refund reconciliation.

import {
  addDaysIso,
  checkScopedIdempotency,
  cleanId,
  getIntegrationConfig,
  hashPayload,
  jsonResponse,
  markDirtyDateStatement,
  nowIso,
  SERVICE_TOPICS,
  statDate
} from './db.mjs';
import { resolveProviderSecrets } from './secrets.mjs';

export const SHOPMONKEY_MODES = ['off', 'manual', 'connected'];

export async function getShopmonkeyState(db) {
  const cfg = (await getIntegrationConfig(db, 'shopmonkey')) || {
    mode: 'off',
    enabled: false,
    config: { company_id: '', location_id: '', backfill_cursor: '' },
    secretHints: {},
    connected_at: null
  };
  return {
    mode: SHOPMONKEY_MODES.includes(cfg.mode) ? cfg.mode : 'off',
    enabled: cfg.mode !== 'off',
    company_id: cfg.config.company_id || '',
    location_id: cfg.config.location_id || '',
    backfill_cursor: cfg.config.backfill_cursor || '',
    connected_at: cfg.connected_at || null,
    secret_hints: cfg.secretHints || {}
  };
}

function constantTimeEqualHex(a, b) {
  const sa = String(a || '').toLowerCase();
  const sb = String(b || '').toLowerCase();
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

export async function signShopmonkeyPayload(secret, timestamp, rawBody) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${rawBody}`));
  return Array.from(new Uint8Array(sigBytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyShopmonkeySignature(headerValue, rawBody, secret, nowMs = Date.now()) {
  if (!headerValue || !secret) return false;
  // Supports "t=<unix_sec>,v1=<hex>" format.
  const parts = Object.fromEntries(
    String(headerValue)
      .split(',')
      .map((s) => s.trim().split('='))
      .filter((p) => p.length === 2)
  );
  const ts = Number(parts.t);
  const sig = parts.v1;
  if (!Number.isFinite(ts) || !sig) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - ts) > 300) return false;
  const expected = await signShopmonkeyPayload(secret, String(parts.t), rawBody);
  return constantTimeEqualHex(expected, sig);
}

export async function createOrLinkOrder(
  db,
  {
    externalSource = 'manual',
    externalOrderId = null,
    inquiryId = null,
    recoveryAttemptId = null,
    customerName = '',
    vehicle = '',
    service = 'general',
    actorEmail = 'system',
    now = nowIso()
  }
) {
  let inquiry = null;
  if (inquiryId) {
    inquiry = await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(inquiryId).first();
    if (!inquiry) return { ok: false, status: 404, error: 'Linked inquiry not found.' };
  }
  if (recoveryAttemptId) {
    const rec = await db.prepare('SELECT * FROM recovery_attempts WHERE id = ?').bind(recoveryAttemptId).first();
    if (!rec) return { ok: false, status: 404, error: 'Linked recovery attempt not found.' };
    if (!inquiry && rec.inquiry_id) {
      inquiry = await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(rec.inquiry_id).first();
    }
  }

  const extId = externalOrderId ? cleanId(externalOrderId, 128) : null;
  let existing = extId
    ? await db.prepare('SELECT * FROM orders WHERE external_order_id = ?').bind(extId).first()
    : null;

  // Preserve original campaign credit immutably from the linked inquiry!
  const attributedTouchId = existing?.attributed_touch_id || inquiry?.attributed_touch_id || null;
  const managedCampaignId = existing?.managed_campaign_id || inquiry?.managed_campaign_id || null;
  const attributionJson =
    existing?.attribution_json && existing.attribution_json !== '{}'
      ? existing.attribution_json
      : inquiry?.attribution_json || '{}';
  const orderService = SERVICE_TOPICS.includes(service) ? service : inquiry?.service || existing?.service || 'general';
  const orderDate = inquiry?.stat_date || existing?.stat_date || statDate(now);

  if (existing) {
    await db.batch([
      db
        .prepare(
          `UPDATE orders
           SET inquiry_id = COALESCE(inquiry_id, ?),
               recovery_attempt_id = COALESCE(recovery_attempt_id, ?),
               attributed_touch_id = COALESCE(attributed_touch_id, ?),
               managed_campaign_id = COALESCE(managed_campaign_id, ?),
               attribution_json = CASE WHEN attribution_json = '{}' THEN ? ELSE attribution_json END,
               customer_name = COALESCE(NULLIF(customer_name, ''), ?),
               vehicle = COALESCE(NULLIF(vehicle, ''), ?),
               service = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          inquiry?.id || null,
          recoveryAttemptId || null,
          attributedTouchId,
          managedCampaignId,
          attributionJson,
          customerName || inquiry?.name || '',
          vehicle || inquiry?.vehicle || '',
          orderService,
          now,
          existing.id
        ),
      markDirtyDateStatement(db, orderDate, 'order_linked', now)
    ]);
    const updated = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(existing.id).first();
    return { ok: true, status: 200, order: updated, created: false };
  }

  const orderId = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO orders (
          id, external_source, external_order_id, inquiry_id, recovery_attempt_id,
          attributed_touch_id, managed_campaign_id, attribution_json, status, customer_name, vehicle, service,
          stat_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        orderId,
        externalSource,
        extId,
        inquiry?.id || null,
        recoveryAttemptId || null,
        attributedTouchId,
        managedCampaignId,
        attributionJson,
        customerName || inquiry?.name || '',
        vehicle || inquiry?.vehicle || '',
        orderService,
        orderDate,
        now,
        now
      ),
    markDirtyDateStatement(db, orderDate, 'order_created', now)
  ]);

  const created = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
  return { ok: true, status: 201, order: created, created: true };
}

async function recalculateOrderStatus(db, orderId, now) {
  const agg = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN kind = 'payment' AND status = 'posted' THEN amount_cents ELSE 0 END), 0) AS gross_cents,
         COALESCE(SUM(CASE WHEN kind = 'refund' AND status = 'posted' THEN amount_cents ELSE 0 END), 0) AS refund_cents
       FROM order_transactions
       WHERE order_id = ?`
    )
    .bind(orderId)
    .first();
  const gross = Number(agg?.gross_cents || 0);
  const refund = Number(agg?.refund_cents || 0);
  const net = gross - refund;
  let status = 'open';
  if (gross > 0 && net <= 0) status = 'refunded';
  else if (gross > 0 && refund > 0) status = 'partially_refunded';
  else if (gross > 0) status = 'paid';

  await db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').bind(status, now, orderId).run();
  return { status, gross_cents: gross, refund_cents: refund, net_cents: net };
}

async function enqueuePaidJobConversions(db, order, txRow, now) {
  if (txRow.kind !== 'payment') return;
  const inquiry = order.inquiry_id
    ? await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(order.inquiry_id).first()
    : null;
  const session = inquiry?.session_id
    ? await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(inquiry.session_id).first()
    : null;
  const attribution = JSON.parse(order.attribution_json || '{}');

  const metaCfg = await getIntegrationConfig(db, 'meta');
  const gadsCfg = await getIntegrationConfig(db, 'google_ads');
  const gaCfg = await getIntegrationConfig(db, 'ga4');

  const eventId = 'purchase:' + txRow.id;
  const valueDollars = Number((txRow.amount_cents / 100).toFixed(2));
  const stmts = [];

  if (gaCfg?.enabled && gaCfg.config?.mp_enabled && (!session || session.consent_analytics === 'granted')) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO outbound_jobs (
            id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
          ) VALUES (?, 'ga4_mp', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          eventId,
          txRow.id,
          JSON.stringify({
            client_id: session?.ga_client_id || inquiry?.visitor_id || order.id,
            events: [
              {
                name: 'purchase',
                params: {
                  transaction_id: eventId,
                  value: valueDollars,
                  currency: txRow.currency || 'USD',
                  service: order.service
                }
              }
            ]
          }),
          eventId,
          now,
          now,
          now
        )
    );
  }

  if (metaCfg?.enabled && metaCfg.config?.capi_enabled && (!session || session.consent_advertising === 'granted')) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO outbound_jobs (
            id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
          ) VALUES (?, 'meta_capi', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          eventId,
          txRow.id,
          JSON.stringify({
            event_name: 'Purchase',
            event_id: eventId,
            event_time: Math.floor(new Date(txRow.occurred_at).getTime() / 1000),
            value: valueDollars,
            currency: txRow.currency || 'USD',
            email: inquiry?.email || '',
            phone: inquiry?.phone || '',
            fbc: attribution.fbc || '',
            fbp: attribution.fbp || '',
            service: order.service
          }),
          eventId,
          now,
          now,
          now
        )
    );
  }

  if (gadsCfg?.enabled && gadsCfg.config?.conversions_enabled && (!session || session.consent_advertising === 'granted')) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO outbound_jobs (
            id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
          ) VALUES (?, 'google_ads', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          eventId,
          txRow.id,
          JSON.stringify({
            conversion_type: 'purchase',
            order_id: eventId,
            conversion_value: valueDollars,
            currency_code: txRow.currency || 'USD',
            conversion_date_time: txRow.occurred_at,
            gclid: attribution.gclid || '',
            gbraid: attribution.gbraid || '',
            wbraid: attribution.wbraid || '',
            email: inquiry?.email || '',
            phone: inquiry?.phone || ''
          }),
          eventId,
          now,
          now,
          now
        )
    );
  }

  if (stmts.length) await db.batch(stmts);
}

// Single-counting reconciliation across manual and imported Shopmonkey payments/refunds.
export async function recordOrReconcileTransaction(
  db,
  {
    orderId,
    kind,
    amountCents,
    currency = 'USD',
    occurredAt,
    source = 'manual',
    externalTransactionId = null,
    externalReceiptRef = '',
    recordedBy = 'system',
    transactionId = null,
    now = nowIso()
  }
) {
  if (!['payment', 'refund'].includes(kind)) {
    return { ok: false, status: 400, error: 'Transaction kind must be payment or refund.' };
  }
  const amount = Math.floor(Number(amountCents));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, error: 'Amount must be positive integer cents.' };
  }
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
  if (!order) return { ok: false, status: 404, error: 'Order not found.' };

  const txTime = occurredAt ? new Date(occurredAt).toISOString() : now;
  const txDate = statDate(txTime);
  const extTxId = externalTransactionId ? cleanId(externalTransactionId, 128) : null;
  const receiptRef = typeof externalReceiptRef === 'string' ? externalReceiptRef.trim().slice(0, 128) : '';

  // Scoped idempotency for manual operator actions.
  const scope = source === 'manual' ? `order.manual_${kind}` : null;
  const reqHash = scope
    ? await hashPayload({ order_id: orderId, kind, amount_cents: amount, currency, external_receipt_ref: receiptRef })
    : null;
  if (scope && transactionId) {
    const idem = await checkScopedIdempotency(db, scope, transactionId, reqHash);
    if (idem.hit) {
      if (idem.conflict) {
        return { ok: false, status: 409, error: 'Transaction ID reused with different payment/refund details.', code: 'transaction_id_mismatch' };
      }
      return { ok: true, status: idem.status, body: idem.body, replayed: true };
    }
  }

  // 1. Exact external_transaction_id match -> already imported/reconciled, count ONCE.
  if (extTxId) {
    const existingByExt = await db
      .prepare('SELECT * FROM order_transactions WHERE external_transaction_id = ?')
      .bind(extTxId)
      .first();
    if (existingByExt) {
      const totals = await recalculateOrderStatus(db, order.id, now);
      return {
        ok: true,
        status: 200,
        body: { state: 'deduplicated', transaction: existingByExt, order_totals: totals },
        deduplicated: true
      };
    }
  }

  // 2. When Shopmonkey imports a payment or refund, reconcile in-place against an unreconciled manual record
  //    on the same order with matching kind, exact amount, and matching receipt ref or ±7 day window!
  if (source === 'shopmonkey') {
    const windowStart = addDaysIso(txTime, -7);
    const windowEnd = addDaysIso(txTime, 7);
    const manualMatch = await db
      .prepare(
        `SELECT * FROM order_transactions
         WHERE order_id = ? AND kind = ? AND amount_cents = ? AND status = 'posted'
           AND source = 'manual' AND external_transaction_id IS NULL
           AND (
             (? != '' AND external_receipt_ref = ?)
             OR (occurred_at >= ? AND occurred_at <= ?)
           )
         ORDER BY occurred_at ASC LIMIT 1`
      )
      .bind(order.id, kind, amount, receiptRef, receiptRef, windowStart, windowEnd)
      .first();

    if (manualMatch) {
      await db.batch([
        db
          .prepare(
            `UPDATE order_transactions
             SET source = 'manual_reconciled',
                 external_transaction_id = ?,
                 external_receipt_ref = CASE WHEN external_receipt_ref = '' THEN ? ELSE external_receipt_ref END,
                 reconciled_at = ?
             WHERE id = ?`
          )
          .bind(extTxId, receiptRef, now, manualMatch.id),
        markDirtyDateStatement(db, order.stat_date || txDate, 'transaction_reconciled', now)
      ]);
      const reconciled = await db.prepare('SELECT * FROM order_transactions WHERE id = ?').bind(manualMatch.id).first();
      const totals = await recalculateOrderStatus(db, order.id, now);
      return {
        ok: true,
        status: 200,
        body: { state: 'reconciled', transaction: reconciled, order_totals: totals },
        reconciled: true
      };
    }
  }

  // 3. New transaction row -> commit transaction + revenue event + dirty date atomically.
  const id = crypto.randomUUID();
  const eventType = kind === 'payment' ? 'revenue_recorded' : 'refund_recorded';
  const eventId = `${eventType}:${id}`;
  const eventPayload = {
    order_id: order.id,
    transaction_id: id,
    kind,
    amount_cents: amount,
    source
  };
  const payloadHash = await hashPayload(eventPayload);

  const txRow = {
    id,
    order_id: order.id,
    kind,
    amount_cents: amount,
    currency,
    occurred_at: txTime,
    stat_date: txDate,
    source,
    external_transaction_id: extTxId,
    external_receipt_ref: receiptRef,
    status: 'posted',
    recorded_by: recordedBy,
    created_at: now
  };

  const receiptBody = { state: 'recorded', transaction: txRow };
  const batch = [
    db
      .prepare(
        `INSERT INTO order_transactions (
          id, order_id, kind, amount_cents, currency, occurred_at, stat_date,
          source, external_transaction_id, external_receipt_ref, status, recorded_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)`
      )
      .bind(id, order.id, kind, amount, currency, txTime, txDate, source, extTxId, receiptRef, recordedBy, now),
    db
      .prepare(
        `INSERT OR IGNORE INTO journey_events (
          event_id, session_id, visitor_id, event_type, service_topic, page_path,
          payload_json, payload_hash, traffic_class, stat_date, occurred_at, created_at
        ) VALUES (?, ?, ?, ?, ?, '/orders/', ?, ?, 'verified', ?, ?, ?)`
      )
      .bind(
        eventId,
        order.inquiry_id || order.id,
        order.inquiry_id || order.id,
        eventType,
        SERVICE_TOPICS.includes(order.service) ? order.service : 'general',
        JSON.stringify(eventPayload),
        payloadHash,
        order.stat_date || txDate,
        txTime,
        now
      ),
    markDirtyDateStatement(db, order.stat_date || txDate, eventType, now)
  ];

  if (scope && transactionId) {
    batch.push(
      db
        .prepare(
          `INSERT INTO idempotency_keys (scope, transaction_id, request_hash, response_status, response_body, entity_id, created_at)
           VALUES (?, ?, ?, 201, ?, ?, ?)`
        )
        .bind(scope, transactionId, reqHash, JSON.stringify(receiptBody), id, now)
    );
  }

  await db.batch(batch);
  const totals = await recalculateOrderStatus(db, order.id, now);
  await enqueuePaidJobConversions(db, order, txRow, now);

  return { ok: true, status: 201, body: { ...receiptBody, order_totals: totals } };
}

export async function processShopmonkeyRecord(db, record, { recordedBy = 'shopmonkey_webhook', now = nowIso() } = {}) {
  const extOrderId = cleanId(record.external_order_id || record.order_id, 128);
  let order = extOrderId
    ? await db.prepare('SELECT * FROM orders WHERE external_order_id = ?').bind(extOrderId).first()
    : null;
  if (!order && record.internal_order_id) {
    order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(record.internal_order_id).first();
  }
  if (!order && record.inquiry_id) {
    order = await db.prepare('SELECT * FROM orders WHERE inquiry_id = ?').bind(record.inquiry_id).first();
  }

  if (!order) {
    const created = await createOrLinkOrder(db, {
      externalSource: 'shopmonkey',
      externalOrderId: extOrderId,
      inquiryId: record.inquiry_id || null,
      recoveryAttemptId: record.recovery_attempt_id || null,
      customerName: record.customer_name || '',
      vehicle: record.vehicle || '',
      service: record.service || 'general',
      actorEmail: recordedBy,
      now
    });
    if (!created.ok) return created;
    order = created.order;
  } else if (extOrderId && !order.external_order_id) {
    await db
      .prepare('UPDATE orders SET external_order_id = ?, updated_at = ? WHERE id = ?')
      .bind(extOrderId, now, order.id)
      .run();
    order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(order.id).first();
  }

  const results = [];
  const txs = Array.isArray(record.transactions)
    ? record.transactions
    : record.kind
      ? [record]
      : [];

  for (const tx of txs) {
    const res = await recordOrReconcileTransaction(db, {
      orderId: order.id,
      kind: tx.kind,
      amountCents: tx.amount_cents,
      currency: tx.currency || 'USD',
      occurredAt: tx.occurred_at || now,
      source: 'shopmonkey',
      externalTransactionId: tx.external_transaction_id || tx.id,
      externalReceiptRef: tx.external_receipt_ref || '',
      recordedBy,
      now
    });
    results.push(res);
  }
  return { ok: true, order, transactions: results };
}

export async function handleShopmonkeyWebhook(request, env, { now = nowIso() } = {}) {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });
  if (!env?.DB) return jsonResponse(503, { error: 'Database unavailable' });

  const state = await getShopmonkeyState(env.DB);
  if (state.mode !== 'connected') {
    return jsonResponse(503, { error: 'Shopmonkey connected mode is not enabled.', mode: state.mode });
  }

  const secrets = await resolveProviderSecrets(env.DB, env, 'shopmonkey', {
    webhook_secret: 'SHOPMONKEY_WEBHOOK_SECRET',
    api_token: 'SHOPMONKEY_API_TOKEN'
  });
  if (!secrets.webhook_secret) {
    return jsonResponse(503, { error: 'Shopmonkey webhook signing secret is not configured.' });
  }

  const rawBody = await request.text();
  if (rawBody.length > 65536) return jsonResponse(413, { error: 'Webhook payload too large' });

  const sigHeader = request.headers.get('x-shopmonkey-signature') || '';
  const validSig = await verifyShopmonkeySignature(sigHeader, rawBody, secrets.webhook_secret, new Date(now).getTime());
  if (!validSig) {
    return jsonResponse(401, { error: 'Invalid Shopmonkey webhook signature.' });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, { error: 'Malformed webhook JSON' });
  }

  const webhookEventId = cleanId(payload.event_id || payload.id, 128);
  if (!webhookEventId) return jsonResponse(400, { error: 'Missing webhook event_id' });

  const reqHash = await hashPayload(payload);
  const idem = await checkScopedIdempotency(env.DB, 'shopmonkey.webhook', webhookEventId, reqHash);
  if (idem.hit) {
    if (idem.conflict) return jsonResponse(409, { error: 'Webhook event_id reused with different contents.' });
    return jsonResponse(idem.status, idem.body);
  }

  const outcome = await processShopmonkeyRecord(env.DB, payload, { recordedBy: 'shopmonkey_webhook', now });
  if (!outcome.ok) return jsonResponse(outcome.status || 400, { error: outcome.error });

  const responseBody = {
    ok: true,
    event_id: webhookEventId,
    order_id: outcome.order.id,
    transactions: outcome.transactions.map((t) => ({ ok: t.ok, state: t.body?.state }))
  };

  await env.DB
    .prepare(
      `INSERT OR IGNORE INTO idempotency_keys (scope, transaction_id, request_hash, response_status, response_body, entity_id, created_at)
       VALUES ('shopmonkey.webhook', ?, ?, 200, ?, ?, ?)`
    )
    .bind(webhookEventId, reqHash, JSON.stringify(responseBody), outcome.order.id, now)
    .run();

  return jsonResponse(200, responseBody);
}

export async function syncShopmonkeyBackfill(db, env, { fetcher = fetch, now = nowIso() } = {}) {
  const startedAt = now;
  const state = await getShopmonkeyState(db);
  if (state.mode !== 'connected') {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'shopmonkey', 'backfill', 'disconnected', 0, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), `Shopmonkey mode is ${state.mode}`, startedAt, nowIso(now))
      .run();
    return { status: 'disconnected', processed: 0 };
  }

  const secrets = await resolveProviderSecrets(db, env, 'shopmonkey', {
    api_token: 'SHOPMONKEY_API_TOKEN',
    webhook_secret: 'SHOPMONKEY_WEBHOOK_SECRET'
  });
  if (!secrets.api_token) {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'shopmonkey', 'backfill', 'disconnected', 0, 'Shopmonkey API token not configured', ?, ?)`
      )
      .bind(crypto.randomUUID(), startedAt, nowIso(now))
      .run();
    return { status: 'disconnected', processed: 0 };
  }

  try {
    const baseUrl = env.SHOPMONKEY_API_BASE || 'https://api.shopmonkey.cloud/v3';
    const since = state.backfill_cursor || addDaysIso(now, -30);
    const res = await fetcher(`${baseUrl}/orders?updatedAfter=${encodeURIComponent(since)}`, {
      headers: {
        authorization: `Bearer ${secrets.api_token}`,
        accept: 'application/json'
      },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`Shopmonkey API HTTP ${res.status}`);
    const body = await res.json();
    const records = Array.isArray(body?.data) ? body.data : Array.isArray(body?.orders) ? body.orders : [];
    let processed = 0;
    for (const rec of records) {
      await processShopmonkeyRecord(db, rec, { recordedBy: 'shopmonkey_backfill', now });
      processed++;
    }

    const cfgRow = await getIntegrationConfig(db, 'shopmonkey');
    const nextCfg = { ...(cfgRow?.config || {}), backfill_cursor: now };
    await db.batch([
      db.prepare(`UPDATE integration_config SET config_json = ?, updated_at = ? WHERE provider = 'shopmonkey'`).bind(JSON.stringify(nextCfg), now),
      db
        .prepare(
          `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
           VALUES (?, 'shopmonkey', 'backfill', 'succeeded', ?, '', ?, ?)`
        )
        .bind(crypto.randomUUID(), processed, startedAt, nowIso(now))
    ]);
    return { status: 'succeeded', processed };
  } catch (err) {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'shopmonkey', 'backfill', 'failed', 0, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), String(err.message || err).slice(0, 500), startedAt, nowIso(now))
      .run();
    return { status: 'failed', processed: 0, error: err.message };
  }
}
