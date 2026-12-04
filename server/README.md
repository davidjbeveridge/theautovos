# Inquiry delivery

The single allowed recipient is `theautovos@gmail.com`, set in `inquiry.mjs`. No submission can override it. Customer email is used as Reply-To; the sender must be verified. Phone-only inquiries omit Reply-To. The email contains the vehicle, service, timing, message, contact details, consent and bounded page/campaign context.

## Production — October 21, 2026

The live Worker is `auto-vos-site`, account `488e0d64df5803c663dd8c6e5c0c2049` (`admin@makelark.com`). `wrangler.jsonc` binds zone `28cdcb9a1b23fe98185597ecdb4ef4d0`, wildcard apex/www routes, the restricted email binding, and the public Turnstile widget. Neither workers.dev nor version previews are enabled. Do not deploy production through the personal account that hosts the owner preview.

Use `npm run publish:production` for an authorized release of the fetched, merged main revision. It invokes the guarded production build, deploys that exact candidate, verifies all public HTML and shared search/client files, then notifies Google and Bing. The Worker redirects www and HTTP to `https://theautovos.com`, preserving path/query. Cloudflare nameservers are `maleah.ns.cloudflare.com` and `ricardo.ns.cloudflare.com`. The retained apex A and www Squarespace CNAME are proxied behind the Worker routes. The Squarespace verification CNAME remains DNS-only. Shop was initially DNS-only; the redirect-recovery incident below supersedes that proxy state. Do not replace shop with a Worker route or alter its commerce settings.

### Automatic search discovery on publication

The existing build already regenerates the sitemap, llms.txt canonical directory, per-page JSON-LD, canonicals and social metadata. The publication command adds a public content-fingerprint manifest, modification dates for actual subsequent HTML changes, Google sitemap submission, and Bing IndexNow notifications for new/changed/retired canonical URLs. The first snapshot omits unknown historical modification dates. Unchanged builds preserve dates and do not resend unchanged URLs. CSS/JS cache-version changes and Cloudflare's injected beacon do not falsely refresh editorial dates. llms.txt is a factual discovery reference, not a guaranteed ranking input.

Prerequisites: Node 22+, existing `gog` Search Console owner/full-user access, and the intended Cloudflare CLI login or standard credential environment. No new Google credentials, subscription or vault dependency is required. Wrangler is pinned to 4.152.0 through npx; `WRANGLER_BIN` can select an already-installed official Wrangler `bin/wrangler.js`. Keep account bindings in wrangler.jsonc intact.

Publisher state is outside the repository in `~/.local/state/autovos-publishing` (override with `AUTOVOS_PUBLISH_STATE_DIR`): mode-0700 directory, mode-0600 files, atomic receipt writes and a single-process lock. The IndexNow ownership key is created once there and published only as its required root verification file. Preserve it across releases; do not put service credentials in source or paste them into commands/logs. Back up this private state through the user's protected backup process if needed; no backup/export is performed by publication.

If deployment fails, retain the prepared `dist-production` and state, resolve the provider error, and run `npm run publish:production -- --resume`. If deployment succeeds but verification/notification fails, fix the demonstrated problem and run `npm run notify:production`; this rechecks live artifacts and retries only providers lacking a successful receipt. Inspect `publication.json` in the private state for provider status; it contains no service credential. A 202 IndexNow response means accepted with key verification pending. A crash can leave a lock: inspect its `owner.json` PID and remove only that lock directory after confirming the process stopped. Do not discard an unfinished receipt or silently replace a missing established key.

Google supports authenticated [sitemap submission](https://developers.google.com/webmaster-tools/v1/sitemaps/submit) for these pages. Its [Indexing API](https://developers.google.com/search/apis/indexing-api/v3/using-api) is restricted to eligible job/livestream pages; do not mislabel service pages or use unsupported endpoints. Priority individual requests use Search Console's URL Inspection UI. Bing's [IndexNow protocol](https://www.indexnow.org/documentation) accepts changed URLs, including removals; successful acceptance does not establish crawling or indexing. Notification failures fail the publication command visibly after deployment, without undoing a valid release. The manual publication entry point preserves existing release authorization; it does not enable deployments on arbitrary pushes or alter client approval gates.

Workers Paid is active under the approved $5/month plus metered-overages plan. Email Sending uses `inquiries@theautovos.com`, Cloudflare-managed SPF/DKIM/DMARC/bounce DNS, and the Gmail-only native binding. Message-preview storage and application logging are disabled. The Turnstile secret is stored in Worker secrets and the explicitly selected vault, never source. No apex inbound mail routing was added.

Verification: all 46 production pages and referenced assets were compared with the merged build. One real browser submission with the production Turnstile widget was accepted; Cloudflare recorded `delivered` to the receiving mail server at `2026-10-21T22:01:37Z`. This establishes receiving-server delivery, not Gmail inbox placement or a human reply. Separate historical preview inbox confirmation does not prove production inbox placement. Private references, message IDs and DNS/product backups remain in ignored launch evidence. Do not resend tests automatically.

Rollback: first prefer a previously verified production Worker version with the same account, routes, secrets and recipient. If reverting to Squarespace, unproxy apex/www and deliberately restore the prior Squarespace primary-domain/homepage configuration; merely changing DNS will otherwise redirect the old primary domain to shop. Keep the shop catalog intact. Restore removed marketing pages through Squarespace Deleted Pages within its 30-day recovery window or the private pre-cutover content exports. Never empty Deleted Pages as part of deployment. Owner-preview configuration and credentials stay separate.

## Redirect recovery — October 21, 2026

The initial cutover left old Squarespace DNS answers cached at some resolvers. Squarespace's new shop-primary setting then returned permanent 301 redirects from apex/www to shop. A browser can retain those redirects after its DNS becomes current. Forced-edge checks prove the Cloudflare application, not that every ordinary client has recovered; do not label global propagation complete from those checks.

October 22 repair: the temporary recovery rule itself broke direct shop visits and the site's `noreferrer` Shop links. Ordinary HTTPS diagnostics reproduced a 302 to `https://theautovos.com/?av_launch_recovery=20261021` without a referrer or with a preview referrer, while an apex referrer returned the shop. The obsolete rule is now **disabled**: ruleset `1481e5bf309e417bb8657a888c45d1e1`, rule `c3a605d9a364458caebb60476c4fc577`, ref `autovos_launch_redirect_recovery`. Shop remains proxied with its unchanged `ext-cust.squarespace.com` origin and TLS settings. Apex/www Worker routes and commerce/email settings are unchanged.

Do not re-enable a blanket shop-root recovery redirect: direct shop visits must work independently of referrer, cookies, query markers or browsing history. Production and preview navigation point directly to `https://shop.theautovos.com/` and stay in the same tab. The store’s native “Back to Auto Vos” URL and navbar logo return to `https://theautovos.com/?from=shop`: a fresh URL bypasses the historical cached root 301. `src/site/shop-return.js` refreshes only `/` with Fetch `cache:reload`, consumes the successful HTML response so the old redirect entry is replaced, then removes only `from=shop` from history. The built client URL includes its content hash so a previously cached one-hour script cannot hide this repair. On failure, retain the working fresh URL. Cookies, storage, campaign parameters and canonical metadata are preserved. Install the exact maintained `src/store-navigation.html` in Squarespace Footer Code Injection; the current Bedford logo uses `#logoImage a`. The native menu URL remains correct without JavaScript, while the logo override requires JavaScript. Do not repoint Shop, product, cart or checkout links. XPEL and other third-party links retain their new-tab behavior. Cached historical apex-to-shop 301s are client state; keep the query-entry/cache-refresh repair and do not restore a shop-root redirect to compensate for them.

Run `node scripts/verify-shop-navigation.mjs` after deployment. It verifies both site builds, ordinary HTTPS responses for direct/referred shop visits, production/preview links, canonical www redirect, catalog/product/cart and the store backlink. The browser behavior follows the [Fetch cache modes](https://developer.mozilla.org/en-US/docs/Web/API/Request/cache). Run `scripts/shop-return-proof.mjs` with the existing Chrome test runtime to reproduce a real cached 301 and verify both safe return and subsequent bare-root access. No order or email is sent. Incident snapshots remain ignored under `design-artifacts/shop-navigation-2026-10-22/`.

## Shared footer inquiry

The service-site shell now uses the same form and client handler on every page. The quote page keeps its main form; other pages put the sole form beside the lazy-loaded footer map. Load the configured live Turnstile script on all these pages. Never create a second set of form IDs or bypass the existing origin, rate limit, spam or recipient controls. The contact page's separate map remains click-to-load; privacy copy distinguishes it from the automatically lazy-loaded footer map.

The October 21 footer release is application main `acfe1a2` (PR #31), verified on production and owner preview with their separate account/provider/widget configuration. Local response fixtures prove failure, retry and accepted UI states without delivery. Hosted invalid-token checks prove rejection, not inbox delivery; retain the separate real launch receipt evidence above. Release details and Worker versions are recorded in the canonical rebuild plan.

## Activate the separate hosted preview

1. Onboard a dedicated sender domain with Cloudflare Email Service. Check the account plan/quota before changing billing; do not assume deployment access includes Email Sending access.
2. Create a managed Turnstile widget for `7c4e9a.demos.beveridge.io`. Store the secret in Bitwarden and the preview Worker's `TURNSTILE_SECRET`; never commit it. The widget action is `inquiry` and the server verifies the exact hostname and action.
3. Add `send_email: [{name: "INQUIRY_EMAIL", destination_address: "theautovos@gmail.com"}]` to the preview configuration. Set `INQUIRY_MODE=live`, `MAIL_PROVIDER=cloudflare` and the verified `MAIL_FROM`. Keep the existing rate limit and disabled application logs.
4. Set the public site key in the preview configuration and run `node scripts/build-hosted-demo.mjs`. Wrangler runs this same build automatically before deployment, so the page and Worker use the same inquiry mode. All preview indexing restrictions remain enabled.
5. Run `node scripts/verify-hosted-demo.mjs`; in live mode it deliberately sends an invalid simulation token and must not deliver email. Then submit one clearly labeled test through the real form and actual Turnstile widget. Record the inquiry reference and delivery evidence. Do not use Turnstile test keys or bypass validation to claim an end-to-end pass.
6. Verify receiving-server delivery or mailbox receipt separately. A binding message ID proves provider acceptance, not inbox placement. Do not fabricate inbox access. Confirm Reply-To allows a direct reply to the customer.

The handler retains a Resend compatibility adapter, but production explicitly selects `MAIL_PROVIDER=cloudflare`. Preview activation and its domain/widget/account remain separate from production.

## Failure and rollback

The handler rejects cross-origin posts, malformed or oversized bodies, honeypot submissions, invalid service/contact data and failed spam checks before sending. Missing dependencies fail closed. Explicit provider rejection preserves the form for retry; timeouts or ambiguous results instruct the visitor to call or email before trying again. There are no automatic resend loops, autoresponders, inquiry storage or raw application logs.

To return the hosted preview to simulation, set `INQUIRY_MODE=simulated` and run `node scripts/build-hosted-demo.mjs`, then deploy the matching page and Worker. Never change only the banner. Keep the recipient and rate limit fixed. Local and catalog servers never connect to the provider.

References: [Cloudflare sending binding](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/), [binding restrictions](https://developers.cloudflare.com/email-service/configuration/send-bindings/), [Turnstile server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## Local verification

Run `node --test tests/*.test.mjs`. After building and serving the local demo, run `PLAYWRIGHT_MODULE=<installed-playwright-module> node scripts/inquiry-browser-proof.mjs`. This uses Chrome with explicit Turnstile and email response fixtures and records that limitation with its screenshots. It verifies the live UI without sending real email. The ordinary `site-browser-proof.mjs` still checks the simulated local site.

## Analytics, Customer Intelligence & Live Activation (Separate Release Action)

The Worker, D1 schema (`migrations/0001_analytics_intelligence.sql`), restricted quote drafts, Turnstile integrity checks, transactional outbox, 30-day attribution engine, batch rollups, optional R2 cold-storage offload, Cloudflare Access–protected Owner Dashboard (`/admin/`), guarded Delivr engine (strictly `off` at launch, `$0` spend), and 3-mode Shopmonkey reconciliation (`off` / `manual` / `connected`) are implemented and verified against real SQLite fixtures (`tests/analytics-acceptance.test.mjs`).

**Live activation is a separate release action.** Until provisioned in the `admin@makelark.com` Cloudflare account (`488e0d64df5803c663dd8c6e5c0c2049`), the following external accounts remain **unconnected / unverified**:

| Integration / Resource | Status | Live Activation Steps |
| --- | --- | --- |
| Cloudflare D1 (`DB`) | Provisioned & migrated (`d28f096b-55c9-4ed7-b8be-382af83a50d2`, region WNAM) | Bound in `wrangler.jsonc`; `0001_analytics_intelligence.sql` applied remotely. |
| Config Encryption Key (`CONFIG_ENCRYPTION_KEY`) | Provisioned (`auto-vos-site` Worker secret) | 32-byte AES-256-GCM key uploaded via `wrangler secret put`. |
| Invisible Turnstile (`analytics_session`) | Provisioned (`0x4AAAAAAGb0Yvg9QhTxVEGZ`) | Widget `Auto Vos analytics sessions` (mode `invisible`, `theautovos.com` / `www.theautovos.com`) bound in `wrangler.jsonc`; `ANALYTICS_TURNSTILE_SECRET` uploaded to Worker secrets. |
| Cloudflare Access (`/admin*`, `/api/admin*`) | Live & verified (`makelark.cloudflareaccess.com`, app `606d855c-2795-4967-bf8c-a41968871dba`) | Self-hosted Access app protecting `theautovos.com/admin` and `theautovos.com/api/admin` with One-time PIN Allow policy for Caleb (`theautovos@gmail.com`) and David (`admin@makelark.com`); `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` uploaded to Worker secrets. |
| Cloudflare R2 (`COLD_ARCHIVE`) | Provisioned & bound (`auto-vos-analytics-archive`, region WNAM) | Bound in `wrangler.jsonc` for >90-day de-identified NDJSON.gz cold offload before D1 batch pruning. |
| GA4 Measurement Protocol | Unconnected / unverified | Enable in `/admin/` Integrations console with `G-EPXNMKTC39` + Measurement Protocol API Secret. |
| Meta Ads & CAPI | Unconnected / unverified | Connect Pixel ID, Ad Account ID, and System User token in `/admin/` Integrations console. |
| Google Ads | Unconnected / unverified | Connect Customer ID, conversion action IDs, Developer Token, and OAuth token in `/admin/` Integrations console. |
| Delivr | Launch OFF (`$0` spend) / unverified | Connect MakeLark or Caleb project in `/admin/` for `capture_only` on future eligible verified visits; purchasing requires separate activation, budget cap, and payer selection. |
| Shopmonkey revenue | Webhook or manual | Select `connected` with a signing secret for `https://theautovos.com/api/webhooks/shopmonkey`. The revenue API token is optional and enables historical backfill. |

### Website leads in Shopmonkey

Apply `0003_shopmonkey_lead_outbox.sql` before enabling intake. Set `SHOPMONKEY_LEADS_LOCATION_ID` and `SHOPMONKEY_LEADS_WORKFLOW_STATUS_ID` to the verified Auto Vos location and **Leads** column. Store the dedicated write key as the Worker secret `SHOPMONKEY_LEAD_API_TOKEN`.

The Worker keeps the existing inquiry email and separately queues an estimate after accepting the form. It puts the contact and request details on the estimate, then records its Shopmonkey ID against the original inquiry so later payments inherit its attribution. An uncertain create is reconciled using the inquiry reference. If Shopmonkey still cannot confirm the estimate, review the failed delivery in the dashboard before creating it manually.

## Dashboard connections

User setup lives under **Dashboard → Connections**. Apply D1 migrations before releasing the Worker. For live invitations, set `CF_ACCESS_POLICY_TOKEN` as a Worker secret with Access application policy write permission in the Auto Vos Cloudflare account. The Worker targets the configured dashboard application and adds an exact-email policy. Verify the configured application's existing One-time PIN and route bindings after release.
