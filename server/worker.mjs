import { authenticateAdminRequest } from './access.mjs';
import { syncAllAdCampaigns } from './ad-sync.mjs';
import { handleAdminApi } from './admin.mjs';
import { chatgptPermissionsPath } from './admin-connections.mjs';
import { handleAdminAsset } from './admin-ui.mjs';
import { handleCollect, recordEdgeDocumentRequest } from './collect.mjs';
import { jsonResponse, nowIso } from './db.mjs';
import { handleDrafts } from './drafts.mjs';
import { handleInquiry, productionDependencies } from './inquiry.mjs';
import { handleMcp } from './mcp.mjs';
import { authorizeMcp, authorizePath, handleMcpOAuth, purgeExpiredMcpOAuth } from './mcp-oauth.mjs';
import { drainOutboundJobs } from './outbound.mjs';
import { runAnalyticsRollups, runRetentionAndArchive } from './rollups.mjs';
import { handleShopmonkeyWebhook, syncShopmonkeyBackfill } from './shopmonkey.mjs';

export default {
  async fetch(request, env, ctx, runtimeOptions = {}) {
    const url = new URL(request.url);
    const now = runtimeOptions.now || nowIso();
    const fetcher = runtimeOptions.fetcher || fetch;

    // Preserve legacy www links and HTTP URLs without losing paths or campaign parameters.
    if (
      env.SITE_ORIGIN === 'https://theautovos.com' &&
      ['theautovos.com', 'www.theautovos.com'].includes(url.hostname) &&
      url.origin !== env.SITE_ORIGIN
    ) {
      url.protocol = 'https:';
      url.hostname = 'theautovos.com';
      url.port = '';
      return Response.redirect(url.toString(), 308);
    }

    if (url.pathname === '/mcp') return handleMcp(request, env, { fetcher, now });
    if (url.pathname.startsWith('/mcp/oauth/') || url.pathname.startsWith('/.well-known/oauth-')) {
      const response = await handleMcpOAuth(request, env, { now });
      if (response) return response;
    }

    // Dashboard, APIs and interactive OAuth consent use the same Cloudflare Access identity.
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/') || url.pathname.startsWith('/api/admin/')) {
      const auth = await authenticateAdminRequest(request, env, {
        fetcher,
        jwksOverride: runtimeOptions.jwksOverride,
        verifyJwt: runtimeOptions.verifyAccessJwt,
        nowSeconds: Math.floor(new Date(now).getTime() / 1000)
      });
      if (!auth.ok) {
        return jsonResponse(auth.status, { error: auth.error }, { 'x-robots-tag': 'noindex, nofollow' });
      }
      if (url.pathname === chatgptPermissionsPath && ['GET', 'HEAD'].includes(request.method)) {
        const asset = await env.ASSETS.fetch(request);
        const response = new Response(asset.body, asset);
        response.headers.set('cache-control', 'private, no-store');
        response.headers.set('x-robots-tag', 'noindex, nofollow, noarchive, nosnippet');
        return response;
      }
      if (url.pathname === authorizePath) return authorizeMcp(request, env, auth.operator, { now });
      if (url.pathname.startsWith('/api/admin/')) {
        return handleAdminApi(request, env, auth.operator, { fetcher, now });
      }
      return handleAdminAsset(request);
    }

    // First-party collection, restricted drafts, inquiry outbox, and signed Shopmonkey webhooks.
    if (url.pathname === '/api/inquiry') {
      return handleInquiry(request, { ...productionDependencies(env, fetcher, ctx), now });
    }
    if (url.pathname.startsWith('/api/collect/')) {
      return handleCollect(request, env, { fetcher, now });
    }
    if (url.pathname === '/api/drafts/current' || url.pathname.startsWith('/api/drafts/')) {
      return handleDrafts(request, env, { now });
    }
    if (url.pathname === '/api/webhooks/shopmonkey') {
      return handleShopmonkeyWebhook(request, env, { now });
    }
    if (url.pathname.startsWith('/api/')) {
      return new Response('Not found', { status: 404 });
    }

    // Route public HTML & static assets through ASSETS, preserving cache headers (no Set-Cookie on HTML).
    const response = await env.ASSETS.fetch(request);

    // Record public HTML document requests non-blockingly at the edge via waitUntil.
    if (env?.DB) {
      const logPromise = recordEdgeDocumentRequest(request, response, env, { now }).catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(logPromise);
      } else {
        await logPromise;
      }
    }

    // A temporary workers.dev staging address must not compete with the production domain.
    if (env.SITE_ORIGIN === 'https://theautovos.com' && url.hostname !== 'theautovos.com') {
      const staged = new Response(response.body, response);
      staged.headers.set('X-Robots-Tag', 'noindex, nofollow');
      return staged;
    }
    return response;
  },

  async scheduled(event, env, ctx, runtimeOptions = {}) {
    if (!env?.DB) return;
    const now = runtimeOptions.now || nowIso();
    const fetcher = runtimeOptions.fetcher || fetch;
    const cron = event?.cron || '*/5 * * * *';

    const work = async () => {
      const outbox = await drainOutboundJobs(env.DB, env, { fetcher, now });
      const rollups = await runAnalyticsRollups(env.DB, { now });
      let ads = null;
      let shopmonkey = null;
      let retention = null;
      if (cron === '15 7 * * *' || runtimeOptions.runDaily === true) {
        ads = await syncAllAdCampaigns(env.DB, env, { fetcher, now });
        shopmonkey = await syncShopmonkeyBackfill(env.DB, env, { fetcher, now });
        retention = await runRetentionAndArchive(env.DB, env, { now });
        await purgeExpiredMcpOAuth(env.DB, now);
      }
      return { outbox, rollups, ads, shopmonkey, retention };
    };

    const promise = work();
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(promise);
    return promise;
  }
};
