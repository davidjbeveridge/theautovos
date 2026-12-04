// Access-protected Owner & Admin Dashboard UI (/admin/, /admin/app.css, /admin/charts.js, /admin/app.js).
// Designed as a compact native macOS Sequoia split-view application:
// - Frosted platinum source-list sidebar + translucent 46px toolbar
// - Compact macOS System-Settings grouped property rows (26px smooth controls)
// - Luminous gradient capsule charts + smooth spline telemetry with flush <details> drawers
// - Multi-channel campaign control plane, retroactive backfill, and Tier 3 Meta/Google ad publishing

import { ADMIN_CHARTS_JS } from './admin-charts.mjs';
import { connectionsCss, connectionsPanel, wireConnections } from './admin-connections.mjs';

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
  <title>Auto Vos · Workshop Telemetry &amp; Campaigns</title>
  <link rel="stylesheet" href="/site/tokens.css">
  <link rel="stylesheet" href="/admin/app.css">
  <script src="/admin/charts.js" defer></script>
  <script src="/admin/app.js" defer></script>
</head>
<body>
  <a class="adm-skip" href="#main">Skip to dashboard content</a>

  <div class="adm-shell">
    <!-- Native macOS Frosted Source-List Sidebar -->
    <aside class="adm-sidebar" aria-label="Workspace navigation">
      <div class="adm-brand">
        <span class="adm-app-icon" aria-hidden="true">
          <img src="/assets/auto-vos-logo.svg" alt="" class="adm-logo" width="18" height="14">
        </span>
        <span class="adm-brand-name">Auto Vos</span>
        <span class="adm-sr-only">Workshop Telemetry &amp; Campaigns</span>
      </div>

      <nav class="adm-nav" role="tablist" aria-label="Dashboard sections" aria-orientation="vertical">
        <button type="button" role="tab" id="tab-campaigns" aria-controls="panel-campaigns" aria-selected="true" class="adm-nav-item is-active" data-tab="campaigns">
          <svg class="adm-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2.5 6.5h2.2l6.3-3v9l-6.3-3H2.5a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1Z"/><path d="M4.8 9.5 5.8 13"/></svg>
          <span>Campaigns</span>
          <span id="nav-camp-count" class="adm-nav-badge">0</span>
        </button>
        <button type="button" role="tab" id="tab-performance" aria-controls="panel-performance" aria-selected="false" tabindex="-1" class="adm-nav-item" data-tab="performance">
          <svg class="adm-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2 12.5h12"/><path d="M3 10.5 6.2 7l2.6 2.2L13 4.5"/></svg>
          <span>Performance</span>
        </button>
        <button type="button" role="tab" id="tab-journeys" aria-controls="panel-journeys" aria-selected="false" tabindex="-1" class="adm-nav-item" data-tab="journeys">
          <svg class="adm-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="3" y="2" width="10" height="12" rx="1.8"/><path d="M5.5 5.5h5M5.5 8.5h5M5.5 11.2h3"/></svg>
          <span>Journeys &amp; Drafts</span>
        </button>
        <button type="button" role="tab" id="tab-orders" aria-controls="panel-orders" aria-selected="false" tabindex="-1" class="adm-nav-item" data-tab="orders">
          <svg class="adm-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="3" y="3" width="10" height="11" rx="1.8"/><path d="M6 3V2h4v1M5.5 7.5h5M5.5 10.5h3.5"/></svg>
          <span>Orders &amp; Recovery</span>
        </button>
        <button type="button" role="tab" id="tab-integrations" aria-controls="panel-integrations" aria-selected="false" tabindex="-1" class="adm-nav-item" data-tab="integrations">
          <svg class="adm-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="currentColor"/><circle cx="10.5" cy="8" r="1.4" fill="currentColor"/><circle cx="6.5" cy="11.5" r="1.4" fill="currentColor"/></svg>
          <span>Integrations</span>
        </button>
        <button type="button" role="tab" id="tab-connections" aria-controls="panel-connections" aria-selected="false" tabindex="-1" class="adm-nav-item" data-tab="connections">
          <svg class="adm-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M6 8.5 9 5.5a2.5 2.5 0 1 1 3.5 3.5L10 11.5M6 4.5 3.5 7a2.5 2.5 0 1 0 3.5 3.5l3-3"/></svg>
          <span>Connections</span>
        </button>
      </nav>

      <div class="adm-sidebar-foot">
        <div class="adm-seg-ctrl adm-seg-ctrl--full" role="group" aria-label="Time window">
          <button type="button" class="adm-seg-btn" data-window="7">7d</button>
          <button type="button" class="adm-seg-btn is-active" data-window="30">30d</button>
          <button type="button" class="adm-seg-btn" data-window="90">90d</button>
        </div>
        <div class="adm-operator-pill">
          <span id="operator-avatar" class="adm-avatar" aria-hidden="true">C</span>
          <span id="operator-badge" class="adm-operator-text">Signed in</span>
        </div>
      </div>
    </aside>

    <!-- Main Frosted Workspace -->
    <div class="adm-workspace">
      <header class="adm-toolbar">
        <div class="adm-toolbar-left">
          <h1 id="toolbar-title" class="adm-toolbar-title">Campaigns</h1>
        </div>
        <div class="adm-toolbar-right">
          <div id="toolbar-camp-metrics" class="adm-seg-ctrl" role="group" aria-label="Campaign chart metric">
            <button type="button" class="adm-seg-btn is-active" data-camp-metric="inquiries">Inquiries</button>
            <button type="button" class="adm-seg-btn" data-camp-metric="net_revenue_cents">Revenue</button>
            <button type="button" class="adm-seg-btn" data-camp-metric="visits">Visits</button>
            <button type="button" class="adm-seg-btn" data-camp-metric="spend_cents">Spend</button>
            <button type="button" class="adm-seg-btn" data-camp-metric="roas">ROAS</button>
          </div>
          <button id="refresh-btn" type="button" class="adm-icon-btn" title="Refresh data" aria-label="Refresh data">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7"/><path d="M13.5 2.5v3h-3"/></svg>
          </button>
          <button id="header-new-campaign" type="button" class="adm-btn adm-btn--blue">+ New Campaign</button>
        </div>
      </header>

      <main id="main" class="adm-main" tabindex="-1">
        <div id="global-status" class="adm-status" role="status" aria-live="polite" hidden></div>

        <!-- ==================== TAB 1: CAMPAIGNS (DEFAULT) ==================== -->
        <section id="panel-campaigns" role="tabpanel" aria-labelledby="tab-campaigns" class="adm-panel">
          <div class="adm-card-glass">
            <div class="adm-card-bar">
              <span class="adm-card-title">Campaign Comparison</span>
              <span class="adm-muted">30-day last eligible non-direct</span>
            </div>
            <div id="campaign-comparison-chart" class="adm-card-body adm-card-body--bars"></div>
            <details class="adm-data-drawer">
              <summary><span>Underlying campaign ledger (<span id="campaigns-table-count">0</span> rows)</span></summary>
              <div tabindex="0" role="region" aria-labelledby="campaigns-caption" class="adm-table-wrap">
                <table class="adm-table">
                  <caption id="campaigns-caption">Managed and attributed campaign performance</caption>
                  <thead>
                    <tr>
                      <th scope="col">Campaign</th>
                      <th scope="col">Channel</th>
                      <th scope="col">Service Scope</th>
                      <th scope="col">Spend</th>
                      <th scope="col">Visits</th>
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
            </details>
          </div>

          <div class="adm-studio-grid">
            <!-- Master Campaign List -->
            <div class="adm-card-glass adm-studio-rail" aria-label="Managed campaigns">
              <div class="adm-rail-top">
                <div class="adm-seg-ctrl adm-seg-ctrl--full" role="group" aria-label="Filter campaigns by channel">
                  <button type="button" class="adm-seg-btn is-active" data-channel-filter="all">All</button>
                  <button type="button" class="adm-seg-btn" data-channel-filter="paid">Paid</button>
                  <button type="button" class="adm-seg-btn" data-channel-filter="organic">Social</button>
                  <button type="button" class="adm-seg-btn" data-channel-filter="local">Local</button>
                </div>
              </div>
              <div id="managed-campaign-list" class="adm-campaign-list"></div>
            </div>

            <!-- Native macOS Inspector -->
            <div class="adm-card-glass adm-studio-work">
              <div class="adm-inspector-head">
                <div class="adm-seg-ctrl" role="tablist" aria-label="Campaign studio workspace">
                  <button type="button" role="tab" class="adm-seg-btn is-active" aria-selected="true" data-studio-pane="define">Definition</button>
                  <button type="button" role="tab" class="adm-seg-btn" aria-selected="false" data-studio-pane="kit">Tracking &amp; QR</button>
                  <button type="button" role="tab" class="adm-seg-btn" aria-selected="false" data-studio-pane="backfill">Backfill</button>
                  <button type="button" role="tab" class="adm-seg-btn" aria-selected="false" data-studio-pane="publish">Publish Ads</button>
                </div>
                <span id="campaign-selected-status" class="adm-chip adm-chip--ok">Active</span>
              </div>

              <!-- Pane 1: Definition & Rules (macOS System-Settings Property Rows) -->
              <div id="studio-pane-define" class="adm-studio-pane">
                <form id="campaign-form" class="adm-inspector-form" novalidate>
                  <input type="hidden" id="camp-id" name="id">

                  <div class="adm-prop-group">
                    <div class="adm-prop-row">
                      <label for="camp-name" class="adm-prop-label">Name</label>
                      <input id="camp-name" name="name" type="text" required maxlength="120" placeholder="Spring Ceramic Tint — Colorado Springs" autocomplete="off">
                    </div>
                    <div class="adm-prop-row adm-prop-row--2">
                      <div class="adm-prop-pair">
                        <label for="camp-channel" class="adm-prop-label">Channel</label>
                        <select id="camp-channel" name="channel_type">
                          <option value="paid_social">Paid Social (Meta)</option>
                          <option value="paid_search">Paid Search (Google)</option>
                          <option value="organic_social">Organic Social</option>
                          <option value="content">Content / Guide</option>
                          <option value="gbp">Google Business Profile</option>
                          <option value="email">Email</option>
                          <option value="referral">Partner / Referral</option>
                          <option value="print_qr">Print / QR Code</option>
                        </select>
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-service" class="adm-prop-label">Service</label>
                        <select id="camp-service" name="target_service">
                          <option value="tint">Window Tint</option>
                          <option value="ppf">Paint Protection Film</option>
                          <option value="ceramic">Ceramic Coating</option>
                          <option value="windshield">Windshield Protection</option>
                          <option value="general">General Studio</option>
                        </select>
                      </div>
                    </div>
                    <div class="adm-prop-row adm-prop-row--2">
                      <div class="adm-prop-pair">
                        <label for="camp-landing" class="adm-prop-label">Landing</label>
                        <select id="camp-landing" name="landing_path">
                          <option value="/services/window-tint/">/services/window-tint/</option>
                          <option value="/services/paint-protection-film/">/services/paint-protection-film/</option>
                          <option value="/services/ceramic-coating/">/services/ceramic-coating/</option>
                          <option value="/services/windshield-protection-film/">/services/windshield-protection-film/</option>
                          <option value="/get-a-quote/">/get-a-quote/</option>
                          <option value="/">/</option>
                        </select>
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-status" class="adm-prop-label">Status</label>
                        <select id="camp-status" name="status">
                          <option value="active">Active</option>
                          <option value="draft">Draft</option>
                          <option value="paused">Paused</option>
                          <option value="archived">Archived</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div class="adm-prop-group">
                    <div class="adm-prop-row adm-prop-row--2">
                      <div class="adm-prop-pair">
                        <label for="camp-budget" class="adm-prop-label">Budget ($)</label>
                        <input id="camp-budget" name="budget_dollars" type="number" step="1" min="0" inputmode="decimal" placeholder="50">
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-manual-spend" class="adm-prop-label">Manual Spend</label>
                        <input id="camp-manual-spend" name="manual_spend_dollars" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00" title="Non-API spend for print, creators, or offline media">
                      </div>
                    </div>
                    <div class="adm-prop-row adm-prop-row--2">
                      <div class="adm-prop-pair">
                        <label for="camp-start" class="adm-prop-label">Start Date</label>
                        <input id="camp-start" name="start_date" type="date">
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-end" class="adm-prop-label">End Date</label>
                        <input id="camp-end" name="end_date" type="date">
                      </div>
                    </div>
                    <div class="adm-prop-row adm-prop-row--3">
                      <div class="adm-prop-pair">
                        <label for="camp-utm-source" class="adm-prop-label">UTM Source</label>
                        <input id="camp-utm-source" name="utm_source" type="text" maxlength="64" placeholder="meta">
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-utm-medium" class="adm-prop-label">Medium</label>
                        <input id="camp-utm-medium" name="utm_medium" type="text" maxlength="64" placeholder="paid_social">
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-variant" class="adm-prop-label">Variant</label>
                        <input id="camp-variant" name="page_variant" type="text" maxlength="48" placeholder="default">
                      </div>
                    </div>
                    <div class="adm-prop-row adm-prop-row--2">
                      <div class="adm-prop-pair">
                        <label for="camp-utm-campaign" class="adm-prop-label">UTM Slug</label>
                        <input id="camp-utm-campaign" name="utm_campaign" type="text" maxlength="96" placeholder="spring_ceramic_tint">
                      </div>
                      <div class="adm-prop-pair">
                        <label for="camp-notes" class="adm-prop-label">Notes</label>
                        <input id="camp-notes" name="notes" type="text" maxlength="1000" placeholder="Offer or creative notes...">
                      </div>
                    </div>
                  </div>

                  <div class="adm-inspector-actions">
                    <button type="submit" id="camp-save-btn" class="adm-btn adm-btn--blue">Save Campaign</button>
                    <button type="button" id="camp-reset-btn" class="adm-btn">New Blank</button>
                  </div>
                </form>

                <div id="campaign-rules-section" class="adm-rules-strip" hidden>
                  <div class="adm-prop-group">
                    <div class="adm-prop-row">
                      <span class="adm-prop-label">UTM Rules</span>
                      <div id="campaign-rules-list" class="adm-rule-pills"></div>
                    </div>
                    <form id="add-rule-form" class="adm-prop-row adm-rule-add" novalidate>
                      <label for="rule-type" class="adm-prop-label">Add Rule</label>
                      <div class="adm-rule-add-inputs">
                        <select id="rule-type" name="rule_type" aria-label="Rule type">
                          <option value="utm_campaign">UTM Campaign</option>
                          <option value="external_campaign_id">Platform ID</option>
                          <option value="utm_source_medium">Source + Medium</option>
                          <option value="landing_path">Landing Path</option>
                          <option value="referrer_host">Referrer Domain</option>
                        </select>
                        <input id="rule-value" name="match_value" type="text" required placeholder="Match value" aria-label="Match value">
                        <input id="rule-secondary" name="secondary_value" type="text" placeholder="Optional filter" aria-label="Secondary filter">
                        <button type="submit" class="adm-btn">Add</button>
                      </div>
                    </form>
                  </div>
                </div>
              </div>

              <!-- Pane 2: Tracking Kit & QR -->
              <div id="studio-pane-kit" class="adm-studio-pane" hidden>
                <div id="kit-empty" class="adm-empty-box">Select or create a campaign to inspect its generated tracking links and scannable QR code.</div>
                <div id="kit-content" hidden>
                  <div class="adm-kit-grid">
                    <div class="adm-prop-group">
                      <div class="adm-prop-row">
                        <label for="kit-tracked-url" class="adm-prop-label">Tracked URL</label>
                        <div class="adm-copy-row">
                          <input id="kit-tracked-url" type="text" readonly class="adm-mono-input">
                          <button type="button" class="adm-btn" data-copy-target="kit-tracked-url">Copy</button>
                        </div>
                      </div>
                      <div class="adm-prop-row">
                        <label for="kit-meta-tags" class="adm-prop-label">Meta Params</label>
                        <div class="adm-copy-row">
                          <input id="kit-meta-tags" type="text" readonly class="adm-mono-input">
                          <button type="button" class="adm-btn" data-copy-target="kit-meta-tags">Copy</button>
                        </div>
                      </div>
                      <div class="adm-prop-row">
                        <label for="kit-google-suffix" class="adm-prop-label">Google Suffix</label>
                        <div class="adm-copy-row">
                          <input id="kit-google-suffix" type="text" readonly class="adm-mono-input">
                          <button type="button" class="adm-btn" data-copy-target="kit-google-suffix">Copy</button>
                        </div>
                      </div>
                    </div>
                    <div class="adm-qr-card">
                      <div id="kit-qr-preview" class="adm-qr-box"></div>
                      <button type="button" id="kit-qr-download" class="adm-btn">Download Print SVG</button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Pane 3: Retroactive Historical Matching & Backfill -->
              <div id="studio-pane-backfill" class="adm-studio-pane" hidden>
                <div id="backfill-empty" class="adm-empty-box">Select a saved campaign to preview and apply retroactive attribution over historical D1 touches, ad spend, inquiries, and orders.</div>
                <div id="backfill-content" hidden>
                  <p class="adm-muted" style="margin-bottom:10px;">Links existing D1 touches, imported spend, inquiries, and orders matching this campaign's rules without altering raw logs.</p>
                  <form id="backfill-form" class="adm-prop-group" novalidate>
                    <div class="adm-prop-row adm-prop-row--2">
                      <div class="adm-prop-pair">
                        <label for="bf-start" class="adm-prop-label">From Date</label>
                        <input id="bf-start" name="start_date" type="date">
                      </div>
                      <div class="adm-prop-pair">
                        <label for="bf-end" class="adm-prop-label">Through Date</label>
                        <input id="bf-end" name="end_date" type="date">
                      </div>
                    </div>
                  </form>
                  <div class="adm-inspector-actions" style="margin-top:10px;">
                    <button type="button" id="bf-preview-btn" class="adm-btn">Preview Historical Matches</button>
                    <button type="button" id="bf-apply-btn" class="adm-btn adm-btn--blue" disabled>Apply Backfill &amp; Recompute</button>
                  </div>
                  <div id="backfill-result" class="adm-result-panel" hidden></div>
                </div>
              </div>

              <!-- Pane 4: Tier 3 Paid Ad Authoring & Publishing -->
              <div id="studio-pane-publish" class="adm-studio-pane" hidden>
                <div id="publish-empty" class="adm-empty-box">Select a saved campaign first to author ad creative, define targeting, preview payloads, or push to Meta / Google Ads.</div>
                <div id="publish-content" hidden>
                  <div class="adm-pub-bar">
                    <div class="adm-seg-ctrl" role="group" aria-label="Ad publishing platform">
                      <button type="button" class="adm-seg-btn is-active" data-pub-platform="meta">Meta Ads</button>
                      <button type="button" class="adm-seg-btn" data-pub-platform="google_ads">Google Ads</button>
                    </div>
                    <span class="adm-muted">Pushes <strong>Paused</strong> by default with Auto Vos tracking attached</span>
                  </div>

                  <!-- Meta Authoring Form -->
                  <form id="pub-meta-form" class="adm-inspector-form" novalidate>
                    <div class="adm-prop-group">
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair">
                          <label for="pm-objective" class="adm-prop-label">Objective</label>
                          <select id="pm-objective" name="objective">
                            <option value="OUTCOME_LEADS">Leads (Quotes)</option>
                            <option value="OUTCOME_TRAFFIC">Traffic</option>
                            <option value="OUTCOME_ENGAGEMENT">Engagement</option>
                            <option value="OUTCOME_AWARENESS">Awareness</option>
                          </select>
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pm-budget" class="adm-prop-label">Daily ($)</label>
                          <input id="pm-budget" name="daily_budget_dollars" type="number" min="1" step="1" value="35" inputmode="decimal">
                        </div>
                      </div>
                      <div class="adm-prop-row adm-prop-row--3">
                        <div class="adm-prop-pair">
                          <label for="pm-radius" class="adm-prop-label">Radius (mi)</label>
                          <input id="pm-radius" name="radius_miles" type="number" min="5" max="50" value="25" inputmode="numeric">
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pm-age-min" class="adm-prop-label">Min Age</label>
                          <input id="pm-age-min" name="age_min" type="number" min="18" max="65" value="25">
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pm-age-max" class="adm-prop-label">Max Age</label>
                          <input id="pm-age-max" name="age_max" type="number" min="18" max="65" value="65">
                        </div>
                      </div>
                      <div class="adm-prop-row">
                        <label for="pm-interests" class="adm-prop-label">Interests</label>
                        <input id="pm-interests" name="interests" type="text" value="Porsche, BMW, Tesla, Luxury vehicles, Auto detailing">
                      </div>
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair">
                          <label for="pm-page-id" class="adm-prop-label">FB Page ID</label>
                          <input id="pm-page-id" name="page_id" type="text" placeholder="Facebook Page ID (default from Integrations)">
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pm-cta" class="adm-prop-label">CTA</label>
                          <select id="pm-cta" name="call_to_action">
                            <option value="GET_QUOTE">Get Quote</option>
                            <option value="LEARN_MORE">Learn More</option>
                            <option value="CONTACT_US">Contact Us</option>
                          </select>
                        </div>
                      </div>
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair">
                          <label for="pm-image" class="adm-prop-label">Creative</label>
                          <select id="pm-image" name="image_url">
                            <option value="https://theautovos.com/assets/hero-poster.webp">Studio Hero</option>
                            <option value="https://theautovos.com/assets/ppf-work.webp">PPF Installation</option>
                            <option value="https://theautovos.com/assets/tint-work.webp">Ceramic Tint</option>
                            <option value="https://theautovos.com/assets/ceramic-work.webp">Ceramic Coating</option>
                            <option value="https://theautovos.com/assets/windshield-work.webp">Windshield Film</option>
                          </select>
                        </div>
                        <div class="adm-prop-pair">
                          <span class="adm-prop-label">Placements</span>
                          <div class="adm-check-row">
                            <label class="adm-check"><input type="checkbox" name="placement_fb" checked> Facebook</label>
                            <label class="adm-check"><input type="checkbox" name="placement_ig" checked> Instagram</label>
                          </div>
                        </div>
                      </div>
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair">
                          <label for="pm-headline" class="adm-prop-label">Headline</label>
                          <input id="pm-headline" name="headline" type="text" maxlength="120" placeholder="Colorado Springs Ceramic Tint &amp; PPF">
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pm-desc" class="adm-prop-label">Description</label>
                          <input id="pm-desc" name="description" type="text" maxlength="200" value="By appointment in Colorado Springs. Request a quote.">
                        </div>
                      </div>
                      <div class="adm-prop-row">
                        <label for="pm-primary-text" class="adm-prop-label">Primary Copy</label>
                        <input id="pm-primary-text" name="primary_text" type="text" maxlength="1000" placeholder="Precision XPEL window tint, PPF, and ceramic coating in Colorado Springs.">
                      </div>
                    </div>
                    <div class="adm-inspector-actions">
                      <button type="button" id="pm-dry-run" class="adm-btn">Preview Payload (Dry Run)</button>
                      <button type="button" id="pm-push" class="adm-btn adm-btn--blue">Review &amp; Push to Meta</button>
                    </div>
                  </form>

                  <!-- Google Ads Authoring Form -->
                  <form id="pub-google-form" class="adm-inspector-form" novalidate hidden>
                    <div class="adm-prop-group">
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair">
                          <label for="pg-channel" class="adm-prop-label">Channel</label>
                          <select id="pg-channel" name="advertising_channel">
                            <option value="SEARCH">Google Search</option>
                            <option value="PERFORMANCE_MAX">Performance Max</option>
                          </select>
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pg-budget" class="adm-prop-label">Daily ($)</label>
                          <input id="pg-budget" name="daily_budget_dollars" type="number" min="1" step="1" value="40" inputmode="decimal">
                        </div>
                      </div>
                      <div class="adm-prop-row adm-prop-row--3">
                        <div class="adm-prop-pair">
                          <label for="pg-radius" class="adm-prop-label">Radius (mi)</label>
                          <input id="pg-radius" name="radius_miles" type="number" min="5" max="80" value="25">
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pg-cpc" class="adm-prop-label">Max CPC ($)</label>
                          <input id="pg-cpc" name="cpc_bid_dollars" type="number" min="0.25" step="0.25" value="3.50">
                        </div>
                        <div class="adm-prop-pair">
                          <label for="pg-path1" class="adm-prop-label">Paths</label>
                          <div class="adm-split-2">
                            <input id="pg-path1" name="path1" type="text" maxlength="15" value="tint" aria-label="Display path 1">
                            <input id="pg-path2" name="path2" type="text" maxlength="15" value="quote" aria-label="Display path 2">
                          </div>
                        </div>
                      </div>
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair adm-prop-pair--stack">
                          <label for="pg-keywords" class="adm-prop-label">Keywords</label>
                          <textarea id="pg-keywords" name="keywords" rows="2">window tint colorado springs | PHRASE
ceramic tint colorado springs | PHRASE
xpel ppf colorado springs | EXACT</textarea>
                        </div>
                        <div class="adm-prop-pair adm-prop-pair--stack">
                          <label for="pg-negatives" class="adm-prop-label">Negatives</label>
                          <textarea id="pg-negatives" name="negative_keywords" rows="2">diy
cheap
jobs</textarea>
                        </div>
                      </div>
                      <div class="adm-prop-row adm-prop-row--2">
                        <div class="adm-prop-pair adm-prop-pair--stack">
                          <label for="pg-headlines" class="adm-prop-label">RSA Headlines</label>
                          <textarea id="pg-headlines" name="headlines" rows="2">Colorado Springs Window Tint
Auto Vos XPEL Protection
Request a Custom Quote</textarea>
                        </div>
                        <div class="adm-prop-pair adm-prop-pair--stack">
                          <label for="pg-descriptions" class="adm-prop-label">Descriptions</label>
                          <textarea id="pg-descriptions" name="descriptions" rows="2">Precision XPEL tint, PPF &amp; ceramic coating in Colorado Springs.
Installed by appointment with clean edges and clear pricing.</textarea>
                        </div>
                      </div>
                    </div>
                    <div class="adm-inspector-actions">
                      <button type="button" id="pg-dry-run" class="adm-btn">Preview Payload (Dry Run)</button>
                      <button type="button" id="pg-push" class="adm-btn adm-btn--blue">Review &amp; Push to Google</button>
                    </div>
                  </form>

                  <div id="pub-preview-box" class="adm-result-panel" hidden></div>

                  <div class="adm-channels-section">
                    <span class="adm-card-title" style="display:block;margin-bottom:6px;">Published Platform Channels</span>
                    <div id="published-channels-list" class="adm-channels-list"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- ==================== TAB 2: PERFORMANCE (BENTO + SMOOTH CHARTS) ==================== -->
        <section id="panel-performance" role="tabpanel" aria-labelledby="tab-performance" class="adm-panel" hidden>
          <div id="kpi-grid" class="adm-kpi-grid"></div>

          <div class="adm-card-glass">
            <div class="adm-card-bar">
              <span class="adm-card-title">Daily Telemetry</span>
              <div class="adm-card-bar-right">
                <div class="adm-seg-ctrl" role="group" aria-label="Trend chart metric">
                  <button type="button" class="adm-seg-btn is-active" data-trend-metric="visits">Visits</button>
                  <button type="button" class="adm-seg-btn" data-trend-metric="inquiries">Inquiries</button>
                  <button type="button" class="adm-seg-btn" data-trend-metric="net_revenue_cents">Revenue</button>
                  <button type="button" class="adm-seg-btn" data-trend-metric="spend_cents">Spend</button>
                </div>
                <span id="trend-live-pill" class="adm-live-pill">Total</span>
              </div>
            </div>
            <div id="trend-chart-stage" class="adm-card-body"></div>
            <details class="adm-data-drawer adm-data-drawer--center">
              <summary><span>Show Daily Breakdown (<span id="trend-table-count">0</span> days)</span></summary>
              <div tabindex="0" role="region" aria-labelledby="trend-caption" class="adm-table-wrap">
                <table class="adm-table">
                  <caption id="trend-caption">Daily visits, drafts, inquiries, paid jobs, revenue, and spend</caption>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Visits</th>
                      <th scope="col">Verified Visits</th>
                      <th scope="col">Drafts</th>
                      <th scope="col">Inquiries</th>
                      <th scope="col">Paid Jobs</th>
                      <th scope="col">Net Revenue</th>
                      <th scope="col">Ad Spend</th>
                    </tr>
                  </thead>
                  <tbody id="trend-body"></tbody>
                </table>
              </div>
            </details>
          </div>

          <div class="adm-two-col">
            <div class="adm-card-glass">
              <div class="adm-card-bar">
                <span class="adm-card-title">Conversion Funnel</span>
              </div>
              <div id="funnel-chart-stage" class="adm-card-body"></div>
              <details class="adm-data-drawer">
                <summary><span>Funnel table (7 stages)</span></summary>
                <div tabindex="0" role="region" aria-labelledby="funnel-table-caption" class="adm-table-wrap">
                  <table class="adm-table">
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
              </details>
            </div>

            <div class="adm-card-glass">
              <div class="adm-card-bar">
                <span class="adm-card-title">Service Interest</span>
                <span class="adm-muted">Inquiries &amp; active time</span>
              </div>
              <div id="service-chart-stage" class="adm-card-body"></div>
              <details class="adm-data-drawer">
                <summary><span>Service breakdown (<span id="service-table-count">0</span> services)</span></summary>
                <div tabindex="0" role="region" aria-labelledby="service-caption" class="adm-table-wrap">
                  <table class="adm-table">
                    <caption id="service-caption">Engagement and inquiry performance by service</caption>
                    <thead>
                      <tr>
                        <th scope="col">Service</th>
                        <th scope="col">Views</th>
                        <th scope="col">Active Time</th>
                        <th scope="col">Quote Clicks</th>
                        <th scope="col">Inquiries</th>
                        <th scope="col">Net Revenue</th>
                      </tr>
                    </thead>
                    <tbody id="service-body"></tbody>
                  </table>
                </div>
              </details>
            </div>
          </div>

          <div class="adm-card-glass">
            <div id="traffic-chart-stage" class="adm-card-body adm-card-body--tight"></div>
            <details class="adm-data-drawer">
              <summary><span>Traffic segmentation &amp; studio engagement signals</span></summary>
              <div id="engagement-strip" class="adm-engagement-strip"></div>
              <div tabindex="0" role="region" aria-labelledby="traffic-caption" class="adm-table-wrap">
                <table class="adm-table">
                  <caption id="traffic-caption">Traffic verification breakdown</caption>
                  <thead>
                    <tr>
                      <th scope="col">Segment</th>
                      <th scope="col">Sessions / Views</th>
                      <th scope="col">Included in Reporting</th>
                    </tr>
                  </thead>
                  <tbody id="traffic-body"></tbody>
                </table>
              </div>
            </details>
          </div>
        </section>

        <!-- ==================== TAB 3: JOURNEYS & DRAFTS ==================== -->
        <section id="panel-journeys" role="tabpanel" aria-labelledby="tab-journeys" class="adm-panel" hidden>
          <div class="adm-card-glass">
            <div class="adm-card-bar">
              <div>
                <span class="adm-card-title">Individual Customer Journeys</span>
                <span class="adm-muted" style="margin-left:8px;">Pre-Delivr sessions are labeled “site history only” and cannot be purchased</span>
              </div>
              <button id="open-delivr-buy" type="button" class="adm-btn adm-btn--blue" disabled>Review Delivr Purchase</button>
            </div>
            <div tabindex="0" role="region" aria-labelledby="journeys-caption" class="adm-table-wrap adm-table-wrap--flush">
              <table class="adm-table">
                <caption id="journeys-caption">Recent visitor sessions and customer journeys</caption>
                <thead>
                  <tr>
                    <th scope="col">Select</th>
                    <th scope="col">Session</th>
                    <th scope="col">Traffic Quality</th>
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
          </div>
          <div id="journey-detail" class="adm-card-glass adm-detail" hidden></div>
        </section>

        <!-- ==================== TAB 4: ORDERS & RECOVERY ==================== -->
        <section id="panel-orders" role="tabpanel" aria-labelledby="tab-orders" class="adm-panel" hidden>
          <div class="adm-two-col">
            <form id="order-link-form" class="adm-card-glass adm-card-body adm-inspector-form" novalidate>
              <span class="adm-card-title">Link Inquiry to Order</span>
              <div class="adm-prop-group">
                <div class="adm-prop-row">
                  <label for="ord-inquiry" class="adm-prop-label">Inquiry ID</label>
                  <input id="ord-inquiry" name="inquiry_id" type="text" placeholder="Optional inquiry UUID">
                </div>
                <div class="adm-prop-row">
                  <label for="ord-ext" class="adm-prop-label">Shopmonkey ID</label>
                  <input id="ord-ext" name="external_order_id" type="text" placeholder="e.g. SM-1042">
                </div>
                <div class="adm-prop-row">
                  <label for="ord-customer" class="adm-prop-label">Customer</label>
                  <input id="ord-customer" name="customer_name" type="text" autocomplete="name">
                </div>
                <div class="adm-prop-row adm-prop-row--2">
                  <div class="adm-prop-pair">
                    <label for="ord-vehicle" class="adm-prop-label">Vehicle</label>
                    <input id="ord-vehicle" name="vehicle" type="text" placeholder="2024 Porsche 911">
                  </div>
                  <div class="adm-prop-pair">
                    <label for="ord-service" class="adm-prop-label">Service</label>
                    <select id="ord-service" name="service">
                      <option value="tint">Window Tint</option>
                      <option value="ppf">Paint Protection Film</option>
                      <option value="ceramic">Ceramic Coating</option>
                      <option value="windshield">Windshield Protection</option>
                      <option value="general">General Studio</option>
                    </select>
                  </div>
                </div>
              </div>
              <div class="adm-inspector-actions">
                <button type="submit" class="adm-btn adm-btn--blue">Link Order</button>
              </div>
            </form>

            <form id="tx-form" class="adm-card-glass adm-card-body adm-inspector-form" novalidate>
              <span class="adm-card-title">Record Payment or Refund</span>
              <div class="adm-prop-group">
                <div class="adm-prop-row">
                  <label for="tx-order" class="adm-prop-label">Order ID</label>
                  <input id="tx-order" name="order_id" type="text" required placeholder="Internal order UUID">
                </div>
                <div class="adm-prop-row adm-prop-row--2">
                  <div class="adm-prop-pair">
                    <label for="tx-kind" class="adm-prop-label">Type</label>
                    <select id="tx-kind" name="kind">
                      <option value="payment">Payment</option>
                      <option value="refund">Refund</option>
                    </select>
                  </div>
                  <div class="adm-prop-pair">
                    <label for="tx-amount" class="adm-prop-label">Amount ($)</label>
                    <input id="tx-amount" name="amount_dollars" type="number" step="0.01" min="0.01" required inputmode="decimal" placeholder="1250.00">
                  </div>
                </div>
                <div class="adm-prop-row">
                  <label for="tx-receipt" class="adm-prop-label">Receipt Ref</label>
                  <input id="tx-receipt" name="external_receipt_ref" type="text" placeholder="Optional receipt # for reconciliation">
                </div>
              </div>
              <div class="adm-inspector-actions">
                <button type="submit" class="adm-btn adm-btn--blue">Record Transaction</button>
              </div>
            </form>
          </div>

          <div class="adm-card-glass">
            <div class="adm-card-bar">
              <span class="adm-card-title">Linked &amp; Reconciled Orders</span>
            </div>
            <div tabindex="0" role="region" aria-labelledby="orders-caption" class="adm-table-wrap adm-table-wrap--flush">
              <table class="adm-table">
                <caption id="orders-caption">Linked and reconciled shop orders</caption>
                <thead>
                  <tr>
                    <th scope="col">Order ID</th>
                    <th scope="col">Source</th>
                    <th scope="col">External Ref</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Service</th>
                    <th scope="col">Status</th>
                    <th scope="col">Net Revenue</th>
                  </tr>
                </thead>
                <tbody id="orders-body"></tbody>
              </table>
            </div>
          </div>
        </section>

        <!-- ==================== TAB 5: INTEGRATIONS & HEALTH ==================== -->
        <section id="panel-integrations" role="tabpanel" aria-labelledby="tab-integrations" class="adm-panel" hidden>
          <div class="adm-card-glass">
            <div class="adm-card-bar">
              <div>
                <span class="adm-card-title">Encrypted Credential Vault (AES-256-GCM)</span>
                <span class="adm-muted" style="margin-left:8px;">Secrets are encrypted at rest and never returned in plaintext</span>
              </div>
              <div class="adm-card-bar-right">
                <button id="retry-sync-btn" type="button" class="adm-btn">Drain Outbox &amp; Sync</button>
                <button id="run-rollups-btn" type="button" class="adm-btn">Recompute Rollups</button>
              </div>
            </div>
          </div>
          <div id="integrations-grid" class="adm-int-grid"></div>
          <div id="failures-box"></div>
        </section>
        ${connectionsPanel}
      </main>
    </div>
  </div>

  <!-- Native Modal Dialog: Confirm Paid Ad Push (Tier 3 Safety Gate) -->
  <dialog id="publish-dialog" class="adm-dialog" aria-labelledby="publish-dialog-title">
    <form method="dialog" id="publish-dialog-form" class="adm-dialog-form">
      <h2 id="publish-dialog-title" class="adm-card-title" style="font-size:15px;">Confirm Ad Platform Push</h2>
      <div id="publish-dialog-summary" class="adm-dialog-body"></div>
      <label class="adm-check adm-danger-check">
        <input id="pub-confirm-live" type="checkbox">
        <span><strong>Start spending immediately (Launch Active)</strong> — Leave unchecked to push safely as <strong>Paused</strong> for final review in the ad platform.</span>
      </label>
      <div class="adm-dialog-actions">
        <button type="button" id="publish-cancel" class="adm-btn" autofocus>Cancel</button>
        <button type="submit" id="publish-confirm" class="adm-btn adm-btn--blue">Push Campaign (Paused)</button>
      </div>
    </form>
  </dialog>

  <!-- Native Modal Dialog: Confirm Delivr Resolution Purchase -->
  <dialog id="delivr-dialog" class="adm-dialog" aria-labelledby="delivr-dialog-title">
    <form method="dialog" id="delivr-dialog-form" class="adm-dialog-form">
      <h2 id="delivr-dialog-title" class="adm-card-title" style="font-size:15px;">Confirm Delivr Resolution Purchase</h2>
      <p id="delivr-dialog-summary" class="adm-muted"></p>
      <div class="adm-prop-group">
        <div class="adm-prop-row">
          <label for="delivr-payer" class="adm-prop-label">Payer</label>
          <select id="delivr-payer" name="payer">
            <option value="caleb">Caleb (Owner)</option>
            <option value="makelark">MakeLark (Admin)</option>
          </select>
        </div>
        <div class="adm-prop-row">
          <label for="delivr-max-charge" class="adm-prop-label">Maximum charge (USD)</label>
          <input id="delivr-max-charge" name="max_charge" type="number" min="0.01" step="0.01" required>
        </div>
      </div>
      <div class="adm-dialog-actions">
        <button type="button" id="delivr-cancel" class="adm-btn" autofocus>Cancel</button>
        <button type="submit" id="delivr-confirm" class="adm-btn adm-btn--blue">Confirm Purchase</button>
      </div>
    </form>
  </dialog>
</body>
</html>`;

const ADMIN_CSS = `*, *::before, *::after { box-sizing: border-box; }
html, body { max-width: 100%; overflow-x: clip; }
[hidden] { display: none !important; }
:root {
  --pts-r: 8px;
  --pts-r-sm: 6px;
  --pts-gentian: #1a3d7c;
  --pts-gentian-hi: #3162b5;
  --pts-brewster: #16523c;
  --pts-guards: #b01c24;
  --pts-racing: #ad6d00;
  --pts-shark: #0d6885;
  --pts-viola: #53306e;
  --pts-chalk: #ecebe7;
  --pts-chalk-deep: #e2e1db;
}
body {
  margin: 0;
  background: linear-gradient(145deg, #eeede9 0%, #e4e3dd 55%, #e8e7e2 100%);
  color: var(--av-color-ink, #121212);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  line-height: 1.4;
  -webkit-font-smoothing: antialiased;
}
.adm-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.adm-skip {
  position: absolute; left: -9999px; top: 0;
  background: var(--pts-gentian); color: #ffffff; padding: 7px 12px; border-radius: var(--pts-r);
  text-decoration: none; z-index: 100; font-size: 12.5px;
}
.adm-skip:focus { left: 10px; top: 10px; }

/* Precision Motorsport / Modern Desktop Split-View Shell */
.adm-shell {
  display: grid;
  grid-template-columns: 202px minmax(0, 1fr);
  min-height: 100vh;
}

/* Brushed GT Silver / Chalk Sidebar */
.adm-sidebar {
  display: flex; flex-direction: column; gap: 12px;
  padding: 13px 10px 12px;
  background: linear-gradient(180deg, #e5e4df 0%, #dad9d2 100%);
  border-right: 1px solid rgba(18, 18, 18, 0.09);
  position: sticky; top: 0; height: 100vh;
}
.adm-brand {
  display: flex; align-items: center; gap: 9px;
  padding: 2px 6px 6px;
}
.adm-app-icon {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; border-radius: var(--pts-r); flex-shrink: 0;
  background: linear-gradient(180deg, #2d3036 0%, #121316 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.22), 0 2px 5px rgba(18,18,18,0.25);
  border-bottom: 2px solid var(--pts-guards);
}
.adm-logo { display: block; width: 17px; height: auto; filter: brightness(0) invert(1); }
.adm-brand-name { font-size: 13.5px; font-weight: 700; letter-spacing: -0.015em; color: #121212; }

/* Soft Pill-Selector Sidebar Navigation (zero hard borders) */
.adm-nav { display: flex; flex-direction: column; gap: 3px; }
.adm-nav-item {
  appearance: none; border: 0; border-radius: 999px; background: transparent;
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  height: 30px; padding: 0 11px; cursor: pointer;
  font: inherit; font-size: 12.5px; font-weight: 500; color: #3a3d42;
  transition: background 150ms ease, color 150ms ease, box-shadow 150ms ease;
}
.adm-nav-item:hover { background: rgba(18, 18, 18, 0.055); color: #121212; }
.adm-nav-item.is-active {
  background: linear-gradient(180deg, #ffffff 0%, #f1f0ec 100%);
  color: #121212; font-weight: 600;
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 3px rgba(18, 18, 18, 0.12);
}
.adm-nav-item.is-active .adm-ico { color: var(--pts-gentian); }
.adm-nav-item:focus-visible { outline: 2px solid var(--pts-gentian); outline-offset: -1px; }
.adm-ico { width: 14px; height: 14px; flex-shrink: 0; color: #63666c; }
.adm-nav-badge {
  margin-left: auto; font-size: 10.5px; font-weight: 700;
  padding: 0 6px; line-height: 17px; border-radius: 999px;
  background: linear-gradient(180deg, #1f458a 0%, #163369 100%); color: #ffffff;
  font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace);
}

.adm-sidebar-foot {
  margin-top: auto; display: flex; flex-direction: column; gap: 8px;
  padding-top: 10px;
}
.adm-operator-pill {
  display: flex; align-items: center; gap: 7px; height: 30px; padding: 0 9px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(255,255,255,0.72) 0%, rgba(244,243,239,0.72) 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.8), 0 1px 2px rgba(18,18,18,0.06);
}
.adm-avatar {
  width: 19px; height: 19px; border-radius: 50%; flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center;
  background: linear-gradient(180deg, #2d3036 0%, #121316 100%);
  color: #ffffff; font-size: 10px; font-weight: 700;
}
.adm-operator-text { font-size: 11.5px; font-weight: 600; color: #2b2d30; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Right Content Workspace + Soft Frosted Toolbar (no hard heavy line) */
.adm-workspace { display: flex; flex-direction: column; min-width: 0; }
.adm-toolbar {
  position: sticky; top: 0; z-index: 15;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
  min-height: 46px; padding: 7px 18px;
  background: linear-gradient(180deg, rgba(245, 244, 240, 0.88) 0%, rgba(238, 237, 232, 0.84) 100%);
  backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 1px 0 rgba(18, 18, 18, 0.06);
}
.adm-toolbar-left { display: flex; align-items: center; gap: 10px; }
.adm-toolbar-title { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: -0.015em; color: #121212; }
.adm-toolbar-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.adm-main { padding: 14px 18px 28px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.adm-panel { display: flex; flex-direction: column; gap: 12px; min-width: 0; }

/* Tight 2.5px Carrara Metallic Elevated Cards */
.adm-card-glass {
  background: linear-gradient(180deg, #ffffff 0%, #faf9f6 100%);
  border-radius: var(--pts-r);
  border: 1px solid rgba(18, 18, 18, 0.09);
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 2px rgba(18, 18, 18, 0.05), 0 6px 16px rgba(18, 18, 18, 0.04);
  overflow: hidden;
  min-width: 0;
}
.adm-card-bar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 9px 14px 6px;
}
.adm-card-bar-right { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.adm-card-title { font-size: 12.5px; font-weight: 700; letter-spacing: -0.01em; color: #121212; }
.adm-card-body { padding: 4px 14px 12px; }
.adm-card-body--bars { padding: 4px 14px 10px; }
.adm-card-body--tight { padding: 9px 14px; }
.adm-muted { color: #63666c; font-size: 11.5px; margin: 0; }
.adm-num { font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace); font-variant-numeric: tabular-nums; }

/* Soft Pill-Selector Switchers & Tabs (NO hard bottom border!) */
.adm-seg-ctrl {
  display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 999px;
  background: linear-gradient(180deg, #dad9d3 0%, #e4e3de 100%);
  box-shadow: inset 0 1px 2px rgba(18, 18, 18, 0.11), 0 1px 0 rgba(255, 255, 255, 0.7);
}
.adm-seg-ctrl--full { width: 100%; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; }
.adm-seg-btn {
  appearance: none; border: 0; border-radius: 999px; background: transparent;
  height: 22px; padding: 0 10px; font: inherit; font-size: 11.5px; font-weight: 500;
  color: #4a4d52; cursor: pointer; white-space: nowrap;
  transition: background 150ms ease, color 150ms ease, box-shadow 150ms ease;
}
.adm-seg-btn:hover { color: #121212; }
.adm-seg-btn.is-active {
  background: linear-gradient(180deg, #ffffff 0%, #f2f1ed 100%);
  color: #121212; font-weight: 600;
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 3px rgba(18, 18, 18, 0.16);
}
.adm-seg-btn:focus-visible { outline: 2px solid var(--pts-gentian); outline-offset: 1px; }

/* Machined Anodized Gradient Buttons */
.adm-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 26px; padding: 0 11px; border-radius: var(--pts-r-sm);
  border: 1px solid rgba(18, 18, 18, 0.16);
  background: linear-gradient(180deg, #ffffff 0%, #ecebe6 100%);
  color: #181a1d; font: inherit; font-size: 12px; font-weight: 600;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 2px rgba(18, 18, 18, 0.08);
  cursor: pointer; text-decoration: none; white-space: nowrap;
  transition: all 140ms ease;
}
.adm-btn:hover:not(:disabled) {
  background: linear-gradient(180deg, #ffffff 0%, #f4f3ef 100%);
  border-color: rgba(18, 18, 18, 0.28);
  box-shadow: inset 0 1px 0 #ffffff, 0 2px 4px rgba(18, 18, 18, 0.10);
}
.adm-btn--blue {
  border-color: #132d5c;
  background: linear-gradient(180deg, #3264b8 0%, #1d448a 55%, #143063 100%);
  color: #ffffff;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.30), 0 1px 4px rgba(20, 48, 99, 0.36);
}
.adm-btn--blue:hover:not(:disabled) {
  background: linear-gradient(180deg, #3b70c9 0%, #23509e 55%, #17376e 100%);
  border-color: #0f244a;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 2px 7px rgba(20, 48, 99, 0.44);
}
.adm-btn:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }
.adm-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; border-radius: var(--pts-r-sm); padding: 0;
  border: 1px solid rgba(18, 18, 18, 0.15);
  background: linear-gradient(180deg, #ffffff 0%, #ecebe6 100%);
  color: #2b2d30; cursor: pointer;
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 2px rgba(18, 18, 18, 0.08);
}
.adm-icon-btn:hover { color: #121212; border-color: rgba(18, 18, 18, 0.30); }

/* Pills & Chips */
.adm-chip {
  display: inline-flex; align-items: center; height: 19px; padding: 0 7px;
  border-radius: 999px; font-size: 10.5px; font-weight: 600; white-space: nowrap;
  box-shadow: 0 1px 2px rgba(18, 18, 18, 0.06);
}
.adm-chip--ok { color: #124532; background: #e5f1ec; }
.adm-chip--warn { color: #96161d; background: #fae8e9; }
.adm-chip--neutral { color: #2b2d30; background: rgba(255, 255, 255, 0.88); border: 1px solid rgba(18, 18, 18, 0.10); }
.adm-live-pill {
  display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px;
  border-radius: 999px;
  background: linear-gradient(180deg, #f7f6f2 0%, #ecebe6 100%);
  border: 1px solid rgba(18, 18, 18, 0.09);
  font-size: 11px; color: #2b2d30; white-space: nowrap;
}

/* Status Banner */
.adm-status {
  padding: 7px 12px; border-radius: var(--pts-r); font-size: 12px; font-weight: 600;
  background: #ffffff; border: 1px solid rgba(18,18,18,0.12);
  box-shadow: 0 2px 8px rgba(18,18,18,0.06);
}
.adm-status--error { background: #fae8e9; border-color: rgba(176,28,36,0.30); color: #96161d; }
.adm-status--ok { background: #e5f1ec; border-color: rgba(22,82,60,0.30); color: #124532; }

/* Campaign Comparison Progress Bars (Text overlaid directly on Porsche PTS metallic gradient!) */
.adm-mac-bars { display: flex; flex-direction: column; gap: 6px; }
.adm-mac-bar-row {
  appearance: none; border: 0; background: transparent; padding: 0; border-radius: var(--pts-r);
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px;
  width: 100%; min-width: 0; text-align: left; font: inherit; cursor: pointer;
}
.adm-mac-track {
  position: relative; height: 28px; width: 100%; min-width: 0; border-radius: var(--pts-r-sm); overflow: hidden;
  background: linear-gradient(180deg, #e5e4de 0%, #eeede8 100%);
  box-shadow: inset 0 1px 2px rgba(18, 18, 18, 0.09);
  border: 1px solid rgba(18, 18, 18, 0.07);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.adm-mac-bar-row:hover .adm-mac-track { border-color: rgba(18, 18, 18, 0.22); }
.adm-mac-bar-row.is-selected .adm-mac-track {
  border-color: var(--bar-accent, var(--pts-gentian));
  box-shadow: inset 0 1px 2px rgba(18,18,18,0.08), 0 0 0 2px rgba(26, 61, 124, 0.16);
}
.adm-mac-fill {
  position: absolute; top: 0; bottom: 0; left: 0; border-radius: 5px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.30), inset 0 -1px 0 rgba(0, 0, 0, 0.16);
  transition: width 240ms cubic-bezier(0.2, 0.7, 0.3, 1);
}
.adm-mac-overlay {
  position: relative; z-index: 1; height: 100%; padding: 0 9px; min-width: 0;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.adm-mac-overlay-title {
  color: #ffffff; font-size: 12px; font-weight: 600; letter-spacing: -0.01em;
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
}
.adm-mac-bar-row.is-zero .adm-mac-overlay { padding-left: 14px; }
.adm-mac-bar-row.is-zero .adm-mac-overlay-title { color: #2b2d30; text-shadow: none; }
.adm-mac-bar-row.is-zero .adm-mac-fill { border-radius: 5px 0 0 5px; }
.adm-mac-overlay-tags { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }
.adm-mac-bar-val {
  font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace); font-variant-numeric: tabular-nums;
  font-size: 12.5px; font-weight: 700; color: #121212; min-width: 36px; text-align: right;
}

/* Flush Compact Data Drawer (<details>) */
.adm-data-drawer { border-top: 1px solid rgba(18, 18, 18, 0.07); background: linear-gradient(180deg, #f5f4f0 0%, #efeee9 100%); }
.adm-data-drawer > summary {
  padding: 6px 14px; font-size: 11.5px; font-weight: 600; color: #474a4f;
  cursor: pointer; list-style: none; display: flex; align-items: center; justify-content: space-between;
}
.adm-data-drawer--center > summary { justify-content: center; gap: 6px; }
.adm-data-drawer > summary:hover { background: rgba(18, 18, 18, 0.035); color: #121212; }
.adm-data-drawer > summary::after { content: '+ Expand'; font-weight: 500; color: #63666c; }
.adm-data-drawer--center > summary::after { content: '⌄'; font-size: 13px; }
.adm-data-drawer[open] > summary::after { content: '− Collapse'; }
.adm-data-drawer[open] > summary { border-bottom: 1px solid rgba(18, 18, 18, 0.07); }
.adm-data-drawer .adm-table-wrap { border: 0; border-radius: 0; box-shadow: none; }

/* Campaign Studio Split (Compact Master List + Machined Property Inspector) */
.adm-studio-grid { display: grid; grid-template-columns: 236px minmax(0, 1fr); gap: 12px; align-items: start; }
.adm-rail-top { padding: 8px 8px 4px; }
.adm-campaign-list { padding: 4px 6px 6px; display: flex; flex-direction: column; gap: 2px; max-height: 520px; overflow-y: auto; }
.adm-camp-card {
  appearance: none; width: 100%; text-align: left; border: 1px solid transparent; border-radius: var(--pts-r);
  background: transparent; padding: 7px 9px; cursor: pointer; font: inherit; color: #2b2d30;
  display: flex; flex-direction: column; gap: 2px;
  transition: background 130ms ease, border-color 130ms ease;
}
.adm-camp-card:hover { background: rgba(18, 18, 18, 0.04); }
.adm-camp-card.is-active {
  background: linear-gradient(180deg, #edf2fa 0%, #e4ebf6 100%);
  border-color: rgba(26, 61, 124, 0.22);
  color: #121212;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.8);
}
.adm-camp-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12.5px; font-weight: 600; }
.adm-camp-card-title { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.adm-camp-card-sub { display: flex; justify-content: space-between; font-size: 11px; color: #63666c; padding-left: 13px; }
.adm-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }

/* Soft Inspector Header — NO hard bottom border! */
.adm-inspector-head {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 9px 12px 2px;
}
.adm-studio-pane { padding: 9px 12px 12px; }
.adm-studio-pane[hidden] { display: none; }
.adm-inspector-form { display: flex; flex-direction: column; gap: 9px; }
.adm-inspector-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }

/* Compact Machined 2.5px Grouped Property Rows */
.adm-prop-group {
  background: linear-gradient(180deg, #f4f3ef 0%, #efeee9 100%);
  border: 1px solid rgba(18, 18, 18, 0.08);
  border-radius: var(--pts-r);
  overflow: hidden;
}
.adm-prop-row {
  display: grid; grid-template-columns: 78px minmax(0, 1fr); align-items: center; gap: 6px;
  padding: 5px 10px;
  border-bottom: 1px solid rgba(18, 18, 18, 0.055);
}
.adm-prop-row:last-child { border-bottom: 0; }
.adm-prop-row--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.adm-prop-row--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.adm-prop-pair { display: grid; grid-template-columns: 78px minmax(0, 1fr); align-items: center; gap: 6px; min-width: 0; }
.adm-prop-pair--stack { grid-template-columns: 1fr; gap: 3px; align-items: stretch; }
.adm-prop-label { font-size: 11.5px; font-weight: 500; color: #4a4d52; white-space: nowrap; }
.adm-prop-group input:not([type="checkbox"]),
.adm-prop-group select,
.adm-prop-group textarea {
  height: 26px; min-height: 26px; padding: 2px 8px; width: 100%; min-width: 0;
  border: 1px solid rgba(18, 18, 18, 0.15); border-radius: var(--pts-r-sm);
  background: linear-gradient(180deg, #faf9f6 0%, #ffffff 42%);
  color: #121212; font: inherit; font-size: 12px;
  box-shadow: inset 0 1px 2px rgba(18, 18, 18, 0.04);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.adm-prop-group select {
  background: linear-gradient(180deg, #ffffff 0%, #f2f1ed 100%);
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 1px rgba(18,18,18,0.06);
}
.adm-prop-group textarea { height: auto; min-height: 44px; padding: 4px 8px; resize: vertical; }
.adm-prop-group input:focus, .adm-prop-group select:focus, .adm-prop-group textarea:focus {
  outline: none; border-color: var(--pts-gentian);
  box-shadow: 0 0 0 2.5px rgba(26, 61, 124, 0.18);
}

/* Inline UTM Rule Pills */
.adm-rules-strip { margin-top: 9px; }
.adm-rule-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.adm-rule-pill {
  display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px;
  background: linear-gradient(180deg, #e7e6e0 0%, #dfded8 100%);
  border: 1px solid rgba(18, 18, 18, 0.08);
  color: #2b2d30; font-size: 11px;
  font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace);
}
.adm-rule-add-inputs { display: grid; grid-template-columns: 120px 1fr 1fr auto; gap: 6px; min-width: 0; }
.adm-copy-row { display: grid; grid-template-columns: 1fr auto; gap: 6px; min-width: 0; }
.adm-mono-input { font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace) !important; font-size: 11px !important; }
.adm-split-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }

/* Tracking Kit & QR */
.adm-kit-grid { display: grid; grid-template-columns: 1fr 188px; gap: 12px; align-items: start; }
.adm-qr-card {
  border-radius: var(--pts-r); border: 1px solid rgba(18,18,18,0.09); background: #f4f3ef;
  padding: 10px; display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.adm-qr-box { background: #ffffff; padding: 6px; border-radius: var(--pts-r); box-shadow: 0 1px 4px rgba(18,18,18,0.08); line-height: 0; }
.adm-pub-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
.adm-channels-section { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(18,18,18,0.07); }
.adm-channels-list { display: flex; flex-direction: column; gap: 6px; }
.adm-channel-card {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: var(--pts-r); background: #f4f3ef; border: 1px solid rgba(18,18,18,0.08);
}
.adm-result-panel {
  margin-top: 10px; padding: 10px 12px; border-radius: var(--pts-r);
  background: #f4f3ef; border: 1px solid rgba(18,18,18,0.12); font-size: 12px;
}
.adm-pre { margin: 6px 0 0; padding: 10px; border-radius: var(--pts-r); background: #141518; color: #ecebe7; font-family: var(--av-type-mono, monospace); font-size: 11px; overflow-x: auto; max-height: 220px; }
.adm-empty-box { padding: 16px; border-radius: var(--pts-r); background: #f4f3ef; border: 1px dashed rgba(18,18,18,0.18); color: #63666c; font-size: 12px; }
.adm-check-row { display: flex; flex-wrap: wrap; gap: 12px; }
.adm-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #1e2024; cursor: pointer; }
.adm-check input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--pts-gentian); }
.adm-danger-check { display: flex; align-items: flex-start; padding: 9px 10px; border-radius: var(--pts-r); border: 1px solid rgba(176,28,36,0.32); background: #fae8e9; }

/* Ultra-Compact Single-Row Glass KPI Ticker Ribbon (with hover/focus tooltip overlays!) */
.adm-kpi-grid {
  display: grid; grid-template-columns: repeat(8, minmax(0, 1fr));
  background: linear-gradient(180deg, #ffffff 0%, #f7f6f2 100%);
  border-radius: var(--pts-r); border: 1px solid rgba(18, 18, 18, 0.09);
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 2px rgba(18, 18, 18, 0.04), 0 5px 14px rgba(18, 18, 18, 0.04);
}
.adm-kpi {
  position: relative;
  padding: 7px 10px 6px;
  border-right: 1px solid rgba(18, 18, 18, 0.065);
  display: flex; flex-direction: column; justify-content: space-between; gap: 3px;
  min-width: 0; cursor: default;
  transition: background 140ms ease;
}
.adm-kpi:first-child { border-radius: var(--pts-r) 0 0 var(--pts-r); }
.adm-kpi:last-child { border-right: 0; border-radius: 0 var(--pts-r) var(--pts-r) 0; }
.adm-kpi:hover, .adm-kpi:focus-within { background: linear-gradient(180deg, #ffffff 0%, #efeee9 100%); }
.adm-kpi-title {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 10.5px; font-weight: 600; color: #56595f;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.adm-kpi-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.adm-kpi-body { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.adm-kpi-value { font-size: 15px; font-weight: 700; letter-spacing: -0.02em; color: #121212; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.adm-kpi-value--unavail { font-size: 11px; font-weight: 600; color: #7a7d82; }
.adm-spark { display: block; flex-shrink: 0; }
.adm-kpi-tip {
  position: absolute; left: 50%; top: calc(100% + 6px); transform: translateX(-50%);
  z-index: 40; pointer-events: none; opacity: 0; visibility: hidden;
  min-width: 170px; max-width: 220px; padding: 6px 9px; border-radius: var(--pts-r-sm);
  background: linear-gradient(180deg, #222428 0%, #121316 100%);
  color: #f4f3ef; font-size: 11px; line-height: 1.35; text-align: center;
  box-shadow: 0 8px 20px rgba(18, 18, 18, 0.28);
  transition: opacity 130ms ease, visibility 130ms ease;
}
.adm-kpi:hover .adm-kpi-tip, .adm-kpi:focus .adm-kpi-tip { opacity: 1; visibility: visible; }
.adm-kpi:first-child .adm-kpi-tip { left: 0; transform: none; text-align: left; }
.adm-kpi:last-child .adm-kpi-tip { left: auto; right: 0; transform: none; text-align: right; }

/* Charts (Trend, Centered Funnel, Paired Service Bars, Single-Row Traffic Bar) */
.adm-svg-chart { display: block; width: 100%; height: auto; overflow: visible; }
.adm-axis-label { font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace); font-size: 10px; fill: #63666c; }
.adm-chart-point { cursor: pointer; }
.adm-chart-point:hover circle, .adm-chart-point:focus circle { r: 5.5; stroke-width: 2.5; }
.adm-chart-empty { padding: 18px 12px; text-align: center; color: #63666c; font-size: 12px; }
.adm-swatch { display: inline-block; width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }

.adm-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.adm-funnel-chart { display: flex; flex-direction: column; gap: 5px; }
.adm-funnel-row { display: grid; grid-template-columns: 88px 1fr 78px; align-items: center; gap: 8px; }
.adm-funnel-label { font-size: 11.5px; font-weight: 500; color: #3a3d42; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.adm-funnel-center { display: flex; justify-content: center; align-items: center; }
.adm-funnel-pill { height: 11px; border-radius: var(--pts-r); box-shadow: inset 0 1px 0 rgba(255,255,255,0.28); }
.adm-funnel-stats { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: #121212; }
.adm-funnel-drop { color: #63666c; font-size: 10.5px; }

.adm-service-list { display: flex; flex-direction: column; gap: 10px; padding-top: 2px; }
.adm-service-row { display: grid; grid-template-columns: 128px 1fr auto; align-items: center; gap: 10px; }
.adm-service-name { display: flex; flex-direction: column; min-width: 0; }
.adm-service-name strong { font-size: 12px; font-weight: 600; color: #121212; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.adm-service-bar-cell { display: flex; align-items: center; }
.adm-service-track { width: 100%; height: 11px; border-radius: var(--pts-r); background: #e8e7e2; box-shadow: inset 0 1px 2px rgba(18,18,18,0.08); overflow: hidden; }
.adm-service-capsule { height: 100%; border-radius: var(--pts-r); overflow: hidden; display: flex; box-shadow: inset 0 1px 0 rgba(255,255,255,0.28); }
.adm-service-seg-inq { background: linear-gradient(90deg, #472860, #7b4ca1); height: 100%; }
.adm-service-seg-time { background: linear-gradient(90deg, #0b5a73, #1c92b8); height: 100%; }
.adm-rev-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 60px; height: 22px; padding: 0 8px;
  border-radius: 999px; font-size: 11px; font-weight: 700;
  font-family: var(--av-type-mono, ui-monospace, "SF Mono", Menlo, monospace);
  background: linear-gradient(180deg, #217354 0%, #144a36 100%); color: #ffffff;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.25), 0 1px 2px rgba(20,74,54,0.25);
}
.adm-rev-badge.is-zero { background: linear-gradient(180deg, #f0efea 0%, #e5e4de 100%); color: #4a4d52; box-shadow: none; }

.adm-traffic-inline { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 14px; }
.adm-seg-bar {
  display: flex; height: 12px; width: 100%; border-radius: var(--pts-r); overflow: hidden;
  background: #e5e4de; box-shadow: inset 0 1px 2px rgba(18,18,18,0.10);
}
.adm-seg--verified { background: linear-gradient(90deg, #124532, #237959); }
.adm-seg--unverified { background: linear-gradient(90deg, #995f00, #d99816); }
.adm-seg--excluded { background: linear-gradient(90deg, #96161d, #d42e37); }
.adm-traffic-counts { font-size: 11.5px; font-weight: 600; color: #2b2d30; white-space: nowrap; }
.adm-engagement-strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); border-bottom: 1px solid rgba(18,18,18,0.07); }
.adm-eng-tile { padding: 7px 12px; border-right: 1px solid rgba(18,18,18,0.06); }
.adm-eng-tile:last-child { border-right: 0; }
.adm-eng-tile span { display: block; font-size: 10px; font-weight: 600; text-transform: uppercase; color: #63666c; }
.adm-eng-tile strong { font-size: 14px; font-family: var(--av-type-mono, monospace); color: #121212; }

/* Responsive Accessible Tables (modern-web-guidance) */
.adm-table-wrap { width: 100%; overflow-x: auto; background: #ffffff; container-type: inline-size; }
.adm-table-wrap--flush { border-top: 1px solid rgba(18,18,18,0.07); }
.adm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.adm-table caption {
  text-align: left; padding: 6px 14px; font-weight: 600; font-size: 11.5px; color: #474a4f;
  background: #f5f4f0; border-bottom: 1px solid rgba(18,18,18,0.07);
}
.adm-table th, .adm-table td {
  padding: 7px 14px; border-bottom: 1px solid rgba(18,18,18,0.055);
  text-align: left; vertical-align: middle; font-variant-numeric: tabular-nums;
}
.adm-table thead th {
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em;
  color: #63666c; background: #ffffff; white-space: nowrap;
}
.adm-table tbody tr:hover { background: #f8f7f4; }
@container (width < 640px) {
  .adm-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .adm-table tr { display: block; border-bottom: 2px solid #dfded8; padding: 5px 0; }
  .adm-table td { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px solid #f0efea; }
  .adm-table td::before { content: attr(data-label); font-weight: 600; color: #63666c; font-size: 10.5px; text-transform: uppercase; }
}

/* Integrations Grid & Details */
.adm-int-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 12px; }
.adm-detail { padding: 12px 14px; }
.adm-hint-pill { display: inline-block; padding: 1px 7px; margin-right: 4px; border-radius: 999px; font-size: 10.5px; font-family: var(--av-type-mono, monospace); background: #ecebe6; color: #2b2d30; }

/* Native Modal <dialog> (modern-web-guidance) */
.adm-dialog {
  max-width: 480px; width: calc(100% - 28px);
  border: 1px solid rgba(18, 18, 18, 0.16); border-radius: var(--pts-r);
  padding: 18px 20px; background: linear-gradient(180deg, #ffffff 0%, #f9f8f5 100%); color: #121212;
  box-shadow: 0 24px 60px rgba(18, 18, 18, 0.28);
  overscroll-behavior: contain;
}
.adm-dialog::backdrop { background: rgba(18, 18, 18, 0.48); backdrop-filter: blur(3px); }
.adm-dialog-form { display: flex; flex-direction: column; gap: 11px; }
.adm-dialog-body { font-size: 12.5px; line-height: 1.45; }
.adm-dialog-list { margin: 6px 0 0; padding: 9px 12px; list-style: none; border-radius: var(--pts-r); background: #f4f3ef; border: 1px solid rgba(18,18,18,0.08); display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.adm-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; }

@media (max-width: 1240px) {
  .adm-kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .adm-kpi { border-bottom: 1px solid rgba(18, 18, 18, 0.065); border-radius: 0 !important; }
  .adm-kpi:nth-child(4n) { border-right: 0; }
  .adm-kpi:nth-last-child(-n+4) { border-bottom: 0; }
}
@media (max-width: 1040px) {
  .adm-two-col { grid-template-columns: 1fr; }
  .adm-studio-grid { grid-template-columns: 1fr; }
  .adm-prop-row--3 { grid-template-columns: 1fr; }
  .adm-prop-row--2 { grid-template-columns: 1fr; }
  .adm-rule-add-inputs { grid-template-columns: 1fr; }
}
@media (max-width: 760px) {
  .adm-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .adm-kpi { border-right: 1px solid rgba(18, 18, 18, 0.065); border-bottom: 1px solid rgba(18, 18, 18, 0.065); }
  .adm-kpi:nth-child(2n) { border-right: 0; }
  .adm-kpi:nth-last-child(-n+2) { border-bottom: 0; }
  .adm-shell { grid-template-columns: 1fr; max-width: 100%; overflow-x: clip; }
  .adm-sidebar { position: static; height: auto; border-right: 0; border-bottom: 1px solid rgba(18,18,18,0.09); min-width: 0; }
  .adm-nav { flex-direction: row; flex-wrap: wrap; }
  .adm-nav-item { width: auto; }
  .adm-sidebar-foot { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; }
  .adm-sidebar-foot .adm-seg-ctrl--full { width: auto; flex: 1 1 150px; }
  .adm-toolbar { padding: 8px 12px; }
  .adm-main { padding: 12px 12px 24px; }
  .adm-seg-ctrl { max-width: 100%; overflow-x: auto; }
  .adm-mac-overlay-tags { display: none; }
  .adm-traffic-inline { grid-template-columns: 1fr; gap: 6px; }
  .adm-engagement-strip { grid-template-columns: repeat(2, 1fr); }
  .adm-kit-grid { grid-template-columns: 1fr; }
}
`;

const ADMIN_JS = `(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const money = (cents) => {
    if (cents === null || cents === undefined || Number.isNaN(Number(cents))) return 'Unavailable';
    const n = Number(cents) / 100;
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: n >= 100 ? 0 : 2, maximumFractionDigits: n >= 100 ? 0 : 2 });
  };
  const intFmt = (n) => Number(n || 0).toLocaleString('en-US');

  const TAB_TITLES = {
    campaigns: 'Campaigns',
    performance: 'Performance',
    journeys: 'Journeys & Drafts',
    orders: 'Orders & Recovery',
    integrations: 'Integrations',
    connections: 'Connections'
  };

  // Human-readable display maps (JACQUES rule: never expose raw enum slugs to users)
  const CHANNEL_LABELS = {
    paid_search: 'Paid Search',
    paid_social: 'Paid Social',
    organic_social: 'Organic Social',
    content: 'Content / Guide',
    gbp: 'Google Business Profile',
    email: 'Email',
    referral: 'Partner / Referral',
    print_qr: 'Print / QR',
    meta: 'Meta Ads',
    google: 'Google Ads',
    google_ads: 'Google Ads',
    direct: 'Direct'
  };
  const CHANNEL_DEFAULTS = {
    paid_search: { utm_source: 'google', utm_medium: 'cpc' },
    paid_social: { utm_source: 'meta', utm_medium: 'paid_social' },
    organic_social: { utm_source: 'instagram', utm_medium: 'social' },
    content: { utm_source: 'autovos_guide', utm_medium: 'content' },
    gbp: { utm_source: 'google', utm_medium: 'organic_local' },
    email: { utm_source: 'newsletter', utm_medium: 'email' },
    referral: { utm_source: 'partner', utm_medium: 'referral' },
    print_qr: { utm_source: 'print', utm_medium: 'qr' }
  };
  const SERVICE_LABELS = {
    tint: 'Window Tint',
    ppf: 'Paint Protection Film',
    ceramic: 'Ceramic Coating',
    windshield: 'Windshield Protection',
    general: 'General Studio'
  };
  const TRAFFIC_LABELS = {
    verified: 'Verified Human',
    unverified: 'Unverified Human',
    suspected_automation: 'Suspected Automation',
    known_bot: 'Known Bot'
  };
  const STATUS_LABELS = {
    active: 'Active',
    draft: 'Draft',
    paused: 'Paused',
    archived: 'Archived',
    open: 'Open',
    paid: 'Paid',
    refunded: 'Refunded',
    partially_refunded: 'Partially Refunded',
    submitted: 'Submitted',
    discarded: 'Discarded',
    expired: 'Expired',
    manual: 'Manual',
    shopmonkey: 'Shopmonkey',
    manual_reconciled: 'Reconciled'
  };
  const RULE_PREFIX = {
    utm_campaign: 'utm_campaign',
    external_campaign_id: 'campaign_id',
    utm_source_medium: 'source/medium',
    landing_path: 'landing',
    referrer_host: 'referrer'
  };
  const JOB_LABELS = {
    email_notification: 'Inquiry Email',
    shopmonkey_lead: 'Shopmonkey Lead',
    ga4_mp: 'GA4 Measurement Protocol',
    meta_capi: 'Meta Conversions API',
    google_ads: 'Google Ads Conversions'
  };
  const PROVIDER_LABELS = {
    ga4: 'Google Analytics 4',
    meta: 'Meta Ads',
    google_ads: 'Google Ads',
    delivr: 'Delivr',
    shopmonkey: 'Shopmonkey',
    archive: 'R2 Cold Archive'
  };
  const OWNER_LABELS = { caleb: 'Caleb', makelark: 'MakeLark', david: 'David', autovos: 'Auto Vos' };
  const STAGE_LABELS = {
    visit: 'Site Visits',
    engaged: 'Engaged Visitors',
    form_start: 'Quote Form Started',
    draft_saved: 'Quote Draft Saved',
    inquiry_accepted: 'Inquiry Accepted',
    order_linked: 'Linked Shop Order',
    paid_job: 'Paid Job'
  };

  // Crisp tiny SVG glyphs for Bento KPI tiles
  const KPI_ICONS = {
    visits: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.6-2.5 2.5-3.8 5-3.8s4.4 1.3 5 3.8"/></svg>',
    drafts: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="2" width="10" height="12" rx="1.8"/><path d="M5.5 6h5M5.5 9h3.5"/></svg>',
    inquiries: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2.5 3.5h11v8H6l-3.5 2.5V3.5Z"/></svg>',
    spend: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="4" width="12" height="8" rx="1.6"/><path d="M2 7h12"/></svg>',
    revenue: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 2v12M10.5 4.8c0-1-1.1-1.6-2.5-1.6s-2.5.6-2.5 1.6c0 2.2 5 1.2 5 3.8 0 1.1-1.1 1.8-2.5 1.8s-2.5-.7-2.5-1.8"/></svg>',
    roas: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2.5 11.5 6 8l2.5 2 5-5.5"/><path d="M10.5 4.5h3v3"/></svg>',
    coverage: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6.5 9.5 9.5 6.5M5 11a2.5 2.5 0 0 1 0-3.5l1.5-1.5M11 5a2.5 2.5 0 0 1 0 3.5L9.5 10"/></svg>',
    time: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2.2 1.3"/></svg>'
  };

  const state = {
    days: 30,
    activeTab: 'campaigns',
    campaignMetric: 'inquiries',
    trendMetric: 'visits',
    channelFilter: 'all',
    studioPane: 'define',
    pubPlatform: 'meta',
    selectedCampaignId: '',
    selectedSessions: new Set(),
    overview: null,
    timeseries: null,
    attributedCampaigns: [],
    managedCampaigns: [],
    integrations: null,
    pendingPublish: null
  };

  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: options.body ? { 'content-type': 'application/json', ...(options.headers || {}) } : options.headers,
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || 'Request failed (' + res.status + ')');
    return data;
  }

  function showStatus(msg, kind = 'ok') {
    const el = $('#global-status');
    el.textContent = msg;
    el.className = 'adm-status ' + (kind === 'error' ? 'adm-status--error' : 'adm-status--ok');
    el.hidden = false;
  }

  // ==================== NAVIGATION ====================
  const loadConnections = (${wireConnections.toString()})({ api, showStatus });

  function activateTab(tabId) {
    state.activeTab = tabId;
    $('#toolbar-title').textContent = TAB_TITLES[tabId] || 'Dashboard';
    $('#toolbar-camp-metrics').hidden = tabId !== 'campaigns';
    $$('.adm-nav-item').forEach((btn) => {
      const on = btn.dataset.tab === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
    $$('.adm-panel').forEach((panel) => {
      panel.hidden = panel.id !== 'panel-' + tabId;
    });
    if (tabId === 'connections') void loadConnections();
    if (tabId === 'performance') renderPerformanceCharts();
    if (tabId === 'campaigns') renderCampaignComparison();
  }

  function activateStudioPane(paneId) {
    state.studioPane = paneId;
    $$('[data-studio-pane]').forEach((btn) => {
      const on = btn.dataset.studioPane === paneId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.adm-studio-pane').forEach((p) => {
      p.hidden = p.id !== 'studio-pane-' + paneId;
    });
  }

  // ==================== CAMPAIGNS VIEW ====================
  function combinedCampaignsForComparison() {
    const managed = state.managedCampaigns || [];
    const managedSlugs = new Set(managed.map((c) => String(c.utm_campaign || '').toLowerCase()));
    const unmapped = (state.attributedCampaigns || [])
      .filter((c) => !managedSlugs.has(String(c.utm_campaign || c.campaign_id || '').toLowerCase()))
      .map((c) => ({
        id: '',
        name: c.campaign_name || c.utm_campaign || c.campaign_id || 'Direct',
        channel_type: c.platform || 'direct',
        channel_label: CHANNEL_LABELS[c.platform] || c.platform || 'Direct',
        target_service: c.requested_service || 'general',
        metrics: {
          visits: c.visits,
          inquiries: c.inquiries,
          paid_jobs: c.paid_jobs,
          spend_cents: c.spend_cents,
          net_revenue_cents: c.net_revenue_cents,
          cac_cents: c.cac_cents,
          roas: c.roas,
          service_breakdown: c.requested_service ? { [c.requested_service]: c.inquiries } : {}
        }
      }));
    return [...managed, ...unmapped];
  }

  function renderCampaignComparison() {
    const combined = combinedCampaignsForComparison();
    if (window.AVCharts) {
      window.AVCharts.renderCampaignChart($('#campaign-comparison-chart'), combined, {
        metric: state.campaignMetric,
        selectedId: state.selectedCampaignId,
        onSelect: (id) => {
          if (id) selectManagedCampaign(id);
        }
      });
    }
    $('#campaigns-table-count').textContent = String(combined.length);
    const body = $('#campaigns-body');
    if (!combined.length) {
      body.innerHTML = '<tr><td colspan="10">No campaigns recorded in this window yet.</td></tr>';
      return;
    }
    body.innerHTML = combined
      .map((c) => {
        const m = c.metrics || {};
        const svcs = Object.keys(m.service_breakdown || {});
        const svcText = svcs.length
          ? svcs.map((s) => SERVICE_LABELS[s] || s).join(', ')
          : SERVICE_LABELS[c.target_service] || 'General Studio';
        return (
          '<tr>' +
            '<td data-label="Campaign"><strong>' + esc(c.name) + '</strong></td>' +
            '<td data-label="Channel">' + esc(c.channel_label || CHANNEL_LABELS[c.channel_type] || 'Direct') + '</td>' +
            '<td data-label="Service Scope">' + esc(svcText) + '</td>' +
            '<td data-label="Spend" class="adm-num">' + esc(money(m.spend_cents)) + '</td>' +
            '<td data-label="Visits" class="adm-num">' + intFmt(m.visits) + '</td>' +
            '<td data-label="Inquiries" class="adm-num">' + intFmt(m.inquiries) + '</td>' +
            '<td data-label="Paid Jobs" class="adm-num">' + intFmt(m.paid_jobs) + '</td>' +
            '<td data-label="Net Revenue" class="adm-num">' + esc(money(m.net_revenue_cents)) + '</td>' +
            '<td data-label="CAC" class="adm-num">' + esc(m.cac_cents !== null && m.cac_cents !== undefined ? money(m.cac_cents) : 'Unavailable') + '</td>' +
            '<td data-label="ROAS" class="adm-num">' + esc(m.roas !== null && m.roas !== undefined ? m.roas + 'x' : 'Unavailable') + '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function filterChannelGroup(channelType) {
    if (state.channelFilter === 'all') return true;
    if (state.channelFilter === 'paid') return ['paid_search', 'paid_social'].includes(channelType);
    if (state.channelFilter === 'organic') return ['organic_social', 'content', 'email'].includes(channelType);
    if (state.channelFilter === 'local') return ['gbp', 'referral', 'print_qr'].includes(channelType);
    return true;
  }

  function renderManagedCampaignRail() {
    const all = state.managedCampaigns || [];
    $('#nav-camp-count').textContent = String(all.length);
    const filtered = all.filter((c) => filterChannelGroup(c.channel_type));
    const list = $('#managed-campaign-list');
    if (!filtered.length) {
      list.innerHTML = '<div style="padding:14px 10px;color:#64748b;font-size:12px;">No campaigns match this filter.</div>';
      return;
    }
    list.innerHTML = filtered
      .map((c) => {
        const m = c.metrics || {};
        const chCol = window.AVCharts?.CHANNEL_COLORS?.[c.channel_type]?.main || '#2563eb';
        return (
          '<button type="button" class="adm-camp-card' + (c.id === state.selectedCampaignId ? ' is-active' : '') + '" data-select-camp="' + esc(c.id) + '">' +
            '<div class="adm-camp-card-top">' +
              '<span class="adm-camp-card-title"><i class="adm-dot" style="background:' + chCol + '"></i>' + esc(c.name) + '</span>' +
            '</div>' +
            '<div class="adm-camp-card-sub">' +
              '<span>' + esc(CHANNEL_LABELS[c.channel_type] || c.channel_type) + '</span>' +
              '<span class="adm-num">' + intFmt(m.inquiries) + ' inq · ' + esc(m.net_revenue_cents > 0 ? money(m.net_revenue_cents) : '$0') + '</span>' +
            '</div>' +
          '</button>'
        );
      })
      .join('');
    $$('[data-select-camp]', list).forEach((btn) => {
      btn.addEventListener('click', () => selectManagedCampaign(btn.dataset.selectCamp));
    });
  }

  function resetCampaignForm() {
    state.selectedCampaignId = '';
    $('#campaign-form').reset();
    $('#camp-id').value = '';
    $('#campaign-selected-status').textContent = 'New';
    $('#campaign-selected-status').className = 'adm-chip adm-chip--neutral';
    $('#campaign-rules-section').hidden = true;
    $('#kit-empty').hidden = false;
    $('#kit-content').hidden = true;
    $('#backfill-empty').hidden = false;
    $('#backfill-content').hidden = true;
    $('#publish-empty').hidden = false;
    $('#publish-content').hidden = true;
    $('#pub-preview-box').hidden = true;
    $('#backfill-result').hidden = true;
    renderManagedCampaignRail();
    renderCampaignComparison();
    activateStudioPane('define');
    $('#camp-name').focus();
  }

  async function selectManagedCampaign(id) {
    state.selectedCampaignId = id;
    renderManagedCampaignRail();
    renderCampaignComparison();
    try {
      const data = await api('/api/admin/managed-campaigns/' + encodeURIComponent(id) + '?days=' + state.days);
      const c = data.campaign;
      if (!c) return;
      $('#camp-id').value = c.id;
      $('#camp-name').value = c.name || '';
      $('#camp-channel').value = c.channel_type || 'paid_social';
      $('#camp-service').value = c.target_service || 'general';
      $('#camp-landing').value = c.landing_path || '/';
      $('#camp-status').value = c.status || 'active';
      $('#camp-budget').value = c.budget_cents ? (c.budget_cents / 100).toFixed(0) : '';
      $('#camp-manual-spend').value = c.manual_spend_cents ? (c.manual_spend_cents / 100).toFixed(2) : '';
      $('#camp-variant').value = c.page_variant || 'default';
      $('#camp-start').value = c.start_date || '';
      $('#camp-end').value = c.end_date || '';
      $('#camp-utm-source').value = c.utm_source || '';
      $('#camp-utm-medium').value = c.utm_medium || '';
      $('#camp-utm-campaign').value = c.utm_campaign || '';
      $('#camp-notes').value = c.notes || '';

      $('#campaign-selected-status').textContent = STATUS_LABELS[c.status] || c.status;
      $('#campaign-selected-status').className = 'adm-chip ' + (c.status === 'active' ? 'adm-chip--ok' : c.status === 'paused' ? 'adm-chip--warn' : 'adm-chip--neutral');

      // Compact inline UTM rule pills
      $('#campaign-rules-section').hidden = false;
      const basePills = [
        'utm_source=' + c.utm_source,
        'utm_medium=' + c.utm_medium,
        ...(c.rules || []).map((r) => (RULE_PREFIX[r.rule_type] || r.rule_type) + '=' + r.match_value)
      ];
      $('#campaign-rules-list').innerHTML = basePills.map((txt) => '<span class="adm-rule-pill">' + esc(txt) + '</span>').join('');

      // Tracking Kit & QR
      const kit = c.tracking_kit || {};
      $('#kit-empty').hidden = true;
      $('#kit-content').hidden = false;
      $('#kit-tracked-url').value = kit.tracked_url || '';
      $('#kit-meta-tags').value = kit.meta_url_tags || '';
      $('#kit-google-suffix').value = kit.google_final_url_suffix || '';
      if (window.AVCharts && kit.tracked_url) {
        $('#kit-qr-preview').innerHTML = window.AVCharts.renderQrSvgString(kit.tracked_url, { size: 156 });
      }

      // Backfill panel
      $('#backfill-empty').hidden = true;
      $('#backfill-content').hidden = false;
      $('#backfill-result').hidden = true;
      $('#bf-apply-btn').disabled = true;

      // Publish panel
      $('#publish-empty').hidden = true;
      $('#publish-content').hidden = false;
      $('#pub-preview-box').hidden = true;
      $('#pm-headline').value = c.name.slice(0, 120);
      $('#pm-budget').value = Math.max(5, Math.round((c.budget_cents || 3500) / 100));
      $('#pg-budget').value = Math.max(5, Math.round((c.budget_cents || 4000) / 100));
      const defaultPageId = state.integrations?.integrations?.meta?.config?.page_id || '';
      if (defaultPageId && !$('#pm-page-id').value) $('#pm-page-id').value = defaultPageId;
      renderPublishedChannels(c);
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }

  function renderPublishedChannels(campaign) {
    const box = $('#published-channels-list');
    const channels = campaign.channels || [];
    if (!channels.length) {
      box.innerHTML = '<p class="adm-muted">No ads pushed to Meta or Google Ads for this campaign yet.</p>';
      return;
    }
    box.innerHTML = channels
      .map((ch) => {
        const isActive = ch.status === 'active';
        const nextAction = isActive ? 'pause' : 'resume';
        const nextLabel = isActive ? 'Pause' : 'Resume';
        return (
          '<div class="adm-channel-card">' +
            '<div>' +
              '<strong>' + esc(CHANNEL_LABELS[ch.platform] || ch.platform) + '</strong> ' +
              '<span class="adm-chip ' + (isActive ? 'adm-chip--ok' : 'adm-chip--warn') + '">' + esc(STATUS_LABELS[ch.status] || ch.status) + '</span>' +
              '<div class="adm-muted">ID <code>' + esc(ch.external_campaign_id) + '</code> · ' + esc(money(ch.daily_budget_cents)) + '/day</div>' +
            '</div>' +
            '<div class="adm-inspector-actions">' +
              (ch.external_url ? '<a class="adm-btn" href="' + esc(ch.external_url) + '" target="_blank" rel="noopener noreferrer">Open</a>' : '') +
              '<button type="button" class="adm-btn" data-ch-action="' + nextAction + '" data-ch-id="' + esc(ch.id) + '">' + nextLabel + '</button>' +
            '</div>' +
          '</div>'
        );
      })
      .join('');
    $$('[data-ch-action]', box).forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(
            '/api/admin/managed-campaigns/' + encodeURIComponent(campaign.id) + '/channels/' + encodeURIComponent(btn.dataset.chId) + '/status',
            { method: 'POST', body: JSON.stringify({ action: btn.dataset.chAction }) }
          );
          showStatus('Remote status updated to ' + (STATUS_LABELS[res.channel_status] || res.channel_status) + '.');
          await selectManagedCampaign(campaign.id);
        } catch (err) {
          showStatus(err.message, 'error');
        }
      });
    });
  }

  function gatherPublishPayload(platform) {
    if (platform === 'meta') {
      const f = $('#pub-meta-form');
      const platforms = [];
      if (f.placement_fb.checked) platforms.push('facebook');
      if (f.placement_ig.checked) platforms.push('instagram');
      return {
        platform: 'meta',
        objective: f.objective.value,
        daily_budget_cents: Math.round(Number(f.daily_budget_dollars.value || 35) * 100),
        targeting: {
          latitude: 38.8339,
          longitude: -104.8214,
          radius_miles: Number(f.radius_miles.value || 25),
          age_min: Number(f.age_min.value || 25),
          age_max: Number(f.age_max.value || 65),
          interests: f.interests.value.split(',').map((s) => s.trim()).filter(Boolean),
          publisher_platforms: platforms.length ? platforms : ['facebook', 'instagram']
        },
        creative: {
          page_id: f.page_id.value.trim(),
          primary_text: f.primary_text.value.trim(),
          headline: f.headline.value.trim(),
          description: f.description.value.trim(),
          call_to_action: f.call_to_action.value,
          image_url: f.image_url.value
        }
      };
    }
    const f = $('#pub-google-form');
    const keywords = f.keywords.value
      .split(/\\r?\\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [text, match] = line.split('|').map((s) => s.trim());
        return { text, match_type: ['EXACT', 'PHRASE', 'BROAD'].includes(match) ? match : 'PHRASE' };
      });
    return {
      platform: 'google_ads',
      advertising_channel: f.advertising_channel.value,
      daily_budget_cents: Math.round(Number(f.daily_budget_dollars.value || 40) * 100),
      targeting: {
        latitude: 38.8339,
        longitude: -104.8214,
        radius_miles: Number(f.radius_miles.value || 25),
        cpc_bid_cents: Math.round(Number(f.cpc_bid_dollars.value || 3.5) * 100),
        keywords,
        negative_keywords: f.negative_keywords.value.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean)
      },
      creative: {
        headlines: f.headlines.value.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean),
        descriptions: f.descriptions.value.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean),
        path1: f.path1.value.trim(),
        path2: f.path2.value.trim()
      }
    };
  }

  async function runDryRunPublish(platform) {
    if (!state.selectedCampaignId) return;
    try {
      const payload = { ...gatherPublishPayload(platform), dry_run: true };
      const res = await api('/api/admin/managed-campaigns/' + encodeURIComponent(state.selectedCampaignId) + '/publish', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const box = $('#pub-preview-box');
      box.hidden = false;
      box.innerHTML =
        '<strong>Dry-Run Payload Verified (' + esc(CHANNEL_LABELS[platform] || platform) + ')</strong>' +
        '<pre class="adm-pre">' + esc(JSON.stringify(res.spec, null, 2)) + '</pre>';
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }

  function openPublishDialog(platform) {
    if (!state.selectedCampaignId) return;
    const payload = gatherPublishPayload(platform);
    state.pendingPublish = {
      campaignId: state.selectedCampaignId,
      platform,
      payload,
      transactionId: crypto.randomUUID()
    };
    $('#pub-confirm-live').checked = false;
    $('#publish-confirm').textContent = 'Push Campaign (Paused)';
    $('#publish-dialog-summary').innerHTML =
      '<p>Review parameters before pushing to <strong>' + esc(CHANNEL_LABELS[platform] || platform) + '</strong>:</p>' +
      '<ul class="adm-dialog-list">' +
        '<li><strong>Daily Budget:</strong> ' + esc(money(payload.daily_budget_cents)) + '/day</li>' +
        '<li><strong>Geo Target:</strong> ' + intFmt(payload.targeting.radius_miles) + ' mi around Colorado Springs</li>' +
        '<li><strong>Headline:</strong> ' + esc(platform === 'meta' ? payload.creative.headline : (payload.creative.headlines || [])[0] || '') + '</li>' +
        '<li><strong>Tracking:</strong> Auto Vos UTM &amp; Click-ID parameters attached automatically</li>' +
      '</ul>';
    $('#publish-dialog').showModal();
  }

  // ==================== PERFORMANCE VIEW ====================
  function renderPerformanceOverview() {
    const ov = state.overview;
    if (!ov) return;
    const m = ov.metrics;
    const series = state.timeseries?.series || [];
    const spark = (fn, stroke) => (window.AVCharts ? window.AVCharts.renderSparklineSvg(series.map(fn), { width: 42, height: 16, stroke }) : '');

    const cards = [
      {
        label: 'Visits',
        color: '#1a3d7c',
        val: intFmt(m.visits.human),
        tip: intFmt(m.visits.verified) + ' verified human · ' + intFmt(m.visits.excluded_bots_and_automation) + ' excluded bots',
        svg: spark((r) => r.visits, '#1a3d7c')
      },
      {
        label: 'Drafts',
        color: '#ad6d00',
        val: intFmt(m.drafts.created),
        tip: intFmt(m.drafts.submitted) + ' submitted · ' + intFmt(m.drafts.abandoned) + ' open or abandoned',
        svg: spark((r) => r.drafts, '#ad6d00')
      },
      {
        label: 'Inquiries',
        color: '#53306e',
        val: intFmt(m.inquiries.accepted),
        tip: 'Verified quote requests accepted in window',
        svg: spark((r) => r.inquiries, '#53306e')
      },
      {
        label: 'Ad Spend',
        color: '#ad6d00',
        val: m.campaign_spend.available ? money(m.campaign_spend.spend_cents) : 'N/A',
        unavail: !m.campaign_spend.available,
        tip: m.campaign_spend.available
          ? intFmt(m.campaign_spend.clicks) + ' clicks · ' + intFmt(m.campaign_spend.impressions) + ' impressions'
          : 'Connect Meta or Google Ads spend sync',
        svg: m.campaign_spend.available ? spark((r) => r.spend_cents, '#ad6d00') : ''
      },
      {
        label: 'Revenue',
        color: '#16523c',
        val: m.paid_jobs.available ? money(m.paid_jobs.net_revenue_cents) : 'N/A',
        unavail: !m.paid_jobs.available,
        tip: m.paid_jobs.available
          ? intFmt(m.paid_jobs.count) + ' paid jobs · ' + money(m.paid_jobs.refund_cents) + ' refunds'
          : 'Enable Shopmonkey Manual or Connected mode',
        svg: m.paid_jobs.available ? spark((r) => r.net_revenue_cents, '#16523c') : ''
      },
      {
        label: 'ROAS',
        color: '#16523c',
        val: m.roas.available ? m.roas.ratio + 'x' : 'N/A',
        unavail: !m.roas.available,
        tip: m.paid_media_cac.available
          ? 'Paid media CAC: ' + money(m.paid_media_cac.value_cents)
          : 'Requires connected ad spend and attributed paid jobs',
        svg: m.paid_jobs.available ? spark((r) => r.paid_jobs, '#16523c') : ''
      },
      {
        label: 'Link Rate',
        color: '#1a3d7c',
        val: m.order_link_coverage.available ? Math.round(m.order_link_coverage.ratio * 100) + '%' : 'N/A',
        unavail: !m.order_link_coverage.available,
        tip: m.order_link_coverage.available
          ? m.order_link_coverage.linked + ' of ' + m.order_link_coverage.total + ' inquiries linked to shop orders'
          : 'Enable Shopmonkey revenue tracking',
        svg: spark((r) => r.inquiries, '#1a3d7c')
      },
      {
        label: 'Active Time',
        color: '#0d6885',
        val: intFmt(Math.round(Number(m.visits.active_time_ms || 0) / 60000)) + 'm',
        tip: intFmt(ov.engagement?.cta_clicks || 0) + ' quote CTA clicks · ' + intFmt(ov.engagement?.phone_taps || 0) + ' phone taps',
        svg: spark((r) => r.page_views, '#0d6885')
      }
    ];

    $('#kpi-grid').innerHTML = cards
      .map(
        (c) =>
          '<div class="adm-kpi" tabindex="0">' +
            '<span class="adm-kpi-title"><i class="adm-kpi-dot" style="background:' + c.color + '"></i>' + esc(c.label) + '</span>' +
            '<div class="adm-kpi-body">' +
              '<span class="adm-kpi-value ' + (c.unavail ? 'adm-kpi-value--unavail' : '') + '">' + esc(c.val) + '</span>' +
              c.svg +
            '</div>' +
            '<span class="adm-kpi-tip" role="tooltip">' + esc(c.tip) + '</span>' +
          '</div>'
      )
      .join('');

    const eng = ov.engagement || {};
    const engItems = [
      ['Quote CTAs', eng.cta_clicks],
      ['Phone Taps', eng.phone_taps],
      ['Address Views', eng.address_views],
      ['Map Opens', eng.map_opens],
      ['Directions', eng.directions_clicks],
      ['Form Starts', eng.form_starts]
    ];
    $('#engagement-strip').innerHTML = engItems
      .map(([k, v]) => '<div class="adm-eng-tile"><span>' + esc(k) + '</span><strong>' + intFmt(v) + '</strong></div>')
      .join('');

    $('#funnel-body').innerHTML = (ov.funnel || [])
      .map(
        (s) =>
          '<tr>' +
            '<td data-label="Stage">' + esc(STAGE_LABELS[s.stage] || s.stage) + '</td>' +
            '<td data-label="Count" class="adm-num">' + intFmt(s.count) + '</td>' +
            '<td data-label="Step Conversion" class="adm-num">' + Math.round((s.step_rate || 0) * 100) + '%</td>' +
            '<td data-label="Drop-Off" class="adm-num">' + intFmt(s.drop_off) + '</td>' +
          '</tr>'
      )
      .join('');

    $('#traffic-body').innerHTML =
      '<tr><td data-label="Segment">Verified Human Sessions</td><td data-label="Sessions / Views" class="adm-num">' + intFmt(m.visits.verified) + '</td><td data-label="Included">Yes (All metrics &amp; Delivr eligible)</td></tr>' +
      '<tr><td data-label="Segment">Unverified Human Sessions</td><td data-label="Sessions / Views" class="adm-num">' + intFmt(m.visits.unverified) + '</td><td data-label="Included">Yes (Excluded from Delivr)</td></tr>' +
      '<tr><td data-label="Segment">Excluded Bots &amp; Automation</td><td data-label="Sessions / Views" class="adm-num">' + intFmt(m.visits.excluded_bots_and_automation) + '</td><td data-label="Included">Excluded from conversion metrics</td></tr>';
  }

  function renderPerformanceCharts() {
    if (!window.AVCharts) return;
    const series = state.timeseries?.series || [];
    const topics = state.timeseries?.service_topics || [];
    window.AVCharts.renderTrendChart($('#trend-chart-stage'), series, { metric: state.trendMetric, readoutEl: $('#trend-live-pill') });
    window.AVCharts.renderFunnelChart($('#funnel-chart-stage'), state.overview?.funnel || []);
    window.AVCharts.renderServiceTopicChart($('#service-chart-stage'), topics);
    window.AVCharts.renderTrafficBar($('#traffic-chart-stage'), state.overview?.metrics?.visits || {});

    $('#trend-table-count').textContent = String(series.length);
    $('#trend-body').innerHTML = series
      .slice()
      .reverse()
      .map(
        (r) =>
          '<tr>' +
            '<td data-label="Date" class="adm-num">' + esc(r.stat_date) + '</td>' +
            '<td data-label="Visits" class="adm-num">' + intFmt(r.visits) + '</td>' +
            '<td data-label="Verified Visits" class="adm-num">' + intFmt(r.verified_visits) + '</td>' +
            '<td data-label="Drafts" class="adm-num">' + intFmt(r.drafts) + '</td>' +
            '<td data-label="Inquiries" class="adm-num">' + intFmt(r.inquiries) + '</td>' +
            '<td data-label="Paid Jobs" class="adm-num">' + intFmt(r.paid_jobs) + '</td>' +
            '<td data-label="Net Revenue" class="adm-num">' + esc(money(r.net_revenue_cents)) + '</td>' +
            '<td data-label="Ad Spend" class="adm-num">' + esc(money(r.spend_cents)) + '</td>' +
          '</tr>'
      )
      .join('');

    $('#service-table-count').textContent = String(topics.length);
    $('#service-body').innerHTML = topics.length
      ? topics
          .map(
            (r) =>
              '<tr>' +
                '<td data-label="Service"><strong>' + esc(SERVICE_LABELS[r.service_topic] || r.service_topic) + '</strong></td>' +
                '<td data-label="Views" class="adm-num">' + intFmt(r.page_views) + '</td>' +
                '<td data-label="Active Time" class="adm-num">' + Math.round(Number(r.active_time_ms || 0) / 60000) + ' min</td>' +
                '<td data-label="Quote Clicks" class="adm-num">' + intFmt(r.cta_clicks) + '</td>' +
                '<td data-label="Inquiries" class="adm-num">' + intFmt(r.inquiries) + '</td>' +
                '<td data-label="Net Revenue" class="adm-num">' + esc(money(r.net_revenue_cents)) + '</td>' +
              '</tr>'
          )
          .join('')
      : '<tr><td colspan="6">No service engagement recorded yet.</td></tr>';
  }

  // ==================== JOURNEYS, ORDERS & INTEGRATIONS ====================
  function renderJourneys(rows) {
    const body = $('#journeys-body');
    state.selectedSessions.clear();
    $('#open-delivr-buy').disabled = true;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="8">No visitor sessions recorded yet.</td></tr>';
      return;
    }
    body.innerHTML = rows
      .map((j) => {
        const buyable = j.delivr_status === 'captured';
        return (
          '<tr>' +
            '<td data-label="Select"><input type="checkbox" class="j-sel" value="' + esc(j.session_id) + '" ' + (buyable ? '' : 'disabled') + ' aria-label="Select session for Delivr purchase"></td>' +
            '<td data-label="Session"><button type="button" class="adm-btn" data-inspect="' + esc(j.session_id) + '">' + esc(j.session_id.slice(0, 10)) + '</button></td>' +
            '<td data-label="Traffic Quality">' + esc(TRAFFIC_LABELS[j.traffic_class] || j.traffic_class) + '</td>' +
            '<td data-label="Events" class="adm-num">' + intFmt(j.event_count) + '</td>' +
            '<td data-label="Draft">' + esc(j.draft_status ? STATUS_LABELS[j.draft_status] || j.draft_status : 'None') + '</td>' +
            '<td data-label="Inquiry">' + esc(j.inquiry_service ? SERVICE_LABELS[j.inquiry_service] || j.inquiry_service : 'None') + '</td>' +
            '<td data-label="Delivr Status">' + esc(j.delivr_label) + '</td>' +
            '<td data-label="Last Seen" class="adm-num">' + esc((j.last_seen_at || '').slice(0, 16).replace('T', ' ')) + '</td>' +
          '</tr>'
        );
      })
      .join('');

    $$('.j-sel', body).forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedSessions.add(cb.value);
        else state.selectedSessions.delete(cb.value);
        $('#open-delivr-buy').disabled = state.selectedSessions.size === 0;
      });
    });
    $$('[data-inspect]', body).forEach((btn) => {
      btn.addEventListener('click', () => inspectJourney(btn.dataset.inspect));
    });
  }

  async function inspectJourney(id) {
    try {
      const d = await api('/api/admin/journeys/' + encodeURIComponent(id));
      const box = $('#journey-detail');
      box.hidden = false;
      box.innerHTML =
        '<span class="adm-card-title">Journey Timeline · ' + esc(id.slice(0, 12)) + '</span>' +
        '<p class="adm-muted" style="margin-top:4px;">Traffic Quality: <strong>' + esc(TRAFFIC_LABELS[d.session.traffic_class] || d.session.traffic_class) + '</strong> · Delivr: <strong>' + esc(d.session.delivr_label) + '</strong> · Touches: ' + d.touches.length + ' · Events: ' + d.events.length + '</p>' +
        '<p style="margin:6px 0 0;"><strong>Inquiries:</strong> ' + (d.inquiries.length ? d.inquiries.map((i) => esc((SERVICE_LABELS[i.service] || i.service) + ' (' + i.name + ')')).join(', ') : 'None') + '</p>' +
        '<p style="margin:4px 0 0;"><strong>Touches:</strong> ' + (d.touches.length ? d.touches.map((t) => esc((CHANNEL_LABELS[t.platform] || t.platform) + ' / ' + (t.utm_campaign || 'direct') + ' → ' + t.landing_path)).join(' · ') : 'Direct') + '</p>';
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }

  function renderOrders(orders) {
    const body = $('#orders-body');
    if (!orders.length) {
      body.innerHTML = '<tr><td colspan="7">No linked orders yet. Enable Shopmonkey Manual or Connected mode in Integrations.</td></tr>';
      return;
    }
    body.innerHTML = orders
      .map(
        (o) =>
          '<tr>' +
            '<td data-label="Order ID" class="adm-num"><code>' + esc(o.id.slice(0, 12)) + '</code></td>' +
            '<td data-label="Source">' + esc(STATUS_LABELS[o.external_source] || o.external_source) + '</td>' +
            '<td data-label="External Ref">' + esc(o.external_order_id || 'None') + '</td>' +
            '<td data-label="Customer">' + esc(o.customer_name || 'Unassigned') + '</td>' +
            '<td data-label="Service">' + esc(SERVICE_LABELS[o.service] || o.service) + '</td>' +
            '<td data-label="Status">' + esc(STATUS_LABELS[o.status] || o.status) + '</td>' +
            '<td data-label="Net Revenue" class="adm-num">' + esc(money(o.net_cents)) + '</td>' +
          '</tr>'
      )
      .join('');
  }

  function hintHtml(hints) {
    const entries = Object.entries(hints || {});
    if (!entries.length) return '<span class="adm-muted">No secrets stored</span>';
    return entries.map(([k, v]) => '<span class="adm-hint-pill">' + esc(k) + ': ' + esc(v) + '</span>').join('');
  }

  function renderIntegrations(data) {
    state.integrations = data;
    const i = data.integrations || {};
    const dlv = data.delivr || {};
    const grid = $('#integrations-grid');

    grid.innerHTML =
      '<form class="adm-card-glass adm-card-body adm-inspector-form" data-provider="meta" novalidate>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;"><span class="adm-card-title">Meta Pixel, CAPI &amp; Marketing API</span><label class="adm-check"><input type="checkbox" name="enabled" ' + (i.meta?.enabled ? 'checked' : '') + '> Enabled</label></div>' +
        '<div>' + hintHtml(i.meta?.secret_hints) + '</div>' +
        '<div class="adm-prop-group">' +
          '<div class="adm-prop-row"><label for="meta-pixel" class="adm-prop-label">Pixel ID</label><input id="meta-pixel" name="pixel_id" value="' + esc(i.meta?.config?.pixel_id || '') + '"></div>' +
          '<div class="adm-prop-row"><label for="meta-acct" class="adm-prop-label">Ad Account</label><input id="meta-acct" name="ad_account_id" placeholder="act_1234567890" value="' + esc(i.meta?.config?.ad_account_id || '') + '"></div>' +
          '<div class="adm-prop-row"><label for="meta-page" class="adm-prop-label">FB Page ID</label><input id="meta-page" name="page_id" placeholder="Optional — for ad publishing only" value="' + esc(i.meta?.config?.page_id || '') + '"></div>' +
          '<div class="adm-prop-row"><label for="meta-token" class="adm-prop-label">User Token</label><input id="meta-token" name="secret_access_token" type="password" autocomplete="off" placeholder="Leave blank to keep stored"></div>' +
        '</div>' +
        '<div class="adm-check-row"><label class="adm-check"><input type="checkbox" name="spend_import_enabled" ' + (i.meta?.config?.spend_import_enabled ? 'checked' : '') + '> Spend sync</label><label class="adm-check"><input type="checkbox" name="capi_enabled" ' + (i.meta?.config?.capi_enabled ? 'checked' : '') + '> CAPI</label></div>' +
        '<div class="adm-inspector-actions"><button type="submit" class="adm-btn adm-btn--blue">Save Meta</button></div>' +
      '</form>' +

      '<form class="adm-card-glass adm-card-body adm-inspector-form" data-provider="google_ads" novalidate>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;"><span class="adm-card-title">Google Ads API</span><label class="adm-check"><input type="checkbox" name="enabled" ' + (i.google_ads?.enabled ? 'checked' : '') + '> Enabled</label></div>' +
        '<div>' + hintHtml(i.google_ads?.secret_hints) + '</div>' +
        '<div class="adm-prop-group">' +
          '<div class="adm-prop-row"><label for="gads-cid" class="adm-prop-label">Customer ID</label><input id="gads-cid" name="customer_id" placeholder="123-456-7890" value="' + esc(i.google_ads?.config?.customer_id || '') + '"></div>' +
          '<div class="adm-prop-row"><label for="gads-dev" class="adm-prop-label">Dev Token</label><input id="gads-dev" name="secret_developer_token" type="password" autocomplete="off"></div>' +
          '<div class="adm-prop-row"><label for="gads-tok" class="adm-prop-label">OAuth Token</label><input id="gads-tok" name="secret_access_token" type="password" autocomplete="off"></div>' +
        '</div>' +
        '<div class="adm-check-row"><label class="adm-check"><input type="checkbox" name="spend_import_enabled" ' + (i.google_ads?.config?.spend_import_enabled ? 'checked' : '') + '> Spend sync</label><label class="adm-check"><input type="checkbox" name="conversions_enabled" ' + (i.google_ads?.config?.conversions_enabled ? 'checked' : '') + '> Conversions</label></div>' +
        '<div class="adm-inspector-actions"><button type="submit" class="adm-btn adm-btn--blue">Save Google Ads</button></div>' +
      '</form>' +

      '<form class="adm-card-glass adm-card-body adm-inspector-form" data-provider="ga4" novalidate>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;"><span class="adm-card-title">Google Analytics 4</span><label class="adm-check"><input type="checkbox" name="enabled" ' + (i.ga4?.enabled ? 'checked' : '') + '> Enabled</label></div>' +
        '<div>' + hintHtml(i.ga4?.secret_hints) + '</div>' +
        '<div class="adm-prop-group">' +
          '<div class="adm-prop-row"><label for="ga4-mid" class="adm-prop-label">Measure ID</label><input id="ga4-mid" name="measurement_id" placeholder="G-XXXXXXXXXX" value="' + esc(i.ga4?.config?.measurement_id || '') + '"></div>' +
          '<div class="adm-prop-row"><label for="ga4-secret" class="adm-prop-label">API Secret</label><input id="ga4-secret" name="secret_api_secret" type="password" autocomplete="off"></div>' +
        '</div>' +
        '<div class="adm-check-row"><label class="adm-check"><input type="checkbox" name="client_enabled" ' + (i.ga4?.config?.client_enabled ? 'checked' : '') + '> Client tag</label><label class="adm-check"><input type="checkbox" name="mp_enabled" ' + (i.ga4?.config?.mp_enabled ? 'checked' : '') + '> Measurement Protocol</label></div>' +
        '<div class="adm-inspector-actions"><button type="submit" class="adm-btn adm-btn--blue">Save GA4</button></div>' +
      '</form>' +

      '<form class="adm-card-glass adm-card-body adm-inspector-form" data-provider="shopmonkey" novalidate>' +
        '<span class="adm-card-title">Shopmonkey Revenue Modes</span>' +
        '<div>' + hintHtml(i.shopmonkey?.secret_hints) + '</div>' +
        '<div class="adm-prop-group">' +
          '<div class="adm-prop-row"><label for="sm-mode" class="adm-prop-label">Mode</label><select id="sm-mode" name="mode">' +
            '<option value="off" ' + (i.shopmonkey?.mode === 'off' ? 'selected' : '') + '>Off</option>' +
            '<option value="manual" ' + (i.shopmonkey?.mode === 'manual' ? 'selected' : '') + '>Manual</option>' +
            '<option value="connected" ' + (i.shopmonkey?.mode === 'connected' ? 'selected' : '') + '>Connected</option>' +
          '</select></div>' +
          '<div class="adm-prop-row"><label for="sm-api" class="adm-prop-label">API Token</label><input id="sm-api" name="secret_api_token" type="password" autocomplete="off"></div>' +
          '<div class="adm-prop-row"><label for="sm-wh" class="adm-prop-label">Webhook Key</label><input id="sm-wh" name="secret_webhook_secret" type="password" autocomplete="off"></div>' +
        '</div>' +
        '<div class="adm-inspector-actions"><button type="submit" class="adm-btn adm-btn--blue">Save Shopmonkey</button></div>' +
      '</form>' +

      '<form class="adm-card-glass adm-card-body adm-inspector-form" data-provider="delivr" novalidate>' +
        '<span class="adm-card-title">Delivr Resolution Engine</span>' +
        '<p class="adm-muted">Budget: ' + esc(money(dlv.budget?.spent_cents || 0)) + ' / ' + esc(money(dlv.budget?.monthly_cap_cents || 0)) + ' · Owner: ' + esc(OWNER_LABELS[dlv.project_owner] || dlv.project_owner || 'Caleb') + '</p>' +
        '<div class="adm-prop-group">' +
          '<div class="adm-prop-row"><label for="dlv-mode" class="adm-prop-label">Mode</label><select id="dlv-mode" name="mode">' +
            '<option value="off" ' + (dlv.mode === 'off' ? 'selected' : '') + '>Off ($0 spend)</option>' +
            '<option value="capture_only" ' + (dlv.mode === 'capture_only' ? 'selected' : '') + '>Capture Only</option>' +
            '<option value="assisted_purchase" ' + (dlv.mode === 'assisted_purchase' ? 'selected' : '') + '>Assisted Purchase</option>' +
          '</select></div>' +
          '<div class="adm-prop-row adm-prop-row--2">' +
            '<div class="adm-prop-pair"><label for="dlv-cap" class="adm-prop-label">Cap ($)</label><input id="dlv-cap" name="monthly_cap_dollars" type="number" step="1" min="0" value="' + ((dlv.budget?.monthly_cap_cents || 0) / 100).toFixed(0) + '"></div>' +
            '<div class="adm-prop-pair"><label for="dlv-unit" class="adm-prop-label">Unit ($)</label><input id="dlv-unit" name="unit_cost_dollars" type="number" step="0.01" min="0" value="' + ((dlv.budget?.unit_cost_cents || 50) / 100).toFixed(2) + '"></div>' +
          '</div>' +
          '<div class="adm-prop-row"><label for="dlv-key" class="adm-prop-label">API Key</label><input id="dlv-key" name="secret_api_key" type="password" autocomplete="off"></div>' +
        '</div>' +
        '<label class="adm-check"><input type="checkbox" name="purchase_enabled" ' + (dlv.budget?.purchase_enabled ? 'checked' : '') + '> Allow confirmed purchases</label>' +
        '<div class="adm-inspector-actions"><button type="submit" class="adm-btn adm-btn--blue">Save Delivr</button></div>' +
      '</form>';

    $$('form[data-provider]', grid).forEach((form) => {
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const provider = form.dataset.provider;
        const fd = new FormData(form);
        const body = { config: {}, secrets: {} };
        for (const [k, v] of fd.entries()) {
          if (k.startsWith('secret_')) {
            if (String(v).trim()) body.secrets[k.slice(7)] = String(v).trim();
          } else if (k === 'mode') body.mode = String(v);
          else if (k === 'monthly_cap_dollars') body.monthly_cap_cents = Math.round(Number(v || 0) * 100);
          else if (k === 'unit_cost_dollars') body.unit_cost_cents = Math.round(Number(v || 0) * 100);
          else if (!['enabled', 'purchase_enabled', 'client_enabled', 'mp_enabled', 'spend_import_enabled', 'capi_enabled', 'conversions_enabled'].includes(k)) {
            body.config[k] = String(v).trim();
          }
        }
        if (form.querySelector('[name="enabled"]')) body.enabled = form.querySelector('[name="enabled"]').checked;
        if (form.querySelector('[name="purchase_enabled"]')) body.purchase_enabled = form.querySelector('[name="purchase_enabled"]').checked;
        for (const flag of ['client_enabled', 'mp_enabled', 'spend_import_enabled', 'capi_enabled', 'conversions_enabled']) {
          const el = form.querySelector('[name="' + flag + '"]');
          if (el) body.config[flag] = el.checked;
        }
        if (!Object.keys(body.secrets).length) delete body.secrets;
        try {
          await api('/api/admin/integrations/' + provider, { method: 'POST', body: JSON.stringify(body) });
          showStatus('Saved ' + (PROVIDER_LABELS[provider] || provider) + ' settings.');
          await loadAll();
        } catch (err) {
          showStatus(err.message, 'error');
        }
      });
    });
  }

  function renderFailures(syncFailures) {
    const jobs = syncFailures?.failed_outbound_jobs || [];
    const runs = syncFailures?.failed_sync_runs || [];
    const box = $('#failures-box');
    if (!jobs.length && !runs.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML =
      '<div class="adm-card-glass adm-card-body">' +
        '<span class="adm-card-title">Sync Failures &amp; Retry Queue</span>' +
        '<ul style="margin:6px 0 0;padding-left:18px;font-size:12px;">' +
          jobs.map((j) => '<li>' + esc(JOB_LABELS[j.job_type] || j.job_type) + ' · ' + esc(j.last_error || j.status) + ' (' + intFmt(j.attempts) + ' attempts)</li>').join('') +
          runs.map((r) => '<li>' + esc(PROVIDER_LABELS[r.provider] || r.provider) + ' ' + esc(r.operation) + ': ' + esc(r.error_message) + '</li>').join('') +
        '</ul>' +
      '</div>';
  }

  async function loadAll() {
    try {
      const [me, ov, ts, camps, managed, journeys, orders, ints] = await Promise.all([
        api('/api/admin/me'),
        api('/api/admin/overview?days=' + state.days),
        api('/api/admin/timeseries?days=' + state.days),
        api('/api/admin/campaigns?days=' + state.days),
        api('/api/admin/managed-campaigns?days=' + state.days),
        api('/api/admin/journeys?limit=50'),
        api('/api/admin/orders'),
        api('/api/admin/integrations')
      ]);
      const opName = me.operator?.name || me.operator?.email || 'Owner';
      const opRole = me.operator?.role === 'owner' ? 'Owner' : 'Admin';
      $('#operator-badge').textContent = opName + ' · ' + opRole;
      $('#operator-avatar').textContent = String(opName).charAt(0).toUpperCase() || 'A';

      state.overview = ov;
      state.timeseries = ts;
      state.attributedCampaigns = camps.campaigns || [];
      state.managedCampaigns = managed.campaigns || [];

      renderCampaignComparison();
      renderManagedCampaignRail();
      renderPerformanceOverview();
      renderPerformanceCharts();
      renderJourneys(journeys.journeys || []);
      renderOrders(orders.orders || []);
      renderIntegrations(ints);
      renderFailures(ov.sync_failures);

      if (state.selectedCampaignId && state.managedCampaigns.some((c) => c.id === state.selectedCampaignId)) {
        await selectManagedCampaign(state.selectedCampaignId);
      } else if (!state.selectedCampaignId && state.managedCampaigns.length) {
        await selectManagedCampaign(state.managedCampaigns[0].id);
      }
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }

  // ==================== EVENT BINDINGS ====================
  $$('.adm-nav-item').forEach((btn, idx, all) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const dir = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : all.length - 1;
        const next = all[(idx + dir) % all.length];
        next.focus();
        activateTab(next.dataset.tab);
      }
    });
  });

  $$('[data-window]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.days = Number(btn.dataset.window || 30);
      $$('[data-window]').forEach((b) => b.classList.toggle('is-active', b === btn));
      loadAll();
    });
  });

  $$('[data-studio-pane]').forEach((btn) => {
    btn.addEventListener('click', () => activateStudioPane(btn.dataset.studioPane));
  });

  $$('[data-camp-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.campaignMetric = btn.dataset.campMetric;
      $$('[data-camp-metric]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderCampaignComparison();
    });
  });

  $$('[data-trend-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.trendMetric = btn.dataset.trendMetric;
      $$('[data-trend-metric]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderPerformanceCharts();
    });
  });

  $$('[data-channel-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.channelFilter = btn.dataset.channelFilter;
      $$('[data-channel-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderManagedCampaignRail();
    });
  });

  $$('[data-pub-platform]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pubPlatform = btn.dataset.pubPlatform;
      $$('[data-pub-platform]').forEach((b) => b.classList.toggle('is-active', b === btn));
      $('#pub-meta-form').hidden = state.pubPlatform !== 'meta';
      $('#pub-google-form').hidden = state.pubPlatform !== 'google_ads';
      $('#pub-preview-box').hidden = true;
    });
  });

  $('#refresh-btn').addEventListener('click', loadAll);
  $('#header-new-campaign').addEventListener('click', () => {
    activateTab('campaigns');
    resetCampaignForm();
  });
  $('#camp-reset-btn').addEventListener('click', resetCampaignForm);

  $('#camp-channel').addEventListener('change', (e) => {
    if ($('#camp-id').value) return;
    const def = CHANNEL_DEFAULTS[e.target.value] || {};
    if (def.utm_source) $('#camp-utm-source').value = def.utm_source;
    if (def.utm_medium) $('#camp-utm-medium').value = def.utm_medium;
  });
  $('#camp-service').addEventListener('change', (e) => {
    if ($('#camp-id').value) return;
    const map = {
      tint: '/services/window-tint/',
      ppf: '/services/paint-protection-film/',
      ceramic: '/services/ceramic-coating/',
      windshield: '/services/windshield-protection-film/',
      general: '/'
    };
    $('#camp-landing').value = map[e.target.value] || '/';
  });

  $('#campaign-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const id = f.id.value.trim();
    const payload = {
      name: f.name.value.trim(),
      channel_type: f.channel_type.value,
      target_service: f.target_service.value,
      landing_path: f.landing_path.value,
      status: f.status.value,
      page_variant: f.page_variant.value.trim() || 'default',
      budget_cents: Math.round(Number(f.budget_dollars.value || 0) * 100),
      manual_spend_cents: Math.round(Number(f.manual_spend_dollars.value || 0) * 100),
      start_date: f.start_date.value || undefined,
      end_date: f.end_date.value || undefined,
      utm_source: f.utm_source.value.trim() || undefined,
      utm_medium: f.utm_medium.value.trim() || undefined,
      utm_campaign: f.utm_campaign.value.trim() || undefined,
      notes: f.notes.value.trim()
    };
    if (!payload.name) {
      showStatus('Enter a campaign name before saving.', 'error');
      f.name.focus();
      return;
    }
    try {
      const res = id
        ? await api('/api/admin/managed-campaigns/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(payload) })
        : await api('/api/admin/managed-campaigns', { method: 'POST', body: JSON.stringify(payload) });
      state.selectedCampaignId = res.campaign.id;
      showStatus(id ? 'Campaign updated.' : 'Campaign created with automatic tracking rules and QR kit.');
      await loadAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  });

  $('#add-rule-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!state.selectedCampaignId) return;
    const f = ev.currentTarget;
    const val = f.match_value.value.trim();
    if (!val) return;
    try {
      await api('/api/admin/managed-campaigns/' + encodeURIComponent(state.selectedCampaignId), {
        method: 'PATCH',
        body: JSON.stringify({
          add_rules: [{ rule_type: f.rule_type.value, match_value: val, secondary_value: f.secondary_value.value.trim() }]
        })
      });
      f.reset();
      showStatus('Attribution rule added.');
      await selectManagedCampaign(state.selectedCampaignId);
    } catch (err) {
      showStatus(err.message, 'error');
    }
  });

  $$('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const input = $('#' + btn.dataset.copyTarget);
      if (!input || !input.value) return;
      try {
        await navigator.clipboard.writeText(input.value);
        showStatus('Copied to clipboard.');
      } catch {
        input.select();
        document.execCommand('copy');
        showStatus('Copied to clipboard.');
      }
    });
  });

  $('#kit-qr-download').addEventListener('click', () => {
    const svg = $('#kit-qr-preview svg');
    if (!svg) return;
    const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = ($('#camp-utm-campaign').value || 'autovos-campaign') + '-qr.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  async function runBackfill(preview) {
    if (!state.selectedCampaignId) return;
    const body = {
      preview,
      start_date: $('#bf-start').value || undefined,
      end_date: $('#bf-end').value || undefined
    };
    try {
      const res = await api('/api/admin/managed-campaigns/' + encodeURIComponent(state.selectedCampaignId) + '/backfill', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      const b = res.backfill;
      const box = $('#backfill-result');
      box.hidden = false;
      box.innerHTML =
        '<strong>' + (b.preview ? 'Historical Match Preview' : 'Retroactive Backfill Applied') + '</strong>' +
        '<ul class="adm-dialog-list">' +
          '<li><strong>Matched Touches:</strong> ' + intFmt(b.matched_touches) + '</li>' +
          '<li><strong>Matched Ad Spend:</strong> ' + intFmt(b.matched_spend_rows) + ' rows (' + esc(money(b.matched_spend_cents)) + ')</li>' +
          '<li><strong>Matched Inquiries:</strong> ' + intFmt(b.matched_inquiries) + '</li>' +
          '<li><strong>Matched Orders:</strong> ' + intFmt(b.matched_orders) + '</li>' +
        '</ul>' +
        '<p class="adm-muted" style="margin-top:6px;">' + esc(b.limits) + '</p>';
      $('#bf-apply-btn').disabled = !b.preview || (b.matched_touches + b.matched_spend_rows + b.matched_inquiries + b.matched_orders === 0);
      if (!b.preview) {
        showStatus('Retroactive backfill applied and daily rollups recomputed.');
        await loadAll();
      }
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }
  $('#bf-preview-btn').addEventListener('click', () => runBackfill(true));
  $('#bf-apply-btn').addEventListener('click', () => runBackfill(false));

  $('#pm-dry-run').addEventListener('click', () => runDryRunPublish('meta'));
  $('#pm-push').addEventListener('click', () => openPublishDialog('meta'));
  $('#pg-dry-run').addEventListener('click', () => runDryRunPublish('google_ads'));
  $('#pg-push').addEventListener('click', () => openPublishDialog('google_ads'));

  $('#pub-confirm-live').addEventListener('change', (e) => {
    $('#publish-confirm').textContent = e.target.checked ? 'Push & Launch Active (Starts Spend)' : 'Push Campaign (Paused)';
  });
  $('#publish-cancel').addEventListener('click', () => $('#publish-dialog').close('cancel'));
  $('#publish-dialog').addEventListener('close', () => {
    $('#publish-dialog').returnValue = '';
  });
  $('#publish-dialog-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pending = state.pendingPublish;
    if (!pending) return;
    const launchActive = $('#pub-confirm-live').checked;
    try {
      const res = await api('/api/admin/managed-campaigns/' + encodeURIComponent(pending.campaignId) + '/publish', {
        method: 'POST',
        body: JSON.stringify({
          ...pending.payload,
          launch_status: launchActive ? 'ACTIVE' : 'PAUSED',
          confirm_live_spend: launchActive,
          transaction_id: pending.transactionId
        })
      });
      $('#publish-dialog').close('confirmed');
      showStatus(
        'Published to ' + (CHANNEL_LABELS[res.platform] || res.platform) +
        ' (' + (STATUS_LABELS[res.channel_status] || res.channel_status) + ', ID ' + res.external_campaign_id + ').'
      );
      await loadAll();
    } catch (err) {
      $('#publish-dialog').close('error');
      showStatus(err.message, 'error');
    }
  });

  $('#order-link-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    try {
      await api('/api/admin/orders', {
        method: 'POST',
        body: JSON.stringify({
          inquiry_id: f.inquiry_id.value.trim() || undefined,
          external_order_id: f.external_order_id.value.trim() || undefined,
          customer_name: f.customer_name.value.trim(),
          vehicle: f.vehicle.value.trim(),
          service: f.service.value
        })
      });
      f.reset();
      showStatus('Order linked successfully.');
      await loadAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  });

  $('#tx-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const orderId = f.order_id.value.trim();
    const cents = Math.round(Number(f.amount_dollars.value || 0) * 100);
    if (!orderId || cents <= 0) return showStatus('Enter a valid Order ID and positive dollar amount.', 'error');
    try {
      await api('/api/admin/orders/' + encodeURIComponent(orderId) + '/transactions', {
        method: 'POST',
        body: JSON.stringify({
          kind: f.kind.value,
          amount_cents: cents,
          external_receipt_ref: f.external_receipt_ref.value.trim(),
          transaction_id: crypto.randomUUID()
        })
      });
      f.reset();
      showStatus('Transaction recorded and rollups updated.');
      await loadAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  });

  $('#open-delivr-buy').addEventListener('click', () => {
    const count = state.selectedSessions.size;
    $('#delivr-dialog-summary').textContent =
      'You selected ' + count + ' captured session(s) for Delivr resolution. This action requires confirmation and checks monthly budget caps.';
    $('#delivr-max-charge').value = '';
    $('#delivr-dialog').showModal();
  });
  $('#delivr-cancel').addEventListener('click', () => $('#delivr-dialog').close('cancel'));
  $('#delivr-dialog').addEventListener('close', () => {
    $('#delivr-dialog').returnValue = '';
  });
  $('#delivr-dialog-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const res = await api('/api/admin/delivr/purchase', {
        method: 'POST',
        body: JSON.stringify({
          session_ids: Array.from(state.selectedSessions),
          payer: $('#delivr-payer').value,
          max_charge_cents: Math.round(Number($('#delivr-max-charge').value) * 100),
          transaction_id: crypto.randomUUID()
        })
      });
      $('#delivr-dialog').close('confirmed');
      showStatus('Delivr purchase complete (' + res.purchased_count + ' resolved, ' + money(res.charge_cents) + ').');
      await loadAll();
    } catch (err) {
      $('#delivr-dialog').close('error');
      showStatus(err.message, 'error');
    }
  });

  $('#retry-sync-btn').addEventListener('click', async () => {
    try {
      await api('/api/admin/sync/retry', { method: 'POST', body: JSON.stringify({ sync_ads: true, sync_shopmonkey: true }) });
      showStatus('Outbox drain and integration sync completed.');
      await loadAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  });

  $('#run-rollups-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/rollups/run', { method: 'POST', body: JSON.stringify({}) });
      showStatus('Rollups recomputed (' + (res.rollups?.dates_processed || 0) + ' date(s)).');
      await loadAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  });

  const initialHash = String(location.hash || '').replace(/^#/, '');
  if (Object.hasOwn(TAB_TITLES, initialHash)) {
    activateTab(initialHash);
  }
  loadAll();
})();`;

export function handleAdminAsset(request) {
  const { pathname } = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: secHeaders('text/plain; charset=utf-8') });
  }
  if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin/index.html') {
    return new Response(ADMIN_HTML, { status: 200, headers: secHeaders('text/html; charset=utf-8') });
  }
  if (pathname === '/admin/app.css') {
    return new Response(ADMIN_CSS + connectionsCss, { status: 200, headers: secHeaders('text/css; charset=utf-8') });
  }
  if (pathname === '/admin/charts.js') {
    return new Response(ADMIN_CHARTS_JS, { status: 200, headers: secHeaders('application/javascript; charset=utf-8') });
  }
  if (pathname === '/admin/app.js') {
    return new Response(ADMIN_JS, { status: 200, headers: secHeaders('application/javascript; charset=utf-8') });
  }
  return new Response('Not found', { status: 404, headers: secHeaders('text/plain; charset=utf-8') });
}
