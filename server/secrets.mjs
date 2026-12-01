// Server-side AES-256-GCM envelope encryption for dashboard-managed integration credentials.
// Fails closed if CONFIG_ENCRYPTION_KEY is absent; never stores plaintext secrets in D1 or returns them to clients.

function base64ToBytes(b64) {
  const bin = atob(String(b64 || '').trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function importMasterKey(env) {
  const raw = env?.CONFIG_ENCRYPTION_KEY;
  if (typeof raw !== 'string' || !raw.trim()) {
    const err = new Error('CONFIG_ENCRYPTION_KEY is not configured');
    err.code = 'encryption_key_unconfigured';
    throw err;
  }
  const keyBytes = base64ToBytes(raw);
  if (keyBytes.length !== 32) {
    const err = new Error('CONFIG_ENCRYPTION_KEY must decode to 32 bytes (AES-256)');
    err.code = 'encryption_key_invalid';
    throw err;
  }
  return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export function maskSecretHint(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const trimmed = value.trim();
  const tail = trimmed.slice(-4);
  return '••••' + tail;
}

export async function encryptSecrets(env, provider, secretMap) {
  const key = await importMasterKey(env);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const aad = new TextEncoder().encode('autovos:integration:' + provider);
  const plaintext = new TextEncoder().encode(JSON.stringify(secretMap || {}));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plaintext);
  const hints = {};
  for (const [k, v] of Object.entries(secretMap || {})) {
    if (typeof v === 'string' && v.trim()) hints[k] = maskSecretHint(v);
  }
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
    hints
  };
}

export async function decryptSecrets(env, provider, ciphertext, ivB64) {
  if (!ciphertext || !ivB64) return {};
  const key = await importMasterKey(env);
  const iv = base64ToBytes(ivB64);
  const data = base64ToBytes(ciphertext);
  const aad = new TextEncoder().encode('autovos:integration:' + provider);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, data);
  return JSON.parse(new TextDecoder().decode(decrypted));
}

export async function resolveProviderSecrets(db, env, provider, envFallbackMap = {}) {
  let stored = {};
  if (db) {
    const row = await db
      .prepare('SELECT secrets_ciphertext, secrets_iv FROM integration_config WHERE provider = ?')
      .bind(provider)
      .first();
    if (row?.secrets_ciphertext && row?.secrets_iv) {
      try {
        stored = await decryptSecrets(env, provider, row.secrets_ciphertext, row.secrets_iv);
      } catch {
        stored = {};
      }
    }
  }
  const merged = {};
  for (const [secretKey, envKey] of Object.entries(envFallbackMap)) {
    const val = stored[secretKey] || (envKey ? env?.[envKey] : '') || '';
    if (typeof val === 'string' && val.trim()) merged[secretKey] = val.trim();
  }
  for (const [k, v] of Object.entries(stored)) {
    if (!(k in merged) && typeof v === 'string' && v.trim()) merged[k] = v.trim();
  }
  return merged;
}
