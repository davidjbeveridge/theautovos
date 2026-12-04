CREATE TABLE mcp_oauth_client_auth (
  client_id TEXT PRIMARY KEY REFERENCES mcp_oauth_clients(id) ON DELETE CASCADE,
  auth_method TEXT NOT NULL CHECK(auth_method IN ('client_secret_post', 'client_secret_basic')),
  secret_hash TEXT NOT NULL
);

CREATE TABLE mcp_oauth_access_tokens (
  access_hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX mcp_oauth_access_token_expiry ON mcp_oauth_access_tokens(expires_at);
