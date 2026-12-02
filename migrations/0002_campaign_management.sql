-- Migration 0002: Explicit Campaign Management (Multi-Channel + Retroactive Backfill + Tier 3 Ad Authoring)

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  channel_type TEXT NOT NULL CHECK (channel_type IN (
    'paid_search','paid_social','organic_social','content','gbp','email','referral','print_qr'
  )),
  target_service TEXT NOT NULL DEFAULT 'general' CHECK (target_service IN ('tint','ppf','ceramic','windshield','general')),
  landing_path TEXT NOT NULL DEFAULT '/',
  page_variant TEXT NOT NULL DEFAULT 'default',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','archived')),
  budget_type TEXT NOT NULL DEFAULT 'daily' CHECK (budget_type IN ('daily','lifetime','manual_fixed')),
  budget_cents INTEGER NOT NULL DEFAULT 0 CHECK (budget_cents >= 0),
  manual_spend_cents INTEGER NOT NULL DEFAULT 0 CHECK (manual_spend_cents >= 0),
  start_date TEXT,
  end_date TEXT,
  utm_source TEXT NOT NULL,
  utm_medium TEXT NOT NULL,
  utm_campaign TEXT NOT NULL,
  utm_content TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_campaigns_utm ON campaigns(utm_campaign, utm_source);

CREATE TABLE IF NOT EXISTS campaign_rules (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (rule_type IN (
    'utm_campaign','utm_source_medium','external_campaign_id','landing_path','referrer_host'
  )),
  match_value TEXT NOT NULL,
  secondary_value TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL,
  UNIQUE(campaign_id, rule_type, match_value, secondary_value)
);
CREATE INDEX IF NOT EXISTS idx_campaign_rules_lookup ON campaign_rules(rule_type, match_value);

CREATE TABLE IF NOT EXISTS campaign_channels (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('meta','google_ads','organic_social','content','gbp','email','print_qr')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','paused','active','failed','archived')),
  objective TEXT NOT NULL DEFAULT '',
  daily_budget_cents INTEGER NOT NULL DEFAULT 0 CHECK (daily_budget_cents >= 0),
  targeting_json TEXT NOT NULL DEFAULT '{}',
  creative_json TEXT NOT NULL DEFAULT '{}',
  tracking_template TEXT NOT NULL DEFAULT '',
  external_campaign_id TEXT NOT NULL DEFAULT '',
  external_adset_id TEXT NOT NULL DEFAULT '',
  external_creative_id TEXT NOT NULL DEFAULT '',
  external_ad_id TEXT NOT NULL DEFAULT '',
  external_budget_id TEXT NOT NULL DEFAULT '',
  external_url TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaign_channels_campaign ON campaign_channels(campaign_id, platform);
CREATE INDEX IF NOT EXISTS idx_campaign_channels_ext ON campaign_channels(platform, external_campaign_id);

CREATE TABLE IF NOT EXISTS campaign_publish_runs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('dry_run','publish','pause','resume','backfill')),
  idempotency_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('succeeded','failed','dry_run')),
  request_summary_json TEXT NOT NULL DEFAULT '{}',
  response_summary_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT NOT NULL DEFAULT '',
  actor_email TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaign_publish_runs ON campaign_publish_runs(campaign_id, created_at DESC);

-- Explicit canonical campaign links on historical & live records (nullable for unlinked/direct traffic).
ALTER TABLE attribution_touches ADD COLUMN managed_campaign_id TEXT;
ALTER TABLE inquiries ADD COLUMN managed_campaign_id TEXT;
ALTER TABLE orders ADD COLUMN managed_campaign_id TEXT;
ALTER TABLE ad_campaign_daily ADD COLUMN managed_campaign_id TEXT;

CREATE INDEX IF NOT EXISTS idx_touches_managed_campaign ON attribution_touches(managed_campaign_id, stat_date);
CREATE INDEX IF NOT EXISTS idx_inquiries_managed_campaign ON inquiries(managed_campaign_id, stat_date);
CREATE INDEX IF NOT EXISTS idx_orders_managed_campaign ON orders(managed_campaign_id, stat_date);
CREATE INDEX IF NOT EXISTS idx_ad_daily_managed_campaign ON ad_campaign_daily(managed_campaign_id, stat_date);
