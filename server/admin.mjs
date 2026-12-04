// Protected Owner & Admin Dashboard API (/api/admin/*).
// Called by the Access-protected Worker and by scoped MCP connections.

import { matchDashboardAction } from './admin-routes.mjs';
import { addDashboardUser, listDashboardUsers } from './dashboard-users.mjs';
import { claimMcpGrant, createMcpGrant, listMcpGrants, revokeMcpGrant } from './mcp-grants.mjs';
import { syncAllAdCampaigns } from './ad-sync.mjs';
import {
  backfillManagedCampaign,
  createManagedCampaign,
  getManagedCampaignDetail,
  listManagedCampaigns,
  updateManagedCampaign
} from './campaigns.mjs';
import { publishCampaignToPlatform, updateRemoteChannelStatus } from './campaign-publish.mjs';
import {
  addDaysIso,
  cleanId,
  getIntegrationConfig,
  jsonResponse,
  nowIso,
  readBoundedJson,
  statDate
} from './db.mjs';
import { executeDelivrPurchase, getDelivrState, updateDelivrConfig } from './delivr.mjs';
import { drainOutboundJobs } from './outbound.mjs';
import { runAnalyticsRollups, runRetentionAndArchive } from './rollups.mjs';
import { encryptSecrets, resolveProviderSecrets } from './secrets.mjs';
import {
  createOrLinkOrder,
  getShopmonkeyState,
  recordOrReconcileTransaction,
  SHOPMONKEY_MODES,
  syncShopmonkeyBackfill
} from './shopmonkey.mjs';

const PROVIDERS = ['ga4', 'meta', 'google_ads', 'delivr', 'shopmonkey', 'archive'];

function addSecurityHeaders(response) {
  const res = new Response(response.body, response);
  res.headers.set('cache-control', 'no-store');
  res.headers.set('x-robots-tag', 'noindex, nofollow, noarchive, nosnippet');
  return res;
}

async function flushSmallDirtyQueue(db, now) {
  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM rollup_dirty_dates').first();
  if (Number(countRow?.cnt || 0) > 0 && Number(countRow?.cnt || 0) <= 10) {
    await runAnalyticsRollups(db, { now, maxDates: 10 });
  }
}

async function handleOverview(db, env, days, now, refresh) {
  if (refresh) await flushSmallDirtyQueue(db, now);
  const sinceDate = statDate(addDaysIso(now, -(days - 1)));

  const siteRows =
    (
      await db
        .prepare(
          `SELECT traffic_class,
                  SUM(edge_document_views) AS edge_document_views,
                  SUM(visible_page_views) AS visible_page_views,
                  SUM(unique_sessions) AS unique_sessions,
                  SUM(active_time_ms) AS active_time_ms,
                  SUM(cta_clicks) AS cta_clicks,
                  SUM(phone_taps) AS phone_taps,
                  SUM(address_views) AS address_views,
                  SUM(map_opens) AS map_opens,
                  SUM(directions_clicks) AS directions_clicks,
                  SUM(form_starts) AS form_starts,
                  SUM(drafts_created) AS drafts_created,
                  SUM(drafts_discarded) AS drafts_discarded,
                  SUM(drafts_submitted) AS drafts_submitted,
                  SUM(inquiries_accepted) AS inquiries_accepted,
                  SUM(orders_linked) AS orders_linked,
                  SUM(paid_jobs) AS paid_jobs,
                  SUM(gross_revenue_cents) AS gross_revenue_cents,
                  SUM(refund_cents) AS refund_cents,
                  SUM(net_revenue_cents) AS net_revenue_cents
           FROM rollup_daily_site
           WHERE stat_date >= ?
           GROUP BY traffic_class`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];

  const totals = {
    edge_document_views: 0,
    visible_page_views: 0,
    human_visits: 0,
    verified_visits: 0,
    unverified_visits: 0,
    bot_and_automation_visits: 0,
    active_time_ms: 0,
    cta_clicks: 0,
    phone_taps: 0,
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
  };

  for (const r of siteRows) {
    totals.edge_document_views += Number(r.edge_document_views || 0);
    totals.visible_page_views += Number(r.visible_page_views || 0);
    totals.active_time_ms += Number(r.active_time_ms || 0);
    totals.cta_clicks += Number(r.cta_clicks || 0);
    totals.phone_taps += Number(r.phone_taps || 0);
    totals.address_views += Number(r.address_views || 0);
    totals.map_opens += Number(r.map_opens || 0);
    totals.directions_clicks += Number(r.directions_clicks || 0);
    totals.form_starts += Number(r.form_starts || 0);
    totals.drafts_created += Number(r.drafts_created || 0);
    totals.drafts_discarded += Number(r.drafts_discarded || 0);
    totals.drafts_submitted += Number(r.drafts_submitted || 0);
    totals.inquiries_accepted += Number(r.inquiries_accepted || 0);
    totals.orders_linked += Number(r.orders_linked || 0);
    totals.paid_jobs += Number(r.paid_jobs || 0);
    totals.gross_revenue_cents += Number(r.gross_revenue_cents || 0);
    totals.refund_cents += Number(r.refund_cents || 0);
    totals.net_revenue_cents += Number(r.net_revenue_cents || 0);

    const sessions = Number(r.unique_sessions || 0);
    if (r.traffic_class === 'verified') {
      totals.verified_visits += sessions;
      totals.human_visits += sessions;
    } else if (r.traffic_class === 'unverified') {
      totals.unverified_visits += sessions;
      totals.human_visits += sessions;
    } else {
      totals.bot_and_automation_visits += sessions || Number(r.edge_document_views || 0);
    }
  }

  // Ad spend & paid-media metrics (mark unavailable if neither Meta nor Google Ads spend import is connected!)
  const metaCfg = await getIntegrationConfig(db, 'meta');
  const gadsCfg = await getIntegrationConfig(db, 'google_ads');
  const smState = await getShopmonkeyState(db);
  const delivrState = await getDelivrState(db);
  const gaCfg = await getIntegrationConfig(db, 'ga4');
  const archiveCfg = await getIntegrationConfig(db, 'archive');

  const metaSpendConnected = Boolean(metaCfg?.enabled && metaCfg.config?.spend_import_enabled && metaCfg.config?.ad_account_id);
  const googleSpendConnected = Boolean(gadsCfg?.enabled && gadsCfg.config?.spend_import_enabled && gadsCfg.config?.customer_id);
  const anySpendConnected = metaSpendConnected || googleSpendConnected;

  const spendRow = await db
    .prepare(
      `SELECT COALESCE(SUM(spend_cents), 0) AS spend_cents,
              COALESCE(SUM(impressions), 0) AS impressions,
              COALESCE(SUM(clicks), 0) AS clicks
       FROM ad_campaign_daily WHERE stat_date >= ?`
    )
    .bind(sinceDate)
    .first();

  const paidCampRow = await db
    .prepare(
      `SELECT COALESCE(SUM(paid_jobs), 0) AS paid_jobs,
              COALESCE(SUM(net_revenue_cents), 0) AS net_revenue_cents,
              COALESCE(SUM(inquiries), 0) AS inquiries
       FROM rollup_daily_campaign
       WHERE stat_date >= ? AND platform IN ('meta','google')`
    )
    .bind(sinceDate)
    .first();

  const spendCents = Number(spendRow?.spend_cents || 0);
  const paidMediaJobs = Number(paidCampRow?.paid_jobs || 0);
  const paidMediaRevenueCents = Number(paidCampRow?.net_revenue_cents || 0);

  const revenueConnected = smState.mode !== 'off';
  const paidMediaCac =
    !anySpendConnected || !revenueConnected
      ? { available: false, reason: !anySpendConnected ? 'ad_spend_not_connected' : 'revenue_mode_off', value_cents: null }
      : paidMediaJobs > 0
        ? { available: true, value_cents: Math.round(spendCents / paidMediaJobs) }
        : { available: false, reason: 'no_paid_media_jobs', value_cents: null };

  const roas =
    !anySpendConnected || !revenueConnected
      ? { available: false, reason: !anySpendConnected ? 'ad_spend_not_connected' : 'revenue_mode_off', ratio: null }
      : spendCents > 0
        ? { available: true, ratio: Number((paidMediaRevenueCents / spendCents).toFixed(2)) }
        : { available: false, reason: 'zero_spend', ratio: null };

  const orderLinkCoverage =
    !revenueConnected
      ? { available: false, reason: 'revenue_mode_off', ratio: null, linked: 0, total: totals.inquiries_accepted }
      : totals.inquiries_accepted > 0
        ? {
            available: true,
            ratio: Number((totals.orders_linked / totals.inquiries_accepted).toFixed(4)),
            linked: totals.orders_linked,
            total: totals.inquiries_accepted
          }
        : { available: true, ratio: 0, linked: 0, total: 0 };

  // Funnel drop-off
  const funnelRows =
    (
      await db
        .prepare(
          `SELECT stage, SUM(count) AS count
           FROM rollup_daily_funnel
           WHERE stat_date >= ?
           GROUP BY stage`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];
  const funnelMap = Object.fromEntries(funnelRows.map((r) => [r.stage, Number(r.count || 0)]));
  const stages = ['visit', 'engaged', 'form_start', 'draft_saved', 'inquiry_accepted', 'order_linked', 'paid_job'];
  const funnel = stages.map((stage, i) => {
    const count = funnelMap[stage] || 0;
    const prev = i > 0 ? funnelMap[stages[i - 1]] || 0 : count;
    const dropOff = i > 0 && prev > 0 ? Math.max(0, prev - count) : 0;
    const stepRate = i > 0 && prev > 0 ? Number((count / prev).toFixed(4)) : i === 0 ? 1 : 0;
    return { stage, count, drop_off: dropOff, step_rate: stepRate };
  });

  // Sync failures & failed outbound jobs
  const failedJobs =
    (
      await db
        .prepare(
          `SELECT id, job_type, dedupe_key, status, attempts, next_attempt_at, last_error, updated_at
           FROM outbound_jobs
           WHERE status IN ('failed','retry')
           ORDER BY updated_at DESC LIMIT 25`
        )
        .all()
    )?.results || [];

  const syncFailures =
    (
      await db
        .prepare(
          `SELECT id, provider, operation, status, records_processed, error_message, finished_at
           FROM integration_sync_runs
           WHERE status = 'failed'
           ORDER BY finished_at DESC LIMIT 25`
        )
        .all()
    )?.results || [];

  const latestArchives =
    (
      await db
        .prepare('SELECT table_name, stat_date, r2_key, row_count, status, created_at FROM archive_manifests ORDER BY created_at DESC LIMIT 10')
        .all()
    )?.results || [];

  return {
    window_days: days,
    since_date: sinceDate,
    metrics: {
      campaign_spend: anySpendConnected
        ? { available: true, spend_cents: spendCents, impressions: Number(spendRow?.impressions || 0), clicks: Number(spendRow?.clicks || 0) }
        : { available: false, reason: 'not_connected', spend_cents: null, impressions: null, clicks: null },
      visits: {
        available: true,
        human: totals.human_visits,
        verified: totals.verified_visits,
        unverified: totals.unverified_visits,
        excluded_bots_and_automation: totals.bot_and_automation_visits,
        edge_document_views: totals.edge_document_views,
        visible_page_views: totals.visible_page_views,
        active_time_ms: totals.active_time_ms
      },
      drafts: {
        available: true,
        created: totals.drafts_created,
        submitted: totals.drafts_submitted,
        discarded: totals.drafts_discarded,
        abandoned: Math.max(0, totals.drafts_created - totals.drafts_submitted - totals.drafts_discarded)
      },
      inquiries: { available: true, accepted: totals.inquiries_accepted },
      paid_jobs: revenueConnected
        ? {
            available: true,
            count: totals.paid_jobs,
            gross_revenue_cents: totals.gross_revenue_cents,
            refund_cents: totals.refund_cents,
            net_revenue_cents: totals.net_revenue_cents
          }
        : { available: false, reason: 'revenue_mode_off', count: null, net_revenue_cents: null },
      paid_media_cac: paidMediaCac,
      roas,
      order_link_coverage: orderLinkCoverage
    },
    engagement: {
      cta_clicks: totals.cta_clicks,
      phone_taps: totals.phone_taps,
      address_views: totals.address_views,
      map_opens: totals.map_opens,
      directions_clicks: totals.directions_clicks,
      form_starts: totals.form_starts
    },
    funnel,
    integrations: {
      ga4: { connected: Boolean(gaCfg?.enabled && (gaCfg.config?.client_enabled || gaCfg.config?.mp_enabled)), mode: gaCfg?.mode || 'off' },
      meta: { connected: Boolean(metaCfg?.enabled), spend_connected: metaSpendConnected, mode: metaCfg?.mode || 'off' },
      google_ads: { connected: Boolean(gadsCfg?.enabled), spend_connected: googleSpendConnected, mode: gadsCfg?.mode || 'off' },
      delivr: {
        mode: delivrState.mode,
        project_owner: delivrState.project_owner,
        purchase_enabled: delivrState.budget.purchase_enabled,
        budget: delivrState.budget
      },
      shopmonkey: { mode: smState.mode, connected: smState.mode === 'connected' },
      archive: { enabled: Boolean(archiveCfg?.enabled), r2_bound: Boolean(env?.COLD_ARCHIVE), recent: latestArchives }
    },
    sync_failures: {
      failed_outbound_jobs: failedJobs,
      failed_sync_runs: syncFailures
    }
  };
}

async function handleCampaigns(db, days, now, refresh) {
  if (refresh) await flushSmallDirtyQueue(db, now);
  const sinceDate = statDate(addDaysIso(now, -(days - 1)));

  const rollups =
    (
      await db
        .prepare(
          `SELECT platform, campaign_id, MAX(campaign_name) AS campaign_name,
                  utm_source, utm_medium, utm_campaign, requested_service,
                  SUM(visits) AS visits, SUM(verified_visits) AS verified_visits,
                  SUM(drafts) AS drafts, SUM(inquiries) AS inquiries,
                  SUM(orders_linked) AS orders_linked, SUM(paid_jobs) AS paid_jobs,
                  SUM(gross_revenue_cents) AS gross_revenue_cents,
                  SUM(refund_cents) AS refund_cents,
                  SUM(net_revenue_cents) AS net_revenue_cents
           FROM rollup_daily_campaign
           WHERE stat_date >= ?
           GROUP BY platform, campaign_id, utm_source, utm_medium, utm_campaign, requested_service
           ORDER BY inquiries DESC, visits DESC`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];

  const spendRows =
    (
      await db
        .prepare(
          `SELECT platform, campaign_id, MAX(campaign_name) AS campaign_name,
                  SUM(spend_cents) AS spend_cents, SUM(impressions) AS impressions, SUM(clicks) AS clicks
           FROM ad_campaign_daily
           WHERE stat_date >= ?
           GROUP BY platform, campaign_id`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];

  const spendMap = new Map(spendRows.map((s) => [`${s.platform}|${s.campaign_id}`, s]));
  const combined = [];
  const seenSpend = new Set();

  for (const r of rollups) {
    const key = `${r.platform}|${r.campaign_id}`;
    const sp = spendMap.get(key);
    if (sp) seenSpend.add(key);
    const spendCents = sp ? Number(sp.spend_cents || 0) : null;
    const paidJobs = Number(r.paid_jobs || 0);
    const netRev = Number(r.net_revenue_cents || 0);
    combined.push({
      platform: r.platform,
      campaign_id: r.campaign_id,
      campaign_name: sp?.campaign_name || r.campaign_name || r.utm_campaign || r.campaign_id,
      utm_source: r.utm_source,
      utm_medium: r.utm_medium,
      utm_campaign: r.utm_campaign,
      requested_service: r.requested_service,
      spend_cents: spendCents,
      impressions: sp ? Number(sp.impressions || 0) : null,
      clicks: sp ? Number(sp.clicks || 0) : null,
      visits: Number(r.visits || 0),
      verified_visits: Number(r.verified_visits || 0),
      drafts: Number(r.drafts || 0),
      inquiries: Number(r.inquiries || 0),
      orders_linked: Number(r.orders_linked || 0),
      paid_jobs: paidJobs,
      net_revenue_cents: netRev,
      cac_cents: spendCents !== null && paidJobs > 0 ? Math.round(spendCents / paidJobs) : null,
      roas: spendCents !== null && spendCents > 0 ? Number((netRev / spendCents).toFixed(2)) : null
    });
  }

  for (const [key, sp] of spendMap.entries()) {
    if (seenSpend.has(key)) continue;
    combined.push({
      platform: sp.platform,
      campaign_id: sp.campaign_id,
      campaign_name: sp.campaign_name,
      utm_source: sp.platform,
      utm_medium: 'cpc',
      utm_campaign: sp.campaign_id,
      requested_service: 'general',
      spend_cents: Number(sp.spend_cents || 0),
      impressions: Number(sp.impressions || 0),
      clicks: Number(sp.clicks || 0),
      visits: 0,
      verified_visits: 0,
      drafts: 0,
      inquiries: 0,
      orders_linked: 0,
      paid_jobs: 0,
      net_revenue_cents: 0,
      cac_cents: null,
      roas: 0
    });
  }

  return { window_days: days, campaigns: combined };
}

async function handleJourneysList(db, limit = 50) {
  const sessions =
    (
      await db
        .prepare(
          `SELECT s.session_id, s.visitor_id, s.traffic_class, s.consent_analytics, s.consent_advertising,
                  s.consent_matching, s.delivr_status, s.delivr_capture_id, s.page_variant, s.created_at, s.last_seen_at,
                  (SELECT COUNT(*) FROM journey_events e WHERE e.session_id = s.session_id) AS event_count,
                  (SELECT id FROM inquiries i WHERE i.session_id = s.session_id ORDER BY i.created_at DESC LIMIT 1) AS inquiry_id,
                  (SELECT service FROM inquiries i WHERE i.session_id = s.session_id ORDER BY i.created_at DESC LIMIT 1) AS inquiry_service,
                  (SELECT id FROM quote_drafts d WHERE d.session_id = s.session_id ORDER BY d.updated_at DESC LIMIT 1) AS draft_id,
                  (SELECT status FROM quote_drafts d WHERE d.session_id = s.session_id ORDER BY d.updated_at DESC LIMIT 1) AS draft_status
           FROM analytics_sessions s
           ORDER BY s.last_seen_at DESC LIMIT ?`
        )
        .bind(limit)
        .all()
    )?.results || [];

  return {
    journeys: sessions.map((s) => ({
      ...s,
      delivr_label:
        s.delivr_status === 'site_history_only'
          ? 'site history only'
          : s.delivr_status === 'captured'
            ? 'Captured (ready for review)'
            : s.delivr_status === 'purchased'
              ? 'Purchased'
              : s.delivr_status === 'eligible'
                ? 'Eligible (awaiting capture)'
                : 'Not eligible'
    }))
  };
}

async function handleJourneyDetail(db, id) {
  const session = await db.prepare('SELECT * FROM analytics_sessions WHERE session_id = ?').bind(id).first();
  if (!session) return null;

  const touches =
    (await db.prepare('SELECT * FROM attribution_touches WHERE visitor_id = ? ORDER BY occurred_at ASC').bind(session.visitor_id).all())
      ?.results || [];
  const events =
    (await db.prepare('SELECT * FROM journey_events WHERE session_id = ? ORDER BY occurred_at ASC').bind(session.session_id).all())
      ?.results || [];
  const drafts =
    (await db.prepare('SELECT * FROM quote_drafts WHERE session_id = ? OR visitor_id = ? ORDER BY updated_at DESC').bind(session.session_id, session.visitor_id).all())
      ?.results || [];
  const inquiries =
    (await db.prepare('SELECT * FROM inquiries WHERE session_id = ? OR visitor_id = ? ORDER BY created_at DESC').bind(session.session_id, session.visitor_id).all())
      ?.results || [];

  const inquiryIds = inquiries.map((i) => i.id);
  let orders = [];
  let recovery = [];
  if (inquiryIds.length) {
    const ph = inquiryIds.map(() => '?').join(',');
    orders = (await db.prepare(`SELECT * FROM orders WHERE inquiry_id IN (${ph}) ORDER BY created_at DESC`).bind(...inquiryIds).all())?.results || [];
    recovery = (await db.prepare(`SELECT * FROM recovery_attempts WHERE inquiry_id IN (${ph}) ORDER BY attempted_at DESC`).bind(...inquiryIds).all())?.results || [];
    for (const o of orders) {
      o.transactions =
        (await db.prepare('SELECT * FROM order_transactions WHERE order_id = ? ORDER BY occurred_at ASC').bind(o.id).all())?.results || [];
    }
  }

  return {
    session: {
      ...session,
      delivr_label: session.delivr_status === 'site_history_only' ? 'site history only' : session.delivr_status
    },
    touches,
    events: events.map((e) => ({ ...e, payload: JSON.parse(e.payload_json || '{}') })),
    drafts: drafts.map(({ token_hash, ...draft }) => draft),
    inquiries: inquiries.map((i) => ({ ...i, attribution: JSON.parse(i.attribution_json || '{}') })),
    recovery_attempts: recovery,
    orders: orders.map((o) => ({ ...o, attribution: JSON.parse(o.attribution_json || '{}') }))
  };
}

async function handleIntegrationsList(db) {
  const rows = {};
  for (const provider of PROVIDERS) {
    const cfg = await getIntegrationConfig(db, provider);
    rows[provider] = cfg
      ? {
          provider: cfg.provider,
          mode: cfg.mode,
          enabled: cfg.enabled,
          config: cfg.config,
          secret_hints: cfg.secretHints,
          connected_at: cfg.connected_at,
          updated_by: cfg.updated_by,
          updated_at: cfg.updated_at
        }
      : { provider, mode: 'off', enabled: false, config: {}, secret_hints: {} };
  }
  const delivr = await getDelivrState(db);
  const recentSync =
    (await db.prepare('SELECT * FROM integration_sync_runs ORDER BY finished_at DESC LIMIT 20').all())?.results || [];
  const auditLog =
    (await db.prepare('SELECT * FROM integration_audit_log ORDER BY created_at DESC LIMIT 25').all())?.results || [];
  return { integrations: rows, delivr, recent_sync_runs: recentSync, audit_log: auditLog };
}

async function handleIntegrationUpdate(db, env, provider, actorEmail, body, now) {
  if (!PROVIDERS.includes(provider)) return { ok: false, status: 404, error: 'Unknown integration provider.' };
  if (provider === 'delivr') {
    return updateDelivrConfig(db, env, actorEmail, body, now);
  }

  const current = await getIntegrationConfig(db, provider);
  const nextConfig = { ...(current?.config || {}), ...(body.config && typeof body.config === 'object' ? body.config : {}) };
  let mode = body.mode !== undefined ? String(body.mode) : current?.mode || 'off';
  let enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : current?.enabled ? 1 : 0;

  if (provider === 'shopmonkey') {
    if (!SHOPMONKEY_MODES.includes(mode)) return { ok: false, status: 400, error: 'Shopmonkey mode must be off, manual, or connected.' };
    enabled = mode === 'off' ? 0 : 1;
  } else if (provider === 'archive') {
    mode = enabled ? 'enabled' : 'disabled';
  } else {
    mode = enabled ? 'enabled' : 'off';
  }

  let ciphertext = current?.secrets_ciphertext || '';
  let iv = current?.secrets_iv || '';
  let hints = current?.secretHints || {};

  if (body.secrets && typeof body.secrets === 'object') {
    const existing = await resolveProviderSecrets(db, env, provider, {});
    const merged = { ...existing };
    for (const [k, v] of Object.entries(body.secrets)) {
      if (v === null) delete merged[k];
      else if (typeof v === 'string' && v.trim()) merged[k] = v.trim();
    }
    try {
      const enc = await encryptSecrets(env, provider, merged);
      ciphertext = enc.ciphertext;
      iv = enc.iv;
      hints = enc.hints;
    } catch (err) {
      return { ok: false, status: 503, error: err.message, code: err.code || 'encryption_key_unconfigured' };
    }
  }

  const connectedAt = enabled ? current?.connected_at || now : null;
  await db.batch([
    db
      .prepare(
        `UPDATE integration_config
         SET mode = ?, enabled = ?, config_json = ?, secrets_ciphertext = ?, secrets_iv = ?, secret_hints_json = ?,
             connected_at = ?, updated_by = ?, updated_at = ?
         WHERE provider = ?`
      )
      .bind(mode, enabled, JSON.stringify(nextConfig), ciphertext, iv, JSON.stringify(hints), connectedAt, actorEmail, now, provider),
    db
      .prepare(
        `INSERT INTO integration_audit_log (id, provider, action, actor_email, summary_json, created_at)
         VALUES (?, ?, 'update_config', ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), provider, actorEmail, JSON.stringify({ mode, enabled: Boolean(enabled), secret_keys_present: Object.keys(hints) }), now)
  ]);

  const updated = await getIntegrationConfig(db, provider);
  return {
    ok: true,
    status: 200,
    integration: {
      provider: updated.provider,
      mode: updated.mode,
      enabled: updated.enabled,
      config: updated.config,
      secret_hints: updated.secretHints,
      connected_at: updated.connected_at,
      updated_by: updated.updated_by,
      updated_at: updated.updated_at
    }
  };
}

async function handleTimeseries(db, days, now, refresh) {
  if (refresh) await flushSmallDirtyQueue(db, now);
  const sinceDate = statDate(addDaysIso(now, -(days - 1)));
  const siteDaily =
    (
      await db
        .prepare(
          `SELECT stat_date,
                  SUM(CASE WHEN traffic_class IN ('verified','unverified') THEN unique_sessions ELSE 0 END) AS visits,
                  SUM(CASE WHEN traffic_class = 'verified' THEN unique_sessions ELSE 0 END) AS verified_visits,
                  SUM(visible_page_views) AS page_views,
                  SUM(drafts_created) AS drafts,
                  SUM(inquiries_accepted) AS inquiries,
                  SUM(orders_linked) AS orders_linked,
                  SUM(paid_jobs) AS paid_jobs,
                  SUM(net_revenue_cents) AS net_revenue_cents
           FROM rollup_daily_site
           WHERE stat_date >= ?
           GROUP BY stat_date
           ORDER BY stat_date ASC`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];

  const spendDaily =
    (
      await db
        .prepare(
          `SELECT stat_date, SUM(spend_cents) AS spend_cents, SUM(clicks) AS clicks, SUM(impressions) AS impressions
           FROM ad_campaign_daily
           WHERE stat_date >= ?
           GROUP BY stat_date
           ORDER BY stat_date ASC`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];

  const topicRows =
    (
      await db
        .prepare(
          `SELECT service_topic,
                  SUM(visible_page_views) AS page_views,
                  SUM(active_time_ms) AS active_time_ms,
                  SUM(cta_clicks) AS cta_clicks,
                  SUM(drafts_created) AS drafts,
                  SUM(inquiries_accepted) AS inquiries,
                  SUM(paid_jobs) AS paid_jobs,
                  SUM(net_revenue_cents) AS net_revenue_cents
           FROM rollup_daily_site
           WHERE stat_date >= ? AND traffic_class NOT IN ('known_bot','suspected_automation')
           GROUP BY service_topic
           ORDER BY inquiries DESC, active_time_ms DESC`
        )
        .bind(sinceDate)
        .all()
    )?.results || [];

  const siteMap = new Map(siteDaily.map((r) => [r.stat_date, r]));
  const spendMap = new Map(spendDaily.map((r) => [r.stat_date, r]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = statDate(addDaysIso(now, -i));
    const s = siteMap.get(d);
    const sp = spendMap.get(d);
    series.push({
      stat_date: d,
      visits: Number(s?.visits || 0),
      verified_visits: Number(s?.verified_visits || 0),
      page_views: Number(s?.page_views || 0),
      drafts: Number(s?.drafts || 0),
      inquiries: Number(s?.inquiries || 0),
      paid_jobs: Number(s?.paid_jobs || 0),
      net_revenue_cents: Number(s?.net_revenue_cents || 0),
      spend_cents: Number(sp?.spend_cents || 0),
      clicks: Number(sp?.clicks || 0)
    });
  }

  return {
    window_days: days,
    series,
    service_topics: topicRows.map((r) => ({
      service_topic: r.service_topic,
      page_views: Number(r.page_views || 0),
      active_time_ms: Number(r.active_time_ms || 0),
      cta_clicks: Number(r.cta_clicks || 0),
      drafts: Number(r.drafts || 0),
      inquiries: Number(r.inquiries || 0),
      paid_jobs: Number(r.paid_jobs || 0),
      net_revenue_cents: Number(r.net_revenue_cents || 0)
    }))
  };
}

export async function handleAdminApi(request, env, operator, { fetcher = fetch, now = nowIso(), mcpScopes = null } = {}) {
  const url = new URL(request.url);
  const db = env?.DB;
  if (!db) return addSecurityHeaders(jsonResponse(503, { error: 'D1 database is not bound.' }));

  const get = request.method === 'GET';
  if (!get && !['POST', 'PUT', 'PATCH'].includes(request.method)) {
    return addSecurityHeaders(jsonResponse(405, { error: 'Method not allowed' }));
  }
  let body = {};
  if (!get) {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) {
      return addSecurityHeaders(jsonResponse(403, { error: 'Cross-origin dashboard changes are forbidden.' }));
    }
    if (!request.headers.get('content-type')?.includes('application/json')) {
      return addSecurityHeaders(jsonResponse(415, { error: 'A JSON request body is required.' }));
    }
    try {
      body = await readBoundedJson(request, 65536);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('object required');
    } catch (err) {
      return addSecurityHeaders(jsonResponse(err.code === 'large' ? 413 : 400, { error: 'Invalid JSON payload' }));
    }
  }
  const reply = (result) => addSecurityHeaders(jsonResponse(result.status, result));

  // Claiming reveals a secret once and requires the owner's interactive Access sign-in.
  const claim = /^\/api\/admin\/mcp-tokens\/([a-zA-Z0-9_-]{8,128})\/claim$/.exec(url.pathname);
  if (!mcpScopes && request.method === 'POST' && claim) return reply(await claimMcpGrant(db, claim[1], operator.email, now));

  const match = matchDashboardAction(request.method, url.pathname, body);
  if (!match) return addSecurityHeaders(jsonResponse(404, { error: 'Unknown admin API endpoint' }));
  const { route, ids: [recordId, channelId] } = match;
  const action = route.name;
  const missing = (scope) => reply({ status: 403, error: 'This connection needs ' + scope + ' permission.' });
  if (mcpScopes && !mcpScopes.includes(route.scope)) return missing(route.scope);

  if (action === 'get_current_operator') {
    return addSecurityHeaders(jsonResponse(200, { operator }));
  }

  if (action === 'get_analytics_overview') {
    const days = Math.min(365, Math.max(1, Math.floor(Number(url.searchParams.get('days') || 30))));
    const overview = await handleOverview(db, env, days, now, !mcpScopes);
    if (mcpScopes && !mcpScopes.includes('integrations:read')) {
      const { integrations, sync_failures, ...analytics } = overview;
      return addSecurityHeaders(jsonResponse(200, analytics));
    }
    return addSecurityHeaders(jsonResponse(200, overview));
  }

  if (action === 'get_campaign_performance') {
    const days = Math.min(365, Math.max(1, Math.floor(Number(url.searchParams.get('days') || 30))));
    return addSecurityHeaders(jsonResponse(200, await handleCampaigns(db, days, now, !mcpScopes)));
  }

  if (action === 'get_analytics_timeseries') {
    const days = Math.min(365, Math.max(1, Math.floor(Number(url.searchParams.get('days') || 30))));
    return addSecurityHeaders(jsonResponse(200, await handleTimeseries(db, days, now, !mcpScopes)));
  }

  if (action === 'list_managed_campaigns') {
    const days = Math.min(365, Math.max(1, Math.floor(Number(url.searchParams.get('days') || 30))));
    return addSecurityHeaders(jsonResponse(200, { window_days: days, campaigns: await listManagedCampaigns(db, env, { days, now }) }));
  }

  if (action === 'get_managed_campaign') {
    const days = Math.min(365, Math.max(1, Math.floor(Number(url.searchParams.get('days') || 30))));
    const detail = await getManagedCampaignDetail(db, env, recordId, { days, now });
    if (!detail) return addSecurityHeaders(jsonResponse(404, { error: 'Campaign not found.' }));
    return addSecurityHeaders(jsonResponse(200, { campaign: detail }));
  }

  if (action === 'list_journeys') {
    const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || 50))));
    return addSecurityHeaders(jsonResponse(200, await handleJourneysList(db, limit)));
  }

  if (action === 'get_journey') {
    const detail = await handleJourneyDetail(db, recordId);
    if (!detail) return addSecurityHeaders(jsonResponse(404, { error: 'Journey session not found.' }));
    return addSecurityHeaders(jsonResponse(200, detail));
  }

  if (action === 'list_orders') {
    const orders =
      (
        await db
          .prepare(
            `SELECT o.*,
                    COALESCE(SUM(CASE WHEN t.kind = 'payment' AND t.status = 'posted' THEN t.amount_cents ELSE 0 END), 0) AS gross_cents,
                    COALESCE(SUM(CASE WHEN t.kind = 'refund' AND t.status = 'posted' THEN t.amount_cents ELSE 0 END), 0) AS refund_cents
             FROM orders o
             LEFT JOIN order_transactions t ON t.order_id = o.id
             GROUP BY o.id
             ORDER BY o.updated_at DESC LIMIT 100`
          )
          .all()
      )?.results || [];
    return addSecurityHeaders(
      jsonResponse(200, {
        orders: orders.map((o) => ({
          ...o,
          net_cents: Number(o.gross_cents || 0) - Number(o.refund_cents || 0),
          attribution: JSON.parse(o.attribution_json || '{}')
        }))
      })
    );
  }

  if (action === 'list_dashboard_users') return reply({ status: 200, ...await listDashboardUsers(db, env) });
  if (action === 'add_dashboard_user') return reply(await addDashboardUser(db, env, operator.email, body, { fetcher, now }));
  if (action === 'list_mcp_tokens') return reply({ status: 200, ...await listMcpGrants(db, now) });
  if (action === 'request_mcp_token') return reply(await createMcpGrant(db, operator.email, body, now, mcpScopes));
  if (action === 'revoke_mcp_token') return reply(await revokeMcpGrant(db, recordId, operator.email, now));

  if (action === 'get_integrations') {
    return addSecurityHeaders(jsonResponse(200, await handleIntegrationsList(db)));
  }

  // Managed Campaigns: create, update, retroactive backfill, Tier 3 publish (Meta/Google Ads), remote pause/resume.
  if (action === 'create_managed_campaign') {
    const res = await createManagedCampaign(db, env, operator.email, body, now);
    return addSecurityHeaders(jsonResponse(res.status, res));
  }
  if (action === 'update_managed_campaign') {
    const res = await updateManagedCampaign(db, env, operator.email, recordId, body, now);
    return addSecurityHeaders(jsonResponse(res.status, res));
  }
  if (action === 'preview_campaign_backfill' || action === 'apply_campaign_backfill') {
    const res = await backfillManagedCampaign(db, env, operator.email, recordId, {
      preview: body.preview !== false,
      startDate: body.start_date || null,
      endDate: body.end_date || null,
      now
    });
    return addSecurityHeaders(jsonResponse(res.status, res));
  }
  if (action === 'preview_campaign_publish' || action === 'publish_campaign') {
    const res = await publishCampaignToPlatform(db, env, {
      campaignId: recordId,
      platform: body.platform,
      input: body,
      actorEmail: operator.email,
      transactionId: body.transaction_id || '',
      dryRun: body.dry_run === true,
      recordPreview: !mcpScopes,
      fetcher,
      now
    });
    return addSecurityHeaders(jsonResponse(res.status, res));
  }
  if (action === 'set_remote_ad_status') {
    const res = await updateRemoteChannelStatus(db, env, {
      campaignId: recordId,
      channelId: channelId,
      action: body.action,
      actorEmail: operator.email,
      fetcher,
      now
    });
    return addSecurityHeaders(jsonResponse(res.status, res));
  }

  // POST /api/admin/integrations/:provider
  if (action === 'update_integration') {
    if (recordId === 'delivr' && mcpScopes && !mcpScopes.includes('delivr:configure')) {
      const changesSpending = body.mode === 'purchase_enabled' ||
        ['purchase_enabled', 'budget_cap_cents', 'default_payer'].some((key) => Object.hasOwn(body, key));
      if (changesSpending || (body.mode !== 'off' && (await getDelivrState(db)).budget.purchase_enabled)) {
        return missing('delivr:configure');
      }
    }
    const res = await handleIntegrationUpdate(db, env, recordId, operator.email, body, now);
    return addSecurityHeaders(jsonResponse(res.status, res));
  }

  // POST /api/admin/delivr/purchase
  if (action === 'purchase_delivr_profiles') {
    const res = await executeDelivrPurchase(db, env, {
      operatorEmail: operator.email,
      sessionIds: body.session_ids,
      payer: body.payer,
      maxChargeCents: body.max_charge_cents,
      transactionId: body.transaction_id,
      now
    });
    return addSecurityHeaders(jsonResponse(res.status, res.ok ? res.body : res));
  }

  // POST /api/admin/recovery
  if (action === 'log_recovery_attempt') {
    const channel = ['email', 'phone', 'sms'].includes(body.channel) ? body.channel : '';
    if (!channel) return addSecurityHeaders(jsonResponse(400, { error: 'Channel must be email, phone, or sms.' }));
    if (!body.inquiry_id && !body.draft_id) {
      return addSecurityHeaders(jsonResponse(400, { error: 'Provide inquiry_id or draft_id for a recovery attempt.' }));
    }
    const id = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO recovery_attempts (id, inquiry_id, draft_id, channel, operator_email, notes, outcome, attempted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        cleanId(body.inquiry_id, 128) || null,
        cleanId(body.draft_id, 128) || null,
        channel,
        operator.email,
        String(body.notes || '').slice(0, 1000),
        String(body.outcome || 'attempted').slice(0, 64),
        now
      )
      .run();
    return addSecurityHeaders(jsonResponse(201, { ok: true, id, attempted_at: now }));
  }

  // POST /api/admin/orders — link inquiry (+ optional recovery attempt) to an order.
  if (action === 'link_order') {
    const smState = await getShopmonkeyState(db);
    if (smState.mode === 'off') {
      return addSecurityHeaders(jsonResponse(403, { error: 'Order linking is disabled while Shopmonkey mode is off. Switch to manual or connected mode first.' }));
    }
    const res = await createOrLinkOrder(db, {
      externalSource: 'manual',
      externalOrderId: body.external_order_id || null,
      inquiryId: body.inquiry_id || null,
      recoveryAttemptId: body.recovery_attempt_id || null,
      customerName: body.customer_name || '',
      vehicle: body.vehicle || '',
      service: body.service || 'general',
      actorEmail: operator.email,
      now
    });
    if (res.ok) await runAnalyticsRollups(db, { now, maxDates: 5 });
    return addSecurityHeaders(jsonResponse(res.status, res));
  }

  // POST /api/admin/orders/:id/transactions — record manual payment or refund.
  if (action === 'record_order_transaction') {
    const smState = await getShopmonkeyState(db);
    if (smState.mode === 'off') {
      return addSecurityHeaders(jsonResponse(403, { error: 'Revenue recording is disabled while Shopmonkey mode is off.' }));
    }
    const res = await recordOrReconcileTransaction(db, {
      orderId: recordId,
      kind: body.kind,
      amountCents: body.amount_cents,
      currency: body.currency || 'USD',
      occurredAt: body.occurred_at || now,
      source: 'manual',
      externalTransactionId: body.external_transaction_id || null,
      externalReceiptRef: body.external_receipt_ref || '',
      recordedBy: operator.email,
      transactionId: cleanId(body.transaction_id, 128) || crypto.randomUUID(),
      now
    });
    if (res.ok) await runAnalyticsRollups(db, { now, maxDates: 5 });
    return addSecurityHeaders(jsonResponse(res.status, res.ok ? res.body : res));
  }

  // POST /api/admin/sync/retry — retry failed outbound jobs, run ad sync, or run Shopmonkey backfill.
  if (action === 'retry_integration_sync') {
    if (body.job_id) {
      await db
        .prepare(`UPDATE outbound_jobs SET status = 'pending', next_attempt_at = ?, updated_at = ? WHERE id = ? AND status IN ('failed','retry')`)
        .bind(now, now, cleanId(body.job_id, 128))
        .run();
    }
    const outbox = await drainOutboundJobs(db, env, { fetcher, now });
    const ads = body.sync_ads ? await syncAllAdCampaigns(db, env, { fetcher, now }) : null;
    const shopmonkey = body.sync_shopmonkey ? await syncShopmonkeyBackfill(db, env, { fetcher, now }) : null;
    return addSecurityHeaders(jsonResponse(200, { ok: true, outbox, ads, shopmonkey }));
  }

  // POST /api/admin/rollups/run — trigger batch rollups and/or retention+archive sweep.
  if (action === 'run_rollups') {
    if (body.include_retention && mcpScopes && !mcpScopes.includes('operations:retention')) return missing('operations:retention');
    const rollups = await runAnalyticsRollups(db, { now });
    const retention = body.include_retention ? await runRetentionAndArchive(db, env, { now }) : null;
    return addSecurityHeaders(jsonResponse(200, { ok: true, rollups, retention }));
  }

  return addSecurityHeaders(jsonResponse(404, { error: 'Unknown admin API endpoint' }));
}
