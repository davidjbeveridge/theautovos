// First-party edge document request logging, Invisible Turnstile session integrity,
// single-use session-bound nonces, strict browser event allowlist, and rate limiting.

import { buildTouchFromInput, recordTouch } from './attribution.mjs';
import {
  addMsIso,
  BROWSER_EVENT_ALLOWLIST,
  cleanHost,
  cleanId,
  cleanSlug,
  DISALLOWED_EVENT_TYPES,
  getIntegrationConfig,
  hashPayload,
  jsonResponse,
  markDirtyDateStatement,
  normalizeCanonicalPath,
  nowIso,
  parseCookies,
  randomToken,
  readBoundedJson,
  serializeCookie,
  SERVICE_TOPICS,
  sha256Hex,
  statDate,
  topicForPath
} from './db.mjs';
import { clientDelivrConfig, getDelivrState, isSessionEligibleForDelivrCapture, sanitizeDelivrCapturePayload } from './delivr.mjs';

const KNOWN_BOT_UA = /(googlebot|bingbot|applebot|duckduckbot|yandexbot|baiduspider|oai-searchbot|gptbot|chatgpt-user|perplexitybot|claudebot|anthropic-ai|facebookexternalhit|twitterbot|linkedinbot|slackbot|whatsapp|semrushbot|ahrefsbot|petalbot)/i;
const AUTOMATION_UA = /(headlesschrome|playwright|puppeteer|selenium|phantomjs|webdriver|curl\/|wget\/|python-requests|httpx|scrapy|go-http-client)/i;
const FORM_PROGRESS_STEPS = new Set([
  'form_start',
  'service_selected',
  'vehicle_entered',
  'contact_entered',
  'consent_checked',
  'submit_attempted'
]);
const ALLOWED_PAYLOAD_KEYS = new Set([
  'service',
  'active_ms',
  'cta_target',
  'cta_location',
  'step',
  'form_location',
  'map_source',
  'video_id',
  'page_variant'
]);

export function classifyTraffic(request) {
  const ua = request.headers.get('user-agent') || '';
  const cfBot = request.cf?.botManagement;
  if (cfBot?.verifiedBot === true || KNOWN_BOT_UA.test(ua)) {
    return { traffic_class: 'known_bot', bot_reason: cfBot?.verifiedBot ? 'cf_verified_bot' : 'known_crawler_ua' };
  }
  if (typeof cfBot?.score === 'number' && cfBot.score < 30) {
    return { traffic_class: 'suspected_automation', bot_reason: 'cf_low_bot_score' };
  }
  if (!ua || AUTOMATION_UA.test(ua)) {
    return { traffic_class: 'suspected_automation', bot_reason: ua ? 'automation_ua' : 'missing_ua' };
  }
  return { traffic_class: 'unverified', bot_reason: '' };
}

export async function recordEdgeDocumentRequest(request, response, env, { now = nowIso() } = {}) {
  if (!env?.DB) return;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return;
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  const { traffic_class, bot_reason } = classifyTraffic(request);
  const canonical = normalizeCanonicalPath(url.pathname);
  const topic = topicForPath(canonical);
  const refHost = cleanHost(request.headers.get('referer') || '');
  const hasUtm = ['utm_source', 'utm_medium', 'utm_campaign'].some((k) => url.searchParams.has(k)) ? 1 : 0;
  const hasClickId = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'].some((k) => url.searchParams.has(k)) ? 1 : 0;
  const variant = cleanSlug(url.searchParams.get('variant') || env.PAGE_VARIANT || 'default', 48) || 'default';
  const cacheStatus = cleanSlug(response.headers.get('cf-cache-status') || '', 32);
  const country = cleanSlug(request.cf?.country || request.headers.get('cf-ipcountry') || '', 8);
  const dateStr = statDate(now);

  await env.DB.batch([
    env.DB
      .prepare(
        `INSERT INTO edge_requests (
          id, occurred_at, stat_date, path, canonical_path, service_topic, status, method,
          traffic_class, bot_reason, referrer_host, has_utm, has_click_id, page_variant, cache_status, country, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        now,
        dateStr,
        canonical,
        canonical,
        topic,
        response.status,
        method,
        traffic_class,
        bot_reason,
        refHost,
        hasUtm,
        hasClickId,
        variant,
        cacheStatus,
        country,
        now
      ),
    markDirtyDateStatement(env.DB, dateStr, 'edge_request', now)
  ]);
}

async function issueNonce(db, sessionId, purpose, now, ttlMs = 15 * 60 * 1000) {
  const raw = randomToken(24);
  const hash = await sha256Hex(raw);
  const expiresAt = addMsIso(now, ttlMs);
  await db
    .prepare('INSERT INTO session_nonces (nonce_hash, session_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(hash, sessionId, purpose, expiresAt, now)
    .run();
  return raw;
}

async function consumeNonce(db, sessionId, purpose, rawNonce, now) {
  if (typeof rawNonce !== 'string' || rawNonce.length < 16 || rawNonce.length > 128) return false;
  const hash = await sha256Hex(rawNonce);
  const res = await db
    .prepare(
      `UPDATE session_nonces
       SET used_at = ?
       WHERE nonce_hash = ? AND session_id = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?`
    )
    .bind(now, hash, sessionId, purpose, now)
    .run();
  return Boolean(res?.meta?.changes === 1);
}

function parseConsentCookie(raw) {
  const out = { analytics: 'denied', advertising: 'denied', matching: 'denied' };
  if (!raw || typeof raw !== 'string') return out;
  for (const part of raw.split('&')) {
    const [k, v] = part.split('=');
    if ((k === 'analytics' || k === 'advertising' || k === 'matching') && (v === 'granted' || v === 'denied')) {
      out[k] = v;
    }
  }
  return out;
}

function encodeConsentCookie(c) {
  return `analytics=${c.analytics}&advertising=${c.advertising}&matching=${c.matching}`;
}

async function clientGa4Config(db, env, consent) {
  if (consent.analytics !== 'granted') return { enabled: false };
  const cfg = await getIntegrationConfig(db, 'ga4');
  const id = cfg?.config?.measurement_id || env.ANALYTICS_ID;
  return cfg?.enabled && cfg.config?.client_enabled && /^G-[A-Z0-9]+$/.test(id)
    ? { enabled: true, measurement_id: id }
    : { enabled: false };
}

function revokeQueuedGa4(db, sessionId, now) {
  return db.prepare(
    `UPDATE outbound_jobs
     SET status = 'skipped_disconnected', last_error = 'Analytics consent withdrawn', updated_at = ?
     WHERE job_type = 'ga4_mp' AND status IN ('pending', 'retry')
       AND entity_id IN (
         SELECT event_id FROM journey_events WHERE session_id = ?
         UNION ALL SELECT id FROM inquiries WHERE session_id = ?
       )`
  ).bind(now, sessionId, sessionId);
}

function sanitizeEventPayload(eventType, rawPayload) {
  if (rawPayload !== undefined && (typeof rawPayload !== 'object' || rawPayload === null || Array.isArray(rawPayload))) {
    return null;
  }
  const src = rawPayload || {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_PAYLOAD_KEYS.has(key)) return null;
  }
  const safe = {};
  if (src.service !== undefined) {
    if (!SERVICE_TOPICS.includes(src.service)) return null;
    safe.service = src.service;
  }
  if (eventType === 'active_time') {
    const ms = Math.floor(Number(src.active_ms));
    if (!Number.isFinite(ms) || ms <= 0 || ms > 3_600_000) return null;
    safe.active_ms = ms;
  }
  if (eventType === 'form_progress') {
    if (!FORM_PROGRESS_STEPS.has(src.step)) return null;
    safe.step = src.step;
    if (src.form_location && ['footer', 'quote_page'].includes(src.form_location)) safe.form_location = src.form_location;
  }
  if (src.cta_target !== undefined) safe.cta_target = normalizeCanonicalPath(src.cta_target);
  if (src.cta_location !== undefined) safe.cta_location = cleanSlug(src.cta_location, 48);
  if (src.map_source !== undefined && ['contact_button', 'footer_interaction'].includes(src.map_source)) {
    safe.map_source = src.map_source;
  }
  if (src.video_id !== undefined && /^[a-zA-Z0-9_-]{11}$/.test(src.video_id)) safe.video_id = src.video_id;
  if (src.page_variant !== undefined) safe.page_variant = cleanSlug(src.page_variant, 48) || 'default';
  return safe;
}

async function checkAnalyticsRateLimit(request, env, sessionId) {
  const limiter = env?.ANALYTICS_RATE_LIMITER || env?.INQUIRY_RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== 'function') return true;
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const ipRes = await limiter.limit({ key: 'collect:ip:' + ip });
  if (!ipRes?.success) return false;
  if (sessionId) {
    const sessRes = await limiter.limit({ key: 'collect:sid:' + sessionId });
    if (!sessRes?.success) return false;
  }
  return true;
}

function checkSameOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (!origin) return true; // sendBeacon / same-site check still relies on Fetch Metadata if Origin absent
  const expected = env?.SITE_ORIGIN || new URL(request.url).origin;
  return origin === expected;
}

export async function handleCollect(request, env, { fetcher = fetch, now = nowIso() } = {}) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });
  if (!checkSameOrigin(request, env)) return jsonResponse(403, { error: 'Cross-origin collection rejected' });
  if (!env?.DB) return jsonResponse(503, { error: 'Analytics persistence unavailable' });

  let body;
  try {
    body = await readBoundedJson(request, 24576);
  } catch (err) {
    return jsonResponse(err.code === 'large' ? 413 : 400, { error: 'Invalid JSON payload' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse(400, { error: 'Invalid request body' });
  }

  const cookies = parseCookies(request);
  const secure = url.protocol === 'https:';
  const db = env.DB;

  // 1. POST /api/collect/session — create/resume session, record touch, issue single-use nonces & runtime flags.
  if (url.pathname === '/api/collect/session') {
    const allowed = await checkAnalyticsRateLimit(request, env, cookies.av_sid || '');
    if (!allowed) return jsonResponse(429, { error: 'Rate limit exceeded' });

    const { traffic_class: detectedClass, bot_reason } = classifyTraffic(request);
    const cookieConsent = parseConsentCookie(cookies.av_consent);
    const bodyConsent = body.consent && typeof body.consent === 'object' ? body.consent : {};
    const gpc = request.headers.get('sec-gpc') === '1' || body.gpc === true ? 1 : 0;
    const consent = {
      analytics: bodyConsent.analytics === 'granted' ? 'granted' : bodyConsent.analytics === 'denied' ? 'denied' : cookieConsent.analytics,
      advertising: bodyConsent.advertising === 'granted' ? 'granted' : bodyConsent.advertising === 'denied' ? 'denied' : cookieConsent.advertising,
      matching: gpc ? 'denied' : (bodyConsent.matching === 'granted' ? 'granted' : bodyConsent.matching === 'denied' ? 'denied' : cookieConsent.matching)
    };

    const existingSid = cleanId(cookies.av_sid, 128);
    let session = existingSid
      ? await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(existingSid).first()
      : null;

    const existingVid = cleanId(cookies.av_vid, 128);
    const visitorId = session?.visitor_id || existingVid || crypto.randomUUID();
    const pageVariant = cleanSlug(body.page_variant || env.PAGE_VARIANT || 'default', 48) || 'default';
    const gaClientId = cleanId(body.ga_client_id, 96) || session?.ga_client_id || '';
    const gaSessionId = cleanId(body.ga_session_id, 96) || session?.ga_session_id || '';

    const delivrState = await getDelivrState(db);

    if (!session) {
      const sessionId = crypto.randomUUID();
      const delivrStatus =
        !delivrState.enabled || !delivrState.connected_at
          ? 'site_history_only'
          : detectedClass === 'known_bot' || detectedClass === 'suspected_automation'
            ? 'ineligible'
            : 'ineligible';
      await db
        .prepare(
          `INSERT INTO analytics_sessions (
            session_id, visitor_id, traffic_class, bot_reason,
            consent_analytics, consent_advertising, consent_matching, gpc,
            ga_client_id, ga_session_id, page_variant, delivr_status, created_at, last_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          sessionId,
          visitorId,
          detectedClass,
          bot_reason,
          consent.analytics,
          consent.advertising,
          consent.matching,
          gpc,
          gaClientId,
          gaSessionId,
          pageVariant,
          delivrStatus,
          now,
          now
        )
        .run();
      session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sessionId).first();
    } else {
      const updateSession = db.prepare(
          `UPDATE analytics_sessions
           SET consent_analytics = ?, consent_advertising = ?, consent_matching = ?, gpc = ?,
               ga_client_id = ?, ga_session_id = ?, last_seen_at = ?
           WHERE session_id = ?`
        )
        .bind(
          consent.analytics,
          consent.advertising,
          consent.matching,
          gpc,
          gaClientId,
          gaSessionId,
          now,
          session.session_id
        );
      const updates = [updateSession];
      if (session.consent_analytics === 'granted' && consent.analytics === 'denied') {
        updates.push(revokeQueuedGa4(db, session.session_id, now));
      }
      await db.batch(updates);
      session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(session.session_id).first();
    }

    // Record landing touch according to visitor's tracking choices.
    const touch = buildTouchFromInput({
      visitorId: session.visitor_id,
      sessionId: session.session_id,
      occurredAt: now,
      landingPath: body.landing_path || body.page_path || '/',
      referrerHost: body.referrer_host || '',
      params: body.params || {},
      pageVariant: session.page_variant,
      trafficClass: session.traffic_class,
      consentAdvertising: session.consent_advertising,
      siteOrigin: env.SITE_ORIGIN || url.origin
    });
    await recordTouch(db, touch);

    const verifyNonce = await issueNonce(db, session.session_id, 'turnstile', now, 10 * 60 * 1000);
    const eventNonce = await issueNonce(db, session.session_id, 'events', now, 30 * 60 * 1000);

    const metaCfg = await getIntegrationConfig(db, 'meta');
    const ga4 = await clientGa4Config(db, env, consent);

    const setCookies = [
      serializeCookie('av_sid', session.session_id, { httpOnly: true, secure, sameSite: 'Lax', maxAge: 86400 }),
      serializeCookie('av_consent', encodeConsentCookie(consent), { httpOnly: false, secure, sameSite: 'Lax', maxAge: 30 * 86400 })
    ];
    // Only persist 30-day cross-visit visitor cookie when analytics or advertising tracking is granted.
    if (consent.advertising === 'granted' || consent.analytics === 'granted') {
      setCookies.push(serializeCookie('av_vid', session.visitor_id, { httpOnly: true, secure, sameSite: 'Lax', maxAge: 30 * 86400 }));
    }

    return jsonResponse(
      200,
      {
        session_id: session.session_id,
        traffic_class: session.traffic_class,
        verify_nonce: verifyNonce,
        event_nonce: eventNonce,
        consent,
        delivr: clientDelivrConfig(session, delivrState),
        meta_pixel:
          consent.advertising === 'granted' && metaCfg?.enabled && metaCfg.config?.pixel_enabled && metaCfg.config?.pixel_id
            ? { enabled: true, pixel_id: metaCfg.config.pixel_id }
            : { enabled: false, pixel_id: '' },
        ga4
      },
      { 'set-cookie': setCookies }
    );
  }

  // 2. POST /api/collect/verify — validate Invisible Turnstile token + session-bound single-use nonce.
  if (url.pathname === '/api/collect/verify') {
    const sid = cleanId(cookies.av_sid || body.session_id, 128);
    if (!sid) return jsonResponse(400, { error: 'Missing analytics session' });
    const session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
    if (!session) return jsonResponse(404, { error: 'Unknown analytics session' });

    const nonceOk = await consumeNonce(db, sid, 'turnstile', body.nonce, now);
    if (!nonceOk) {
      return jsonResponse(409, { verified: false, error: 'Invalid, expired, or already used verification nonce.' });
    }

    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const secret = env.ANALYTICS_TURNSTILE_SECRET || '';
    const expectedHost = new URL(env.SITE_ORIGIN || url.origin).hostname;

    let verified = false;
    let nextClass = session.traffic_class;
    let botReason = session.bot_reason || '';

    if (session.traffic_class === 'known_bot') {
      verified = false;
    } else if (!token || !secret || body.blocked === true) {
      // Blocked or unavailable Invisible Turnstile: fail open for browsing/inquiries, keep session unverified.
      verified = false;
      nextClass = session.traffic_class === 'suspected_automation' ? 'suspected_automation' : 'unverified';
      botReason = !secret ? 'turnstile_unconfigured' : 'turnstile_blocked_or_missing';
    } else {
      try {
        const res = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: new URLSearchParams({
            secret,
            response: token,
            remoteip: request.headers.get('cf-connecting-ip') || ''
          }),
          signal: AbortSignal.timeout(8000)
        });
        if (res.ok) {
          const result = await res.json();
          const hostOk = !result.hostname || result.hostname === expectedHost;
          const actionOk = !result.action || result.action === 'analytics_session';
          const cdataOk = !result.cdata || result.cdata === body.nonce;
          if (result.success === true && hostOk && actionOk && cdataOk) {
            verified = true;
            nextClass = 'verified';
            botReason = '';
          } else {
            const codes = Array.isArray(result['error-codes']) ? result['error-codes'].join(',') : 'verify_failed';
            nextClass = codes.includes('timeout-or-duplicate') ? 'unverified' : 'suspected_automation';
            botReason = codes.slice(0, 64);
          }
        }
      } catch {
        verified = false;
        nextClass = 'unverified';
        botReason = 'turnstile_network_error';
      }
    }

    const delivrState = await getDelivrState(db);
    const updatedCandidate = { ...session, traffic_class: nextClass };
    let nextDelivrStatus = session.delivr_status;
    if (session.delivr_status !== 'purchased' && session.delivr_status !== 'captured') {
      if (!delivrState.connected_at || session.created_at < delivrState.connected_at) {
        nextDelivrStatus = 'site_history_only';
      } else if (isSessionEligibleForDelivrCapture(updatedCandidate, delivrState)) {
        nextDelivrStatus = 'eligible';
      } else {
        nextDelivrStatus = 'ineligible';
      }
    }

    await db.batch([
      db
        .prepare(
          `UPDATE analytics_sessions
           SET traffic_class = ?, bot_reason = ?, turnstile_verified_at = ?, delivr_status = ?, last_seen_at = ?
           WHERE session_id = ?`
        )
        .bind(nextClass, botReason, verified ? now : session.turnstile_verified_at, nextDelivrStatus, now, sid),
      db
        .prepare(
          `UPDATE attribution_touches
           SET traffic_class = ?, eligible = CASE WHEN is_direct = 0 AND ? NOT IN ('known_bot','suspected_automation') THEN 1 ELSE 0 END
           WHERE session_id = ?`
        )
        .bind(nextClass, nextClass, sid)
    ]);

    const refreshed = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
    const nextEventNonce = await issueNonce(db, sid, 'events', now, 30 * 60 * 1000);
    return jsonResponse(200, {
      verified,
      traffic_class: nextClass,
      challenge_required: false,
      event_nonce: nextEventNonce,
      delivr: clientDelivrConfig(refreshed, delivrState)
    });
  }

  // 3. POST /api/collect/consent — update granular visitor tracking choices.
  if (url.pathname === '/api/collect/consent') {
    const sid = cleanId(cookies.av_sid || body.session_id, 128);
    const gpc = request.headers.get('sec-gpc') === '1' || body.gpc === true ? 1 : 0;
    const consent = {
      analytics: body.analytics === 'granted' ? 'granted' : 'denied',
      advertising: body.advertising === 'granted' ? 'granted' : 'denied',
      matching: gpc ? 'denied' : (body.matching === 'granted' ? 'granted' : 'denied')
    };

    let delivrCfg = { enabled: false, mode: 'off', pixel_id: '', disclosed_fields: [] };
    if (sid) {
      const session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
      if (session) {
        const delivrState = await getDelivrState(db);
        const candidate = { ...session, consent_analytics: consent.analytics, consent_advertising: consent.advertising, consent_matching: consent.matching, gpc };
        let nextDelivrStatus = session.delivr_status;
        if (session.delivr_status !== 'purchased') {
          if (!delivrState.connected_at || session.created_at < delivrState.connected_at) {
            nextDelivrStatus = 'site_history_only';
          } else if (isSessionEligibleForDelivrCapture(candidate, delivrState)) {
            nextDelivrStatus = session.delivr_status === 'captured' ? 'captured' : 'eligible';
          } else {
            nextDelivrStatus = 'ineligible';
          }
        }
        const updateSession = db.prepare(
            `UPDATE analytics_sessions
             SET consent_analytics = ?, consent_advertising = ?, consent_matching = ?, gpc = ?, delivr_status = ?, last_seen_at = ?
             WHERE session_id = ?`
          )
          .bind(consent.analytics, consent.advertising, consent.matching, gpc, nextDelivrStatus, now, sid);
        const updates = [updateSession];
        if (consent.analytics === 'denied') updates.push(revokeQueuedGa4(db, sid, now));
        await db.batch(updates);
        const refreshed = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
        delivrCfg = clientDelivrConfig(refreshed, delivrState);
      }
    }

    const setCookies = [
      serializeCookie('av_consent', encodeConsentCookie(consent), { httpOnly: false, secure, sameSite: 'Lax', maxAge: 30 * 86400 })
    ];
    if (consent.advertising === 'denied' && consent.analytics === 'denied') {
      setCookies.push(serializeCookie('av_vid', '', { httpOnly: true, secure, sameSite: 'Lax', maxAge: 0 }));
    }
    const ga4 = sid ? await clientGa4Config(db, env, consent) : { enabled: false };
    return jsonResponse(200, { ok: true, consent, delivr: delivrCfg, ga4 }, { 'set-cookie': setCookies });
  }

  // 4. POST /api/collect/delivr-capture — record restricted Delivr capture receipt for eligible future verified sessions.
  if (url.pathname === '/api/collect/delivr-capture') {
    const sid = cleanId(cookies.av_sid || body.session_id, 128);
    if (!sid) return jsonResponse(400, { error: 'Missing session' });
    const session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
    if (!session) return jsonResponse(404, { error: 'Unknown session' });

    const delivrState = await getDelivrState(db);
    if (!isSessionEligibleForDelivrCapture(session, delivrState)) {
      return jsonResponse(403, { error: 'Session is not eligible for Delivr capture.' });
    }
    const sanitized = sanitizeDelivrCapturePayload(body.payload);
    if (!sanitized) {
      return jsonResponse(400, { error: 'Delivr capture payload restricted strictly to disclosed fields.' });
    }
    await db
      .prepare(
        `UPDATE analytics_sessions
         SET delivr_status = CASE WHEN delivr_status = 'purchased' THEN 'purchased' ELSE 'captured' END,
             delivr_capture_id = COALESCE(delivr_capture_id, ?),
             delivr_captured_at = COALESCE(delivr_captured_at, ?),
             last_seen_at = ?
         WHERE session_id = ?`
      )
      .bind(sanitized.capture_id, now, now, sid)
      .run();
    return jsonResponse(200, { ok: true, status: 'captured', disclosed_fields: delivrState.disclosed_fields });
  }

  // 5. POST /api/collect/events — allowlisted, rate-limited, nonce-bound, event_id-deduplicated browser telemetry.
  if (url.pathname === '/api/collect/events') {
    const sid = cleanId(cookies.av_sid || body.session_id, 128);
    if (!sid) return jsonResponse(400, { error: 'Missing analytics session' });

    const allowed = await checkAnalyticsRateLimit(request, env, sid);
    if (!allowed) return jsonResponse(429, { error: 'Rate limit exceeded' });

    const session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(sid).first();
    if (!session) return jsonResponse(404, { error: 'Unknown analytics session' });

    const nonceOk = await consumeNonce(db, sid, 'events', body.nonce, now);
    if (!nonceOk) {
      return jsonResponse(403, { error: 'Invalid, expired, or replayed session nonce.' });
    }

    const events = Array.isArray(body.events) ? body.events : [];
    if (!events.length || events.length > 25) {
      return jsonResponse(400, { error: 'Provide between 1 and 25 events per batch.' });
    }

    const results = [];
    const gaCfg = await getIntegrationConfig(db, 'ga4');

    for (const rawEv of events) {
      const eventId = cleanId(rawEv?.event_id, 128);
      const eventType = typeof rawEv?.event_type === 'string' ? rawEv.event_type.trim() : '';
      if (!eventId) return jsonResponse(400, { error: 'Each event requires a valid event_id.' });

      if (DISALLOWED_EVENT_TYPES.has(eventType) || !BROWSER_EVENT_ALLOWLIST.has(eventType)) {
        return jsonResponse(403, {
          error: `Event type "${eventType}" is not permitted from browser collection.`,
          code: 'disallowed_event_type'
        });
      }

      const pagePath = normalizeCanonicalPath(rawEv.page_path || '/');
      const serviceTopic = SERVICE_TOPICS.includes(rawEv.service_topic) ? rawEv.service_topic : topicForPath(pagePath);
      const safePayload = sanitizeEventPayload(eventType, rawEv.payload);
      if (!safePayload) {
        return jsonResponse(400, { error: 'Event payload contains disallowed or invalid fields.', code: 'invalid_payload' });
      }

      const occurredAt = typeof rawEv.occurred_at === 'string' && !Number.isNaN(Date.parse(rawEv.occurred_at))
        ? new Date(rawEv.occurred_at).toISOString()
        : now;
      const dateStr = statDate(occurredAt);
      const canonicalEvent = {
        event_type: eventType,
        service_topic: serviceTopic,
        page_path: pagePath,
        payload: safePayload
      };
      const payloadHash = await hashPayload(canonicalEvent);

      const existing = await db
        .prepare('SELECT payload_hash FROM journey_events WHERE event_id = ?')
        .bind(eventId)
        .first();

      if (existing) {
        if (existing.payload_hash !== payloadHash) {
          return jsonResponse(409, {
            error: `event_id "${eventId}" was already recorded with different contents.`,
            code: 'event_id_payload_mismatch'
          });
        }
        results.push({ event_id: eventId, status: 'deduplicated' });
        continue;
      }

      const stmts = [
        db
          .prepare(
            `INSERT INTO journey_events (
              event_id, session_id, visitor_id, event_type, service_topic, page_path,
              payload_json, payload_hash, traffic_class, stat_date, occurred_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            eventId,
            session.session_id,
            session.visitor_id,
            eventType,
            serviceTopic,
            pagePath,
            JSON.stringify(safePayload),
            payloadHash,
            session.traffic_class,
            dateStr,
            occurredAt,
            now
          ),
        db.prepare('UPDATE analytics_sessions SET last_seen_at = ? WHERE session_id = ?').bind(now, session.session_id),
        markDirtyDateStatement(db, dateStr, 'journey_event', now)
      ];

      // Enqueue server-side GA4 Measurement Protocol engagement job when consented & eligible (non-bot).
      const botExcluded = session.traffic_class === 'known_bot' || session.traffic_class === 'suspected_automation';
      if (session.consent_analytics === 'granted' && !botExcluded && gaCfg?.enabled && gaCfg.config?.mp_enabled && !gaCfg.config?.client_enabled) {
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO outbound_jobs (
                id, job_type, dedupe_key, entity_id, payload_json, idempotency_key, status, attempts, max_attempts, next_attempt_at, created_at, updated_at
              ) VALUES (?, 'ga4_mp', ?, ?, ?, ?, 'pending', 0, 8, ?, ?, ?)`
            )
            .bind(
              crypto.randomUUID(),
              'ga4:' + eventId,
              eventId,
              JSON.stringify({
                client_id: session.ga_client_id || session.visitor_id,
                events: [
                  {
                    name: eventType,
                    params: {
                      event_id: eventId,
                      page_location: (env.SITE_ORIGIN || url.origin) + pagePath,
                      page_path: pagePath,
                      service_topic: serviceTopic,
                      ...safePayload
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

      await db.batch(stmts);
      results.push({ event_id: eventId, status: 'accepted' });
    }

    const nextNonce = await issueNonce(db, sid, 'events', now, 30 * 60 * 1000);
    return jsonResponse(200, { ok: true, results, next_event_nonce: nextNonce });
  }

  return jsonResponse(404, { error: 'Unknown collection endpoint' });
}
