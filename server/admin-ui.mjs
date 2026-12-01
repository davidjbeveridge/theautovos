// Access-protected Owner & Admin Dashboard UI (/admin/, /admin/app.css, /admin/app.js).
// Follows Auto Vos JACQUES presentation tokens (/site/tokens.css), DESIGN.md zero-framework HTML,
// and modern-web-guidance rules for responsive tables, accessible forms, and native modal <dialog>.

function secHeaders(contentType) {
  return {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow, noarchive, nosnippet',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY'
  };
}

const ADMIN_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>Auto Vos Owner Dashboard</title>
  <link rel="stylesheet" href="/site/tokens.css">
  <link rel="stylesheet" href="/admin/app.css">
  <script src="/admin/app.js" defer></script>
</head>
<body>
  <a class="adm-skip" href="#main">Skip to dashboard content</a>
  <header class="adm-header">
    <div class="adm-frame adm-header-inner">
      <div>
        <p class="adm-eyebrow">Auto Vos · Private Operations</p>
        <h1 class="adm-h1">Customer Intelligence &amp; Attribution</h1>
      </div>
      <div class="adm-controls">
        <span id="operator-badge" class="adm-badge">Signed in</span>
        <label for="window-days" class="adm-inline-label">Window</label>
        <select id="window-days" name="days">
          <option value="7">Last 7 days</option>
          <option value="30" selected>Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
        <button id="refresh-btn" type="button" class="adm-btn">Refresh</button>
      </div>
    </div>
  </header>

  <main id="main" class="adm-frame adm-main" tabindex="-1">
    <div id="global-status" class="adm-status" role="status" aria-live="polite" hidden></div>

    <section aria-labelledby="kpi-heading" class="adm-section">
      <h2 id="kpi-heading" class="adm-h2">Performance Overview</h2>
      <p class="adm-muted">Disconnected external platforms are marked unavailable rather than shown as zero.</p>
      <div id="kpi-grid" class="adm-kpi-grid"></div>
    </section>

    <section aria-labelledby="funnel-heading" class="adm-section">
      <h2 id="funnel-heading" class="adm-h2">Funnel Drop-Off</h2>
      <div tabindex="0" role="region" aria-labelledby="funnel-table-caption" class="adm-table-wrap">
        <table class="adm-table" data-cols="Stage,Count,Step Conversion,Drop-Off">
          <caption id="funnel-table-caption">Site visit to paid job funnel</caption>
          <thead>
            <tr>
              <th scope="col">Stage</th>
              <th scope="col">Count</th>
              <th scope="col">Step Conversion</th>
              <th scope="col">Drop-Off</th>
            </tr>
          </thead>
          <tbody id="funnel-body"></tbody>
        </table>
      </div>
    </section>

    <section aria-labelledby="campaigns-heading" class="adm-section">
      <h2 id="campaigns-heading" class="adm-h2">Campaign Attribution (30-Day Last Eligible Non-Direct)</h2>
      <div tabindex="0" role="region" aria-labelledby="campaigns-caption" class="adm-table-wrap">
        <table class="adm-table" data-cols="Campaign,Platform,Requested Service,Spend,Visits,Drafts,Inquiries,Paid Jobs,Net Revenue,CAC,ROAS">
          <caption id="campaigns-caption">Campaign spend and attributed customer outcomes</caption>
          <thead>
            <tr>
              <th scope="col">Campaign</th>
              <th scope="col">Platform</th>
              <th scope="col">Requested Service</th>
              <th scope="col">Spend</th>
              <th scope="col">Visits</th>
              <th scope="col">Drafts</th>
              <th scope="col">Inquiries</th>
              <th scope="col">Paid Jobs</th>
              <th scope="col">Net Revenue</th>
              <th scope="col">CAC</th>
              <th scope="col">ROAS</th>
            </tr>
          </thead>
          <tbody id="campaigns-body"></tbody>
        </table>
      </div>
    </section>

    <section aria-labelledby="journeys-heading" class="adm-section">
      <div class="adm-section-head">
        <div>
          <h2 id="journeys-heading" class="adm-h2">Individual Journeys &amp; Delivr Selection</h2>
          <p class="adm-muted">Anonymous sessions recorded before Delivr connection are labeled “site history only” and cannot be purchased.</p>
        </div>
        <button id="open-delivr-buy" type="button" class="adm-btn adm-btn--primary" disabled>Review Delivr Purchase</button>
      </div>
      <div tabindex="0" role="region" aria-labelledby="journeys-caption" class="adm-table-wrap">
        <table class="adm-table" data-cols="Select,Session,Traffic Class,Events,Draft,Inquiry,Delivr Status,Last Seen">
          <caption id="journeys-caption">Recent visitor sessions and customer journeys</caption>
          <thead>
            <tr>
              <th scope="col">Select</th>
              <th scope="col">Session</th>
              <th scope="col">Traffic Class</th>
              <th scope="col">Events</th>
              <th scope="col">Draft</th>
              <th scope="col">Inquiry</th>
              <th scope="col">Delivr Status</th>
              <th scope="col">Last Seen</th>
            </tr>
          </thead>
          <tbody id="journeys-body"></tbody>
        </table>
      </div>
      <div id="journey-detail" class="adm-panel" hidden></div>
    </section>

    <section aria-labelledby="orders-heading" class="adm-section">
      <h2 id="orders-heading" class="adm-h2">Orders, Recovery &amp; Shopmonkey Reconciliation</h2>
      <div class="adm-two-col">
        <form id="order-link-form" class="adm-card" method="post">
          <h3>Link Inquiry to Order</h3>
          <div class="adm-field"><label for="ord-inquiry">Inquiry ID</label><input id="ord-inquiry" name="inquiry_id" type="text" autocorrect="off" autocapitalize="none" spellcheck="false"></div>
          <div class="adm-field"><label for="ord-recovery">Recovery Attempt ID (optional)</label><input id="ord-recovery" name="recovery_attempt_id" type="text" autocorrect="off" autocapitalize="none" spellcheck="false"></div>
          <div class="adm-field"><label for="ord-ext">Shopmonkey / Order Ref (optional)</label><input id="ord-ext" name="external_order_id" type="text" autocorrect="off" autocapitalize="none" spellcheck="false"></div>
          <button type="submit" class="adm-btn adm-btn--primary">Save Linked Order</button>
        </form>
        <form id="payment-form" class="adm-card" method="post">
          <h3>Record Manual Payment or Refund</h3>
          <div class="adm-field"><label for="tx-order">Order ID</label><input id="tx-order" name="order_id" type="text" required autocorrect="off" autocapitalize="none" spellcheck="false"></div>
          <div class="adm-field"><label for="tx-kind">Type</label><select id="tx-kind" name="kind"><option value="payment">Payment</option><option value="refund">Refund</option></select></div>
          <div class="adm-field"><label for="tx-amount">Amount (USD)</label><input id="tx-amount" name="amount_dollars" type="text" inputmode="decimal" required placeholder="1200.00"></div>
          <div class="adm-field"><label for="tx-ref">Receipt Reference (optional)</label><input id="tx-ref" name="external_receipt_ref" type="text" autocorrect="off" autocapitalize="none" spellcheck="false"></div>
          <button type="submit" class="adm-btn adm-btn--primary">Record Transaction</button>
        </form>
      </div>
      <div tabindex="0" role="region" aria-labelledby="orders-caption" class="adm-table-wrap adm-spaced">
        <table class="adm-table" data-cols="Order,Source,Inquiry,Campaign Credit,Status,Gross,Refunds,Net Revenue">
          <caption id="orders-caption">Tracked orders and deduplicated payment totals</caption>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Source</th>
              <th scope="col">Inquiry</th>
              <th scope="col">Campaign Credit</th>
              <th scope="col">Status</th>
              <th scope="col">Gross</th>
              <th scope="col">Refunds</th>
              <th scope="col">Net Revenue</th>
            </tr>
          </thead>
          <tbody id="orders-body"></tbody>
        </table>
      </div>
    </section>

    <section aria-labelledby="integrations-heading" class="adm-section">
      <h2 id="integrations-heading" class="adm-h2">Integrations, Feature Toggles &amp; Credentials</h2>
      <p class="adm-muted">Secrets are encrypted server-side with AES-256-GCM and never displayed in plaintext. Leave a secret input blank to retain the stored key.</p>
      <div id="integrations-grid" class="adm-int-grid"></div>
    </section>

    <section aria-labelledby="sync-heading" class="adm-section">
      <div class="adm-section-head">
        <h2 id="sync-heading" class="adm-h2">Sync Failures &amp; Outbound Delivery Queue</h2>
        <div class="adm-controls">
          <button id="retry-all-btn" type="button" class="adm-btn">Retry Due Jobs</button>
          <button id="run-rollups-btn" type="button" class="adm-btn">Recompute Rollups</button>
        </div>
      </div>
      <div id="sync-failures-panel" class="adm-panel"></div>
    </section>
  </main>

  <dialog id="delivr-confirm-dialog" aria-labelledby="delivr-dialog-title">
    <h1 id="delivr-dialog-title" class="adm-h2">Confirm Delivr Resolution Purchase</h1>
    <p class="adm-muted">Only verified, matching-consented captured sessions can be purchased. Budget is enforced by the Worker before any provider call.</p>
    <dl id="delivr-confirm-summary" class="adm-dl"></dl>
    <div class="adm-field">
      <label for="delivr-payer">Payer</label>
      <select id="delivr-payer" name="payer">
        <option value="makelark">MakeLark</option>
        <option value="caleb">Caleb (Auto Vos)</option>
      </select>
    </div>
    <div class="adm-field">
      <label for="delivr-max-charge">Maximum Charge (USD)</label>
      <input id="delivr-max-charge" name="max_charge_dollars" type="text" inputmode="decimal" value="5.00" required>
    </div>
    <form method="dialog" class="adm-dialog-actions">
      <button type="submit" value="cancel" class="adm-btn" autofocus>Cancel</button>
      <button type="submit" value="confirm" class="adm-btn adm-btn--primary">Authorize Purchase</button>
    </form>
  </dialog>
</body>
</html>`;

const ADMIN_CSS = `/* Auto Vos Owner Dashboard — uses canonical JACQUES tokens from /site/tokens.css */
*{box-sizing:border-box}
body{margin:0;background:var(--av-color-canvas,#fff);color:var(--av-color-ink,#121212);font-family:var(--av-type-family,Arial,Helvetica,sans-serif);font-size:16px;line-height:1.5}
.adm-skip{position:absolute;left:-9999px;top:0;background:var(--av-color-ink);color:var(--av-color-inverse);padding:12px 16px}
.adm-skip:focus{left:16px;top:16px;z-index:100}
.adm-frame{max-width:var(--av-layout-max,1440px);margin-inline:auto;padding-inline:clamp(16px,3vw,40px)}
.adm-header{background:var(--av-color-ink,#121212);color:var(--av-color-inverse,#fff);padding-block:24px;border-bottom:1px solid var(--av-color-line)}
.adm-header-inner{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:16px}
.adm-eyebrow{margin:0 0 4px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--av-color-inverse-muted,#bdbdbd)}
.adm-h1{margin:0;font-size:clamp(24px,3vw,36px);letter-spacing:-.02em}
.adm-h2{margin:0 0 8px;font-size:clamp(20px,2.2vw,28px);letter-spacing:-.01em}
.adm-muted{margin:0 0 16px;color:var(--av-color-muted,#5c5c5c);font-size:14px}
.adm-main{padding-block:32px 64px}
.adm-section{padding-block:24px;border-top:1px solid var(--av-color-line,#cececa)}
.adm-section:first-of-type{border-top:0;padding-top:0}
.adm-section-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:16px}
.adm-controls{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.adm-inline-label{font-size:14px}
.adm-badge{display:inline-block;padding:6px 12px;border:1px solid var(--av-color-line);font-size:13px;background:var(--av-color-surface);color:var(--av-color-ink)}
.adm-header .adm-badge{background:var(--av-color-control-dark,#242424);color:var(--av-color-inverse);border-color:var(--av-color-control-border)}
.adm-status{padding:14px 18px;margin-bottom:20px;border:1px solid var(--av-color-ink);background:var(--av-color-surface)}
.adm-status--error{border-color:var(--av-color-error);background:var(--av-color-error-surface);color:var(--av-color-error)}
.adm-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px}
.adm-kpi{border:1px solid var(--av-color-line);padding:16px;background:var(--av-color-canvas)}
.adm-kpi-label{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--av-color-muted);margin:0 0 8px}
.adm-kpi-val{font-size:28px;font-weight:700;font-family:var(--av-type-mono,monospace);margin:0 0 4px}
.adm-kpi-sub{font-size:13px;color:var(--av-color-muted);margin:0}
.adm-unavailable{color:var(--av-color-muted);font-style:italic;font-size:15px}
.adm-two-col{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:24px}
.adm-int-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:20px}
.adm-card,.adm-panel{border:1px solid var(--av-color-line);padding:20px;background:var(--av-color-surface)}
.adm-card h3{margin:0 0 12px;font-size:18px}
.adm-field{display:flex;flex-direction:column;gap:4px;margin-bottom:12px}
.adm-field label{font-size:14px;font-weight:700}
input,select,textarea{font:inherit;font-size:max(1rem,1em);min-height:48px;padding:10px 12px;border:1px solid var(--av-color-control-border,#828282);background:var(--av-color-canvas);color:var(--av-color-ink);border-radius:var(--av-shape-radius,0px)}
input[type="checkbox"]{min-height:20px;width:20px;height:20px;accent-color:var(--av-color-ink)}
.adm-check{display:flex;align-items:center;gap:10px;min-height:40px;font-size:14px;margin-bottom:6px}
.adm-btn{font:inherit;min-height:48px;padding:10px 18px;border:1px solid var(--av-color-ink);background:var(--av-color-canvas);color:var(--av-color-ink);cursor:pointer;border-radius:var(--av-shape-radius,0px)}
.adm-btn--primary{background:var(--av-color-ink);color:var(--av-color-inverse)}
.adm-btn:disabled{opacity:.45;cursor:not-allowed}
button:focus-visible,input:focus-visible,select:focus-visible,.adm-table-wrap:focus-visible{outline:3px solid var(--av-color-focus,#155ab6);outline-offset:2px}
.adm-spaced{margin-top:20px}
.adm-mono{font-family:var(--av-type-mono,monospace);font-size:13px}
/* Responsive Table with container query stacked card layout (modern-web-guidance) */
.adm-table-wrap{overflow:auto;max-inline-size:100%;max-block-size:min(520px,75vh);border:1px solid var(--av-color-line);container-type:inline-size;background:var(--av-color-canvas)}
.adm-table{width:100%;border-collapse:separate;border-spacing:0;font-size:14px;text-align:left}
.adm-table caption{text-align:left;padding:12px 14px;font-weight:700;background:var(--av-color-surface);border-bottom:1px solid var(--av-color-line)}
.adm-table thead{position:sticky;inset-block-start:0;z-index:2;background:var(--av-color-surface)}
.adm-table th,.adm-table td{padding:12px 14px;border-bottom:1px solid var(--av-color-line);vertical-align:top;white-space:nowrap}
.adm-table tbody th{position:sticky;inset-inline-start:0;background:var(--av-color-canvas);z-index:1;font-weight:700}
@container (width < 600px){
  .adm-table,.adm-table thead,.adm-table tbody,.adm-table tr,.adm-table th,.adm-table td{display:block;white-space:normal}
  .adm-table thead{display:none}
  .adm-table tr{margin-block-end:12px;border-bottom:2px solid var(--av-color-ink)}
  .adm-table tbody th{position:sticky;inset-block-start:0;z-index:2;background:var(--av-color-surface)}
  .adm-table td::before{content:attr(data-label) ": ";font-weight:700;color:var(--av-color-muted)}
}
/* Native Modal Dialog scroll containment (modern-web-guidance) */
dialog{max-width:min(92vw,540px);padding:24px;border:2px solid var(--av-color-ink);background:var(--av-color-canvas);color:var(--av-color-ink)}
dialog:modal{overscroll-behavior:contain}
dialog::backdrop{background:rgba(18,18,18,.7);overflow:hidden;overscroll-behavior:contain}
.adm-dialog-actions{display:flex;justify-content:flex-end;gap:12px;margin-top:20px}
.adm-dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:16px 0;padding:12px;background:var(--av-color-surface);border:1px solid var(--av-color-line)}
.adm-dl dt{font-weight:700;font-size:14px}
.adm-dl dd{margin:0;font-family:var(--av-type-mono,monospace);font-size:14px}`;

const ADMIN_JS = `(() => {
  const $ = (sel) => document.querySelector(sel);
  const money = (cents) => cents === null || cents === undefined ? 'Unavailable' : '$' + (Number(cents) / 100).toFixed(2);
  const pct = (ratio) => ratio === null || ratio === undefined ? 'Unavailable' : (Number(ratio) * 100).toFixed(1) + '%';
  const STAGE_LABELS = {
    visit: 'Visible Visits',
    engaged: 'Engaged (Topic / Address / Map / CTA)',
    form_start: 'Form Started',
    draft_saved: 'Draft Saved',
    inquiry_accepted: 'Inquiry Accepted',
    order_linked: 'Order Linked',
    paid_job: 'Paid Job'
  };
  const TRAFFIC_LABELS = {
    verified: 'Verified human',
    unverified: 'Unverified',
    suspected_automation: 'Suspected automation',
    known_bot: 'Known crawler / bot'
  };
  const selectedSessions = new Set();

  function setStatus(text, isError = false) {
    const el = $('#global-status');
    el.hidden = !text;
    el.textContent = text || '';
    el.className = 'adm-status' + (isError ? ' adm-status--error' : '');
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || 'Request failed (' + res.status + ')');
    return data;
  }

  function renderKpis(overview) {
    const m = overview.metrics;
    const cards = [
      {
        label: 'Campaign Spend',
        val: m.campaign_spend.available ? money(m.campaign_spend.spend_cents) : 'Unavailable',
        sub: m.campaign_spend.available ? m.campaign_spend.impressions + ' impr · ' + m.campaign_spend.clicks + ' clicks' : 'Connect Meta or Google Ads'
      },
      {
        label: 'Measured Visits',
        val: String(m.visits.human),
        sub: m.visits.verified + ' verified · ' + m.visits.unverified + ' unverified · ' + m.visits.excluded_bots_and_automation + ' excluded bots'
      },
      {
        label: 'Quote Drafts',
        val: String(m.drafts.created),
        sub: m.drafts.submitted + ' submitted · ' + m.drafts.abandoned + ' abandoned · ' + m.drafts.discarded + ' discarded'
      },
      {
        label: 'Accepted Inquiries',
        val: String(m.inquiries.accepted),
        sub: overview.engagement.phone_taps + ' phone taps · ' + overview.engagement.directions_clicks + ' directions'
      },
      {
        label: 'Paid Jobs & Net Revenue',
        val: m.paid_jobs.available ? String(m.paid_jobs.count) + ' · ' + money(m.paid_jobs.net_revenue_cents) : 'Unavailable',
        sub: m.paid_jobs.available ? 'Gross ' + money(m.paid_jobs.gross_revenue_cents) + ' · Refunds ' + money(m.paid_jobs.refund_cents) : 'Shopmonkey / revenue mode is off'
      },
      {
        label: 'Paid-Media CAC',
        val: m.paid_media_cac.available ? money(m.paid_media_cac.value_cents) : 'Unavailable',
        sub: m.paid_media_cac.available ? 'Spend per paid-media job' : 'Requires connected ad spend & paid jobs'
      },
      {
        label: 'Return on Ad Spend',
        val: m.roas.available ? m.roas.ratio + 'x' : 'Unavailable',
        sub: m.roas.available ? 'Net paid-media revenue / spend' : 'Requires connected ad spend & revenue'
      },
      {
        label: 'Order-Link Coverage',
        val: m.order_link_coverage.available ? pct(m.order_link_coverage.ratio) : 'Unavailable',
        sub: m.order_link_coverage.available ? m.order_link_coverage.linked + ' of ' + m.order_link_coverage.total + ' inquiries linked' : 'Revenue tracking off'
      }
    ];
    const grid = $('#kpi-grid');
    grid.replaceChildren();
    for (const c of cards) {
      const card = document.createElement('article');
      card.className = 'adm-kpi';
      const l = document.createElement('p'); l.className = 'adm-kpi-label'; l.textContent = c.label;
      const v = document.createElement('p'); v.className = c.val === 'Unavailable' ? 'adm-kpi-val adm-unavailable' : 'adm-kpi-val'; v.textContent = c.val;
      const s = document.createElement('p'); s.className = 'adm-kpi-sub'; s.textContent = c.sub;
      card.append(l, v, s);
      grid.append(card);
    }
  }

  function cell(label, text, cls = '') {
    const td = document.createElement('td');
    td.dataset.label = label;
    if (cls) td.className = cls;
    td.textContent = text;
    return td;
  }

  function renderFunnel(funnel) {
    const body = $('#funnel-body');
    body.replaceChildren();
    for (const row of funnel) {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = STAGE_LABELS[row.stage] || row.stage;
      tr.append(th, cell('Count', String(row.count), 'adm-mono'), cell('Step Conversion', pct(row.step_rate), 'adm-mono'), cell('Drop-Off', String(row.drop_off), 'adm-mono'));
      body.append(tr);
    }
  }

  function renderCampaigns(campaigns) {
    const body = $('#campaigns-body');
    body.replaceChildren();
    if (!campaigns.length) {
      const tr = document.createElement('tr');
      const td = cell('Campaign', 'No campaign touches recorded in this window.');
      td.colSpan = 11;
      tr.append(td);
      body.append(tr);
      return;
    }
    for (const c of campaigns) {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = c.campaign_name || c.campaign_id;
      tr.append(
        th,
        cell('Platform', c.platform),
        cell('Requested Service', c.requested_service),
        cell('Spend', money(c.spend_cents), 'adm-mono'),
        cell('Visits', String(c.visits), 'adm-mono'),
        cell('Drafts', String(c.drafts), 'adm-mono'),
        cell('Inquiries', String(c.inquiries), 'adm-mono'),
        cell('Paid Jobs', String(c.paid_jobs), 'adm-mono'),
        cell('Net Revenue', money(c.net_revenue_cents), 'adm-mono'),
        cell('CAC', money(c.cac_cents), 'adm-mono'),
        cell('ROAS', c.roas === null ? 'Unavailable' : c.roas + 'x', 'adm-mono')
      );
      body.append(tr);
    }
  }

  function syncDelivrButton() {
    $('#open-delivr-buy').disabled = selectedSessions.size === 0;
  }

  function renderJourneys(journeys) {
    const body = $('#journeys-body');
    body.replaceChildren();
    for (const j of journeys) {
      const tr = document.createElement('tr');
      const selTd = document.createElement('td'); selTd.dataset.label = 'Select';
      if (j.delivr_status === 'captured' && j.traffic_class === 'verified' && j.consent_matching === 'granted') {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = selectedSessions.has(j.session_id);
        cb.setAttribute('aria-label', 'Select session ' + j.session_id.slice(0, 8));
        cb.addEventListener('change', () => {
          if (cb.checked) selectedSessions.add(j.session_id);
          else selectedSessions.delete(j.session_id);
          syncDelivrButton();
        });
        selTd.append(cb);
      } else {
        selTd.textContent = '—';
      }
      const th = document.createElement('th'); th.scope = 'row';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'adm-btn';
      btn.textContent = j.session_id.slice(0, 8) + '…';
      btn.addEventListener('click', () => loadJourneyDetail(j.session_id));
      th.append(btn);
      tr.append(
        selTd,
        th,
        cell('Traffic Class', TRAFFIC_LABELS[j.traffic_class] || j.traffic_class),
        cell('Events', String(j.event_count), 'adm-mono'),
        cell('Draft', j.draft_status || 'None'),
        cell('Inquiry', j.inquiry_service ? j.inquiry_service + ' (' + j.inquiry_id.slice(0, 6) + ')' : 'None'),
        cell('Delivr Status', j.delivr_label),
        cell('Last Seen', j.last_seen_at.slice(0, 19).replace('T', ' '))
      );
      body.append(tr);
    }
  }

  async function loadJourneyDetail(id) {
    try {
      const data = await api('/api/admin/journeys/' + encodeURIComponent(id));
      const panel = $('#journey-detail');
      panel.hidden = false;
      panel.replaceChildren();
      const h = document.createElement('h3');
      h.textContent = 'Journey ' + id + ' · ' + (TRAFFIC_LABELS[data.session.traffic_class] || data.session.traffic_class) + ' · Delivr: ' + data.session.delivr_label;
      const pre = document.createElement('pre');
      pre.className = 'adm-mono';
      pre.style.whiteSpace = 'pre-wrap';
      pre.textContent = JSON.stringify({ touches: data.touches, events: data.events, inquiries: data.inquiries, recovery_attempts: data.recovery_attempts, orders: data.orders }, null, 2);
      panel.append(h, pre);
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  function renderOrders(orders) {
    const body = $('#orders-body');
    body.replaceChildren();
    for (const o of orders) {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = o.external_order_id || o.id.slice(0, 8);
      tr.append(
        th,
        cell('Source', o.external_source),
        cell('Inquiry', o.inquiry_id ? o.inquiry_id.slice(0, 8) : 'Unlinked'),
        cell('Campaign Credit', o.attribution?.utm_campaign || o.attribution?.platform || 'Direct'),
        cell('Status', o.status),
        cell('Gross', money(o.gross_cents), 'adm-mono'),
        cell('Refunds', money(o.refund_cents), 'adm-mono'),
        cell('Net Revenue', money(o.net_cents), 'adm-mono')
      );
      body.append(tr);
    }
  }

  function renderIntegrations(data) {
    const grid = $('#integrations-grid');
    grid.replaceChildren();
    const specs = [
      { id: 'ga4', title: 'Google Analytics 4', fields: [['measurement_id', 'Measurement ID']], secrets: [['api_secret', 'Measurement Protocol Secret']], toggles: [['client_enabled', 'Client gtag'], ['mp_enabled', 'Server Measurement Protocol']] },
      { id: 'meta', title: 'Meta Ads & CAPI', fields: [['pixel_id', 'Pixel ID'], ['ad_account_id', 'Ad Account ID']], secrets: [['access_token', 'System User Access Token']], toggles: [['pixel_enabled', 'Browser Pixel'], ['capi_enabled', 'Server CAPI'], ['spend_import_enabled', 'Daily Spend Import']] },
      { id: 'google_ads', title: 'Google Ads', fields: [['customer_id', 'Customer ID'], ['lead_conversion_action', 'Lead Conversion Action'], ['purchase_conversion_action', 'Paid Job Conversion Action']], secrets: [['access_token', 'OAuth Access Token'], ['developer_token', 'Developer Token']], toggles: [['spend_import_enabled', 'Daily Spend Import'], ['conversions_enabled', 'Lead & Paid Job Uploads']] },
      { id: 'delivr', title: 'Delivr (Guarded Enrichment)', modes: [['off', 'Off ($0 spend)'], ['capture_only', 'Capture Only (Future Verified Visits)'], ['purchase_enabled', 'Purchasing Activated']], fields: [['project_id', 'Project ID'], ['pixel_id', 'Pixel ID']], secrets: [['makelark_api_key', 'MakeLark API Key'], ['caleb_api_key', 'Caleb API Key']], extraDelivr: true },
      { id: 'shopmonkey', title: 'Shopmonkey', modes: [['off', 'Off'], ['manual', 'Manual Order Linking'], ['connected', 'Connected (Webhooks + Backfill)']], fields: [['company_id', 'Company ID'], ['location_id', 'Location ID']], secrets: [['api_token', 'Shopmonkey API Token'], ['webhook_secret', 'Webhook Signing Secret']] }
    ];

    for (const s of specs) {
      const state = data.integrations[s.id] || { mode: 'off', enabled: false, config: {}, secret_hints: {} };
      const form = document.createElement('form');
      form.className = 'adm-card';
      form.method = 'post';
      const h = document.createElement('h3'); h.textContent = s.title;
      form.append(h);

      if (s.modes) {
        const div = document.createElement('div'); div.className = 'adm-field';
        const lbl = document.createElement('label'); lbl.textContent = 'Mode';
        const sel = document.createElement('select'); sel.name = 'mode';
        for (const [v, t] of s.modes) {
          const opt = document.createElement('option'); opt.value = v; opt.textContent = t;
          if (state.mode === v) opt.selected = true;
          sel.append(opt);
        }
        div.append(lbl, sel);
        form.append(div);
      } else {
        const lbl = document.createElement('label'); lbl.className = 'adm-check';
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.name = 'enabled'; cb.checked = Boolean(state.enabled);
        lbl.append(cb, document.createTextNode('Integration enabled'));
        form.append(lbl);
      }

      if (s.extraDelivr) {
        const ownerDiv = document.createElement('div'); ownerDiv.className = 'adm-field';
        const ownerLbl = document.createElement('label'); ownerLbl.textContent = 'Connected Project Owner';
        const ownerSel = document.createElement('select'); ownerSel.name = 'project_owner';
        for (const [v, t] of [['', 'None'], ['makelark', 'MakeLark'], ['caleb', 'Caleb']]) {
          const opt = document.createElement('option'); opt.value = v; opt.textContent = t;
          if ((data.delivr.project_owner || '') === v) opt.selected = true;
          ownerSel.append(opt);
        }
        ownerDiv.append(ownerLbl, ownerSel);
        const capDiv = document.createElement('div'); capDiv.className = 'adm-field';
        const capLbl = document.createElement('label'); capLbl.textContent = 'Budget Cap (USD) · Spent ' + money(data.delivr.budget.spent_cents);
        const capInp = document.createElement('input'); capInp.name = 'budget_cap_dollars'; capInp.type = 'text'; capInp.inputMode = 'decimal';
        capInp.value = (Number(data.delivr.budget.cap_cents || 0) / 100).toFixed(2);
        capDiv.append(capLbl, capInp);
        form.append(ownerDiv, capDiv);
      }

      for (const [k, label] of s.fields) {
        const div = document.createElement('div'); div.className = 'adm-field';
        const lbl = document.createElement('label'); lbl.textContent = label;
        const inp = document.createElement('input'); inp.name = 'cfg_' + k; inp.type = 'text'; inp.value = state.config?.[k] || '';
        inp.setAttribute('autocorrect', 'off'); inp.setAttribute('autocapitalize', 'none'); inp.spellcheck = false;
        div.append(lbl, inp);
        form.append(div);
      }
      for (const [k, label] of s.toggles || []) {
        const lbl = document.createElement('label'); lbl.className = 'adm-check';
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.name = 'cfg_' + k; cb.checked = Boolean(state.config?.[k]);
        lbl.append(cb, document.createTextNode(label));
        form.append(lbl);
      }
      for (const [k, label] of s.secrets) {
        const div = document.createElement('div'); div.className = 'adm-field';
        const hint = state.secret_hints?.[k] ? ' (stored: ' + state.secret_hints[k] + ')' : ' (not set)';
        const lbl = document.createElement('label'); lbl.textContent = label + hint;
        const inp = document.createElement('input'); inp.name = 'sec_' + k; inp.type = 'password'; inp.autocomplete = 'off';
        inp.placeholder = state.secret_hints?.[k] ? 'Leave blank to keep existing key' : 'Enter secret key';
        div.append(lbl, inp);
        form.append(div);
      }
      const btn = document.createElement('button'); btn.type = 'submit'; btn.className = 'adm-btn adm-btn--primary'; btn.textContent = 'Save ' + s.title;
      form.append(btn);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(form);
        const payload = { config: {}, secrets: {} };
        if (s.modes) payload.mode = fd.get('mode');
        else payload.enabled = fd.get('enabled') === 'on';
        if (s.extraDelivr) {
          payload.project_owner = fd.get('project_owner') || null;
          payload.project_id = fd.get('cfg_project_id');
          payload.pixel_id = fd.get('cfg_pixel_id');
          payload.budget_cap_cents = Math.round(Number(fd.get('budget_cap_dollars') || 0) * 100);
          payload.purchase_enabled = payload.mode === 'purchase_enabled';
        }
        for (const [k] of s.fields) payload.config[k] = String(fd.get('cfg_' + k) || '').trim();
        for (const [k] of s.toggles || []) payload.config[k] = fd.get('cfg_' + k) === 'on';
        let hasSecretEdit = false;
        for (const [k] of s.secrets) {
          const val = String(fd.get('sec_' + k) || '').trim();
          if (val) { payload.secrets[k] = val; hasSecretEdit = true; }
        }
        if (!hasSecretEdit) delete payload.secrets;
        try {
          await api('/api/admin/integrations/' + s.id, { method: 'POST', body: JSON.stringify(payload) });
          setStatus(s.title + ' updated.');
          await refreshAll();
        } catch (err) {
          setStatus(err.message, true);
        }
      });
      grid.append(form);
    }
  }

  function renderSyncFailures(failures) {
    const panel = $('#sync-failures-panel');
    panel.replaceChildren();
    const total = failures.failed_outbound_jobs.length + failures.failed_sync_runs.length;
    if (!total) {
      const p = document.createElement('p'); p.textContent = 'No failed outbound deliveries or sync runs.';
      panel.append(p);
      return;
    }
    const ul = document.createElement('ul');
    for (const j of failures.failed_outbound_jobs) {
      const li = document.createElement('li');
      li.textContent = j.job_type + ' (' + j.status + ', attempts ' + j.attempts + '): ' + j.last_error;
      ul.append(li);
    }
    for (const r of failures.failed_sync_runs) {
      const li = document.createElement('li');
      li.textContent = r.provider + ' ' + r.operation + ': ' + r.error_message;
      ul.append(li);
    }
    panel.append(ul);
  }

  async function refreshAll() {
    const days = $('#window-days').value;
    try {
      const [me, overview, campaigns, journeys, orders, integrations] = await Promise.all([
        api('/api/admin/me'),
        api('/api/admin/overview?days=' + days),
        api('/api/admin/campaigns?days=' + days),
        api('/api/admin/journeys'),
        api('/api/admin/orders'),
        api('/api/admin/integrations')
      ]);
      $('#operator-badge').textContent = me.operator.name + ' (' + me.operator.role + ')';
      renderKpis(overview);
      renderFunnel(overview.funnel);
      renderCampaigns(campaigns.campaigns);
      renderJourneys(journeys.journeys);
      renderOrders(orders.orders);
      renderIntegrations(integrations);
      renderSyncFailures(overview.sync_failures);
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  $('#refresh-btn').addEventListener('click', refreshAll);
  $('#window-days').addEventListener('change', refreshAll);
  $('#retry-all-btn').addEventListener('click', async () => {
    try { await api('/api/admin/sync/retry', { method: 'POST', body: JSON.stringify({}) }); setStatus('Outbound retry pass completed.'); await refreshAll(); }
    catch (err) { setStatus(err.message, true); }
  });
  $('#run-rollups-btn').addEventListener('click', async () => {
    try { await api('/api/admin/rollups/run', { method: 'POST', body: JSON.stringify({}) }); setStatus('Batch rollups updated.'); await refreshAll(); }
    catch (err) { setStatus(err.message, true); }
  });

  $('#order-link-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    try {
      const res = await api('/api/admin/orders', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd)) });
      setStatus('Order saved: ' + res.order.id);
      ev.target.reset();
      await refreshAll();
    } catch (err) { setStatus(err.message, true); }
  });

  $('#payment-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const orderId = String(fd.get('order_id') || '').trim();
    const amountCents = Math.round(Number(fd.get('amount_dollars') || 0) * 100);
    try {
      await api('/api/admin/orders/' + encodeURIComponent(orderId) + '/transactions', {
        method: 'POST',
        body: JSON.stringify({
          kind: fd.get('kind'),
          amount_cents: amountCents,
          external_receipt_ref: fd.get('external_receipt_ref'),
          transaction_id: crypto.randomUUID()
        })
      });
      setStatus('Transaction recorded.');
      ev.target.reset();
      await refreshAll();
    } catch (err) { setStatus(err.message, true); }
  });

  const dialog = $('#delivr-confirm-dialog');
  $('#open-delivr-buy').addEventListener('click', () => {
    const dl = $('#delivr-confirm-summary');
    dl.replaceChildren();
    const addRow = (k, v) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); };
    addRow('Selected sessions', String(selectedSessions.size));
    addRow('Session IDs', Array.from(selectedSessions).map((s) => s.slice(0, 8)).join(', '));
    dialog.showModal();
  });
  dialog.addEventListener('close', async () => {
    const choice = dialog.returnValue;
    dialog.returnValue = '';
    if (choice !== 'confirm') return;
    try {
      const maxChargeCents = Math.round(Number($('#delivr-max-charge').value || 0) * 100);
      const payer = $('#delivr-payer').value;
      const res = await api('/api/admin/delivr/purchase', {
        method: 'POST',
        body: JSON.stringify({
          session_ids: Array.from(selectedSessions),
          payer,
          max_charge_cents: maxChargeCents,
          transaction_id: crypto.randomUUID()
        })
      });
      selectedSessions.clear();
      syncDelivrButton();
      setStatus('Delivr purchase queued (' + res.purchase_id + '), payer: ' + res.payer + ', max ' + money(res.max_charge_cents));
      await refreshAll();
    } catch (err) { setStatus(err.message, true); }
  });

  refreshAll();
})();`;

export function handleAdminAsset(request) {
  const path = new URL(request.url).pathname;
  if (path === '/admin' || path === '/admin/') {
    return new Response(ADMIN_HTML, { status: 200, headers: secHeaders('text/html; charset=utf-8') });
  }
  if (path === '/admin/app.css') {
    return new Response(ADMIN_CSS, { status: 200, headers: secHeaders('text/css; charset=utf-8') });
  }
  if (path === '/admin/app.js') {
    return new Response(ADMIN_JS, { status: 200, headers: secHeaders('application/javascript; charset=utf-8') });
  }
  return new Response('Not found', { status: 404, headers: secHeaders('text/plain; charset=utf-8') });
}
