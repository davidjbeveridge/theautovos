export const scopes = {
  'analytics:read': 'Traffic, engagement and revenue totals',
  'campaigns:read': 'Campaign reporting, tracking links and campaign details',
  'campaigns:write': 'Create and edit campaigns',
  'campaigns:backfill': 'Preview or apply retroactive attribution',
  'ads:publish': 'Preview, publish, pause or resume ads',
  'journeys:read': 'Session list, consent and capture status',
  'customers:read': 'Unmasked inquiries, drafts, journey details and orders',
  'orders:write': 'Create and link orders',
  'transactions:write': 'Record payments and refunds',
  'recovery:write': 'Log recovery attempts',
  'integrations:read': 'Integration settings, delivery status and audit history',
  'integrations:write': 'Update provider settings and credentials',
  'delivr:configure': 'Change Delivr purchase activation, payer and budget',
  'delivr:purchase': 'Buy eligible Delivr customer profiles',
  'operations:retry': 'Retry outbound deliveries and synchronization',
  'operations:rollups': 'Recompute analytics rollups',
  'operations:retention': 'Run retention and archive processing',
  'users:read': 'List dashboard users',
  'users:write': 'Grant another email full dashboard access',
  'tokens:read': 'List token and connected app metadata across accounts',
  'tokens:create': 'Request an additional token with the same or fewer permissions',
  'tokens:revoke': 'Revoke any token or connected app'
};

const analytics = ['analytics:read', 'campaigns:read'];
export const presets = {
  analytics: { label: 'Analytics read-only', scopes: analytics },
  customer_data: { label: 'Analytics and customer data', scopes: [...analytics, 'journeys:read', 'customers:read'] },
  configuration: { label: 'Integration configuration', scopes: ['integrations:read', 'integrations:write'] },
  delivr: { label: 'Delivr purchases', scopes: ['journeys:read', 'delivr:purchase'] },
  read_only: { label: 'Read everything', scopes: Object.keys(scopes).filter((scope) => scope.endsWith(':read')) },
  admin: { label: 'Admin', scopes: Object.keys(scopes) }
};

export function selectedScopes(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= Object.keys(scopes).length &&
    value.every((scope) => typeof scope === 'string' && Object.hasOwn(scopes, scope))
    ? [...new Set(value)].sort()
    : null;
}
