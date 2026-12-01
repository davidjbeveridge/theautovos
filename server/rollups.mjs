// Incremental batch analytics rollups + bounded retention sweep with optional R2 cold offload.
// Materializes daily site, campaign, and funnel aggregates so dashboard reads stay O(days)
// and survive >90-day raw event pruning/offloading intact.

import { addDaysIso, getIntegrationConfig, nowIso, sha256Hex, statDate } from './db.mjs';

async function recomputeSiteRollupForDate(db, dateStr, now) {
  const edgeRows =
    (
      await db
        .prepare(
          `SELECT traffic_class, service_topic, page_variant, COUNT(*) AS cnt
           FROM edge_requests WHERE stat_date = ?
           GROUP BY traffic_class, service_topic, page_variant`
        )
        .bind(dateStr)
        .all()
    )?.results || [];

  const eventRows =
    (
      await db
        .prepare(
          `SELECT e.traffic_class, e.service_topic, COALESCE(s.page_variant, 'default') AS page_variant,
                  e.event_type, e.payload_json, e.session_id
           FROM journey_events e
           LEFT JOIN analytics_sessions s ON s.session_id = e.session_id
           WHERE e.stat_date = ?`
        )
        .bind(dateStr)
        .all()
    )?.results || [];

  const draftRows =
    (
      await db
        .prepare(
          `SELECT COALESCE(s.traffic_class, 'unverified') AS traffic_class,
                  CASE WHEN d.service IN ('tint','ppf','ceramic','windshield','general') THEN d.service ELSE 'general' END AS service_topic,
                  COALESCE(s.page_variant, 'default') AS page_variant,
                  d.status
           FROM quote_drafts d
           LEFT JOIN analytics_sessions s ON s.session_id = d.session_id
           WHERE d.stat_date = ?`
        )
        .bind(dateStr)
        .all()
    )?.results || [];

  const inquiryRows =
    (
      await db
        .prepare(
          `SELECT i.id, i.traffic_class, i.service AS service_topic,
                  COALESCE(s.page_variant, 'default') AS page_variant,
                  i.attribution_json
           FROM inquiries i
           LEFT JOIN analytics_sessions s ON s.session_id = i.session_id
           WHERE i.stat_date = ?`
        )
        .bind(dateStr)
        .all()
    )?.results || [];

  const orderRows =
    (
      await db
        .prepare(
          `SELECT o.id, o.inquiry_id, o.service AS service_topic, o.attribution_json,
                  COALESCE(i.traffic_class, 'verified') AS traffic_class,
                  COALESCE(s.page_variant, 'default') AS page_variant,
                  COALESCE(SUM(CASE WHEN t.kind = 'payment' AND t.status = 'posted' THEN t.amount_cents ELSE 0 END), 0) AS gross_cents,
                  COALESCE(SUM(CASE WHEN t.kind = 'refund' AND t.status = 'posted' THEN t.amount_cents ELSE 0 END), 0) AS refund_cents
           FROM orders o
           LEFT JOIN inquiries i ON i.id = o.inquiry_id
           LEFT JOIN analytics_sessions s ON s.session_id = i.session_id
           LEFT JOIN order_transactions t ON t.order_id = o.id
           WHERE o.stat_date = ?
           GROUP BY o.id`
        )
        .bind(dateStr)
        .all()
    )?.results || [];

  const buckets = new Map();
  const ensure = (traffic_class, service_topic, page_variant) => {
    const key = `${traffic_class}|${service_topic}|${page_variant}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        traffic_class,
        service_topic,
        page_variant,
        edge_document_views: 0,
        visible_page_views: 0,
        sessions: new Set(),
        active_time_ms: 0,
        cta_clicks: 0,
        phone_taps: 0,
        email_clicks: 0,
        shop_clicks: 0,
        address_views: 0,
        map_opens: 0,
        directions_clicks: 0,
        form_starts: 0,
        drafts_created: 0,
        drafts_discarded: 0,
        drafts_submitted: 0,
        inquiries_accepted: 0,
        orders_linked: 0,
        paid_jobs: 0,
        gross_revenue_cents: 0,
        refund_cents: 0,
        net_revenue_cents: 0
      });
    }
    return buckets.get(key);
  };

  for (const r of edgeRows) {
    ensure(r.traffic_class, r.service_topic, r.page_variant || 'default').edge_document_views += Number(r.cnt || 0);
  }

  // Funnel stage sets by service_topic
  const funnelSets = new Map();
  const addFunnel = (topic, stage, actor) => {
    const key = `${topic}|${stage}`;
    if (!funnelSets.has(key)) funnelSets.set(key, new Set());
    funnelSets.get(key).add(actor);
  };

  for (const e of eventRows) {
    const b = ensure(e.traffic_class, e.service_topic, e.page_variant || 'default');
    if (e.session_id) b.sessions.add(e.session_id);
    const p = JSON.parse(e.payload_json || '{}');
    if (e.event_type === 'page_view') {
      b.visible_page_views++;
      addFunnel(e.service_topic, 'visit', e.session_id);
    } else if (e.event_type === 'active_time') {
      b.active_time_ms += Number(p.active_ms || 0);
      addFunnel(e.service_topic, 'engaged', e.session_id);
    } else if (e.event_type === 'cta_click') {
      b.cta_clicks++;
      addFunnel(e.service_topic, 'engaged', e.session_id);
    } else if (e.event_type === 'phone_tap') {
      b.phone_taps++;
      addFunnel(e.service_topic, 'engaged', e.session_id);
    } else if (e.event_type === 'email_click') {
      b.email_clicks++;
    } else if (e.event_type === 'shop_click') {
      b.shop_clicks++;
    } else if (e.event_type === 'address_view') {
      b.address_views++;
      addFunnel(e.service_topic, 'engaged', e.session_id);
    } else if (e.event_type === 'map_open') {
      b.map_opens++;
      addFunnel(e.service_topic, 'engaged', e.session_id);
    } else if (e.event_type === 'directions_click') {
      b.directions_clicks++;
      addFunnel(e.service_topic, 'engaged', e.session_id);
    } else if (e.event_type === 'form_progress' && p.step === 'form_start') {
      b.form_starts++;
      addFunnel(e.service_topic, 'form_start', e.session_id);
    }
  }

  for (const d of draftRows) {
    const b = ensure(d.traffic_class, d.service_topic, d.page_variant || 'default');
    b.drafts_created++;
    if (d.status === 'discarded') b.drafts_discarded++;
    if (d.status === 'submitted') b.drafts_submitted++;
    addFunnel(d.service_topic, 'draft_saved', `${d.traffic_class}:${b.drafts_created}`);
  }

  for (const inq of inquiryRows) {
    const b = ensure(inq.traffic_class || 'unverified', inq.service_topic || 'general', inq.page_variant || 'default');
    b.inquiries_accepted++;
    addFunnel(inq.service_topic || 'general', 'inquiry_accepted', inq.id);
  }

  for (const ord of orderRows) {
    const b = ensure(ord.traffic_class || 'verified', ord.service_topic || 'general', ord.page_variant || 'default');
    const gross = Number(ord.gross_cents || 0);
    const refund = Number(ord.refund_cents || 0);
    const net = gross - refund;
    if (ord.inquiry_id) {
      b.orders_linked++;
      addFunnel(ord.service_topic || 'general', 'order_linked', ord.id);
    }
    if (net > 0) {
      b.paid_jobs++;
      addFunnel(ord.service_topic || 'general', 'paid_job', ord.id);
    }
    b.gross_revenue_cents += gross;
    b.refund_cents += refund;
    b.net_revenue_cents += net;
  }

  // Campaign rollups for stat_date
  const campBuckets = new Map();
  const ensureCamp = ({ platform = 'direct', campaign_id = '', campaign_name = '', utm_source = '', utm_medium = '', utm_campaign = '', requested_service = 'general' }) => {
    const cid = campaign_id || utm_campaign || 'direct';
    const key = `${platform}|${cid}|${utm_source}|${utm_medium}|${utm_campaign}|${requested_service}`;
    if (!campBuckets.has(key)) {
      campBuckets.set(key, {
        platform: platform || 'direct',
        campaign_id: cid,
        campaign_name: campaign_name || utm_campaign || cid,
        utm_source: utm_source || '',
        utm_medium: utm_medium || '',
        utm_campaign: utm_campaign || '',
        requested_service: requested_service || 'general',
        visits: 0,
        verified_visits: 0,
        drafts: 0,
        inquiries: 0,
        orders_linked: 0,
        paid_jobs: 0,
        gross_revenue_cents: 0,
        refund_cents: 0,
        net_revenue_cents: 0
      });
    }
    return campBuckets.get(key);
  };

  const touchRows =
    (
      await db
        .prepare(
          `SELECT platform, campaign_id, utm_source, utm_medium, utm_campaign, traffic_class
           FROM attribution_touches
           WHERE stat_date = ? AND traffic_class NOT IN ('known_bot','suspected_automation')`
        )
        .bind(dateStr)
        .all()
    )?.results || [];
  for (const t of touchRows) {
    const c = ensureCamp({
      platform: t.platform || 'direct',
      campaign_id: t.campaign_id || t.utm_campaign || 'direct',
      utm_source: t.utm_source || '',
      utm_medium: t.utm_medium || '',
      utm_campaign: t.utm_campaign || '',
      requested_service: 'general'
    });
    c.visits++;
    if (t.traffic_class === 'verified') c.verified_visits++;
  }

  // Drafts attributed to latest touch of that session
  const draftCampRows =
    (
      await db
        .prepare(
          `SELECT d.service, t.platform, t.campaign_id, t.utm_source, t.utm_medium, t.utm_campaign
           FROM quote_drafts d
           LEFT JOIN attribution_touches t ON t.touch_id = (
             SELECT touch_id FROM attribution_touches t2
             WHERE (t2.visitor_id = d.visitor_id OR t2.session_id = d.session_id)
               AND t2.eligible = 1 AND t2.is_direct = 0
             ORDER BY t2.occurred_at DESC LIMIT 1
           )
           WHERE d.stat_date = ?`
        )
        .bind(dateStr)
        .all()
    )?.results || [];
  for (const d of draftCampRows) {
    ensureCamp({
      platform: d.platform || 'direct',
      campaign_id: d.campaign_id || d.utm_campaign || 'direct',
      utm_source: d.utm_source || '',
      utm_medium: d.utm_medium || '',
      utm_campaign: d.utm_campaign || '',
      requested_service: d.service || 'general'
    }).drafts++;
  }

  for (const inq of inquiryRows) {
    const attr = JSON.parse(inq.attribution_json || '{}');
    ensureCamp({
      platform: attr.platform || 'direct',
      campaign_id: attr.campaign_id || attr.utm_campaign || 'direct',
      utm_source: attr.utm_source || '',
      utm_medium: attr.utm_medium || '',
      utm_campaign: attr.utm_campaign || '',
      requested_service: inq.service_topic || 'general'
    }).inquiries++;
  }

  for (const ord of orderRows) {
    const attr = JSON.parse(ord.attribution_json || '{}');
    const c = ensureCamp({
      platform: attr.platform || 'direct',
      campaign_id: attr.campaign_id || attr.utm_campaign || 'direct',
      utm_source: attr.utm_source || '',
      utm_medium: attr.utm_medium || '',
      utm_campaign: attr.utm_campaign || '',
      requested_service: ord.service_topic || 'general'
    });
    const gross = Number(ord.gross_cents || 0);
    const refund = Number(ord.refund_cents || 0);
    const net = gross - refund;
    if (ord.inquiry_id) c.orders_linked++;
    if (net > 0) c.paid_jobs++;
    c.gross_revenue_cents += gross;
    c.refund_cents += refund;
    c.net_revenue_cents += net;
  }

  const stmts = [
    db.prepare('DELETE FROM rollup_daily_site WHERE stat_date = ?').bind(dateStr),
    db.prepare('DELETE FROM rollup_daily_campaign WHERE stat_date = ?').bind(dateStr),
    db.prepare('DELETE FROM rollup_daily_funnel WHERE stat_date = ?').bind(dateStr)
  ];

  for (const b of buckets.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO rollup_daily_site (
            stat_date, traffic_class, service_topic, page_variant,
            edge_document_views, visible_page_views, unique_sessions, active_time_ms,
            cta_clicks, phone_taps, email_clicks, shop_clicks, address_views, map_opens, directions_clicks,
            form_starts, drafts_created, drafts_discarded, drafts_submitted,
            inquiries_accepted, orders_linked, paid_jobs,
            gross_revenue_cents, refund_cents, net_revenue_cents, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          dateStr,
          b.traffic_class,
          b.service_topic,
          b.page_variant,
          b.edge_document_views,
          b.visible_page_views,
          b.sessions.size,
          b.active_time_ms,
          b.cta_clicks,
          b.phone_taps,
          b.email_clicks,
          b.shop_clicks,
          b.address_views,
          b.map_opens,
          b.directions_clicks,
          b.form_starts,
          b.drafts_created,
          b.drafts_discarded,
          b.drafts_submitted,
          b.inquiries_accepted,
          b.orders_linked,
          b.paid_jobs,
          b.gross_revenue_cents,
          b.refund_cents,
          b.net_revenue_cents,
          now
        )
    );
  }

  for (const c of campBuckets.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO rollup_daily_campaign (
            stat_date, platform, campaign_id, campaign_name, utm_source, utm_medium, utm_campaign, requested_service,
            visits, verified_visits, drafts, inquiries, orders_linked, paid_jobs,
            gross_revenue_cents, refund_cents, net_revenue_cents, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          dateStr,
          c.platform,
          c.campaign_id,
          c.campaign_name,
          c.utm_source,
          c.utm_medium,
          c.utm_campaign,
          c.requested_service,
          c.visits,
          c.verified_visits,
          c.drafts,
          c.inquiries,
          c.orders_linked,
          c.paid_jobs,
          c.gross_revenue_cents,
          c.refund_cents,
          c.net_revenue_cents,
          now
        )
    );
  }

  for (const [key, set] of funnelSets.entries()) {
    const [topic, stage] = key.split('|');
    stmts.push(
      db
        .prepare('INSERT INTO rollup_daily_funnel (stat_date, service_topic, stage, count, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(dateStr, topic, stage, set.size, now)
    );
  }

  stmts.push(db.prepare('DELETE FROM rollup_dirty_dates WHERE stat_date = ?').bind(dateStr));
  await db.batch(stmts);
}

export async function runAnalyticsRollups(db, { now = nowIso(), maxDates = 30 } = {}) {
  if (!db) return { dates_processed: 0 };
  const dirty =
    (
      await db
        .prepare('SELECT stat_date FROM rollup_dirty_dates ORDER BY stat_date ASC LIMIT ?')
        .bind(maxDates)
        .all()
    )?.results || [];

  for (const row of dirty) {
    await recomputeSiteRollupForDate(db, row.stat_date, now);
  }

  await db
    .prepare(
      `INSERT INTO rollup_watermarks (job_name, last_processed_at, last_rowid, updated_at)
       VALUES ('daily_rollups', ?, ?, ?)
       ON CONFLICT(job_name) DO UPDATE SET last_processed_at = excluded.last_processed_at, updated_at = excluded.updated_at`
    )
    .bind(now, dirty.length, now)
    .run();

  return { dates_processed: dirty.length, dates: dirty.map((d) => d.stat_date) };
}

async function gzipString(text) {
  const input = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    writer.write(input);
    writer.close();
    const chunks = [];
    const reader = cs.readable.getReader();
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }
  return input;
}

async function archiveAndPruneTableByDate(db, env, { tableName, idCol, cutoffIso, batchSize, archiveEnabled, now }) {
  const dates =
    (
      await db
        .prepare(`SELECT DISTINCT stat_date FROM ${tableName} WHERE created_at < ? ORDER BY stat_date ASC LIMIT 14`)
        .bind(cutoffIso)
        .all()
    )?.results || [];

  let totalPruned = 0;
  let totalArchived = 0;

  for (const { stat_date: dateStr } of dates) {
    // Ensure rollup for this date is materialized before pruning raw rows!
    await recomputeSiteRollupForDate(db, dateStr, now);

    const rows =
      (
        await db
          .prepare(`SELECT * FROM ${tableName} WHERE stat_date = ? AND created_at < ? LIMIT ?`)
          .bind(dateStr, cutoffIso, batchSize)
          .all()
      )?.results || [];
    if (!rows.length) continue;

    let r2Key = '';
    let digest = '';
    let status = 'pruned_no_r2';

    if (archiveEnabled && env?.COLD_ARCHIVE && typeof env.COLD_ARCHIVE.put === 'function') {
      // Strictly de-identify rows before cold archive (strip session_id / visitor_id; zero quote-draft PII ever reaches here).
      const ndjson =
        rows
          .map((row) => {
            const copy = { ...row };
            delete copy.session_id;
            delete copy.visitor_id;
            return JSON.stringify(copy);
          })
          .join('\n') + '\n';
      const gz = await gzipString(ndjson);
      digest = await sha256Hex(gz);
      r2Key = `archive/${tableName}/${dateStr}-${digest.slice(0, 12)}.ndjson.gz`;
      await env.COLD_ARCHIVE.put(r2Key, gz, {
        httpMetadata: { contentType: 'application/x-ndjson', contentEncoding: 'gzip' },
        customMetadata: { table: tableName, stat_date: dateStr, row_count: String(rows.length), sha256: digest }
      });
      status = 'archived_and_pruned';
      totalArchived += rows.length;
    }

    const ids = rows.map((r) => r[idCol]);
    const placeholders = ids.map(() => '?').join(',');
    await db.batch([
      db.prepare(`DELETE FROM ${tableName} WHERE ${idCol} IN (${placeholders})`).bind(...ids),
      db
        .prepare(
          `INSERT INTO archive_manifests (id, table_name, stat_date, r2_key, row_count, sha256, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), tableName, dateStr, r2Key, rows.length, digest, status, now)
    ]);
    totalPruned += rows.length;
  }

  return { pruned: totalPruned, archived: totalArchived };
}

export async function runRetentionAndArchive(db, env, { now = nowIso(), batchSize = 1000 } = {}) {
  if (!db) return { drafts_expired: 0, nonces_pruned: 0, jobs_pruned: 0, edge: { pruned: 0, archived: 0 }, events: { pruned: 0, archived: 0 } };

  const archiveCfg = await getIntegrationConfig(db, 'archive');
  const retentionDays = Math.max(7, Math.floor(Number(archiveCfg?.config?.retention_days || 90)));
  const effectiveBatch = Math.min(2000, Math.max(100, Math.floor(Number(archiveCfg?.config?.batch_size || batchSize))));
  const archiveEnabled = Boolean(archiveCfg?.enabled !== false);

  // 1. Quote drafts past 7-day expiry: permanently wipe all PII and mark expired (NEVER archived to R2).
  const expiredDrafts = await db
    .prepare(
      `UPDATE quote_drafts
       SET status = 'expired', service = '', vehicle = '', timing = '', message = '',
           name = '', email = '', phone = '', followup_permission = 0, followup_permission_at = NULL,
           updated_at = ?
       WHERE status = 'active' AND expires_at <= ?`
    )
    .bind(now, now)
    .run();

  // Hard-delete wiped expired/discarded drafts older than 14 days to keep table compact.
  const draftDeleteCutoff = addDaysIso(now, -14);
  await db
    .prepare(`DELETE FROM quote_drafts WHERE status IN ('expired','discarded') AND updated_at < ?`)
    .bind(draftDeleteCutoff)
    .run();

  // 2. Prune used/expired nonces >24h old and succeeded/skipped outbound jobs >30d old.
  const nonceCutoff = addDaysIso(now, -1);
  const noncesRes = await db
    .prepare('DELETE FROM session_nonces WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)')
    .bind(nonceCutoff, nonceCutoff)
    .run();

  const jobCutoff = addDaysIso(now, -30);
  const jobsRes = await db
    .prepare(`DELETE FROM outbound_jobs WHERE status IN ('succeeded','skipped_disconnected') AND updated_at < ?`)
    .bind(jobCutoff)
    .run();

  // 3. Detailed edge requests & journey events older than 90 days: rollup -> optional R2 cold archive -> bounded D1 prune.
  const cutoffIso = addDaysIso(now, -retentionDays);
  const edge = await archiveAndPruneTableByDate(db, env, {
    tableName: 'edge_requests',
    idCol: 'id',
    cutoffIso,
    batchSize: effectiveBatch,
    archiveEnabled,
    now
  });
  const events = await archiveAndPruneTableByDate(db, env, {
    tableName: 'journey_events',
    idCol: 'event_id',
    cutoffIso,
    batchSize: effectiveBatch,
    archiveEnabled,
    now
  });

  return {
    drafts_expired: Number(expiredDrafts?.meta?.changes || 0),
    nonces_pruned: Number(noncesRes?.meta?.changes || 0),
    jobs_pruned: Number(jobsRes?.meta?.changes || 0),
    edge,
    events
  };
}
