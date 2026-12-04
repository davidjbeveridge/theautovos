// Worker-compatible inquiry handler.
// Extends existing fixed-recipient inquiry flow with D1 atomic business+event+outbox commit,
// scoped transaction_id idempotency, 30-day attribution snapshot, and separate follow-up permission.
// Preserves stateless/simulated demo compatibility when D1 is not bound.

import { resolveAttribution } from './attribution.mjs';
import {
  checkScopedIdempotency,
  cleanId,
  getIntegrationConfig,
  hashPayload,
  markDirtyDateStatement,
  nowIso,
  parseCookies,
  sha256Hex,
  statDate
} from './db.mjs';
import { drainOutboundJobs } from './outbound.mjs';
import { shopmonkeyLeadDestination } from './shopmonkey-leads.mjs';

export const RECIPIENT = 'theautovos@gmail.com';
export const SERVICE_IDS = ['tint', 'ppf', 'ceramic', 'windshield', 'general'];
const json = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function validate(data) {
  const errors = {};
  const limits = { name: 100, email: 254, phone: 40, message: 2000, vehicle: 120, timing: 100 };
  for (const [key, max] of Object.entries(limits))
    if (data[key] !== undefined && (typeof data[key] !== 'string' || data[key].length > max))
      errors[key] = 'Please shorten this field and use plain text.';
  if (!clean(data.name, 100)) errors.name = 'Enter your name.';
  if (!SERVICE_IDS.includes(data.service)) errors.service = 'Choose a service.';
  if (!['email', 'phone'].includes(data.reply)) errors.reply = 'Choose email or phone.';
  if (!clean(data.vehicle, 120)) errors.vehicle = 'Enter your vehicle year, make and model.';
  const email = clean(data.email, 254),
    phone = clean(data.phone, 40);
  if ((data.reply === 'email' || email) && (!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email) || /[\r\n]/.test(data.email)))
    errors.email = 'Enter a valid email address.';
  if ((data.reply === 'phone' || phone) && (!/^[+\d() .-]{7,40}$/.test(phone) || phone.replace(/\D/g, '').length < 7))
    errors.phone = 'Enter a valid phone number.';
  if (data.consent !== true) errors.consent = 'Please allow us to reply to this inquiry.';
  if (data.followup_permission !== undefined && typeof data.followup_permission !== 'boolean')
    errors.followup_permission = 'Invalid follow-up permission value.';
  return errors;
}

function context(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const safe = {};
  // Campaign IDs must be bounded slugs. Never accept arbitrary query strings or free text.
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'])
    if (typeof raw[key] === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw[key])) safe[key] = raw[key];
  if (typeof raw.landing === 'string' && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(raw.landing)) safe.landing = raw.landing;
  if (typeof raw.referrer === 'string' && /^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/i.test(raw.referrer)) safe.referrer = raw.referrer;
  return safe;
}

async function readBounded(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error('empty');
  let size = 0,
    parts = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 12288) {
        await reader.cancel();
        throw Error('large');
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
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function handleInquiry(
  request,
  { origin, verifySpam, limit, deliver, db = null, env = null, ctx = null, fetcher = fetch, available = true, demo = false, now = nowIso() } = {}
) {
  if (request.method !== 'POST') return json(405, { state: 'rejected', message: 'Use the inquiry form to submit a request.' });
  if (request.headers.get('origin') !== origin) return json(403, { state: 'rejected', message: 'Open the form on this website and try again.' });
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''))
    return json(415, { state: 'rejected', message: 'Unsupported request format.' });
  if (Number(request.headers.get('content-length')) > 12288) return json(413, { state: 'rejected', message: 'The inquiry is too large.' });
  let data;
  try {
    data = await readBounded(request);
  } catch (err) {
    return json(err.message === 'large' ? 413 : 400, { state: 'rejected', message: 'The inquiry could not be read.' });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return json(400, { state: 'rejected', message: 'Invalid inquiry.' });
  if (data.website) return json(400, { state: 'rejected', message: 'The spam check did not pass.' });
  const errors = validate(data);
  if (Object.keys(errors).length) return json(422, { state: 'invalid', errors });

  const normalizedFields = {
    service: data.service,
    reply: data.reply,
    consent: true,
    followup_permission: data.followup_permission === true,
    draft_id: cleanId(data.draft_id, 128) || '',
    name: clean(data.name, 100),
    email: clean(data.email, 254),
    phone: clean(data.phone, 40),
    message: clean(data.message, 2000),
    vehicle: clean(data.vehicle, 120),
    timing: clean(data.timing, 100)
  };
  const transactionId = cleanId(data.transaction_id, 128) || crypto.randomUUID();
  const requestHash = db && !demo ? await hashPayload(normalizedFields) : '';

  // Scoped idempotency check BEFORE Turnstile/rate-limit so an identical retry returns the exact original receipt!
  if (db && !demo && data.transaction_id) {
    const idem = await checkScopedIdempotency(db, 'inquiry.submit', transactionId, requestHash);
    if (idem.hit) {
      if (idem.conflict) {
        return json(409, {
          state: 'conflict',
          error: 'transaction_id_mismatch',
          message: 'This submission ID was already used with different details.'
        });
      }
      return json(idem.status, idem.body);
    }
  }

  if (!available || !verifySpam || !limit || (!db && !deliver))
    return json(503, { state: 'unavailable', message: 'Online inquiries are unavailable. Please call or email the studio.' });
  try {
    if (!(await limit(request)))
      return json(429, { state: 'rejected', message: 'Too many attempts. Wait a little or contact the studio directly.' });
  } catch {
    return json(503, { state: 'unavailable', message: 'Online inquiries are temporarily unavailable. Please call or email.' });
  }
  if (typeof data.token !== 'string' || data.token.length > 2048)
    return json(400, { state: 'rejected', message: 'Complete the spam check and try again.' });
  try {
    if (!(await verifySpam(data.token, request)))
      return json(400, { state: 'rejected', message: 'The spam check expired or did not pass. Please try again.' });
  } catch {
    return json(503, { state: 'unavailable', message: 'We could not verify the spam check. Please try again or call.' });
  }

  const id = crypto.randomUUID(),
    source = context(data.context);
  const lead = {
    id,
    transaction_id: transactionId,
    createdAt: now,
    to: RECIPIENT,
    ...normalizedFields,
    source
  };

  // D1 transactional outbox path (Req 1, 2, 3, 4, 5): commit inquiry + lead event + draft transition + outbound jobs atomically.
  if (db && !demo) {
    const cookies = parseCookies(request);
    const sessionId = cleanId(cookies.av_sid, 128) || null;
    const session = sessionId
      ? await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sessionId).first()
      : null;
    const visitorId = session?.visitor_id || cleanId(cookies.av_vid, 128) || null;
    const trafficClass = session?.traffic_class || 'unverified';
    const attribution = await resolveAttribution(db, {
      visitorId,
      sessionId,
      inquiryTime: now,
      fallbackContext: source
    });
    lead.attribution = attribution;

    const dateStr = statDate(now);
    const followupAt = lead.followup_permission ? now : null;
    const leadEventId = 'lead:' + id;
    const leadEventPayload = {
      inquiry_id: id,
      service: lead.service,
      followup_permission: lead.followup_permission,
      campaign_id: attribution.campaign_id || '',
      platform: attribution.platform || 'direct',
      page_variant: attribution.page_variant || 'default'
    };
    const leadPayloadHash = await hashPayload(leadEventPayload);

    const metaCfg = await getIntegrationConfig(db, 'meta');
    const gadsCfg = await getIntegrationConfig(db, 'google_ads');
    const gaCfg = await getIntegrationConfig(db, 'ga4');
    const ga4LeadQueued = Boolean(session?.consent_analytics === 'granted' && gaCfg?.enabled && gaCfg.config?.mp_enabled);

    const receipt = {
      state: 'accepted',
      id,
      transaction_id: transactionId,
      lead_event_id: leadEventId,
      ga4_lead_queued: ga4LeadQueued,
      message:
        'Your inquiry was accepted for delivery. This is not a booking. If you do not hear back, contact the studio with this reference.'
    };

    const batch = [
      db
        .prepare(
          `INSERT INTO idempotency_keys (scope, transaction_id, request_hash, response_status, response_body, entity_id, created_at)
           VALUES ('inquiry.submit', ?, ?, 200, ?, ?, ?)`
        )
        .bind(transactionId, requestHash, JSON.stringify(receipt), id, now),
      db
        .prepare(
          `INSERT INTO inquiries (
            id, transaction_id, draft_id, session_id, visitor_id,
            service, vehicle, timing, message, name, reply, email, phone,
            reply_consent, followup_permission, followup_permission_at,
            attributed_touch_id, managed_campaign_id, attribution_json, traffic_class, stat_date, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          transactionId,
          normalizedFields.draft_id || null,
          sessionId,
          visitorId,
          lead.service,
          lead.vehicle,
          lead.timing,
          lead.message,
          lead.name,
          lead.reply,
          lead.email,
          lead.phone,
          lead.followup_permission ? 1 : 0,
          followupAt,
          attribution.attributed_touch_id || null,
          attribution.managed_campaign_id || null,
          JSON.stringify(attribution),
          trafficClass,
          dateStr,
          now
        ),
      db
        .prepare(
          `INSERT INTO journey_events (
            event_id, session_id, visitor_id, event_type, service_topic, page_path,
            payload_json, payload_hash, traffic_class, stat_date, occurred_at, created_at
          ) VALUES (?, ?, ?, 'lead_accepted', ?, '/get-a-quote/', ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          leadEventId,
          sessionId || id,
          visitorId || id,
          lead.service,
          JSON.stringify(leadEventPayload),
          leadPayloadHash,
          trafficClass,
          dateStr,
          now,
          now
        ),
      // Notification email outbound job (deduplicated per inquiry).
      db
        .prepare(
          `INSERT INTO outbound_jobs (
            id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
          ) VALUES (?, 'email_notification', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), 'inquiry:' + id, id, JSON.stringify(lead), transactionId, now, now, now),
      markDirtyDateStatement(db, dateStr, 'inquiry_accepted', now)
    ];

    const shopmonkeyDestination = shopmonkeyLeadDestination(env);
    if (shopmonkeyDestination) {
      batch.push(db.prepare(
        `INSERT INTO outbound_jobs (
           id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, next_attempt_at, created_at, updated_at
         ) VALUES (?, 'shopmonkey_lead', ?, ?, ?, ?, ?, ?, ?)`
      ).bind(crypto.randomUUID(), 'inquiry:' + id, id, JSON.stringify(shopmonkeyDestination), transactionId, now, now, now));
    }

    // Transition linked draft atomically so delayed autosaves can never restore it!
    if (normalizedFields.draft_id && cookies.av_draft_token) {
      const tokenHash = await sha256Hex(cookies.av_draft_token);
      batch.push(
        db
          .prepare(
            `UPDATE quote_drafts
             SET status = 'submitted', inquiry_id = ?, submitted_at = ?, updated_at = ?
             WHERE id = ? AND token_hash = ? AND status = 'active'`
          )
          .bind(id, now, now, normalizedFields.draft_id, tokenHash)
      );
    }

    // Enqueue eligible GA4 MP, Meta CAPI, and Google Ads lead jobs atomically.
    const consentAdvertising = session?.consent_advertising === 'granted';

    if (ga4LeadQueued) {
      batch.push(
        db
          .prepare(
            `INSERT INTO outbound_jobs (
              id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
            ) VALUES (?, 'ga4_mp', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            leadEventId,
            id,
            JSON.stringify({
              client_id: /^\d{1,20}\.\d{1,20}$/.test(data.ga_client_id) ? data.ga_client_id : session.ga_client_id || visitorId,
              events: [
                {
                  name: 'generate_lead',
                  params: {
                    service: lead.service,
                    ...(/^\d{1,15}$/.test(data.ga_session_id) ? { session_id: Number(data.ga_session_id) } : {})
                  }
                }
              ]
            }),
            leadEventId,
            now,
            now,
            now
          )
      );
    }

    if (consentAdvertising && metaCfg?.enabled && metaCfg.config?.capi_enabled) {
      batch.push(
        db
          .prepare(
            `INSERT INTO outbound_jobs (
              id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
            ) VALUES (?, 'meta_capi', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            leadEventId,
            id,
            JSON.stringify({
              event_name: 'Lead',
              event_id: leadEventId,
              event_time: Math.floor(new Date(now).getTime() / 1000),
              event_source_url: (origin || 'https://theautovos.com') + '/get-a-quote/',
              service: lead.service,
              email: lead.email,
              phone: lead.phone,
              fbc: attribution.fbc || '',
              fbp: attribution.fbp || ''
            }),
            leadEventId,
            now,
            now,
            now
          )
      );
    }

    if (consentAdvertising && gadsCfg?.enabled && gadsCfg.config?.conversions_enabled) {
      batch.push(
        db
          .prepare(
            `INSERT INTO outbound_jobs (
              id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
            ) VALUES (?, 'google_ads', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            leadEventId,
            id,
            JSON.stringify({
              conversion_type: 'lead',
              order_id: leadEventId,
              conversion_date_time: now,
              gclid: attribution.gclid || '',
              gbraid: attribution.gbraid || '',
              wbraid: attribution.wbraid || '',
              email: lead.email,
              phone: lead.phone
            }),
            leadEventId,
            now,
            now,
            now
          )
      );
    }

    try {
      await db.batch(batch);
    } catch (err) {
      // Handle concurrent race on (scope, transaction_id) safely.
      const raced = await checkScopedIdempotency(db, 'inquiry.submit', transactionId, requestHash);
      if (raced.hit) {
        if (raced.conflict) {
          return json(409, {
            state: 'conflict',
            error: 'transaction_id_mismatch',
            message: 'This submission ID was already used with different details.'
          });
        }
        return json(raced.status, raced.body);
      }
      throw err;
    }

    // Dispatch outbound jobs off the request path via waitUntil when available.
    if (ctx && typeof ctx.waitUntil === 'function' && env) {
      ctx.waitUntil(drainOutboundJobs(db, env, { fetcher, now }));
    }

    return json(200, receipt);
  }

  // Legacy stateless / simulated demo fallback (no D1 binding).
  try {
    const result = await deliver(lead);
    if (result?.accepted !== true)
      return json(502, {
        state: 'failed',
        message: 'Your inquiry could not be sent. Your details are still here. Please call or email us.'
      });
    return json(200, {
      state: demo ? 'simulated' : 'accepted',
      id,
      transaction_id: transactionId,
      message: demo
        ? 'Demo complete. No email was sent and no inquiry was saved.'
        : 'Your inquiry was accepted for delivery. This is not a booking. If you do not hear back, contact the studio with this reference.'
    });
  } catch {
    return json(504, {
      state: 'uncertain',
      id,
      message: 'We could not confirm delivery. It may have gone through. Please call or email with this reference before sending again.'
    });
  }
}

export function productionDependencies(env, fetcher = fetch, ctx = null) {
  let host;
  try {
    host = new URL(env.SITE_ORIGIN).hostname;
  } catch {}
  const provider = env.MAIL_PROVIDER || 'resend';
  const transportReady =
    provider === 'cloudflare' ? typeof env.INQUIRY_EMAIL?.send === 'function' : provider === 'resend' && !!env.RESEND_API_KEY;
  const available = !!(host && env.TURNSTILE_SECRET && transportReady && env.MAIL_FROM && env.INQUIRY_RATE_LIMITER?.limit);
  return {
    origin: env.SITE_ORIGIN,
    db: env.DB || null,
    env,
    ctx,
    fetcher,
    available,
    limit: async (request) => {
      const ip = request.headers.get('cf-connecting-ip');
      if (!ip) return false;
      return (await env.INQUIRY_RATE_LIMITER.limit({ key: ip })).success;
    },
    verifySpam: async (token, request) => {
      if (!token || token === 'local-demo') return false;
      const response = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET,
          response: token,
          remoteip: request.headers.get('cf-connecting-ip') || ''
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) return false;
      const value = await response.json();
      return value.success === true && value.hostname === host && value.action === 'inquiry';
    },
    deliver: async (lead) => {
      const body = {
        from: env.MAIL_FROM,
        to: [RECIPIENT],
        subject: 'Auto Vos inquiry: ' + lead.service,
        text: `Inquiry reference: ${lead.id}\nReceived: ${lead.createdAt}\nName: ${lead.name}\nPreferred reply: ${lead.reply}\nEmail: ${lead.email}\nPhone: ${lead.phone}\nService: ${lead.service}\nVehicle: ${lead.vehicle}\nTiming: ${lead.timing}\nPermission to reply: yes\nSource: ${JSON.stringify(lead.source)}\n\n${lead.message}`,
        ...(lead.email ? { reply_to: lead.email } : {})
      };
      if (provider === 'cloudflare') {
        const { reply_to, ...message } = body;
        let timer;
        try {
          const result = await Promise.race([
            env.INQUIRY_EMAIL.send({ ...message, ...(reply_to ? { replyTo: reply_to } : {}) }),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(Error('unconfirmed provider receipt')), 10000);
            })
          ]);
          if (typeof result?.messageId !== 'string' || !result.messageId) throw Error('unconfirmed provider receipt');
          return { accepted: true };
        } catch (error) {
          if (
            [
              'E_VALIDATION_ERROR',
              'E_FIELD_MISSING',
              'E_SENDER_NOT_VERIFIED',
              'E_RECIPIENT_NOT_ALLOWED',
              'E_RECIPIENT_SUPPRESSED',
              'E_SENDER_DOMAIN_NOT_AVAILABLE',
              'E_CONTENT_TOO_LARGE',
              'E_DELIVERY_FAILED',
              'E_RATE_LIMIT_EXCEEDED',
              'E_DAILY_LIMIT_EXCEEDED'
            ].includes(error.code)
          )
            return { accepted: false };
          throw Error('uncertain provider result');
        } finally {
          clearTimeout(timer);
        }
      }
      const response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + env.RESEND_API_KEY,
          'content-type': 'application/json',
          'idempotency-key': lead.id
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) {
        if (response.status >= 500) throw Error('uncertain provider result');
        return { accepted: false };
      }
      const value = await response.json();
      if (typeof value.id !== 'string' || !value.id) throw Error('unconfirmed provider receipt');
      return { accepted: true };
    }
  };
}
