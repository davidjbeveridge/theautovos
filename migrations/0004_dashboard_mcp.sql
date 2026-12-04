CREATE TABLE dashboard_users (
  email TEXT PRIMARY KEY,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  access_lease_id TEXT,
  access_lease_until TEXT,
  access_ready INTEGER NOT NULL DEFAULT 0 CHECK(access_ready IN (0, 1))
);
CREATE TABLE mcp_grants (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  label TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('token', 'oauth')),
  client_id TEXT,
  access_hash TEXT UNIQUE,
  refresh_hash TEXT UNIQUE,
  access_expires_at TEXT,
  refresh_expires_at TEXT,
  claim_by TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by TEXT
);
CREATE INDEX mcp_grants_owner ON mcp_grants(owner_email, created_at);
CREATE TABLE mcp_oauth_clients (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  redirect_uris_json TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX mcp_oauth_clients_expiry ON mcp_oauth_clients(expires_at);
CREATE TABLE mcp_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX mcp_oauth_codes_expiry ON mcp_oauth_codes(expires_at);
