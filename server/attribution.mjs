// 30-day last eligible non-direct attribution engine.
// Preserves acquisition campaign credit across multi-page, multi-service journeys (e.g., Tint ad -> PPF quote).

import { addDaysIso, cleanHost, cleanId, cleanSlug, isOwnedHost, normalizeCanonicalPath, statDate } from './db.mjs';
import { matchTouchToManagedCampaign } from './campaigns.mjs';

export function detectPlatform({ utm_source = '', gclid = '', gbraid = '', wbraid = '', fbclid = '', fbc = '', referrer_host = '' }) {
  const src = String(utm_source || '').toLowerCase();
  const ref = String(referrer_host || '').toLowerCase();
  if (gclid || gbraid || wbraid || src === 'google' || src === 'google_ads' || ref.includes('google.')) return 'google';
  if (fbclid || fbc || src === 'meta' || src === 'facebook' || src === 'instagram' || src === 'fb' || src === 'ig' || ref.includes('facebook.') || ref.includes('instagram.')) return 'meta';
  if (src) return src;
  if (ref) return 'referral';
  return 'direct';
}

export function buildTouchFromInput({
  visitorId,
  sessionId,
  occurredAt,
  landingPath,
  referrerHost,
  params = {},
  pageVariant = 'default',
  trafficClass = 'unverified',
  consentAdvertising = 'denied',
  siteOrigin = ''
}) {
  const cleanLanding = normalizeCanonicalPath(landingPath);
  const rawRef = cleanHost(referrerHost);
  const externalRef = rawRef && !isOwnedHost(rawRef, siteOrigin) ? rawRef : '';

  const allowAds = consentAdvertising === 'granted';
  const utm_source = cleanSlug(params.utm_source, 64);
  const utm_medium = cleanSlug(params.utm_medium, 64);
  const utm_campaign = cleanSlug(params.utm_campaign, 96);
  const utm_content = cleanSlug(params.utm_content, 96);
  const utm_term = cleanSlug(params.utm_term, 96);
  const gclid = allowAds ? cleanId(params.gclid, 128) : '';
  const gbraid = allowAds ? cleanId(params.gbraid, 128) : '';
  const wbraid = allowAds ? cleanId(params.wbraid, 128) : '';
  const fbclid = allowAds ? cleanId(params.fbclid, 128) : '';
  const fbc = allowAds ? cleanId(params.fbc, 128) : '';
  const fbp = allowAds ? cleanId(params.fbp, 128) : '';
  const ad_id = allowAds ? cleanId(params.ad_id, 96) : '';
  const adset_id = allowAds ? cleanId(params.adset_id, 96) : '';
  const campaign_id = cleanId(params.campaign_id, 96) || utm_campaign;

  const hasCampaignOrClick = Boolean(
    utm_source || utm_medium || utm_campaign || gclid || gbraid || wbraid || fbclid || ad_id || params.campaign_id
  );
  const isDirect = !hasCampaignOrClick && !externalRef;
  const botExcluded = trafficClass === 'known_bot' || trafficClass === 'suspected_automation';
  const eligible = !isDirect && !botExcluded;
  const platform = detectPlatform({ utm_source, gclid, gbraid, wbraid, fbclid, fbc, referrer_host: externalRef });

  return {
    touch_id: crypto.randomUUID(),
    visitor_id: visitorId,
    session_id: sessionId,
    occurred_at: occurredAt,
    stat_date: statDate(occurredAt),
    landing_path: cleanLanding,
    referrer_host: externalRef,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    utm_term,
    gclid,
    gbraid,
    wbraid,
    fbclid,
    fbc,
    fbp,
    ad_id,
    adset_id,
    campaign_id,
    platform,
    page_variant: cleanSlug(pageVariant, 48) || 'default',
    is_direct: isDirect ? 1 : 0,
    traffic_class: trafficClass,
    eligible: eligible ? 1 : 0
  };
}

export async function recordTouch(db, touch) {
  let managedCampaignId = touch.managed_campaign_id || null;
  if (!managedCampaignId) {
    try {
      managedCampaignId = await matchTouchToManagedCampaign(db, touch);
    } catch {
      managedCampaignId = null;
    }
  }
  await db
    .prepare(
      `INSERT INTO attribution_touches (
        touch_id, visitor_id, session_id, occurred_at, stat_date, landing_path, referrer_host,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term,
        gclid, gbraid, wbraid, fbclid, fbc, fbp,
        ad_id, adset_id, campaign_id, platform, page_variant,
        is_direct, traffic_class, eligible, managed_campaign_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      touch.touch_id,
      touch.visitor_id,
      touch.session_id,
      touch.occurred_at,
      touch.stat_date,
      touch.landing_path,
      touch.referrer_host,
      touch.utm_source,
      touch.utm_medium,
      touch.utm_campaign,
      touch.utm_content,
      touch.utm_term,
      touch.gclid,
      touch.gbraid,
      touch.wbraid,
      touch.fbclid,
      touch.fbc,
      touch.fbp,
      touch.ad_id,
      touch.adset_id,
      touch.campaign_id,
      touch.platform,
      touch.page_variant,
      touch.is_direct,
      touch.traffic_class,
      touch.eligible,
      managedCampaignId
    )
    .run();
  return { ...touch, managed_campaign_id: managedCampaignId };
}

export async function resolveAttribution(db, { visitorId, sessionId, inquiryTime, fallbackContext = {} }) {
  const cutoff = addDaysIso(inquiryTime, -30);
  let touch = null;

  if (visitorId) {
    touch = await db
      .prepare(
        `SELECT * FROM attribution_touches
         WHERE visitor_id = ? AND eligible = 1 AND is_direct = 0
           AND occurred_at >= ? AND occurred_at <= ?
         ORDER BY occurred_at DESC LIMIT 1`
      )
      .bind(visitorId, cutoff, inquiryTime)
      .first();
  }

  if (!touch && sessionId) {
    touch = await db
      .prepare(
        `SELECT * FROM attribution_touches
         WHERE session_id = ? AND eligible = 1 AND is_direct = 0
           AND occurred_at >= ? AND occurred_at <= ?
         ORDER BY occurred_at DESC LIMIT 1`
      )
      .bind(sessionId, cutoff, inquiryTime)
      .first();
  }

  if (touch) {
    return {
      attributed_touch_id: touch.touch_id,
      managed_campaign_id: touch.managed_campaign_id || null,
      model: 'last_eligible_non_direct_30d',
      is_direct: false,
      platform: touch.platform || detectPlatform(touch),
      campaign_id: touch.campaign_id || touch.utm_campaign || '',
      utm_source: touch.utm_source || '',
      utm_medium: touch.utm_medium || '',
      utm_campaign: touch.utm_campaign || '',
      utm_content: touch.utm_content || '',
      utm_term: touch.utm_term || '',
      gclid: touch.gclid || '',
      gbraid: touch.gbraid || '',
      wbraid: touch.wbraid || '',
      fbclid: touch.fbclid || '',
      fbc: touch.fbc || '',
      fbp: touch.fbp || '',
      ad_id: touch.ad_id || '',
      adset_id: touch.adset_id || '',
      landing_path: touch.landing_path || '/',
      referrer_host: touch.referrer_host || '',
      page_variant: touch.page_variant || 'default',
      touch_occurred_at: touch.occurred_at
    };
  }

  // Fallback to bounded client context only if it represents a non-direct source, otherwise direct.
  const ctx = fallbackContext && typeof fallbackContext === 'object' ? fallbackContext : {};
  const utm_source = cleanSlug(ctx.utm_source, 64);
  const utm_medium = cleanSlug(ctx.utm_medium, 64);
  const utm_campaign = cleanSlug(ctx.utm_campaign, 96);
  const referrer_host = cleanHost(ctx.referrer);
  const landing_path = normalizeCanonicalPath(ctx.landing || '/');
  const hasNonDirect = Boolean(utm_source || utm_medium || utm_campaign || (referrer_host && !isOwnedHost(referrer_host)));

  let fallbackManagedCampaignId = null;
  if (hasNonDirect) {
    try {
      fallbackManagedCampaignId = await matchTouchToManagedCampaign(db, {
        stat_date: statDate(inquiryTime),
        occurred_at: inquiryTime,
        utm_source,
        utm_medium,
        utm_campaign,
        campaign_id: utm_campaign,
        landing_path,
        referrer_host: referrer_host && !isOwnedHost(referrer_host) ? referrer_host : ''
      });
    } catch {
      fallbackManagedCampaignId = null;
    }
  }

  return {
    attributed_touch_id: null,
    managed_campaign_id: fallbackManagedCampaignId,
    model: 'last_eligible_non_direct_30d',
    is_direct: !hasNonDirect,
    platform: hasNonDirect ? detectPlatform({ utm_source, referrer_host }) : 'direct',
    campaign_id: utm_campaign,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content: cleanSlug(ctx.utm_content, 96),
    utm_term: cleanSlug(ctx.utm_term, 96),
    gclid: '',
    gbraid: '',
    wbraid: '',
    fbclid: '',
    fbc: '',
    fbp: '',
    ad_id: '',
    adset_id: '',
    landing_path,
    referrer_host: referrer_host && !isOwnedHost(referrer_host) ? referrer_host : '',
    page_variant: cleanSlug(ctx.page_variant, 48) || 'default',
    touch_occurred_at: inquiryTime
  };
}
