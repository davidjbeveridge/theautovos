// Independent retryable outbound job dispatcher for inquiry delivery, analytics, and Delivr.
// Each vendor job runs and retries independently so one provider failure never blocks email or another vendor.

import { addMsIso, getIntegrationConfig, nowIso, sha256NormalizedPii } from './db.mjs';
import { resolveProviderSecrets } from './secrets.mjs';
import { claimShopmonkeyLead, dispatchShopmonkeyLead } from './shopmonkey-leads.mjs';

const BACKOFF_MS = [60_000, 300_000, 900_000, 3_600_000, 21_600_000, 43_200_000, 86_400_000];

export const RECIPIENT = 'theautovos@gmail.com';

export async function deliverInquiryEmail(lead, env, fetcher = fetch) {
  const provider = env.MAIL_PROVIDER || 'resend';
  const sourceSummary = lead.attribution ? JSON.stringify(lead.attribution) : JSON.stringify(lead.source || {});
  const body = {
    from: env.MAIL_FROM,
    to: [RECIPIENT],
    subject: 'Auto Vos inquiry: ' + lead.service,
    text:
      `Inquiry reference: ${lead.id}\n` +
      `Received: ${lead.createdAt}\n` +
      `Name: ${lead.name}\n` +
      `Preferred reply: ${lead.reply}\n` +
      `Email: ${lead.email}\n` +
      `Phone: ${lead.phone}\n` +
      `Service: ${lead.service}\n` +
      `Vehicle: ${lead.vehicle}\n` +
      `Timing: ${lead.timing}\n` +
      `Permission to reply: yes\n` +
      `Follow-up permission: ${lead.followup_permission ? 'yes' : 'no'}\n` +
      `Source: ${sourceSummary}\n\n` +
      `${lead.message || ''}`,
    ...(lead.email ? { reply_to: lead.email } : {})
  };

  if (provider === 'cloudflare') {
    if (typeof env.INQUIRY_EMAIL?.send !== 'function') {
      return { status: 'disconnected', error: 'Cloudflare INQUIRY_EMAIL binding unavailable' };
    }
    const { reply_to, ...message } = body;
    let timer;
    try {
      const result = await Promise.race([
        env.INQUIRY_EMAIL.send({ ...message, ...(reply_to ? { replyTo: reply_to } : {}) }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('unconfirmed provider receipt')), 10_000);
        })
      ]);
      if (typeof result?.messageId !== 'string' || !result.messageId) {
        throw new Error('unconfirmed provider receipt');
      }
      return { status: 'succeeded', receipt: result.messageId };
    } catch (error) {
      const permanent = [
        'E_VALIDATION_ERROR',
        'E_FIELD_MISSING',
        'E_SENDER_NOT_VERIFIED',
        'E_RECIPIENT_NOT_ALLOWED',
        'E_RECIPIENT_SUPPRESSED',
        'E_SENDER_DOMAIN_NOT_AVAILABLE',
        'E_CONTENT_TOO_LARGE'
      ].includes(error.code);
      return { status: permanent ? 'failed' : 'retry', error: String(error.message || error.code || 'email_error') };
    } finally {
      clearTimeout(timer);
    }
  }

  if (!env.RESEND_API_KEY) return { status: 'disconnected', error: 'RESEND_API_KEY unconfigured' };
  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.RESEND_API_KEY,
      'content-type': 'application/json',
      'idempotency-key': lead.id
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) {
    return { status: response.status >= 500 || response.status === 429 ? 'retry' : 'failed', error: `Resend HTTP ${response.status}` };
  }
  const value = await response.json();
  if (typeof value?.id !== 'string' || !value.id) return { status: 'retry', error: 'missing resend id' };
  return { status: 'succeeded', receipt: value.id };
}

async function dispatchGa4Mp(db, env, job, payload, fetcher) {
  const session = await db.prepare(
    `SELECT s.consent_analytics, q.status
     FROM outbound_jobs q
     JOIN analytics_sessions s ON s.session_id = COALESCE(
       (SELECT session_id FROM inquiries WHERE id = q.entity_id),
       (SELECT session_id FROM journey_events WHERE event_id = q.entity_id)
     )
     WHERE q.id = ?`
  ).bind(job.id).first();
  if (session?.consent_analytics !== 'granted' || !['pending', 'retry'].includes(session.status)) {
    return { status: 'disconnected', error: 'Analytics consent unavailable or withdrawn' };
  }
  const cfg = await getIntegrationConfig(db, 'ga4');
  const measurementId = cfg?.config?.measurement_id || env.ANALYTICS_ID || '';
  const secrets = await resolveProviderSecrets(db, env, 'ga4', { api_secret: 'GA4_API_SECRET' });
  if (!cfg?.enabled || !cfg.config?.mp_enabled || !measurementId || !secrets.api_secret) {
    return { status: 'disconnected', error: 'GA4 Measurement Protocol not connected' };
  }
  const endpoint =
    (env.GA4_MP_ENDPOINT || 'https://www.google-analytics.com/mp/collect') +
    `?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(secrets.api_secret)}`;
  const res = await fetcher(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: payload.client_id,
      consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
      events: payload.events
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (res.ok) return { status: 'succeeded', receipt: `ga4:${res.status}` };
  return { status: res.status >= 500 || res.status === 429 ? 'retry' : 'failed', error: `GA4 MP HTTP ${res.status}` };
}

async function dispatchMetaCapi(db, env, payload, fetcher) {
  const cfg = await getIntegrationConfig(db, 'meta');
  const pixelId = cfg?.config?.pixel_id || '';
  const secrets = await resolveProviderSecrets(db, env, 'meta', { access_token: 'META_ACCESS_TOKEN' });
  if (!cfg?.enabled || !cfg.config?.capi_enabled || !pixelId || !secrets.access_token) {
    return { status: 'disconnected', error: 'Meta Conversions API not connected' };
  }

  const userData = {};
  if (payload.email) userData.em = [await sha256NormalizedPii(payload.email, 'email')];
  if (payload.phone) userData.ph = [await sha256NormalizedPii(payload.phone, 'phone')];
  if (payload.fbc) userData.fbc = payload.fbc;
  if (payload.fbp) userData.fbp = payload.fbp;

  const eventObj = {
    event_name: payload.event_name,
    event_time: payload.event_time,
    event_id: payload.event_id,
    action_source: 'website',
    event_source_url: payload.event_source_url || (env.SITE_ORIGIN || 'https://theautovos.com') + '/get-a-quote/',
    user_data: userData,
    custom_data: {
      ...(payload.service ? { content_category: payload.service } : {}),
      ...(payload.value !== undefined ? { value: payload.value, currency: payload.currency || 'USD' } : {})
    }
  };

  const base = env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';
  const res = await fetcher(`${base}/${encodeURIComponent(pixelId)}/events`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${secrets.access_token}`
    },
    body: JSON.stringify({ data: [eventObj] }),
    signal: AbortSignal.timeout(10_000)
  });
  if (res.ok) {
    const body = await res.json().catch(() => ({}));
    return { status: 'succeeded', receipt: String(body?.fbtrace_id || 'meta:ok') };
  }
  return { status: res.status >= 500 || res.status === 429 ? 'retry' : 'failed', error: `Meta CAPI HTTP ${res.status}` };
}

async function dispatchGoogleAds(db, env, payload, fetcher) {
  const cfg = await getIntegrationConfig(db, 'google_ads');
  const customerId = (cfg?.config?.customer_id || '').replace(/\D/g, '');
  const action =
    payload.conversion_type === 'purchase'
      ? cfg?.config?.purchase_conversion_action || ''
      : cfg?.config?.lead_conversion_action || '';
  const secrets = await resolveProviderSecrets(db, env, 'google_ads', {
    access_token: 'GOOGLE_ADS_ACCESS_TOKEN',
    developer_token: 'GOOGLE_ADS_DEVELOPER_TOKEN'
  });
  if (!cfg?.enabled || !cfg.config?.conversions_enabled || !customerId || !action || !secrets.access_token || !secrets.developer_token) {
    return { status: 'disconnected', error: 'Google Ads conversion upload not connected' };
  }

  const userIdentifiers = [];
  if (payload.email) userIdentifiers.push({ hashedEmail: await sha256NormalizedPii(payload.email, 'email') });
  if (payload.phone) userIdentifiers.push({ hashedPhoneNumber: await sha256NormalizedPii(payload.phone, 'phone') });

  const conversion = {
    conversionAction: action.startsWith('customers/') ? action : `customers/${customerId}/conversionActions/${action}`,
    conversionDateTime: payload.conversion_date_time,
    orderId: payload.order_id,
    ...(payload.gclid ? { gclid: payload.gclid } : {}),
    ...(payload.gbraid ? { gbraid: payload.gbraid } : {}),
    ...(payload.wbraid ? { wbraid: payload.wbraid } : {}),
    ...(payload.conversion_value !== undefined ? { conversionValue: payload.conversion_value, currencyCode: payload.currency_code || 'USD' } : {}),
    ...(userIdentifiers.length ? { userIdentifiers } : {})
  };

  const base = env.GOOGLE_ADS_API_BASE || 'https://googleads.googleapis.com/v18';
  const res = await fetcher(`${base}/customers/${customerId}:uploadClickConversions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${secrets.access_token}`,
      'developer-token': secrets.developer_token
    },
    body: JSON.stringify({ conversions: [conversion], partialFailure: true }),
    signal: AbortSignal.timeout(10_000)
  });
  if (res.ok) return { status: 'succeeded', receipt: `gads:${payload.order_id}` };
  return { status: res.status >= 500 || res.status === 429 ? 'retry' : 'failed', error: `Google Ads HTTP ${res.status}` };
}

async function dispatchDelivrPurchase(db, env, job, payload, fetcher, now) {
  const purchase = await db.prepare('SELECT * FROM delivr_purchases WHERE id = ?').bind(payload.purchase_id).first();
  if (!purchase) return { status: 'failed', error: 'Missing Delivr purchase record' };

  const secrets = await resolveProviderSecrets(db, env, 'delivr', {
    makelark_api_key: 'DELIVR_MAKELARK_API_KEY',
    caleb_api_key: 'DELIVR_CALEB_API_KEY'
  });
  // Always use the persisted payer & idempotency_key from delivr_purchases across retries!
  const apiKey = purchase.payer === 'caleb' ? secrets.caleb_api_key : secrets.makelark_api_key;
  if (!apiKey) {
    return { status: 'retry', error: `Delivr API key missing for payer ${purchase.payer}` };
  }

  const endpoint = env.DELIVR_API_BASE || 'https://api.delivr.ai/v1';
  const res = await fetcher(`${endpoint}/projects/${encodeURIComponent(payload.project_id)}/resolutions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      'idempotency-key': purchase.idempotency_key,
      'x-delivr-payer': purchase.payer
    },
    body: JSON.stringify({
      payer: purchase.payer,
      idempotency_key: purchase.idempotency_key,
      max_charge_cents: purchase.max_charge_cents,
      captures: payload.captures
    }),
    signal: AbortSignal.timeout(12_000)
  });

  if (res.ok) {
    const body = await res.json().catch(() => ({}));
    const actualCents =
      typeof body?.charged_cents === 'number' && body.charged_cents >= 0
        ? Math.min(purchase.max_charge_cents, Math.floor(body.charged_cents))
        : purchase.max_charge_cents;
    const sessionIds = JSON.parse(purchase.session_ids_json || '[]');
    const stmts = [
      db
        .prepare(
          `UPDATE delivr_purchases
           SET status = 'succeeded', actual_charge_cents = ?, provider_ref = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(actualCents, String(body?.resolution_id || 'delivr:ok'), now, purchase.id),
      db
        .prepare(
          `UPDATE delivr_budget
           SET spent_cents = spent_cents + ?, reserved_cents = MAX(0, reserved_cents - ?), updated_at = ?
           WHERE id = 1`
        )
        .bind(actualCents, purchase.max_charge_cents, now)
    ];
    for (const sid of sessionIds) {
      stmts.push(
        db.prepare(`UPDATE analytics_sessions SET delivr_status = 'purchased', last_seen_at = ? WHERE session_id = ?`).bind(now, sid)
      );
    }
    await db.batch(stmts);
    return { status: 'succeeded', receipt: String(body?.resolution_id || 'delivr:ok') };
  }

  if (res.status >= 500 || res.status === 429) {
    return { status: 'retry', error: `Delivr HTTP ${res.status}` };
  }

  // Permanent rejection: release reserved budget and mark failed.
  await db.batch([
    db.prepare(`UPDATE delivr_purchases SET status = 'failed', updated_at = ? WHERE id = ?`).bind(now, purchase.id),
    db
      .prepare(`UPDATE delivr_budget SET reserved_cents = MAX(0, reserved_cents - ?), updated_at = ? WHERE id = 1`)
      .bind(purchase.max_charge_cents, now)
  ]);
  return { status: 'failed', error: `Delivr permanent rejection HTTP ${res.status}` };
}

export async function drainOutboundJobs(db, env, { fetcher = fetch, now = nowIso(), limit = 25 } = {}) {
  if (!db) return { processed: 0, succeeded: 0, retried: 0, failed: 0, skipped: 0 };

  const due = await db
    .prepare(
      `SELECT * FROM outbound_jobs
       WHERE status IN ('pending','retry') AND next_attempt_at <= ?
       ORDER BY created_at ASC LIMIT ?`
    )
    .bind(now, limit)
    .all();

  const rows = due?.results || [];
  let succeeded = 0;
  let retried = 0;
  let failed = 0;
  let skipped = 0;

  for (const candidate of rows) {
    const job = candidate.job_type === 'shopmonkey_lead' ? await claimShopmonkeyLead(db, candidate, now) : candidate;
    if (!job) continue;
    const payload = JSON.parse(job.payload_json || '{}');
    let result;
    try {
      if (job.job_type === 'email_notification') {
        result = await deliverInquiryEmail(payload, env, fetcher);
      } else if (job.job_type === 'shopmonkey_lead') {
        result = await dispatchShopmonkeyLead(db, env, job, payload, fetcher, now);
      } else if (job.job_type === 'ga4_mp') {
        result = await dispatchGa4Mp(db, env, job, payload, fetcher);
      } else if (job.job_type === 'meta_capi') {
        result = await dispatchMetaCapi(db, env, payload, fetcher);
      } else if (job.job_type === 'google_ads') {
        result = await dispatchGoogleAds(db, env, payload, fetcher);
      } else if (job.job_type === 'delivr_purchase') {
        result = await dispatchDelivrPurchase(db, env, job, payload, fetcher, now);
      } else {
        result = { status: 'failed', error: `Unknown job_type ${job.job_type}` };
      }
    } catch (err) {
      result = { status: 'retry', error: String(err.message || err).slice(0, 500) };
    }

    const nextAttempts = Number(job.attempts || 0) + 1;

    if (result.status === 'succeeded') {
      succeeded++;
      await db
        .prepare(
          `UPDATE outbound_jobs
           SET status = 'succeeded', attempts = ?, provider_receipt = ?, last_error = '', updated_at = ?
           WHERE id = ?`
        )
        .bind(nextAttempts, String(result.receipt || '').slice(0, 200), now, job.id)
        .run();
    } else if (result.status === 'disconnected') {
      skipped++;
      await db
        .prepare(
          `UPDATE outbound_jobs
           SET status = 'skipped_disconnected', attempts = ?, last_error = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextAttempts, String(result.error || '').slice(0, 500), now, job.id)
        .run();
    } else if (result.status === 'retry' && nextAttempts < Number(job.max_attempts || 8)) {
      retried++;
      const delay = BACKOFF_MS[Math.min(nextAttempts - 1, BACKOFF_MS.length - 1)];
      const nextAt = addMsIso(now, delay);
      await db
        .prepare(
          `UPDATE outbound_jobs
           SET status = 'retry', attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextAttempts, nextAt, String(result.error || '').slice(0, 500), now, job.id)
        .run();
    } else {
      failed++;
      // If a Delivr purchase exhausts retries, release reserved budget safely.
      if (job.job_type === 'delivr_purchase' && payload.purchase_id) {
        const p = await db.prepare('SELECT max_charge_cents, status FROM delivr_purchases WHERE id = ?').bind(payload.purchase_id).first();
        if (p && p.status === 'pending') {
          await db.batch([
            db.prepare(`UPDATE delivr_purchases SET status = 'failed', updated_at = ? WHERE id = ?`).bind(now, payload.purchase_id),
            db
              .prepare(`UPDATE delivr_budget SET reserved_cents = MAX(0, reserved_cents - ?), updated_at = ? WHERE id = 1`)
              .bind(p.max_charge_cents, now)
          ]);
        }
      }
      await db
        .prepare(
          `UPDATE outbound_jobs
           SET status = 'failed', attempts = ?, last_error = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextAttempts, String(result.error || '').slice(0, 500), now, job.id)
        .run();
    }
  }

  return { processed: rows.length, succeeded, retried, failed, skipped };
}
