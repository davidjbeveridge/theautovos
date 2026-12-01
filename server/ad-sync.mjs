// Daily Meta Marketing API & Google Ads campaign spend, impressions, and clicks import.

import { addDaysIso, getIntegrationConfig, markDirtyDateStatement, nowIso, statDate } from './db.mjs';
import { resolveProviderSecrets } from './secrets.mjs';

export async function syncMetaCampaigns(db, env, { fetcher = fetch, now = nowIso(), days = 7 } = {}) {
  const startedAt = now;
  const cfg = await getIntegrationConfig(db, 'meta');
  const adAccountId = (cfg?.config?.ad_account_id || '').replace(/^act_/, '');
  const secrets = await resolveProviderSecrets(db, env, 'meta', { access_token: 'META_ACCESS_TOKEN' });

  if (!cfg?.enabled || !cfg.config?.spend_import_enabled || !adAccountId || !secrets.access_token) {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'meta', 'campaign_import', 'disconnected', 0, 'Meta Ads spend import not connected', ?, ?)`
      )
      .bind(crypto.randomUUID(), startedAt, nowIso(now))
      .run();
    return { status: 'disconnected', processed: 0 };
  }

  try {
    const since = statDate(addDaysIso(now, -days));
    const until = statDate(now);
    const base = env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';
    const url =
      `${base}/act_${encodeURIComponent(adAccountId)}/insights` +
      `?level=campaign&time_increment=1&fields=campaign_id,campaign_name,spend,impressions,clicks,date_start` +
      `&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}`;

    const res = await fetcher(url, {
      headers: { authorization: `Bearer ${secrets.access_token}` },
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`Meta Insights HTTP ${res.status}`);
    const body = await res.json();
    const rows = Array.isArray(body?.data) ? body.data : [];

    const stmts = [];
    for (const r of rows) {
      const dateStr = String(r.date_start || until).slice(0, 10);
      const spendCents = Math.round(Number(r.spend || 0) * 100);
      stmts.push(
        db
          .prepare(
            `INSERT INTO ad_campaign_daily (platform, account_id, campaign_id, campaign_name, stat_date, spend_cents, impressions, clicks, synced_at)
             VALUES ('meta', ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(platform, account_id, campaign_id, stat_date) DO UPDATE SET
               campaign_name = excluded.campaign_name,
               spend_cents = excluded.spend_cents,
               impressions = excluded.impressions,
               clicks = excluded.clicks,
               synced_at = excluded.synced_at`
          )
          .bind(
            adAccountId,
            String(r.campaign_id || ''),
            String(r.campaign_name || r.campaign_id || 'Unnamed Meta Campaign'),
            dateStr,
            spendCents,
            Math.floor(Number(r.impressions || 0)),
            Math.floor(Number(r.clicks || 0)),
            now
          ),
        markDirtyDateStatement(db, dateStr, 'meta_spend_sync', now)
      );
    }

    stmts.push(
      db
        .prepare(
          `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
           VALUES (?, 'meta', 'campaign_import', 'succeeded', ?, '', ?, ?)`
        )
        .bind(crypto.randomUUID(), rows.length, startedAt, nowIso(now))
    );
    await db.batch(stmts);
    return { status: 'succeeded', processed: rows.length };
  } catch (err) {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'meta', 'campaign_import', 'failed', 0, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), String(err.message || err).slice(0, 500), startedAt, nowIso(now))
      .run();
    return { status: 'failed', processed: 0, error: err.message };
  }
}

export async function syncGoogleAdsCampaigns(db, env, { fetcher = fetch, now = nowIso(), days = 7 } = {}) {
  const startedAt = now;
  const cfg = await getIntegrationConfig(db, 'google_ads');
  const customerId = (cfg?.config?.customer_id || '').replace(/\D/g, '');
  const secrets = await resolveProviderSecrets(db, env, 'google_ads', {
    access_token: 'GOOGLE_ADS_ACCESS_TOKEN',
    developer_token: 'GOOGLE_ADS_DEVELOPER_TOKEN'
  });

  if (!cfg?.enabled || !cfg.config?.spend_import_enabled || !customerId || !secrets.access_token || !secrets.developer_token) {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'google_ads', 'campaign_import', 'disconnected', 0, 'Google Ads spend import not connected', ?, ?)`
      )
      .bind(crypto.randomUUID(), startedAt, nowIso(now))
      .run();
    return { status: 'disconnected', processed: 0 };
  }

  try {
    const since = statDate(addDaysIso(now, -days));
    const until = statDate(now);
    const base = env.GOOGLE_ADS_API_BASE || 'https://googleads.googleapis.com/v18';
    const query = `SELECT campaign.id, campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks, segments.date FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`;

    const res = await fetcher(`${base}/customers/${customerId}/googleAds:searchStream`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${secrets.access_token}`,
        'developer-token': secrets.developer_token
      },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`Google Ads API HTTP ${res.status}`);
    const body = await res.json();
    const batches = Array.isArray(body) ? body : [body];
    const rows = batches.flatMap((b) => (Array.isArray(b?.results) ? b.results : []));

    const stmts = [];
    for (const r of rows) {
      const dateStr = String(r.segments?.date || until).slice(0, 10);
      const spendCents = Math.round(Number(r.metrics?.costMicros || r.metrics?.cost_micros || 0) / 10_000);
      stmts.push(
        db
          .prepare(
            `INSERT INTO ad_campaign_daily (platform, account_id, campaign_id, campaign_name, stat_date, spend_cents, impressions, clicks, synced_at)
             VALUES ('google', ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(platform, account_id, campaign_id, stat_date) DO UPDATE SET
               campaign_name = excluded.campaign_name,
               spend_cents = excluded.spend_cents,
               impressions = excluded.impressions,
               clicks = excluded.clicks,
               synced_at = excluded.synced_at`
          )
          .bind(
            customerId,
            String(r.campaign?.id || ''),
            String(r.campaign?.name || r.campaign?.id || 'Unnamed Google Campaign'),
            dateStr,
            spendCents,
            Math.floor(Number(r.metrics?.impressions || 0)),
            Math.floor(Number(r.metrics?.clicks || 0)),
            now
          ),
        markDirtyDateStatement(db, dateStr, 'google_ads_spend_sync', now)
      );
    }

    stmts.push(
      db
        .prepare(
          `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
           VALUES (?, 'google_ads', 'campaign_import', 'succeeded', ?, '', ?, ?)`
        )
        .bind(crypto.randomUUID(), rows.length, startedAt, nowIso(now))
    );
    await db.batch(stmts);
    return { status: 'succeeded', processed: rows.length };
  } catch (err) {
    await db
      .prepare(
        `INSERT INTO integration_sync_runs (id, provider, operation, status, records_processed, error_message, started_at, finished_at)
         VALUES (?, 'google_ads', 'campaign_import', 'failed', 0, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), String(err.message || err).slice(0, 500), startedAt, nowIso(now))
      .run();
    return { status: 'failed', processed: 0, error: err.message };
  }
}

export async function syncAllAdCampaigns(db, env, options = {}) {
  const [meta, google_ads] = await Promise.all([
    syncMetaCampaigns(db, env, options),
    syncGoogleAdsCampaigns(db, env, options)
  ]);
  return { meta, google_ads };
}
