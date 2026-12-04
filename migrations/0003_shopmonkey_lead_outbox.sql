CREATE TABLE outbound_jobs_next (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL CHECK (job_type IN ('email_notification','ga4_mp','meta_capi','google_ads','delivr_purchase','shopmonkey_lead')),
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

INSERT INTO outbound_jobs_next SELECT * FROM outbound_jobs;
DROP TABLE outbound_jobs;
ALTER TABLE outbound_jobs_next RENAME TO outbound_jobs;
CREATE INDEX idx_outbound_due ON outbound_jobs(status, next_attempt_at);
CREATE INDEX idx_outbound_updated ON outbound_jobs(status, updated_at);
