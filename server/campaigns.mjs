// Explicit Campaign Management Control Plane:
// - Create/update multi-channel campaigns (Paid Search, Paid Social, Organic Social, Content, GBP, Email, Referral, Print/QR)
// - Auto-generate canonical UTM URLs, Meta URL Parameters, Google Ads Final URL Suffix, and tracking rules
// - Match incoming touches against active campaign_rules
// - Retroactive preview & backfill over historical touches, ad spend, inquiries, and orders + rollup recompute

import {
  addDaysIso,
  cleanHost,
  cleanSlug,
  markDirtyDateStatement,
  normalizeCanonicalPath,
  nowIso,
  SERVICE_TOPICS,
  statDate
} from './db.mjs';
import { runAnalyticsRollups } from './rollups.mjs';

export const CHANNEL_TYPES = [
  'paid_search',
  'paid_social',
  'organic_social',
  'content',
  'gbp',
  'email',
  'referral',
  'print_qr'
];

export const CHANNEL_DEFAULTS = {
  paid_search: { utm_source: 'google', utm_medium: 'cpc', label: 'Paid Search' },
  paid_social: { utm_source: 'meta', utm_medium: 'paid_social', label: 'Paid Social' },
  organic_social: { utm_source: 'instagram', utm_medium: 'social', label: 'Organic Social' },
  content: { utm_source: 'autovos_guide', utm_medium: 'content', label: 'Content / Guide' },
  gbp: { utm_source: 'google', utm_medium: 'organic_local', label: 'Google Business Profile' },
  email: { utm_source: 'newsletter', utm_medium: 'email', label: 'Email' },
  referral: { utm_source: 'partner', utm_medium: 'referral', label: 'Partner / Referral' },
  print_qr: { utm_source: 'print', utm_medium: 'qr', label: 'Print / QR Code' }
};

export function slugifyCampaign(name) {
  const s = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return s || 'campaign_' + Date.now().toString(36);
}

export function buildTrackingKit(campaign, siteOrigin = 'https://theautovos.com') {
  const origin = String(siteOrigin || 'https://theautovos.com').replace(/\/+$/, '');
  const landing = normalizeCanonicalPath(campaign.landing_path || '/');
  const params = new URLSearchParams({
    utm_source: campaign.utm_source,
    utm_medium: campaign.utm_medium,
    utm_campaign: campaign.utm_campaign
  });
  if (campaign.utm_content) params.set('utm_content', campaign.utm_content);
  if (campaign.utm_term) params.set('utm_term', campaign.utm_term);
  if (campaign.page_variant && campaign.page_variant !== 'default') params.set('variant', campaign.page_variant);

  const trackedUrl = `${origin}${landing}?${params.toString()}`;
  const metaUrlTags = [
    `utm_source=${encodeURIComponent(campaign.utm_source || 'meta')}`,
    `utm_medium=${encodeURIComponent(campaign.utm_medium || 'paid_social')}`,
    `utm_campaign=${encodeURIComponent(campaign.utm_campaign)}`,
    'campaign_id={{campaign.id}}',
    'adset_id={{adset.id}}',
    'ad_id={{ad.id}}'
  ].join('&');

  const googleFinalUrlSuffix = [
    `utm_source=${encodeURIComponent(campaign.utm_source || 'google')}`,
    `utm_medium=${encodeURIComponent(campaign.utm_medium || 'cpc')}`,
    `utm_campaign=${encodeURIComponent(campaign.utm_campaign)}`,
    'campaign_id={campaignid}',
    'ad_id={creative}'
  ].join('&');

  return {
    canonical_url: `${origin}${landing}`,
    tracked_url: trackedUrl,
    meta_url_tags: metaUrlTags,
    google_final_url_suffix: googleFinalUrlSuffix
  };
}

export async function matchTouchToManagedCampaign(db, touch) {
  if (!db || !touch) return null;
  const rules =
    (
      await db
        .prepare(
          `SELECT r.*, c.id AS cid, c.status
           FROM campaign_rules r
           JOIN campaigns c ON c.id = r.campaign_id
           WHERE c.status != 'archived'
           ORDER BY r.priority ASC, r.created_at ASC`
        )
        .all()
    )?.results || [];

  const touchDate = touch.stat_date || statDate(touch.occurred_at);
  for (const rule of rules) {
    if (rule.start_date && touchDate < rule.start_date) continue;
    if (rule.end_date && touchDate > rule.end_date) continue;
    if (rule.rule_type === 'utm_campaign' && touch.utm_campaign && touch.utm_campaign.toLowerCase() === rule.match_value.toLowerCase()) {
      return rule.cid;
    }
    if (
      rule.rule_type === 'external_campaign_id' &&
      touch.campaign_id &&
      touch.campaign_id.toLowerCase() === rule.match_value.toLowerCase()
    ) {
      return rule.cid;
    }
    if (
      rule.rule_type === 'utm_source_medium' &&
      touch.utm_source.toLowerCase() === rule.match_value.toLowerCase() &&
      (!rule.secondary_value || touch.utm_medium.toLowerCase() === rule.secondary_value.toLowerCase())
    ) {
      return rule.cid;
    }
    if (
      rule.rule_type === 'landing_path' &&
      normalizeCanonicalPath(touch.landing_path) === normalizeCanonicalPath(rule.match_value) &&
      (!rule.secondary_value || touch.referrer_host.toLowerCase().includes(rule.secondary_value.toLowerCase()))
    ) {
      return rule.cid;
    }
    if (
      rule.rule_type === 'referrer_host' &&
      touch.referrer_host &&
      touch.referrer_host.toLowerCase().includes(rule.match_value.toLowerCase())
    ) {
      return rule.cid;
    }
  }
  return null;
}

export async function createManagedCampaign(db, env, actorEmail, input, now = nowIso()) {
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 120) : '';
  if (!name) return { ok: false, status: 400, error: 'Campaign name is required.' };

  const channelType = CHANNEL_TYPES.includes(input.channel_type) ? input.channel_type : 'paid_social';
  const defaults = CHANNEL_DEFAULTS[channelType];
  const slug = cleanSlug(input.slug || slugifyCampaign(name), 64) || slugifyCampaign(name);
  const targetService = SERVICE_TOPICS.includes(input.target_service) ? input.target_service : 'general';
  const landingPath = normalizeCanonicalPath(input.landing_path || (targetService === 'tint' ? '/services/window-tint/' : targetService === 'ppf' ? '/services/paint-protection-film/' : targetService === 'ceramic' ? '/services/ceramic-coating/' : targetService === 'windshield' ? '/services/windshield-protection-film/' : '/'));
  const pageVariant = cleanSlug(input.page_variant || 'default', 48) || 'default';
  const status = ['draft', 'active', 'paused', 'archived'].includes(input.status) ? input.status : 'active';
  const budgetType = ['daily', 'lifetime', 'manual_fixed'].includes(input.budget_type) ? input.budget_type : 'daily';
  const budgetCents = Math.max(0, Math.floor(Number(input.budget_cents || 0)));
  const manualSpendCents = Math.max(0, Math.floor(Number(input.manual_spend_cents || 0)));
  const startDate = typeof input.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.start_date) ? input.start_date : statDate(now);
  const endDate = typeof input.end_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.end_date) ? input.end_date : null;

  const utmSource = cleanSlug(input.utm_source || defaults.utm_source, 64) || defaults.utm_source;
  const utmMedium = cleanSlug(input.utm_medium || defaults.utm_medium, 64) || defaults.utm_medium;
  const utmCampaign = cleanSlug(input.utm_campaign || slug, 96) || slug;
  const utmContent = cleanSlug(input.utm_content || '', 96);
  const utmTerm = cleanSlug(input.utm_term || '', 96);
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 1000) : '';

  const dup = await db.prepare('SELECT id FROM campaigns WHERE slug = ?').bind(slug).first();
  if (dup) return { ok: false, status: 409, error: `A campaign with slug "${slug}" already exists.` };

  const id = crypto.randomUUID();
  const stmts = [
    db
      .prepare(
        `INSERT INTO campaigns (
          id, slug, name, channel_type, target_service, landing_path, page_variant,
          status, budget_type, budget_cents, manual_spend_cents, start_date, end_date,
          utm_source, utm_medium, utm_campaign, utm_content, utm_term, notes,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        slug,
        name,
        channelType,
        targetService,
        landingPath,
        pageVariant,
        status,
        budgetType,
        budgetCents,
        manualSpendCents,
        startDate,
        endDate,
        utmSource,
        utmMedium,
        utmCampaign,
        utmContent,
        utmTerm,
        notes,
        actorEmail,
        now,
        now
      ),
    // Automatically register primary utm_campaign matching rule!
    db
      .prepare(
        `INSERT OR IGNORE INTO campaign_rules (id, campaign_id, rule_type, match_value, secondary_value, start_date, end_date, priority, created_at)
         VALUES (?, ?, 'utm_campaign', ?, '', ?, ?, 10, ?)`
      )
      .bind(crypto.randomUUID(), id, utmCampaign, null, null, now)
  ];

  // Add any explicit extra rules (e.g., external_campaign_id, landing_path, referrer_host, utm_source_medium).
  const extraRules = Array.isArray(input.rules) ? input.rules : [];
  for (let i = 0; i < extraRules.length; i++) {
    const r = extraRules[i];
    if (!['utm_campaign', 'utm_source_medium', 'external_campaign_id', 'landing_path', 'referrer_host'].includes(r?.rule_type)) continue;
    const matchVal =
      r.rule_type === 'landing_path'
        ? normalizeCanonicalPath(r.match_value)
        : r.rule_type === 'referrer_host'
          ? cleanHost(r.match_value)
          : cleanSlug(r.match_value, 128);
    if (!matchVal) continue;
    const secVal = r.secondary_value ? cleanSlug(r.secondary_value, 128) : '';
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO campaign_rules (id, campaign_id, rule_type, match_value, secondary_value, start_date, end_date, priority, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          id,
          r.rule_type,
          matchVal,
          secVal,
          typeof r.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.start_date) ? r.start_date : null,
          typeof r.end_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.end_date) ? r.end_date : null,
          20 + i,
          now
        )
    );
  }

  stmts.push(
    db
      .prepare(
        `INSERT INTO integration_audit_log (id, provider, action, actor_email, summary_json, created_at)
         VALUES (?, 'campaigns', 'create_campaign', ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), actorEmail, JSON.stringify({ id, slug, name, channel_type: channelType }), now)
  );

  await db.batch(stmts);
  const created = await getManagedCampaignDetail(db, env, id);
  return { ok: true, status: 201, campaign: created };
}

export async function updateManagedCampaign(db, env, actorEmail, campaignId, input, now = nowIso()) {
  const existing = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaignId).first();
  if (!existing) return { ok: false, status: 404, error: 'Campaign not found.' };

  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 120) : existing.name;
  const status = ['draft', 'active', 'paused', 'archived'].includes(input.status) ? input.status : existing.status;
  const targetService = SERVICE_TOPICS.includes(input.target_service) ? input.target_service : existing.target_service;
  const landingPath = input.landing_path ? normalizeCanonicalPath(input.landing_path) : existing.landing_path;
  const pageVariant = input.page_variant ? cleanSlug(input.page_variant, 48) || existing.page_variant : existing.page_variant;
  const budgetCents = input.budget_cents !== undefined ? Math.max(0, Math.floor(Number(input.budget_cents))) : Number(existing.budget_cents || 0);
  const manualSpendCents =
    input.manual_spend_cents !== undefined ? Math.max(0, Math.floor(Number(input.manual_spend_cents))) : Number(existing.manual_spend_cents || 0);
  const notes = input.notes !== undefined ? String(input.notes).trim().slice(0, 1000) : existing.notes;

  const stmts = [
    db
      .prepare(
        `UPDATE campaigns
         SET name = ?, status = ?, target_service = ?, landing_path = ?, page_variant = ?,
             budget_cents = ?, manual_spend_cents = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(name, status, targetService, landingPath, pageVariant, budgetCents, manualSpendCents, notes, now, campaignId)
  ];

  if (Array.isArray(input.add_rules)) {
    for (const r of input.add_rules) {
      if (!['utm_campaign', 'utm_source_medium', 'external_campaign_id', 'landing_path', 'referrer_host'].includes(r?.rule_type)) continue;
      const matchVal =
        r.rule_type === 'landing_path'
          ? normalizeCanonicalPath(r.match_value)
          : r.rule_type === 'referrer_host'
            ? cleanHost(r.match_value)
            : cleanSlug(r.match_value, 128);
      if (!matchVal) continue;
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO campaign_rules (id, campaign_id, rule_type, match_value, secondary_value, start_date, end_date, priority, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 50, ?)`
          )
          .bind(
            crypto.randomUUID(),
            campaignId,
            r.rule_type,
            matchVal,
            r.secondary_value ? cleanSlug(r.secondary_value, 128) : '',
            typeof r.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.start_date) ? r.start_date : null,
            typeof r.end_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.end_date) ? r.end_date : null,
            now
          )
      );
    }
  }

  await db.batch(stmts);
  return { ok: true, status: 200, campaign: await getManagedCampaignDetail(db, env, campaignId) };
}

function ruleMatchesTouch(rule, touch) {
  const d = touch.stat_date || statDate(touch.occurred_at);
  if (rule.start_date && d < rule.start_date) return false;
  if (rule.end_date && d > rule.end_date) return false;
  const mv = String(rule.match_value || '').toLowerCase();
  const sv = String(rule.secondary_value || '').toLowerCase();
  if (rule.rule_type === 'utm_campaign') return String(touch.utm_campaign || '').toLowerCase() === mv;
  if (rule.rule_type === 'external_campaign_id') return String(touch.campaign_id || '').toLowerCase() === mv;
  if (rule.rule_type === 'utm_source_medium') {
    return String(touch.utm_source || '').toLowerCase() === mv && (!sv || String(touch.utm_medium || '').toLowerCase() === sv);
  }
  if (rule.rule_type === 'landing_path') {
    return normalizeCanonicalPath(touch.landing_path) === normalizeCanonicalPath(rule.match_value) && (!sv || String(touch.referrer_host || '').toLowerCase().includes(sv));
  }
  if (rule.rule_type === 'referrer_host') {
    return String(touch.referrer_host || '').toLowerCase().includes(mv);
  }
  return false;
}

// Retroactive preview & backfill: links historical touches, ad spend, inquiries, and orders to a managed campaign.
export async function backfillManagedCampaign(db, env, actorEmail, campaignId, { preview = true, startDate = null, endDate = null, now = nowIso() } = {}) {
  const campaign = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaignId).first();
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' };

  const rules = (await db.prepare('SELECT * FROM campaign_rules WHERE campaign_id = ? ORDER BY priority ASC').bind(campaignId).all())?.results || [];
  if (!rules.length) return { ok: false, status: 400, error: 'Campaign has no matching rules.' };

  const effectiveRules = rules.map((r) => ({
    ...r,
    start_date: startDate || r.start_date,
    end_date: endDate || r.end_date
  }));

  const allTouches = (await db.prepare('SELECT * FROM attribution_touches').all())?.results || [];
  const matchedTouches = allTouches.filter((t) => effectiveRules.some((r) => ruleMatchesTouch(r, t)));
  const matchedTouchIds = new Set(matchedTouches.map((t) => t.touch_id));

  // Match ad_campaign_daily by campaign_id or utm_campaign rule
  const extIds = new Set(
    effectiveRules
      .filter((r) => r.rule_type === 'external_campaign_id' || r.rule_type === 'utm_campaign')
      .map((r) => String(r.match_value).toLowerCase())
  );
  const allSpend = (await db.prepare('SELECT * FROM ad_campaign_daily').all())?.results || [];
  const matchedSpend = allSpend.filter((s) => {
    if (startDate && s.stat_date < startDate) return false;
    if (endDate && s.stat_date > endDate) return false;
    return extIds.has(String(s.campaign_id || '').toLowerCase()) || extIds.has(String(s.campaign_name || '').toLowerCase());
  });

  // Match inquiries whose attributed_touch_id is matched OR whose attribution_json matches a rule
  const allInquiries = (await db.prepare('SELECT * FROM inquiries').all())?.results || [];
  const matchedInquiries = allInquiries.filter((inq) => {
    if (startDate && inq.stat_date < startDate) return false;
    if (endDate && inq.stat_date > endDate) return false;
    if (inq.attributed_touch_id && matchedTouchIds.has(inq.attributed_touch_id)) return true;
    const attr = JSON.parse(inq.attribution_json || '{}');
    return effectiveRules.some((r) =>
      ruleMatchesTouch(r, {
        stat_date: inq.stat_date,
        utm_campaign: attr.utm_campaign || '',
        utm_source: attr.utm_source || '',
        utm_medium: attr.utm_medium || '',
        campaign_id: attr.campaign_id || '',
        landing_path: attr.landing_path || '/',
        referrer_host: attr.referrer_host || ''
      })
    );
  });
  const matchedInquiryIds = new Set(matchedInquiries.map((i) => i.id));

  const allOrders = (await db.prepare('SELECT * FROM orders').all())?.results || [];
  const matchedOrders = allOrders.filter((o) => {
    if (o.inquiry_id && matchedInquiryIds.has(o.inquiry_id)) return true;
    if (o.attributed_touch_id && matchedTouchIds.has(o.attributed_touch_id)) return true;
    return false;
  });

  const summary = {
    campaign_id: campaignId,
    campaign_name: campaign.name,
    preview: Boolean(preview),
    matched_touches: matchedTouches.length,
    matched_spend_rows: matchedSpend.length,
    matched_spend_cents: matchedSpend.reduce((sum, r) => sum + Number(r.spend_cents || 0), 0),
    matched_inquiries: matchedInquiries.length,
    matched_orders: matchedOrders.length,
    limits: 'Retroactive attribution links records already captured in D1 and imported ad spend; visits blocked from tracking or pre-launch traffic without stored touches cannot be reconstructed.'
  };

  if (preview) {
    return { ok: true, status: 200, backfill: summary };
  }

  const dirtyDates = new Set();
  const stmts = [];
  for (const t of matchedTouches) {
    dirtyDates.add(t.stat_date);
    stmts.push(db.prepare('UPDATE attribution_touches SET managed_campaign_id = ? WHERE touch_id = ?').bind(campaignId, t.touch_id));
  }
  for (const s of matchedSpend) {
    dirtyDates.add(s.stat_date);
    stmts.push(
      db
        .prepare('UPDATE ad_campaign_daily SET managed_campaign_id = ? WHERE platform = ? AND account_id = ? AND campaign_id = ? AND stat_date = ?')
        .bind(campaignId, s.platform, s.account_id, s.campaign_id, s.stat_date)
    );
  }
  for (const inq of matchedInquiries) {
    dirtyDates.add(inq.stat_date);
    const attr = JSON.parse(inq.attribution_json || '{}');
    attr.managed_campaign_id = campaignId;
    attr.managed_campaign_name = campaign.name;
    stmts.push(
      db.prepare('UPDATE inquiries SET managed_campaign_id = ?, attribution_json = ? WHERE id = ?').bind(campaignId, JSON.stringify(attr), inq.id)
    );
  }
  for (const o of matchedOrders) {
    dirtyDates.add(o.stat_date);
    const attr = JSON.parse(o.attribution_json || '{}');
    attr.managed_campaign_id = campaignId;
    attr.managed_campaign_name = campaign.name;
    stmts.push(
      db.prepare('UPDATE orders SET managed_campaign_id = ?, attribution_json = ? WHERE id = ?').bind(campaignId, JSON.stringify(attr), o.id)
    );
  }
  for (const d of dirtyDates) {
    stmts.push(markDirtyDateStatement(db, d, 'campaign_backfill', now));
  }
  stmts.push(
    db
      .prepare(
        `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, status, request_summary_json, response_summary_json, actor_email, created_at)
         VALUES (?, ?, 'backfill', 'first_party', 'backfill', 'succeeded', ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), campaignId, JSON.stringify({ startDate, endDate }), JSON.stringify(summary), actorEmail, now)
  );

  if (stmts.length) await db.batch(stmts);
  await runAnalyticsRollups(db, { now, maxDates: 60 });

  return { ok: true, status: 200, backfill: summary };
}

export async function listManagedCampaigns(db, env, { days = 30, now = nowIso() } = {}) {
  const sinceDate = statDate(addDaysIso(now, -(days - 1)));
  const rows = (await db.prepare('SELECT * FROM campaigns ORDER BY updated_at DESC').all())?.results || [];
  const out = [];

  for (const c of rows) {
    const rules = (await db.prepare('SELECT * FROM campaign_rules WHERE campaign_id = ? ORDER BY priority ASC').bind(c.id).all())?.results || [];
    const channels = (await db.prepare('SELECT * FROM campaign_channels WHERE campaign_id = ? ORDER BY updated_at DESC').bind(c.id).all())?.results || [];

    const touchStats = await db
      .prepare(
        `SELECT COUNT(*) AS visits,
                SUM(CASE WHEN traffic_class = 'verified' THEN 1 ELSE 0 END) AS verified_visits
         FROM attribution_touches
         WHERE (managed_campaign_id = ? OR LOWER(utm_campaign) = LOWER(?))
           AND stat_date >= ? AND traffic_class NOT IN ('known_bot','suspected_automation')`
      )
      .bind(c.id, c.utm_campaign, sinceDate)
      .first();

    const inqRows =
      (
        await db
          .prepare(
            `SELECT id, service, stat_date FROM inquiries
             WHERE (managed_campaign_id = ? OR json_extract(attribution_json, '$.utm_campaign') = ?)
               AND stat_date >= ?`
          )
          .bind(c.id, c.utm_campaign, sinceDate)
          .all()
      )?.results || [];

    const ordRows =
      (
        await db
          .prepare(
            `SELECT o.id,
                    COALESCE(SUM(CASE WHEN t.kind = 'payment' AND t.status = 'posted' THEN t.amount_cents ELSE 0 END), 0) AS gross_cents,
                    COALESCE(SUM(CASE WHEN t.kind = 'refund' AND t.status = 'posted' THEN t.amount_cents ELSE 0 END), 0) AS refund_cents
             FROM orders o
             LEFT JOIN order_transactions t ON t.order_id = o.id
             WHERE (o.managed_campaign_id = ? OR json_extract(o.attribution_json, '$.utm_campaign') = ?)
               AND o.stat_date >= ?
             GROUP BY o.id`
          )
          .bind(c.id, c.utm_campaign, sinceDate)
          .all()
      )?.results || [];

    const apiSpend = await db
      .prepare(
        `SELECT COALESCE(SUM(spend_cents), 0) AS spend_cents,
                COALESCE(SUM(impressions), 0) AS impressions,
                COALESCE(SUM(clicks), 0) AS clicks
         FROM ad_campaign_daily
         WHERE (managed_campaign_id = ? OR LOWER(campaign_id) = LOWER(?))
           AND stat_date >= ?`
      )
      .bind(c.id, c.utm_campaign, sinceDate)
      .first();

    let grossCents = 0;
    let refundCents = 0;
    let paidJobs = 0;
    for (const o of ordRows) {
      const g = Number(o.gross_cents || 0);
      const r = Number(o.refund_cents || 0);
      grossCents += g;
      refundCents += r;
      if (g - r > 0) paidJobs++;
    }
    const netRevenueCents = grossCents - refundCents;
    const totalSpendCents = Number(apiSpend?.spend_cents || 0) + Number(c.manual_spend_cents || 0);
    const hasSpend = Number(apiSpend?.spend_cents || 0) > 0 || Number(c.manual_spend_cents || 0) > 0;

    // Cross-service breakdown (e.g. Tint campaign -> PPF quote!)
    const serviceBreakdown = {};
    for (const i of inqRows) serviceBreakdown[i.service] = (serviceBreakdown[i.service] || 0) + 1;

    out.push({
      ...c,
      channel_label: CHANNEL_DEFAULTS[c.channel_type]?.label || c.channel_type,
      tracking_kit: buildTrackingKit(c, env?.SITE_ORIGIN),
      rules,
      channels: channels.map((ch) => ({
        ...ch,
        targeting: JSON.parse(ch.targeting_json || '{}'),
        creative: JSON.parse(ch.creative_json || '{}')
      })),
      metrics: {
        visits: Number(touchStats?.visits || 0),
        verified_visits: Number(touchStats?.verified_visits || 0),
        inquiries: inqRows.length,
        orders_linked: ordRows.length,
        paid_jobs: paidJobs,
        spend_cents: hasSpend ? totalSpendCents : null,
        api_spend_cents: Number(apiSpend?.spend_cents || 0),
        manual_spend_cents: Number(c.manual_spend_cents || 0),
        impressions: Number(apiSpend?.impressions || 0),
        clicks: Number(apiSpend?.clicks || 0),
        gross_revenue_cents: grossCents,
        refund_cents: refundCents,
        net_revenue_cents: netRevenueCents,
        cac_cents: hasSpend && paidJobs > 0 ? Math.round(totalSpendCents / paidJobs) : null,
        roas: hasSpend && totalSpendCents > 0 ? Number((netRevenueCents / totalSpendCents).toFixed(2)) : null,
        service_breakdown: serviceBreakdown
      }
    });
  }

  return out;
}

export async function getManagedCampaignDetail(db, env, campaignId, options = {}) {
  const list = await listManagedCampaigns(db, env, options);
  const found = list.find((c) => c.id === campaignId);
  if (!found) return null;
  const runs =
    (
      await db
        .prepare('SELECT * FROM campaign_publish_runs WHERE campaign_id = ? ORDER BY created_at DESC LIMIT 20')
        .bind(campaignId)
        .all()
    )?.results || [];
  return {
    ...found,
    publish_runs: runs.map((r) => ({
      ...r,
      request_summary: JSON.parse(r.request_summary_json || '{}'),
      response_summary: JSON.parse(r.response_summary_json || '{}')
    }))
  };
}
