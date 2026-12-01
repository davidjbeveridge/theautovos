// Restricted quote draft autosave, same-device resume, discard, and 7-day expiry.
// Monotonic client_seq + terminal-state guard ensures delayed saves can never restore a discarded or submitted draft.

import {
  addDaysIso,
  cleanId,
  jsonResponse,
  markDirtyDateStatement,
  nowIso,
  parseCookies,
  randomToken,
  readBoundedJson,
  serializeCookie,
  SERVICE_TOPICS,
  sha256Hex,
  statDate
} from './db.mjs';

const DRAFT_TTL_DAYS = 7;
const DRAFT_TTL_SECONDS = DRAFT_TTL_DAYS * 86400;
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function handleDrafts(request, env, { now = nowIso() } = {}) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  const expectedOrigin = env?.SITE_ORIGIN || url.origin;
  if (origin && origin !== expectedOrigin) {
    return jsonResponse(403, { error: 'Cross-origin draft access denied' });
  }
  if (!env?.DB) return jsonResponse(503, { error: 'Draft storage unavailable' });

  const db = env.DB;
  const cookies = parseCookies(request);
  const secure = url.protocol === 'https:';

  // GET /api/drafts/current — same-device resume of active non-expired draft.
  if (request.method === 'GET' && url.pathname === '/api/drafts/current') {
    const rawToken = cookies.av_draft_token;
    if (!rawToken) return jsonResponse(200, { draft: null });
    const tokenHash = await sha256Hex(rawToken);
    const row = await db
      .prepare(
        `SELECT id, status, client_seq, service, vehicle, timing, message, name, reply, email, phone,
                followup_permission, followup_permission_at, created_at, updated_at, expires_at
         FROM quote_drafts
         WHERE token_hash = ? AND status = 'active' AND expires_at > ?
         ORDER BY updated_at DESC LIMIT 1`
      )
      .bind(tokenHash, now)
      .first();
    if (!row) return jsonResponse(200, { draft: null });
    return jsonResponse(200, {
      draft: {
        ...row,
        followup_permission: Boolean(row.followup_permission)
      }
    });
  }

  // PUT /api/drafts/:id — create or autosave restricted draft.
  const putMatch = url.pathname.match(/^\/api\/drafts\/([a-zA-Z0-9_-]{8,128})$/);
  if (request.method === 'PUT' && putMatch) {
    const draftId = putMatch[1];
    let body;
    try {
      body = await readBoundedJson(request, 16384);
    } catch (err) {
      return jsonResponse(err.code === 'large' ? 413 : 400, { error: 'Invalid draft payload' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse(400, { error: 'Invalid draft payload' });
    }

    const clientSeq = Math.floor(Number(body.client_seq || 1));
    if (!Number.isFinite(clientSeq) || clientSeq < 1) {
      return jsonResponse(400, { error: 'Valid monotonic client_seq is required.' });
    }

    const service = SERVICE_TOPICS.includes(body.service) ? body.service : '';
    const vehicle = clean(body.vehicle, 120);
    const timing = clean(body.timing, 100);
    const message = clean(body.message, 2000);
    const name = clean(body.name, 100);
    const reply = body.reply === 'phone' ? 'phone' : 'email';
    const email = clean(body.email, 254);
    const phone = clean(body.phone, 40);
    const followupPermission = body.followup_permission === true ? 1 : 0;

    const existing = await db.prepare('SELECT * FROM quote_drafts WHERE id = ?').bind(draftId).first();
    const rawToken = cookies.av_draft_token || '';
    const tokenHash = rawToken ? await sha256Hex(rawToken) : '';

    if (existing) {
      // Terminal state guard: a delayed save can NEVER restore a discarded, submitted, or expired draft!
      if (existing.status !== 'active' || existing.expires_at <= now) {
        const effectiveStatus = existing.status !== 'active' ? existing.status : 'expired';
        return jsonResponse(409, {
          error: `Draft is ${effectiveStatus} and cannot be restored.`,
          status: effectiveStatus
        });
      }
      if (!tokenHash || existing.token_hash !== tokenHash) {
        return jsonResponse(403, { error: 'Draft belongs to a different device session.' });
      }
      if (clientSeq <= Number(existing.client_seq)) {
        return jsonResponse(200, {
          ok: true,
          stale: true,
          id: existing.id,
          status: existing.status,
          client_seq: Number(existing.client_seq),
          expires_at: existing.expires_at
        });
      }

      const followupAt = followupPermission ? existing.followup_permission_at || now : null;
      const updateRes = await db
        .prepare(
          `UPDATE quote_drafts
           SET client_seq = ?, service = ?, vehicle = ?, timing = ?, message = ?, name = ?, reply = ?,
               email = ?, phone = ?, followup_permission = ?, followup_permission_at = ?, updated_at = ?
           WHERE id = ? AND token_hash = ? AND status = 'active' AND expires_at > ? AND client_seq < ?`
        )
        .bind(
          clientSeq,
          service,
          vehicle,
          timing,
          message,
          name,
          reply,
          email,
          phone,
          followupPermission,
          followupAt,
          now,
          draftId,
          tokenHash,
          now,
          clientSeq
        )
        .run();

      if (!updateRes?.meta?.changes) {
        const recheck = await db.prepare('SELECT status, client_seq, expires_at FROM quote_drafts WHERE id = ?').bind(draftId).first();
        if (!recheck || recheck.status !== 'active' || recheck.expires_at <= now) {
          return jsonResponse(409, { status: recheck?.status || 'expired', error: 'Draft can no longer be updated.' });
        }
        return jsonResponse(200, { ok: true, stale: true, id: draftId, client_seq: Number(recheck.client_seq), expires_at: recheck.expires_at });
      }

      return jsonResponse(200, {
        ok: true,
        id: draftId,
        status: 'active',
        client_seq: clientSeq,
        updated_at: now,
        expires_at: existing.expires_at
      });
    }

    // Creating a new restricted draft for this device.
    const nextRawToken = rawToken || randomToken(24);
    const nextTokenHash = rawToken ? tokenHash : await sha256Hex(nextRawToken);
    const sessionId = cleanId(cookies.av_sid, 128) || null;
    let visitorId = cleanId(cookies.av_vid, 128) || null;
    if (!visitorId && sessionId) {
      const sRow = await db.prepare('SELECT visitor_id FROM analytics_sessions WHERE session_id = ?').bind(sessionId).first();
      if (sRow?.visitor_id) visitorId = sRow.visitor_id;
    }

    const expiresAt = addDaysIso(now, DRAFT_TTL_DAYS);
    const dateStr = statDate(now);
    const followupAt = followupPermission ? now : null;

    await db.batch([
      db
        .prepare(
          `INSERT INTO quote_drafts (
            id, token_hash, session_id, visitor_id, status, client_seq,
            service, vehicle, timing, message, name, reply, email, phone,
            followup_permission, followup_permission_at, stat_date, created_at, updated_at, expires_at
          ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          draftId,
          nextTokenHash,
          sessionId,
          visitorId,
          clientSeq,
          service,
          vehicle,
          timing,
          message,
          name,
          reply,
          email,
          phone,
          followupPermission,
          followupAt,
          dateStr,
          now,
          now,
          expiresAt
        ),
      markDirtyDateStatement(db, dateStr, 'draft_created', now)
    ]);

    const headers = rawToken
      ? {}
      : { 'set-cookie': serializeCookie('av_draft_token', nextRawToken, { httpOnly: true, secure, sameSite: 'Lax', maxAge: DRAFT_TTL_SECONDS }) };

    return jsonResponse(
      200,
      { ok: true, id: draftId, status: 'active', client_seq: clientSeq, updated_at: now, expires_at: expiresAt },
      headers
    );
  }

  // POST /api/drafts/:id/discard — wipe PII, mark discarded, prevent delayed saves from restoring.
  const discardMatch = url.pathname.match(/^\/api\/drafts\/([a-zA-Z0-9_-]{8,128})\/discard$/);
  if ((request.method === 'POST' || request.method === 'DELETE') && discardMatch) {
    const draftId = discardMatch[1];
    const rawToken = cookies.av_draft_token || '';
    if (!rawToken) return jsonResponse(403, { error: 'Missing device draft token' });
    const tokenHash = await sha256Hex(rawToken);
    const existing = await db.prepare('SELECT id, token_hash, status, stat_date FROM quote_drafts WHERE id = ?').bind(draftId).first();
    if (!existing) return jsonResponse(404, { error: 'Draft not found' });
    if (existing.token_hash !== tokenHash) return jsonResponse(403, { error: 'Draft belongs to a different device' });

    if (existing.status === 'submitted') {
      return jsonResponse(409, { error: 'Submitted draft cannot be discarded.', status: 'submitted' });
    }

    await db.batch([
      db
        .prepare(
          `UPDATE quote_drafts
           SET status = 'discarded', service = '', vehicle = '', timing = '', message = '',
               name = '', email = '', phone = '', followup_permission = 0, followup_permission_at = NULL,
               discarded_at = COALESCE(discarded_at, ?), updated_at = ?
           WHERE id = ? AND token_hash = ? AND status != 'submitted'`
        )
        .bind(now, now, draftId, tokenHash),
      markDirtyDateStatement(db, existing.stat_date || statDate(now), 'draft_discarded', now)
    ]);

    return jsonResponse(
      200,
      { ok: true, id: draftId, status: 'discarded' },
      { 'set-cookie': serializeCookie('av_draft_token', '', { httpOnly: true, secure, sameSite: 'Lax', maxAge: 0 }) }
    );
  }

  return jsonResponse(404, { error: 'Unknown draft endpoint' });
}
