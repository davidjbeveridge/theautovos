import { scopes } from './admin-scopes.mjs';

const string = (description, maxLength = 256) => ({ type: 'string', description, minLength: 1, maxLength });
const id = { ...string('Dashboard record ID', 128), pattern: '^[a-zA-Z0-9_-]{8,128}$' };
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const cents = integer(0, 1_000_000_000);
const bool = { type: 'boolean' };
const choice = (...values) => ({ type: typeof values[0], enum: values });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const record = { type: 'object', additionalProperties: true };
const list = (items, maxItems) => ({ type: 'array', items, minItems: 1, maxItems });
const date = { ...string('Calendar date (YYYY-MM-DD)', 10), pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const email = { ...string('Email used to sign in with Cloudflare Access', 254), format: 'email' };
const days = { days: { ...integer(1, 365), default: 30, description: 'Reporting window in days including today' } };
const campaignEdits = {
  name: string('Campaign name', 120), status: choice('draft', 'active', 'paused', 'archived'),
  target_service: string('Service topic'), landing_path: string('Canonical landing page path'),
  page_variant: string('Page variant'), budget_cents: cents, manual_spend_cents: cents,
  notes: { type: 'string', maxLength: 1000 }
};
const publish = {
  campaign_id: id, platform: choice('meta', 'google_ads'), transaction_id: id,
  daily_budget_cents: integer(100, cents.maximum), launch_status: choice('PAUSED', 'ACTIVE'),
  confirm_live_spend: bool, objective: string('Meta ad objective'), advertising_channel: choice('SEARCH', 'PERFORMANCE_MAX'),
  page_id: string('Meta page ID'), targeting: { ...record, description: 'Provider targeting; latitude, longitude, radius_miles, and Meta age/interests/platforms or Google bids/keywords' },
  creative: { ...record, description: 'Meta page/text/image/CTA or Google headlines and descriptions' }
};

const routes = [];
function action(name, title, description, scope, method, path, properties = {}, required = [], options = {}) {
  const template = '/api/admin/' + path;
  const pathKeys = [...path.matchAll(/:([a-z_]+)/g)].map((match) => match[1]);
  const matcher = new RegExp('^' + template.replace(/:([a-z_]+)/g, (_, key) =>
    key === 'provider' ? '([a-z0-9_]+)' : '([a-zA-Z0-9_-]{8,128})'
  ) + '$');
  routes.push({
    name, title, description, scope, method, template, matcher, pathKeys,
    inputSchema: object(properties, required), ...options
  });
}
const read = (...args) => action(...args.slice(0, 4), 'GET', ...args.slice(4));

read('get_current_operator', 'Current operator', 'Return the account associated with this connection.', 'analytics:read', 'me');
read('get_analytics_overview', 'Analytics overview', 'Traffic, funnel, spend and net revenue totals. A metric can be unavailable when its provider is disconnected.', 'analytics:read', 'overview', days, [], { ui: true });
read('get_analytics_timeseries', 'Analytics by day', 'Daily visits, engagement, drafts, inquiries and net revenue.', 'analytics:read', 'timeseries', days, [], { ui: true });
read('get_campaign_performance', 'Campaign performance', 'Attributed visits, spend, inquiries, revenue, CAC and ROAS by campaign.', 'campaigns:read', 'campaigns', days);
read('list_managed_campaigns', 'Managed campaigns', 'List campaigns and their dashboard reporting.', 'campaigns:read', 'managed-campaigns', days);
read('get_managed_campaign', 'Managed campaign detail', 'Tracking links, attribution rules and channel status for a campaign.', 'campaigns:read', 'managed-campaigns/:campaign_id', { campaign_id: id, ...days }, ['campaign_id']);
read('list_journeys', 'Visitor journeys', 'List visitor sessions and Delivr capture eligibility. For contact information use get_journey.', 'journeys:read', 'journeys', { limit: integer(1, 200) });
read('get_journey', 'Journey and customer details', 'Read session events, attribution, drafts, unmasked inquiries, recovery and orders. This may contain customer contact data.', 'customers:read', 'journeys/:session_id', { session_id: id }, ['session_id']);
read('list_orders', 'Orders and revenue', 'List recent orders, customer details, attribution and net revenue.', 'customers:read', 'orders');
read('get_integrations', 'Integrations and delivery status', 'Provider settings, budget, and audit history. Stored credentials are never returned.', 'integrations:read', 'integrations');
action('create_managed_campaign', 'Create campaign', 'Create a local campaign and generate tracking links.', 'campaigns:write', 'POST', 'managed-campaigns', {
  ...campaignEdits, channel_type: string('Managed campaign channel'), slug: string('Campaign slug'),
  budget_type: choice('daily', 'lifetime', 'manual_fixed'), start_date: date, end_date: date,
  utm_source: string('UTM source'), utm_medium: string('UTM medium'), utm_campaign: string('UTM campaign'),
  utm_content: string('UTM content'), utm_term: string('UTM term'), rules: list(record, 30)
}, ['name']);
action('update_managed_campaign', 'Update campaign', 'Edit or archive a local campaign; can also add attribution rules.', 'campaigns:write', 'PATCH', 'managed-campaigns/:campaign_id', {
  campaign_id: id, ...campaignEdits, add_rules: list(record, 30)
}, ['campaign_id'], { aliases: ['PUT', 'POST'] });
action('preview_campaign_backfill', 'Preview attribution backfill', 'Preview which historical records a backfill would change.', 'campaigns:read', 'POST', 'managed-campaigns/:campaign_id/backfill', {
  campaign_id: id, start_date: date, end_date: date
}, ['campaign_id'], { matchBody: (body) => body.preview !== false, fixed: { preview: true }, readOnly: true });
action('apply_campaign_backfill', 'Apply attribution backfill', 'Update historical attribution for a campaign.', 'campaigns:backfill', 'POST', 'managed-campaigns/:campaign_id/backfill', {
  campaign_id: id, start_date: date, end_date: date
}, ['campaign_id'], { matchBody: (body) => body.preview === false, fixed: { preview: false }, destructive: true });
action('preview_campaign_publish', 'Preview ad publication', 'Generate the provider ad plan and budget without publishing.', 'campaigns:read', 'POST', 'managed-campaigns/:campaign_id/publish', publish,
  ['campaign_id', 'platform'], { matchBody: (body) => body.dry_run === true, fixed: { dry_run: true }, readOnly: true });
action('publish_campaign', 'Publish ads', 'Create ads on Meta or Google. Confirm with the operator first. Launching active requires their explicit agreement to the daily budget.', 'ads:publish', 'POST', 'managed-campaigns/:campaign_id/publish', {
  ...publish, confirmed: choice(true)
}, ['campaign_id', 'platform', 'transaction_id', 'confirmed'], { matchBody: (body) => body.dry_run !== true, fixed: { dry_run: false }, destructive: true });
action('set_remote_ad_status', 'Pause or resume ads', 'Change a live provider campaign. Confirm with the operator first, including the existing daily budget when resuming.', 'ads:publish', 'POST', 'managed-campaigns/:campaign_id/channels/:channel_id/status', {
  campaign_id: id, channel_id: id, action: choice('pause', 'resume'), confirmed: choice(true)
}, ['campaign_id', 'channel_id', 'action', 'confirmed'], { destructive: true });
action('update_integration', 'Update integration settings', 'Change provider settings. Use the dashboard for secret entry when available. Delivr spending settings require separate permission.', 'integrations:write', 'POST', 'integrations/:provider', {
  provider: choice('ga4', 'meta', 'google_ads', 'delivr', 'shopmonkey', 'archive'),
  enabled: bool, mode: string('Provider mode'), config: { ...record, description: 'Provider public settings' }, secrets: { type: 'object', additionalProperties: { type: ['string', 'null'] } },
  project_owner: choice('makelark', 'caleb'), project_id: string('Delivr project ID'), pixel_id: string('Delivr pixel ID'),
  purchase_enabled: bool, budget_cap_cents: cents, default_payer: choice('makelark', 'caleb')
}, ['provider'], { aliases: ['PUT', 'PATCH'] });
action('purchase_delivr_profiles', 'Purchase Delivr profiles', 'Buy consented, eligible captured profiles. Confirm payer, sessions and maximum charge with the operator first. Reuse the same transaction ID for retries.', 'delivr:purchase', 'POST', 'delivr/purchase', {
  session_ids: list(id, 100), payer: choice('makelark', 'caleb'),
  max_charge_cents: integer(1, cents.maximum), transaction_id: id, confirmed: choice(true)
}, ['session_ids', 'payer', 'max_charge_cents', 'transaction_id', 'confirmed'], { destructive: true });
action('log_recovery_attempt', 'Log recovery attempt', 'Record an email, phone or SMS recovery attempt for an inquiry or draft.', 'recovery:write', 'POST', 'recovery', {
  channel: choice('email', 'phone', 'sms'), inquiry_id: id, draft_id: id, notes: string('Recovery notes', 1000), outcome: string('Recovery outcome', 64)
}, ['channel'], { aliases: ['PUT', 'PATCH'] });
action('link_order', 'Create or link order', 'Create or link a manual order to an inquiry or recovery attempt.', 'orders:write', 'POST', 'orders', {
  external_order_id: id, inquiry_id: id, recovery_attempt_id: id, customer_name: string('Customer name'),
  vehicle: string('Vehicle'), service: string('Service topic')
}, [], { aliases: ['PUT', 'PATCH'] });
action('record_order_transaction', 'Record payment or refund', 'Record an existing payment or refund in the order ledger. Reuse the same transaction ID for retries.', 'transactions:write', 'POST', 'orders/:order_id/transactions', {
  order_id: id, kind: choice('payment', 'refund'), amount_cents: integer(1, cents.maximum), currency: string('ISO currency code', 3),
  occurred_at: string('ISO transaction time'), external_transaction_id: id, external_receipt_ref: string('Receipt reference'),
  transaction_id: id
}, ['order_id', 'kind', 'amount_cents', 'transaction_id'], { aliases: ['PUT', 'PATCH'], destructive: true });
action('retry_integration_sync', 'Retry deliveries and sync', 'Retry the outbox and optionally run advertising and Shopmonkey synchronization.', 'operations:retry', 'POST', 'sync/retry', {
  job_id: id, sync_ads: bool, sync_shopmonkey: bool
}, [], { aliases: ['PUT', 'PATCH'] });
action('run_rollups', 'Recompute analytics', 'Recompute dirty daily analytics, optionally running retention and archive processing.', 'operations:rollups', 'POST', 'rollups/run', {
  include_retention: bool
}, [], { aliases: ['PUT', 'PATCH'] });
read('list_dashboard_users', 'Dashboard users', 'List people who have dashboard access and any pending Access entries.', 'users:read', 'users');
action('add_dashboard_user', 'Add dashboard user', 'Grant full dashboard access to this email. Confirm the exact email with the operator first.', 'users:write', 'POST', 'users', {
  email, confirmed: choice(true)
}, ['email', 'confirmed'], { destructive: true });
read('list_mcp_tokens', 'Connections and tokens', 'List token and connected app metadata across all dashboard users.', 'tokens:read', 'mcp-tokens');
action('request_mcp_token', 'Request token', 'Request a new token for this account. Open the dashboard to reveal the secret once. A token can only delegate its existing permissions.', 'tokens:create', 'POST', 'mcp-tokens', {
  label: string('Connection name', 80), scopes: list(choice(...Object.keys(scopes)), Object.keys(scopes).length)
}, ['label', 'scopes']);
action('revoke_mcp_token', 'Revoke connection', 'Immediately revoke any dashboard token or connected app.', 'tokens:revoke', 'POST', 'mcp-tokens/:token_id/revoke', {
  token_id: id
}, ['token_id'], { destructive: true });

export const dashboardActions = Object.freeze(routes);

export function matchDashboardAction(method, path, body) {
  for (const route of dashboardActions) {
    if (route.method !== method && !route.aliases?.includes(method)) continue;
    const match = route.matcher.exec(path);
    if (match && (!route.matchBody || route.matchBody(body))) {
      return { route, ids: match.slice(1) };
    }
  }
  return null;
}
