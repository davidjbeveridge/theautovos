-- Auto Vos Analytics & Customer Intelligence D1 Schema
-- All timestamps are UTC ISO-8601 strings (YYYY-MM-DDTHH:MM:SS.sssZ).

CREATE TABLE IF NOT EXISTS analytics_sessions (
  session_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  traffic_class TEXT NOT NULL CHECK (traffic_class IN ('verified','unverified','suspected_automation','known_bot')),
  bot_reason TEXT NOT NULL DEFAULT '',
  turnstile_verified_at TEXT,
  consent_analytics TEXT NOT NULL DEFAULT 'denied' CHECK (consent_analytics IN ('granted','denied')),
  consent_advertising TEXT NOT NULL DEFAULT 'denied' CHECK (consent_advertising IN ('granted','denied')),
  consent_matching TEXT NOT NULL DEFAULT 'denied' CHECK (consent_matching IN ('granted','denied')),
  gpc INTEGER NOT NULL DEFAULT 0 CHECK (gpc IN (0,1)),
  ga_client_id TEXT,
  ga_session_id TEXT,
  page_variant TEXT NOT NULL DEFAULT 'default',
  delivr_status TEXT NOT NULL DEFAULT 'site_history_only' CHECK (delivr_status IN ('site_history_only','ineligible','eligible','captured','purchased')),
  delivr_capture_id TEXT,
  delivr_captured_at TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_visitor ON analytics_sessions(visitor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON analytics_sessions(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_delivr ON analytics_sessions(delivr_status, traffic_class, created_at);

CREATE TABLE IF NOT EXISTS session_nonces (
  nonce_hash TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('turnstile','events')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_nonces_session ON session_nonces(session_id, purpose, expires_at);
CREATE INDEX IF NOT EXISTS idx_nonces_expires ON session_nonces(expires_at);

CREATE TABLE IF NOT EXISTS edge_requests (
  id TEXT PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  stat_date TEXT NOT NULL,
  path TEXT NOT NULL,
  canonical_path TEXT NOT NULL,
  service_topic TEXT NOT NULL CHECK (service_topic IN ('tint','ppf','ceramic','windshield','general')),
  status INTEGER NOT NULL,
  method TEXT NOT NULL,
  traffic_class TEXT NOT NULL CHECK (traffic_class IN ('verified','unverified','suspected_automation','known_bot')),
  bot_reason TEXT NOT NULL DEFAULT '',
  referrer_host TEXT NOT NULL DEFAULT '',
  has_utm INTEGER NOT NULL DEFAULT 0,
  has_click_id INTEGER NOT NULL DEFAULT 0,
  page_variant TEXT NOT NULL DEFAULT 'default',
  cache_status TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_edge_requests_date ON edge_requests(stat_date, occurred_at);
CREATE INDEX IF NOT EXISTS idx_edge_requests_created ON edge_requests(created_at);

CREATE TABLE IF NOT EXISTS journey_events (
  event_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  service_topic TEXT NOT NULL CHECK (service_topic IN ('tint','ppf','ceramic','windshield','general')),
  page_path TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  traffic_class TEXT NOT NULL CHECK (traffic_class IN ('verified','unverified','suspected_automation','known_bot')),
  stat_date TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journey_events_session_time ON journey_events(session_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_journey_events_visitor_time ON journey_events(visitor_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_journey_events_date ON journey_events(stat_date, event_type);
CREATE INDEX IF NOT EXISTS idx_journey_events_created ON journey_events(created_at);

CREATE TABLE IF NOT EXISTS attribution_touches (
  touch_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  stat_date TEXT NOT NULL,
  landing_path TEXT NOT NULL,
  referrer_host TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_content TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT '',
  gclid TEXT NOT NULL DEFAULT '',
  gbraid TEXT NOT NULL DEFAULT '',
  wbraid TEXT NOT NULL DEFAULT '',
  fbclid TEXT NOT NULL DEFAULT '',
  fbc TEXT NOT NULL DEFAULT '',
  fbp TEXT NOT NULL DEFAULT '',
  ad_id TEXT NOT NULL DEFAULT '',
  adset_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  page_variant TEXT NOT NULL DEFAULT 'default',
  is_direct INTEGER NOT NULL DEFAULT 1 CHECK (is_direct IN (0,1)),
  traffic_class TEXT NOT NULL CHECK (traffic_class IN ('verified','unverified','suspected_automation','known_bot')),
  eligible INTEGER NOT NULL DEFAULT 0 CHECK (eligible IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_touches_visitor_time ON attribution_touches(visitor_id, eligible, is_direct, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_touches_session ON attribution_touches(session_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS quote_drafts (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  session_id TEXT,
  visitor_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','discarded','submitted','expired')),
  client_seq INTEGER NOT NULL DEFAULT 0,
  service TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '',
  timing TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT 'email',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  followup_permission INTEGER NOT NULL DEFAULT 0 CHECK (followup_permission IN (0,1)),
  followup_permission_at TEXT,
  inquiry_id TEXT,
  stat_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  discarded_at TEXT,
  submitted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_drafts_token ON quote_drafts(token_hash, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_drafts_expires ON quote_drafts(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_drafts_session ON quote_drafts(session_id);

CREATE TABLE IF NOT EXISTS inquiries (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE,
  draft_id TEXT,
  session_id TEXT,
  visitor_id TEXT,
  service TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  timing TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  reply TEXT NOT NULL CHECK (reply IN ('email','phone')),
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  reply_consent INTEGER NOT NULL DEFAULT 1 CHECK (reply_consent = 1),
  followup_permission INTEGER NOT NULL DEFAULT 0 CHECK (followup_permission IN (0,1)),
  followup_permission_at TEXT,
  attributed_touch_id TEXT,
  attribution_json TEXT NOT NULL DEFAULT '{}',
  traffic_class TEXT NOT NULL DEFAULT 'unverified',
  stat_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inquiries_date ON inquiries(stat_date, created_at);
CREATE INDEX IF NOT EXISTS idx_inquiries_visitor ON inquiries(visitor_id);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  entity_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, transaction_id)
);

CREATE TABLE IF NOT EXISTS outbound_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL CHECK (job_type IN ('email_notification','ga4_mp','meta_capi','google_ads','delivr_purchase')),
  dedupe_key TEXT NOT NULL,
  entity_id TEXT,
  payload_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','retry','succeeded','failed','skipped_disconnected')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 8,
  next_attempt_at TEXT NOT NULL,
  last_error TEXT NOT NULL DEFAULT '',
  provider_receipt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(job_type, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_outbound_due ON outbound_jobs(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_outbound_updated ON outbound_jobs(status, updated_at);

CREATE TABLE IF NOT EXISTS ad_campaign_daily (
  platform TEXT NOT NULL CHECK (platform IN ('meta','google')),
  account_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  campaign_name TEXT NOT NULL,
  stat_date TEXT NOT NULL,
  spend_cents INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (platform, account_id, campaign_id, stat_date)
);
CREATE INDEX IF NOT EXISTS idx_ad_campaign_date ON ad_campaign_daily(stat_date, platform);

CREATE TABLE IF NOT EXISTS recovery_attempts (
  id TEXT PRIMARY KEY,
  inquiry_id TEXT,
  draft_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('email','phone','sms')),
  operator_email TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'attempted',
  attempted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recovery_inquiry ON recovery_attempts(inquiry_id);
CREATE INDEX IF NOT EXISTS idx_recovery_draft ON recovery_attempts(draft_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  external_source TEXT NOT NULL CHECK (external_source IN ('manual','shopmonkey')),
  external_order_id TEXT UNIQUE,
  inquiry_id TEXT,
  recovery_attempt_id TEXT,
  attributed_touch_id TEXT,
  attribution_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','invoiced','paid','partially_refunded','refunded','void')),
  customer_name TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL DEFAULT 'general',
  stat_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_inquiry ON orders(inquiry_id);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(stat_date);

CREATE TABLE IF NOT EXISTS order_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  occurred_at TEXT NOT NULL,
  stat_date TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('manual','manual_reconciled','shopmonkey')),
  external_transaction_id TEXT UNIQUE,
  external_receipt_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','void')),
  recorded_by TEXT NOT NULL,
  reconciled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_tx_order ON order_transactions(order_id, kind, status);
CREATE INDEX IF NOT EXISTS idx_order_tx_date ON order_transactions(stat_date, kind);

CREATE TABLE IF NOT EXISTS integration_config (
  provider TEXT PRIMARY KEY CHECK (provider IN ('delivr','shopmonkey','meta','google_ads','ga4','archive')),
  mode TEXT NOT NULL DEFAULT 'off',
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  config_json TEXT NOT NULL DEFAULT '{}',
  secrets_ciphertext TEXT NOT NULL DEFAULT '',
  secrets_iv TEXT NOT NULL DEFAULT '',
  secret_hints_json TEXT NOT NULL DEFAULT '{}',
  connected_at TEXT,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_audit_log (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON integration_audit_log(created_at DESC);

CREATE TABLE IF NOT EXISTS delivr_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cap_cents INTEGER NOT NULL DEFAULT 0 CHECK (cap_cents >= 0),
  spent_cents INTEGER NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
  reserved_cents INTEGER NOT NULL DEFAULT 0 CHECK (reserved_cents >= 0),
  default_payer TEXT NOT NULL DEFAULT 'makelark' CHECK (default_payer IN ('makelark','caleb')),
  purchase_enabled INTEGER NOT NULL DEFAULT 0 CHECK (purchase_enabled IN (0,1)),
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS delivr_purchases (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  payer TEXT NOT NULL CHECK (payer IN ('makelark','caleb')),
  session_ids_json TEXT NOT NULL,
  max_charge_cents INTEGER NOT NULL CHECK (max_charge_cents > 0),
  actual_charge_cents INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed')),
  provider_ref TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_sync_runs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('succeeded','failed','disconnected')),
  records_processed INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_runs_provider ON integration_sync_runs(provider, finished_at DESC);

CREATE TABLE IF NOT EXISTS rollup_daily_site (
  stat_date TEXT NOT NULL,
  traffic_class TEXT NOT NULL,
  service_topic TEXT NOT NULL,
  page_variant TEXT NOT NULL,
  edge_document_views INTEGER NOT NULL DEFAULT 0,
  visible_page_views INTEGER NOT NULL DEFAULT 0,
  unique_sessions INTEGER NOT NULL DEFAULT 0,
  active_time_ms INTEGER NOT NULL DEFAULT 0,
  cta_clicks INTEGER NOT NULL DEFAULT 0,
  phone_taps INTEGER NOT NULL DEFAULT 0,
  email_clicks INTEGER NOT NULL DEFAULT 0,
  shop_clicks INTEGER NOT NULL DEFAULT 0,
  address_views INTEGER NOT NULL DEFAULT 0,
  map_opens INTEGER NOT NULL DEFAULT 0,
  directions_clicks INTEGER NOT NULL DEFAULT 0,
  form_starts INTEGER NOT NULL DEFAULT 0,
  drafts_created INTEGER NOT NULL DEFAULT 0,
  drafts_discarded INTEGER NOT NULL DEFAULT 0,
  drafts_submitted INTEGER NOT NULL DEFAULT 0,
  inquiries_accepted INTEGER NOT NULL DEFAULT 0,
  orders_linked INTEGER NOT NULL DEFAULT 0,
  paid_jobs INTEGER NOT NULL DEFAULT 0,
  gross_revenue_cents INTEGER NOT NULL DEFAULT 0,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  net_revenue_cents INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (stat_date, traffic_class, service_topic, page_variant)
);

CREATE TABLE IF NOT EXISTS rollup_daily_campaign (
  stat_date TEXT NOT NULL,
  platform TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  campaign_name TEXT NOT NULL,
  utm_source TEXT NOT NULL,
  utm_medium TEXT NOT NULL,
  utm_campaign TEXT NOT NULL,
  requested_service TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  verified_visits INTEGER NOT NULL DEFAULT 0,
  drafts INTEGER NOT NULL DEFAULT 0,
  inquiries INTEGER NOT NULL DEFAULT 0,
  orders_linked INTEGER NOT NULL DEFAULT 0,
  paid_jobs INTEGER NOT NULL DEFAULT 0,
  gross_revenue_cents INTEGER NOT NULL DEFAULT 0,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  net_revenue_cents INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (stat_date, platform, campaign_id, utm_source, utm_medium, utm_campaign, requested_service)
);

CREATE TABLE IF NOT EXISTS rollup_daily_funnel (
  stat_date TEXT NOT NULL,
  service_topic TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('visit','engaged','form_start','draft_saved','inquiry_accepted','order_linked','paid_job')),
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (stat_date, service_topic, stage)
);

CREATE TABLE IF NOT EXISTS rollup_watermarks (
  job_name TEXT PRIMARY KEY,
  last_processed_at TEXT NOT NULL DEFAULT '',
  last_rowid INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rollup_dirty_dates (
  stat_date TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  marked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS archive_manifests (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  stat_date TEXT NOT NULL,
  r2_key TEXT NOT NULL DEFAULT '',
  row_count INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('archived_and_pruned','pruned_no_r2','failed')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_archive_table_date ON archive_manifests(table_name, stat_date);

-- Launch defaults: Delivr strictly OFF ($0 spend), Shopmonkey OFF, R2 archive enabled when bucket bound.
INSERT OR IGNORE INTO integration_config (provider, mode, enabled, config_json, updated_by, updated_at) VALUES
  ('delivr', 'off', 0, '{"project_owner":null,"project_id":"","pixel_id":"","disclosed_fields":["session_id","page_path","service_topic","occurred_at"]}', 'system', '2026-10-21T00:00:00.000Z'),
  ('shopmonkey', 'off', 0, '{"company_id":"","location_id":"","backfill_cursor":""}', 'system', '2026-10-21T00:00:00.000Z'),
  ('meta', 'off', 0, '{"pixel_id":"","ad_account_id":"","pixel_enabled":false,"capi_enabled":false,"spend_import_enabled":false}', 'system', '2026-10-21T00:00:00.000Z'),
  ('google_ads', 'off', 0, '{"customer_id":"","lead_conversion_action":"","purchase_conversion_action":"","spend_import_enabled":false,"conversions_enabled":false}', 'system', '2026-10-21T00:00:00.000Z'),
  ('ga4', 'off', 0, '{"measurement_id":"","client_enabled":false,"mp_enabled":false}', 'system', '2026-10-21T00:00:00.000Z'),
  ('archive', 'enabled', 1, '{"retention_days":90,"draft_expiry_days":7,"batch_size":1000}', 'system', '2026-10-21T00:00:00.000Z');

INSERT OR IGNORE INTO delivr_budget (id, cap_cents, spent_cents, reserved_cents, default_payer, purchase_enabled, updated_by, updated_at)
VALUES (1, 0, 0, 0, 'makelark', 0, 'system', '2026-10-21T00:00:00.000Z');
