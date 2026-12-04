// Tier 3 Campaign Publishing Engine for Meta Marketing API and Google Ads API:
// - Full ad creative, audience/geo/keyword targeting, budget, and automatic UTM/tracking injection
// - Dry-run payload preview (works even before live ad accounts are connected)
// - Defaults to PAUSED unless explicit ACTIVE confirmation is supplied
// - Scoped idempotency (idempotency_keys) so double-click/retries never create duplicate paid campaigns
// - Remote Pause / Resume controls + automatic external_campaign_id rule binding

import { buildTrackingKit } from './campaigns.mjs';
import {
  checkScopedIdempotency,
  cleanId,
  getIntegrationConfig,
  hashPayload,
  nowIso
} from './db.mjs';
import { resolveProviderSecrets } from './secrets.mjs';

const META_OBJECTIVES = ['OUTCOME_LEADS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_AWARENESS'];
const META_CTAS = ['GET_QUOTE', 'LEARN_MORE', 'CONTACT_US', 'BOOK_TRAVEL', 'SIGN_UP', 'SEND_WHATSAPP_MESSAGE'];
const GOOGLE_CHANNELS = ['SEARCH', 'PERFORMANCE_MAX'];
const GOOGLE_MATCH_TYPES = ['EXACT', 'PHRASE', 'BROAD'];

function normalizeMetaSpec(campaign, input, kit) {
  const t = input.targeting && typeof input.targeting === 'object' ? input.targeting : {};
  const c = input.creative && typeof input.creative === 'object' ? input.creative : {};
  const objective = META_OBJECTIVES.includes(input.objective) ? input.objective : 'OUTCOME_LEADS';
  const dailyBudgetCents = Math.max(100, Math.floor(Number(input.daily_budget_cents || campaign.budget_cents || 2500)));
  const launchActive = input.launch_status === 'ACTIVE' && input.confirm_live_spend === true;
  const status = launchActive ? 'ACTIVE' : 'PAUSED';

  const lat = Number.isFinite(Number(t.latitude)) ? Number(t.latitude) : 38.8339;
  const lng = Number.isFinite(Number(t.longitude)) ? Number(t.longitude) : -104.8214;
  const radiusMiles = Math.min(50, Math.max(5, Math.floor(Number(t.radius_miles || 25))));
  const ageMin = Math.min(65, Math.max(18, Math.floor(Number(t.age_min || 25))));
  const ageMax = Math.min(65, Math.max(ageMin, Math.floor(Number(t.age_max || 65))));
  const interests = Array.isArray(t.interests)
    ? t.interests.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 20)
    : ['Luxury vehicles', 'Porsche', 'BMW', 'Tesla'];
  const platforms = Array.isArray(t.publisher_platforms) && t.publisher_platforms.length
    ? t.publisher_platforms.filter((p) => ['facebook', 'instagram'].includes(p))
    : ['facebook', 'instagram'];

  const primaryText = String(c.primary_text || `Protect your vehicle in Colorado Springs with Auto Vos ${campaign.target_service.toUpperCase()} installation.`).trim().slice(0, 1000);
  const headline = String(c.headline || campaign.name).trim().slice(0, 120);
  const description = String(c.description || 'By appointment in Colorado Springs. Request a custom quote.').trim().slice(0, 200);
  const callToAction = META_CTAS.includes(c.call_to_action) ? c.call_to_action : 'GET_QUOTE';
  const imageUrl = String(c.image_url || 'https://theautovos.com/assets/hero-poster.webp').trim();
  const pageId = cleanId(c.page_id || input.page_id || '', 64);
  const instagramActorId = cleanId(c.instagram_actor_id || '', 64);

  return {
    objective,
    daily_budget_cents: dailyBudgetCents,
    status,
    targeting: {
      geo_locations: {
        custom_locations: [{ latitude: lat, longitude: lng, radius: radiusMiles, distance_unit: 'mile' }]
      },
      age_min: ageMin,
      age_max: ageMax,
      interests,
      publisher_platforms: platforms
    },
    creative: {
      page_id: pageId,
      instagram_actor_id: instagramActorId,
      primary_text: primaryText,
      headline,
      description,
      call_to_action: callToAction,
      image_url: imageUrl,
      link: kit.canonical_url,
      url_tags: kit.meta_url_tags
    }
  };
}

function normalizeGoogleSpec(campaign, input, kit) {
  const t = input.targeting && typeof input.targeting === 'object' ? input.targeting : {};
  const c = input.creative && typeof input.creative === 'object' ? input.creative : {};
  const channel = GOOGLE_CHANNELS.includes(input.advertising_channel) ? input.advertising_channel : 'SEARCH';
  const dailyBudgetCents = Math.max(100, Math.floor(Number(input.daily_budget_cents || campaign.budget_cents || 3000)));
  const launchActive = input.launch_status === 'ACTIVE' && input.confirm_live_spend === true;
  const status = launchActive ? 'ENABLED' : 'PAUSED';

  const lat = Number.isFinite(Number(t.latitude)) ? Number(t.latitude) : 38.8339;
  const lng = Number.isFinite(Number(t.longitude)) ? Number(t.longitude) : -104.8214;
  const radiusMiles = Math.min(80, Math.max(5, Math.floor(Number(t.radius_miles || 25))));
  const cpcBidCents = Math.max(10, Math.floor(Number(t.cpc_bid_cents || 350)));
  const keywords = (Array.isArray(t.keywords) && t.keywords.length
    ? t.keywords
    : [
        { text: `${campaign.target_service} colorado springs`, match_type: 'PHRASE' },
        { text: 'auto vos colorado springs', match_type: 'EXACT' }
      ]
  )
    .map((k) =>
      typeof k === 'string'
        ? { text: k.trim().slice(0, 80), match_type: 'PHRASE' }
        : {
            text: String(k?.text || '').trim().slice(0, 80),
            match_type: GOOGLE_MATCH_TYPES.includes(k?.match_type) ? k.match_type : 'PHRASE'
          }
    )
    .filter((k) => k.text)
    .slice(0, 30);

  const negativeKeywords = (Array.isArray(t.negative_keywords) ? t.negative_keywords : ['diy', 'cheap', 'jobs'])
    .map((k) => String(k || '').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 30);

  const headlines = (Array.isArray(c.headlines) && c.headlines.length
    ? c.headlines
    : [campaign.name.slice(0, 30), 'Auto Vos Colorado Springs', 'Custom Quote By Appointment']
  )
    .map((h) => String(h || '').trim().slice(0, 30))
    .filter(Boolean)
    .slice(0, 15);
  while (headlines.length < 3) headlines.push('Auto Vos Protection');

  const descriptions = (Array.isArray(c.descriptions) && c.descriptions.length
    ? c.descriptions
    : ['XPEL window tint, paint protection film & ceramic coating in Colorado Springs.', 'Request a custom vehicle protection quote today.']
  )
    .map((d) => String(d || '').trim().slice(0, 90))
    .filter(Boolean)
    .slice(0, 4);
  while (descriptions.length < 2) descriptions.push('Colorado Springs vehicle protection studio. By appointment.');

  return {
    advertising_channel: channel,
    daily_budget_cents: dailyBudgetCents,
    status,
    targeting: {
      latitude: lat,
      longitude: lng,
      radius_miles: radiusMiles,
      cpc_bid_cents: cpcBidCents,
      keywords,
      negative_keywords: negativeKeywords
    },
    creative: {
      headlines,
      descriptions,
      path1: String(c.path1 || campaign.target_service).trim().slice(0, 15),
      path2: String(c.path2 || 'quote').trim().slice(0, 15),
      final_url: kit.canonical_url,
      final_url_suffix: kit.google_final_url_suffix
    }
  };
}

export async function publishCampaignToPlatform(
  db,
  env,
  { campaignId, platform, input = {}, actorEmail, transactionId = '', dryRun = false, recordPreview = true, fetcher = fetch, now = nowIso() }
) {
  if (!['meta', 'google_ads'].includes(platform)) {
    return { ok: false, status: 400, error: 'Publishing platform must be meta or google_ads.' };
  }
  const campaign = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaignId).first();
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' };

  const kit = buildTrackingKit(campaign, env?.SITE_ORIGIN);
  const spec = platform === 'meta' ? normalizeMetaSpec(campaign, input, kit) : normalizeGoogleSpec(campaign, input, kit);

  if (dryRun) {
    const channelId = crypto.randomUUID();
    if (recordPreview) await db
      .prepare(
        `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, status, request_summary_json, response_summary_json, actor_email, created_at)
         VALUES (?, ?, ?, ?, 'dry_run', 'dry_run', ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), campaignId, channelId, platform, JSON.stringify(spec), JSON.stringify({ preview: true, tracking_kit: kit }), actorEmail, now)
      .run();
    return { ok: true, status: 200, dry_run: true, platform, spec, tracking_kit: kit };
  }

  // Scoped idempotency prevents duplicate remote campaigns on retries/double-clicks!
  const txId = cleanId(transactionId, 128) || crypto.randomUUID();
  const scope = `campaign.publish_${platform}`;
  const reqHash = await hashPayload({ campaignId, platform, spec });
  const idem = await checkScopedIdempotency(db, scope, txId, reqHash);
  if (idem.hit) {
    if (idem.conflict) {
      return { ok: false, status: 409, error: 'transaction_id already used with different campaign publish settings.', code: 'transaction_id_mismatch' };
    }
    return { ok: true, ...idem.body, status: idem.status, replayed: true };
  }

  if (platform === 'meta') {
    const cfg = await getIntegrationConfig(db, 'meta');
    const adAccountId = (cfg?.config?.ad_account_id || '').replace(/^act_/, '');
    const secrets = await resolveProviderSecrets(db, env, 'meta', { access_token: 'META_ACCESS_TOKEN' });
    if (!cfg?.enabled || !adAccountId || !secrets.access_token) {
      return { ok: false, status: 503, error: 'Meta Ads account is not connected. Configure Ad Account ID and System User Token (with ads_management) in Integrations first.' };
    }
    const pageId = spec.creative.page_id || cfg?.config?.page_id || '';
    if (!pageId) {
      return { ok: false, status: 400, error: 'A Facebook Page ID is required to author Meta Ad Creatives.' };
    }

    const base = env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';
    const authHeaders = { 'content-type': 'application/json', authorization: `Bearer ${secrets.access_token}` };

    const callMeta = async (path, payload) => {
      const res = await fetcher(`${base}/act_${encodeURIComponent(adAccountId)}/${path}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id) {
        throw new Error(body?.error?.message || `Meta API HTTP ${res.status} on ${path}`);
      }
      return body.id;
    };

    try {
      // 1. Campaign
      const extCampaignId = await callMeta('campaigns', {
        name: campaign.name,
        objective: spec.objective,
        status: spec.status,
        special_ad_categories: []
      });

      // 2. Ad Set (targeting + daily budget)
      const extAdsetId = await callMeta('adsets', {
        name: `${campaign.name} — Ad Set`,
        campaign_id: extCampaignId,
        daily_budget: spec.daily_budget_cents,
        billing_event: 'IMPRESSIONS',
        optimization_goal: spec.objective === 'OUTCOME_LEADS' ? 'OFFSITE_CONVERSIONS' : 'LINK_CLICKS',
        status: spec.status,
        targeting: {
          geo_locations: spec.targeting.geo_locations,
          age_min: spec.targeting.age_min,
          age_max: spec.targeting.age_max,
          publisher_platforms: spec.targeting.publisher_platforms,
          ...(spec.targeting.interests.length
            ? { flexible_spec: [{ interests: spec.targeting.interests.map((name) => ({ name })) }] }
            : {})
        }
      });

      // 3. Ad Creative (with automatic UTM url_tags!)
      const extCreativeId = await callMeta('adcreatives', {
        name: `${campaign.name} — Creative`,
        url_tags: spec.creative.url_tags,
        object_story_spec: {
          page_id: pageId,
          ...(spec.creative.instagram_actor_id ? { instagram_actor_id: spec.creative.instagram_actor_id } : {}),
          link_data: {
            link: spec.creative.link,
            message: spec.creative.primary_text,
            name: spec.creative.headline,
            description: spec.creative.description,
            picture: spec.creative.image_url,
            call_to_action: { type: spec.creative.call_to_action, value: { link: spec.creative.link } }
          }
        }
      });

      // 4. Ad
      const extAdId = await callMeta('ads', {
        name: `${campaign.name} — Primary Ad`,
        adset_id: extAdsetId,
        creative: { creative_id: extCreativeId },
        status: spec.status
      });

      const channelId = crypto.randomUUID();
      const channelStatus = spec.status === 'ACTIVE' ? 'active' : 'paused';
      const externalUrl = `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(adAccountId)}&selected_campaign_ids=${encodeURIComponent(extCampaignId)}`;
      const receipt = {
        platform: 'meta',
        channel_id: channelId,
        channel_status: channelStatus,
        external_campaign_id: extCampaignId,
        external_adset_id: extAdsetId,
        external_creative_id: extCreativeId,
        external_ad_id: extAdId,
        external_url: externalUrl,
        tracking_template: spec.creative.url_tags
      };

      await db.batch([
        db
          .prepare(
            `INSERT INTO idempotency_keys (scope, transaction_id, request_hash, response_status, response_body, entity_id, created_at)
             VALUES (?, ?, ?, 201, ?, ?, ?)`
          )
          .bind(scope, txId, reqHash, JSON.stringify(receipt), channelId, now),
        db
          .prepare(
            `INSERT INTO campaign_channels (
              id, campaign_id, platform, status, objective, daily_budget_cents, targeting_json, creative_json,
              tracking_template, external_campaign_id, external_adset_id, external_creative_id, external_ad_id,
              external_url, published_at, created_at, updated_at
            ) VALUES (?, ?, 'meta', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            channelId,
            campaignId,
            channelStatus,
            spec.objective,
            spec.daily_budget_cents,
            JSON.stringify(spec.targeting),
            JSON.stringify(spec.creative),
            spec.creative.url_tags,
            extCampaignId,
            extAdsetId,
            extCreativeId,
            extAdId,
            externalUrl,
            now,
            now,
            now
          ),
        // Auto-bind external Meta campaign ID rule for spend import + attribution!
        db
          .prepare(
            `INSERT OR IGNORE INTO campaign_rules (id, campaign_id, rule_type, match_value, secondary_value, priority, created_at)
             VALUES (?, ?, 'external_campaign_id', ?, 'meta', 5, ?)`
          )
          .bind(crypto.randomUUID(), campaignId, extCampaignId, now),
        db
          .prepare(
            `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, idempotency_key, status, request_summary_json, response_summary_json, actor_email, created_at)
             VALUES (?, ?, ?, 'meta', 'publish', ?, 'succeeded', ?, ?, ?, ?)`
          )
          .bind(crypto.randomUUID(), campaignId, channelId, txId, JSON.stringify(spec), JSON.stringify(receipt), actorEmail, now)
      ]);

      return { ok: true, status: 201, ...receipt };
    } catch (err) {
      await db
        .prepare(
          `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, idempotency_key, status, request_summary_json, error_message, actor_email, created_at)
           VALUES (?, ?, 'failed', 'meta', 'publish', ?, 'failed', ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), campaignId, txId, JSON.stringify(spec), String(err.message || err).slice(0, 500), actorEmail, now)
        .run();
      return { ok: false, status: 502, error: `Meta campaign push failed: ${err.message}` };
    }
  }

  // Google Ads full authoring chain: Budget -> Campaign (with finalUrlSuffix) -> Geo Criteria -> Ad Group -> Keywords -> RSA Ad
  const cfg = await getIntegrationConfig(db, 'google_ads');
  const customerId = (cfg?.config?.customer_id || '').replace(/\D/g, '');
  const secrets = await resolveProviderSecrets(db, env, 'google_ads', {
    access_token: 'GOOGLE_ADS_ACCESS_TOKEN',
    developer_token: 'GOOGLE_ADS_DEVELOPER_TOKEN'
  });
  if (!cfg?.enabled || !customerId || !secrets.access_token || !secrets.developer_token) {
    return {
      ok: false,
      status: 503,
      error: 'Google Ads account is not connected. Configure Customer ID, OAuth Access Token, and approved Developer Token in Integrations first.'
    };
  }

  const base = env.GOOGLE_ADS_API_BASE || 'https://googleads.googleapis.com/v18';
  const gHeaders = {
    'content-type': 'application/json',
    authorization: `Bearer ${secrets.access_token}`,
    'developer-token': secrets.developer_token
  };

  const mutateGoogle = async (resource, operations) => {
    const res = await fetcher(`${base}/customers/${customerId}/${resource}:mutate`, {
      method: 'POST',
      headers: gHeaders,
      body: JSON.stringify({ operations }),
      signal: AbortSignal.timeout(15_000)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(body?.results) || !body.results.length) {
      throw new Error(body?.error?.message || `Google Ads API HTTP ${res.status} on ${resource}`);
    }
    return body.results.map((r) => r.resourceName);
  };

  try {
    // 1. Campaign Budget
    const [budgetResource] = await mutateGoogle('campaignBudgets', [
      {
        create: {
          name: `${campaign.name} Budget (${txId.slice(0, 8)})`,
          amountMicros: String(spec.daily_budget_cents * 10_000),
          deliveryMethod: 'STANDARD'
        }
      }
    ]);

    // 2. Campaign with auto-injected finalUrlSuffix
    const [campaignResource] = await mutateGoogle('campaigns', [
      {
        create: {
          name: campaign.name,
          advertisingChannelType: spec.advertising_channel,
          status: spec.status,
          campaignBudget: budgetResource,
          finalUrlSuffix: spec.creative.final_url_suffix,
          manualCpc: { enhancedCpcEnabled: false },
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false }
        }
      }
    ]);
    const extCampaignId = campaignResource.split('/').pop() || campaignResource;

    // 3. Geo proximity + Negative Keywords criteria
    const criteriaOps = [
      {
        create: {
          campaign: campaignResource,
          proximity: {
            geoPoint: {
              latitudeInMicroDegrees: Math.round(spec.targeting.latitude * 1_000_000),
              longitudeInMicroDegrees: Math.round(spec.targeting.longitude * 1_000_000)
            },
            radius: spec.targeting.radius_miles,
            radiusUnits: 'MILES'
          }
        }
      },
      ...spec.targeting.negative_keywords.map((text) => ({
        create: {
          campaign: campaignResource,
          negative: true,
          keyword: { text, matchType: 'BROAD' }
        }
      }))
    ];
    await mutateGoogle('campaignCriteria', criteriaOps);

    // 4. Ad Group
    const [adGroupResource] = await mutateGoogle('adGroups', [
      {
        create: {
          name: `${campaign.name} — Core Ad Group`,
          campaign: campaignResource,
          status: spec.status,
          type: 'SEARCH_STANDARD',
          cpcBidMicros: String(spec.targeting.cpc_bid_cents * 10_000)
        }
      }
    ]);

    // 5. Keywords
    if (spec.targeting.keywords.length) {
      await mutateGoogle(
        'adGroupCriteria',
        spec.targeting.keywords.map((kw) => ({
          create: {
            adGroup: adGroupResource,
            status: 'ENABLED',
            keyword: { text: kw.text, matchType: kw.match_type }
          }
        }))
      );
    }

    // 6. Responsive Search Ad
    const [adResource] = await mutateGoogle('adGroupAds', [
      {
        create: {
          adGroup: adGroupResource,
          status: spec.status,
          ad: {
            finalUrls: [spec.creative.final_url],
            responsiveSearchAd: {
              headlines: spec.creative.headlines.map((text) => ({ text })),
              descriptions: spec.creative.descriptions.map((text) => ({ text })),
              path1: spec.creative.path1,
              path2: spec.creative.path2
            }
          }
        }
      }
    ]);

    const channelId = crypto.randomUUID();
    const channelStatus = spec.status === 'ENABLED' ? 'active' : 'paused';
    const externalUrl = `https://ads.google.com/aw/campaigns?campaignId=${encodeURIComponent(extCampaignId)}`;
    const receipt = {
      platform: 'google_ads',
      channel_id: channelId,
      channel_status: channelStatus,
      external_campaign_id: extCampaignId,
      external_budget_id: budgetResource,
      external_adset_id: adGroupResource,
      external_ad_id: adResource,
      external_url: externalUrl,
      tracking_template: spec.creative.final_url_suffix
    };

    await db.batch([
      db
        .prepare(
          `INSERT INTO idempotency_keys (scope, transaction_id, request_hash, response_status, response_body, entity_id, created_at)
           VALUES (?, ?, ?, 201, ?, ?, ?)`
        )
        .bind(scope, txId, reqHash, JSON.stringify(receipt), channelId, now),
      db
        .prepare(
          `INSERT INTO campaign_channels (
            id, campaign_id, platform, status, objective, daily_budget_cents, targeting_json, creative_json,
            tracking_template, external_campaign_id, external_adset_id, external_ad_id, external_budget_id,
            external_url, published_at, created_at, updated_at
          ) VALUES (?, ?, 'google_ads', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          channelId,
          campaignId,
          channelStatus,
          spec.advertising_channel,
          spec.daily_budget_cents,
          JSON.stringify(spec.targeting),
          JSON.stringify(spec.creative),
          spec.creative.final_url_suffix,
          extCampaignId,
          adGroupResource,
          adResource,
          budgetResource,
          externalUrl,
          now,
          now,
          now
        ),
      db
        .prepare(
          `INSERT OR IGNORE INTO campaign_rules (id, campaign_id, rule_type, match_value, secondary_value, priority, created_at)
           VALUES (?, ?, 'external_campaign_id', ?, 'google', 5, ?)`
        )
        .bind(crypto.randomUUID(), campaignId, extCampaignId, now),
      db
        .prepare(
          `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, idempotency_key, status, request_summary_json, response_summary_json, actor_email, created_at)
           VALUES (?, ?, ?, 'google_ads', 'publish', ?, 'succeeded', ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), campaignId, channelId, txId, JSON.stringify(spec), JSON.stringify(receipt), actorEmail, now)
    ]);

    return { ok: true, status: 201, ...receipt };
  } catch (err) {
    await db
      .prepare(
        `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, idempotency_key, status, request_summary_json, error_message, actor_email, created_at)
         VALUES (?, ?, 'failed', 'google_ads', 'publish', ?, 'failed', ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), campaignId, txId, JSON.stringify(spec), String(err.message || err).slice(0, 500), actorEmail, now)
      .run();
    return { ok: false, status: 502, error: `Google Ads campaign push failed: ${err.message}` };
  }
}

export async function updateRemoteChannelStatus(db, env, { campaignId, channelId, action, actorEmail, fetcher = fetch, now = nowIso() }) {
  if (!['pause', 'resume'].includes(action)) return { ok: false, status: 400, error: 'Action must be pause or resume.' };
  const ch = await db
    .prepare('SELECT * FROM campaign_channels WHERE id = ? AND campaign_id = ?')
    .bind(channelId, campaignId)
    .first();
  if (!ch) return { ok: false, status: 404, error: 'Published channel not found.' };
  if (!ch.external_campaign_id) return { ok: false, status: 400, error: 'Channel has no remote campaign ID.' };

  const nextLocalStatus = action === 'resume' ? 'active' : 'paused';

  try {
    if (ch.platform === 'meta') {
      const secrets = await resolveProviderSecrets(db, env, 'meta', { access_token: 'META_ACCESS_TOKEN' });
      if (!secrets.access_token) return { ok: false, status: 503, error: 'Meta access token not configured.' };
      const base = env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';
      const res = await fetcher(`${base}/${encodeURIComponent(ch.external_campaign_id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${secrets.access_token}` },
        body: JSON.stringify({ status: action === 'resume' ? 'ACTIVE' : 'PAUSED' }),
        signal: AbortSignal.timeout(12_000)
      });
      if (!res.ok) throw new Error(`Meta HTTP ${res.status}`);
    } else if (ch.platform === 'google_ads') {
      const cfg = await getIntegrationConfig(db, 'google_ads');
      const customerId = (cfg?.config?.customer_id || '').replace(/\D/g, '');
      const secrets = await resolveProviderSecrets(db, env, 'google_ads', {
        access_token: 'GOOGLE_ADS_ACCESS_TOKEN',
        developer_token: 'GOOGLE_ADS_DEVELOPER_TOKEN'
      });
      if (!customerId || !secrets.access_token || !secrets.developer_token) {
        return { ok: false, status: 503, error: 'Google Ads credentials not configured.' };
      }
      const base = env.GOOGLE_ADS_API_BASE || 'https://googleads.googleapis.com/v18';
      const res = await fetcher(`${base}/customers/${customerId}/campaigns:mutate`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${secrets.access_token}`,
          'developer-token': secrets.developer_token
        },
        body: JSON.stringify({
          operations: [
            {
              update: {
                resourceName: `customers/${customerId}/campaigns/${ch.external_campaign_id}`,
                status: action === 'resume' ? 'ENABLED' : 'PAUSED'
              },
              updateMask: 'status'
            }
          ]
        }),
        signal: AbortSignal.timeout(12_000)
      });
      if (!res.ok) throw new Error(`Google Ads HTTP ${res.status}`);
    }

    await db.batch([
      db.prepare('UPDATE campaign_channels SET status = ?, updated_at = ? WHERE id = ?').bind(nextLocalStatus, now, channelId),
      db
        .prepare(
          `INSERT INTO campaign_publish_runs (id, campaign_id, channel_id, platform, action, status, response_summary_json, actor_email, created_at)
           VALUES (?, ?, ?, ?, ?, 'succeeded', ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), campaignId, channelId, ch.platform, action, JSON.stringify({ status: nextLocalStatus }), actorEmail, now)
    ]);
    return { ok: true, status: 200, channel_id: channelId, channel_status: nextLocalStatus };
  } catch (err) {
    return { ok: false, status: 502, error: `Remote ${action} failed: ${err.message}` };
  }
}
