// Zero-dependency inline SVG chart suite + ISO/IEC 18004 QR Code SVG generator
// served at /admin/charts.js behind Cloudflare Access.
// Styled with an authentic Porsche Paint-to-Sample (PTS) motorsport telemetry palette
// harmonized with Auto Vos's monochrome Chalk / Obsidian core and tight 2.5px machined geometry.

export const ADMIN_CHARTS_JS = `(() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const fmtMoney = (cents) => {
    if (cents === null || cents === undefined || Number.isNaN(Number(cents))) return 'Unavailable';
    const n = Number(cents) / 100;
    return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 100 ? 0 : 2 });
  };
  const fmtInt = (n) => Number(n || 0).toLocaleString('en-US');
  const fmtPct = (ratio) => (Number(ratio || 0) * 100).toFixed(0) + '%';
  const shortDate = (iso) => {
    if (!iso || iso.length < 10) return String(iso || '');
    const parts = iso.slice(5, 10).split('-');
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const m = months[Number(parts[0]) - 1] || parts[0];
    return m + ' ' + Number(parts[1]);
  };

  // Authentic Porsche Paint-to-Sample (PTS) Motorsport Telemetry Palette
  const PALETTE = {
    gentian: '#1a3d7c',       // Gentian Blue Metallic
    gentianLight: '#3162b5',
    gentianSoft: '#e7edf7',
    brewster: '#16523c',      // Brewster / British Racing Green
    brewsterLight: '#247d5c',
    brewsterSoft: '#e5f1ec',
    guards: '#b01c24',        // Guards Red / Carmine Caliper
    guardsLight: '#d9323b',
    guardsSoft: '#fae8e9',
    racing: '#ad6d00',        // Racing Yellow / Speed Amber
    racingLight: '#d99816',
    racingSoft: '#faf1dc',
    shark: '#0d6885',         // Shark Blue Metallic
    sharkLight: '#1c92b8',
    sharkSoft: '#e4f2f7',
    viola: '#53306e',         // Viola Metallic
    violaLight: '#7b4ca1',
    violaSoft: '#f0eaf5',
    lava: '#b84312',          // Lava Orange
    lavaLight: '#e0632b',
    lavaSoft: '#fbede6',
    agate: '#474b52',         // Agate Grey Metallic
    agateLight: '#6b717b',
    agateSoft: '#ecece9'
  };

  const CHANNEL_COLORS = {
    paid_social: { main: PALETTE.gentian, grad: 'linear-gradient(90deg, #163369 0%, #2d5ea8 100%)', bg: PALETTE.gentianSoft, text: '#163369' },
    meta: { main: PALETTE.gentian, grad: 'linear-gradient(90deg, #163369 0%, #2d5ea8 100%)', bg: PALETTE.gentianSoft, text: '#163369' },
    paid_search: { main: PALETTE.brewster, grad: 'linear-gradient(90deg, #124532 0%, #237959 100%)', bg: PALETTE.brewsterSoft, text: '#124532' },
    google: { main: PALETTE.brewster, grad: 'linear-gradient(90deg, #124532 0%, #237959 100%)', bg: PALETTE.brewsterSoft, text: '#124532' },
    google_ads: { main: PALETTE.brewster, grad: 'linear-gradient(90deg, #124532 0%, #237959 100%)', bg: PALETTE.brewsterSoft, text: '#124532' },
    organic_social: { main: PALETTE.viola, grad: 'linear-gradient(90deg, #472860 0%, #7a4b9e 100%)', bg: PALETTE.violaSoft, text: '#472860' },
    content: { main: PALETTE.shark, grad: 'linear-gradient(90deg, #0b5a73 0%, #1c92b8 100%)', bg: PALETTE.sharkSoft, text: '#0b5a73' },
    gbp: { main: PALETTE.racing, grad: 'linear-gradient(90deg, #995f00 0%, #d99816 100%)', bg: PALETTE.racingSoft, text: '#8a5500' },
    email: { main: '#244b8f', grad: 'linear-gradient(90deg, #1d3e78 0%, #3d6ec2 100%)', bg: '#e8eef8', text: '#1d3e78' },
    referral: { main: PALETTE.lava, grad: 'linear-gradient(90deg, #9e380e 0%, #de6128 100%)', bg: PALETTE.lavaSoft, text: '#9e380e' },
    print_qr: { main: PALETTE.guards, grad: 'linear-gradient(90deg, #96161d 0%, #d42e37 100%)', bg: PALETTE.guardsSoft, text: '#96161d' },
    direct: { main: PALETTE.agate, grad: 'linear-gradient(90deg, #3c4046 0%, #6b717b 100%)', bg: PALETTE.agateSoft, text: '#3c4046' }
  };

  const FUNNEL_GRADIENTS = [
    'linear-gradient(90deg, #163369, #3162b5)',
    'linear-gradient(90deg, #0b5a73, #1c92b8)',
    'linear-gradient(90deg, #472860, #7b4ca1)',
    'linear-gradient(90deg, #995f00, #d99816)',
    'linear-gradient(90deg, #9e380e, #de6128)',
    'linear-gradient(90deg, #1a6349, #2a916b)',
    'linear-gradient(90deg, #124532, #237959)'
  ];

  const SERVICE_LABELS = {
    tint: 'Window Tint',
    ppf: 'Paint Protection Film',
    ceramic: 'Ceramic Coating',
    windshield: 'Windshield Protection',
    general: 'General Studio'
  };

  const SERVICE_SHORT = {
    tint: 'Tint',
    ppf: 'PPF',
    ceramic: 'Ceramic',
    windshield: 'Windshield',
    general: 'Studio'
  };

  const STAGE_LABELS = {
    visit: 'Site Visits',
    engaged: 'Engaged',
    form_start: 'Form Started',
    draft_saved: 'Draft Saved',
    inquiry_accepted: 'Inquiry',
    order_linked: 'Linked Order',
    paid_job: 'Paid Job'
  };

  function el(tag, attrs = {}, text = '') {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    if (text) node.textContent = text;
    return node;
  }

  // Monotone cubic spline path (smooth, never overshoots baseline)
  function buildSmoothPath(points, baseY) {
    if (!points.length) return '';
    if (points.length === 1) return 'M ' + points[0][0].toFixed(1) + ' ' + points[0][1].toFixed(1);
    const n = points.length;
    const dx = [];
    const dy = [];
    const m = [];
    for (let i = 0; i < n - 1; i++) {
      dx.push(points[i + 1][0] - points[i][0]);
      dy.push(points[i + 1][1] - points[i][1]);
      m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
    }
    const tangents = [m[0]];
    for (let i = 1; i < n - 1; i++) {
      tangents.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
    }
    tangents.push(m[n - 2]);
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / m[i];
        const b = tangents[i + 1] / m[i];
        const s = a * a + b * b;
        if (s > 9) {
          const t = 3 / Math.sqrt(s);
          tangents[i] = t * a * m[i];
          tangents[i + 1] = t * b * m[i];
        }
      }
    }
    let d = 'M ' + points[0][0].toFixed(1) + ' ' + points[0][1].toFixed(1);
    for (let i = 0; i < n - 1; i++) {
      const h = dx[i] / 3;
      const x1 = points[i][0] + h;
      const y1 = Math.min(baseY, points[i][1] + tangents[i] * h);
      const x2 = points[i + 1][0] - h;
      const y2 = Math.min(baseY, points[i + 1][1] - tangents[i + 1] * h);
      d +=
        ' C ' +
        x1.toFixed(1) + ',' + y1.toFixed(1) + ' ' +
        x2.toFixed(1) + ',' + y2.toFixed(1) + ' ' +
        points[i + 1][0].toFixed(1) + ',' + points[i + 1][1].toFixed(1);
    }
    return d;
  }

  // 1. Daily Telemetry Smooth Area Chart (Porsche PTS Metallic Gradients)
  function renderTrendChart(container, series, options = {}) {
    if (!container) return;
    const rows = Array.isArray(series) ? series : [];
    const activeMetric = options.metric || 'visits';
    const readoutEl = options.readoutEl || document.getElementById('trend-live-pill');
    const metricDefs = {
      visits: { label: 'Visits', color: PALETTE.gentian, light: PALETTE.gentianLight, fmt: fmtInt, get: (r) => Number(r.visits || 0) },
      inquiries: { label: 'Inquiries', color: PALETTE.viola, light: PALETTE.violaLight, fmt: fmtInt, get: (r) => Number(r.inquiries || 0) },
      net_revenue_cents: { label: 'Revenue', color: PALETTE.brewster, light: PALETTE.brewsterLight, fmt: fmtMoney, get: (r) => Number(r.net_revenue_cents || 0) },
      spend_cents: { label: 'Spend', color: PALETTE.racing, light: PALETTE.racingLight, fmt: fmtMoney, get: (r) => Number(r.spend_cents || 0) }
    };
    const def = metricDefs[activeMetric] || metricDefs.visits;

    container.innerHTML = '';
    if (!rows.length) {
      if (readoutEl) readoutEl.textContent = 'No data';
      container.innerHTML = '<div class="adm-chart-empty">No daily telemetry recorded in this window yet.</div>';
      return;
    }

    const latest = rows[rows.length - 1];
    const totalVal = rows.reduce((s, r) => s + def.get(r), 0);
    const updateReadout = (row) => {
      if (!readoutEl) return;
      if (!row) {
        readoutEl.innerHTML =
          '<i class="adm-swatch" style="background:' + def.color + '"></i>' +
          'Total · <strong>' + esc(def.fmt(totalVal)) + ' ' + (activeMetric === 'visits' || activeMetric === 'inquiries' ? def.label.toLowerCase() : '') + '</strong>';
        return;
      }
      readoutEl.innerHTML =
        '<i class="adm-swatch" style="background:' + def.color + '"></i>' +
        '<strong>' + esc(shortDate(row.stat_date)) + '</strong> · ' +
        fmtInt(row.visits) + ' visits · ' + fmtInt(row.inquiries) + ' inq · ' + esc(fmtMoney(row.net_revenue_cents));
    };
    updateReadout(null);

    const W = 980;
    const H = 190;
    const pad = { top: 14, right: 14, bottom: 26, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const baseY = pad.top + plotH;

    const vals = rows.map((r) => def.get(r));
    const maxVal = Math.max(1, ...vals);
    const ticks = 4;

    const svg = el('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'adm-svg-chart',
      role: 'img',
      'aria-label': def.label + ' daily trend over ' + rows.length + ' days'
    });
    svg.appendChild(el('title', {}, def.label + ' daily trend'));
    svg.appendChild(
      el(
        'desc',
        {},
        'Daily ' + def.label + ' from ' + rows[0].stat_date + ' to ' + latest.stat_date + ', window total ' + def.fmt(totalVal)
      )
    );

    const gradId = 'av-pts-area-' + activeMetric;
    const lineGradId = 'av-pts-line-' + activeMetric;
    const defsNode = el('defs');
    const lg = el('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
    lg.appendChild(el('stop', { offset: '0%', 'stop-color': def.color, 'stop-opacity': '0.34' }));
    lg.appendChild(el('stop', { offset: '65%', 'stop-color': def.light, 'stop-opacity': '0.10' }));
    lg.appendChild(el('stop', { offset: '100%', 'stop-color': def.light, 'stop-opacity': '0.0' }));
    defsNode.appendChild(lg);

    const strokeLg = el('linearGradient', { id: lineGradId, x1: '0', y1: '0', x2: '1', y2: '0' });
    strokeLg.appendChild(el('stop', { offset: '0%', 'stop-color': def.color }));
    strokeLg.appendChild(el('stop', { offset: '100%', 'stop-color': def.light }));
    defsNode.appendChild(strokeLg);
    svg.appendChild(defsNode);

    for (let i = 0; i <= ticks; i++) {
      const ratio = i / ticks;
      const y = baseY - ratio * plotH;
      const tickVal = Math.round(maxVal * ratio);
      svg.appendChild(
        el('line', {
          x1: pad.left,
          x2: W - pad.right,
          y1: y,
          y2: y,
          stroke: i === 0 ? 'rgba(18,18,18,0.16)' : 'rgba(18,18,18,0.06)',
          'stroke-width': 1
        })
      );
      svg.appendChild(
        el(
          'text',
          {
            x: pad.left - 8,
            y: y + 3.5,
            'text-anchor': 'end',
            class: 'adm-axis-label'
          },
          def.fmt(tickVal)
        )
      );
    }

    const stepX = rows.length > 1 ? plotW / (rows.length - 1) : plotW / 2;
    const points = rows.map((r, idx) => [
      rows.length > 1 ? pad.left + idx * stepX : pad.left + plotW / 2,
      baseY - (vals[idx] / maxVal) * plotH
    ]);

    if (points.length > 1) {
      const lineD = buildSmoothPath(points, baseY);
      const areaD =
        lineD +
        ' L ' + points[points.length - 1][0].toFixed(1) + ',' + baseY.toFixed(1) +
        ' L ' + points[0][0].toFixed(1) + ',' + baseY.toFixed(1) + ' Z';
      svg.appendChild(el('path', { d: areaD, fill: 'url(#' + gradId + ')' }));
      svg.appendChild(
        el('path', {
          d: lineD,
          fill: 'none',
          stroke: 'url(#' + lineGradId + ')',
          'stroke-width': 2.25,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        })
      );
    }

    const labelEvery = Math.max(1, Math.ceil(rows.length / 7));
    const minEndGap = Math.max(2, Math.ceil(labelEvery * 0.65));
    rows.forEach((r, idx) => {
      const [cx, cy] = points[idx];
      const isLast = idx === rows.length - 1;
      const showLabel = isLast || (idx % labelEvery === 0 && rows.length - 1 - idx >= minEndGap);
      if (showLabel) {
        svg.appendChild(
          el(
            'text',
            {
              x: cx.toFixed(1),
              y: H - 6,
              'text-anchor': idx === 0 ? 'start' : isLast ? 'end' : 'middle',
              class: 'adm-axis-label'
            },
            shortDate(r.stat_date)
          )
        );
      }

      const g = el('g', {
        class: 'adm-chart-point',
        tabindex: '0',
        role: 'button',
        'aria-label': r.stat_date + ': ' + def.label + ' ' + def.fmt(vals[idx])
      });
      const hitW = Math.max(10, plotW / Math.max(rows.length, 1));
      g.appendChild(
        el('rect', {
          x: (cx - hitW / 2).toFixed(1),
          y: pad.top,
          width: hitW.toFixed(1),
          height: plotH,
          fill: 'transparent'
        })
      );
      if (vals[idx] > 0) {
        g.appendChild(
          el('circle', {
            cx: cx.toFixed(1),
            cy: cy.toFixed(1),
            r: 3.75,
            fill: def.color,
            stroke: '#ffffff',
            'stroke-width': 1.8
          })
        );
      }
      g.addEventListener('mouseenter', () => updateReadout(r));
      g.addEventListener('focus', () => updateReadout(r));
      g.addEventListener('mouseleave', () => updateReadout(null));
      g.addEventListener('blur', () => updateReadout(null));
      svg.appendChild(g);
    });

    container.appendChild(svg);
  }

  // 2. Machined Progress-Bar Campaign Comparison (Text overlaid on top of Porsche PTS gradient bar)
  function renderCampaignChart(container, campaigns, { metric = 'inquiries', selectedId = '', onSelect = null } = {}) {
    if (!container) return;
    container.innerHTML = '';
    const rows = Array.isArray(campaigns) ? campaigns.slice() : [];
    if (!rows.length) {
      container.innerHTML =
        '<div class="adm-chart-empty">No campaigns tracked in this window yet. Click + New Campaign to start tracking.</div>';
      return;
    }

    const defs = {
      inquiries: { label: 'Inquiries', fmt: fmtInt, get: (c) => Number(c.metrics?.inquiries ?? c.inquiries ?? 0) },
      net_revenue_cents: { label: 'Revenue', fmt: fmtMoney, get: (c) => Number(c.metrics?.net_revenue_cents ?? c.net_revenue_cents ?? 0) },
      visits: { label: 'Visits', fmt: fmtInt, get: (c) => Number(c.metrics?.visits ?? c.visits ?? 0) },
      spend_cents: { label: 'Spend', fmt: fmtMoney, get: (c) => Number(c.metrics?.spend_cents ?? c.spend_cents ?? 0) },
      roas: { label: 'ROAS', fmt: (v) => (v > 0 ? Number(v).toFixed(2) + 'x' : '0x'), get: (c) => Number(c.metrics?.roas ?? c.roas ?? 0) }
    };
    const def = defs[metric] || defs.inquiries;

    rows.sort((a, b) => def.get(b) - def.get(a));
    const shown = rows.slice(0, 8);
    const maxVal = Math.max(1, ...shown.map((c) => def.get(c)));

    const list = document.createElement('div');
    list.className = 'adm-mac-bars';
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Campaign comparison ranked by ' + def.label);

    shown.forEach((c) => {
      const val = def.get(c);
      const isZero = val <= 0;
      const pct = isZero ? 0 : Math.max(48, Math.min(100, 32 + (val / maxVal) * 68));
      const id = c.id || c.campaign_id || '';
      const name = c.name || c.campaign_name || 'Untitled Campaign';
      const channel = c.channel_label || c.platform || 'Direct';
      const chColor = CHANNEL_COLORS[c.channel_type] || CHANNEL_COLORS[c.platform] || CHANNEL_COLORS.direct;
      const breakdown = c.metrics?.service_breakdown || {};
      const crossServices = Object.keys(breakdown).filter((svc) => c.target_service && svc !== c.target_service);

      const item = document.createElement(onSelect ? 'button' : 'div');
      if (onSelect) item.type = 'button';
      item.className = 'adm-mac-bar-row' + (selectedId && id === selectedId ? ' is-selected' : '') + (isZero ? ' is-zero' : '');
      item.style.setProperty('--bar-accent', chColor.main);
      item.setAttribute('role', 'listitem');
      const fillStyle = isZero
        ? 'width:6px;background:' + chColor.grad
        : 'width:' + pct.toFixed(1) + '%;background:' + chColor.grad;
      item.innerHTML =
        '<div class="adm-mac-track">' +
          '<div class="adm-mac-fill" style="' + fillStyle + '"></div>' +
          '<div class="adm-mac-overlay">' +
            '<span class="adm-mac-overlay-title">' + esc(name) + '</span>' +
            '<span class="adm-mac-overlay-tags">' +
              '<span class="adm-chip" style="color:' + chColor.text + ';background:' + chColor.bg + '">' + esc(channel) + '</span>' +
              (crossServices.length
                ? '<span class="adm-chip adm-chip--neutral">' +
                    esc(SERVICE_SHORT[c.target_service] || c.target_service) + ' → ' +
                    esc(crossServices.map((s) => SERVICE_SHORT[s] || s).join(', ')) +
                  '</span>'
                : '') +
            '</span>' +
          '</div>' +
        '</div>' +
        '<span class="adm-mac-bar-val">' + esc(def.fmt(val)) + '</span>';
      if (onSelect && id) {
        item.addEventListener('click', () => onSelect(id));
      }
      list.appendChild(item);
    });

    container.appendChild(list);
  }

  // 3. Compact Centered-Tapered Porsche PTS Conversion Funnel
  function renderFunnelChart(container, funnel) {
    if (!container) return;
    container.innerHTML = '';
    const rows = Array.isArray(funnel) ? funnel : [];
    if (!rows.length) {
      container.innerHTML = '<div class="adm-chart-empty">No funnel data recorded yet.</div>';
      return;
    }

    const maxCount = Math.max(1, ...rows.map((r) => Number(r.count || 0)));
    const wrap = document.createElement('div');
    wrap.className = 'adm-funnel-chart';
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', 'Conversion funnel from site visits to paid jobs');

    rows.forEach((step, idx) => {
      const count = Number(step.count || 0);
      const pct = Math.max(count > 0 ? 14 : 4, Math.sqrt(count / maxCount) * 100);
      const label = STAGE_LABELS[step.stage] || step.stage;
      const grad = FUNNEL_GRADIENTS[idx] || FUNNEL_GRADIENTS[0];

      const row = document.createElement('div');
      row.className = 'adm-funnel-row';
      row.innerHTML =
        '<span class="adm-funnel-label">' + esc(label) + '</span>' +
        '<div class="adm-funnel-center">' +
          '<div class="adm-funnel-pill" style="width:' + pct.toFixed(1) + '%;background:' + grad + '"></div>' +
        '</div>' +
        '<span class="adm-funnel-stats">' +
          '<strong class="adm-num">' + fmtInt(count) + '</strong>' +
          (idx > 0 && Number(step.drop_off || 0) > 0
            ? '<span class="adm-funnel-drop">(' + esc(fmtPct(step.step_rate)) + ')</span>'
            : '') +
        '</span>';
      wrap.appendChild(row);
    });

    container.appendChild(wrap);
  }

  // 4. Compact Paired-Gradient Service Interest Rows (Viola Inquiries + Shark Blue Active Time + Brewster Revenue)
  function renderServiceTopicChart(container, topics) {
    if (!container) return;
    container.innerHTML = '';
    const rows = Array.isArray(topics) ? topics : [];
    if (!rows.length) {
      container.innerHTML = '<div class="adm-chart-empty">No service engagement recorded yet.</div>';
      return;
    }

    const maxScore = Math.max(1, ...rows.map((r) => Number(r.inquiries || 0) * 15 + Math.round(Number(r.active_time_ms || 0) / 60000)));
    const wrap = document.createElement('div');
    wrap.className = 'adm-service-list';

    rows.forEach((r) => {
      const label = SERVICE_LABELS[r.service_topic] || r.service_topic;
      const inq = Number(r.inquiries || 0);
      const mins = Math.max(0, Math.round(Number(r.active_time_ms || 0) / 60000));
      const score = inq * 15 + mins;
      const totalPct = Math.max(18, (score / maxScore) * 100);
      const inqShare = score > 0 ? Math.max(20, Math.min(72, ((inq * 15) / score) * 100)) : 30;
      const rev = Number(r.net_revenue_cents || 0);

      const item = document.createElement('div');
      item.className = 'adm-service-row';
      item.innerHTML =
        '<div class="adm-service-name">' +
          '<strong>' + esc(label) + '</strong>' +
          '<span class="adm-muted">' + fmtInt(inq) + ' inq · ' + fmtInt(mins) + ' min</span>' +
        '</div>' +
        '<div class="adm-service-bar-cell">' +
          '<div class="adm-service-track">' +
            '<div class="adm-service-capsule" style="width:' + totalPct.toFixed(1) + '%">' +
              '<span class="adm-service-seg-inq" style="width:' + inqShare.toFixed(1) + '%"></span>' +
              '<span class="adm-service-seg-time" style="width:' + (100 - inqShare).toFixed(1) + '%"></span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<span class="adm-rev-badge' + (rev > 0 ? '' : ' is-zero') + '">' + esc(rev > 0 ? fmtMoney(rev) : fmtInt(r.page_views) + ' views') + '</span>';
      wrap.appendChild(item);
    });

    container.appendChild(wrap);
  }

  // 5. Compact Single-Row Traffic Integrity Bar (Brewster Green / Racing Amber / Guards Red)
  function renderTrafficBar(container, visits) {
    if (!container) return;
    container.innerHTML = '';
    const v = visits || {};
    const verified = Number(v.verified || 0);
    const unverified = Number(v.unverified || 0);
    const excluded = Number(v.excluded_bots_and_automation || 0);
    const total = verified + unverified + excluded;
    if (total === 0) {
      container.innerHTML = '<div class="adm-chart-empty">No traffic sessions classified yet.</div>';
      return;
    }

    const pV = (verified / total) * 100;
    const pU = (unverified / total) * 100;
    const pE = (excluded / total) * 100;

    container.innerHTML =
      '<div class="adm-traffic-inline">' +
        '<span class="adm-card-title">Traffic Integrity</span>' +
        '<div class="adm-seg-bar" role="img" aria-label="Traffic integrity: ' +
          verified + ' verified, ' + unverified + ' unverified, ' + excluded + ' bots">' +
          (verified > 0 ? '<div class="adm-seg adm-seg--verified" style="width:' + pV.toFixed(2) + '%"></div>' : '') +
          (unverified > 0 ? '<div class="adm-seg adm-seg--unverified" style="width:' + pU.toFixed(2) + '%"></div>' : '') +
          (excluded > 0 ? '<div class="adm-seg adm-seg--excluded" style="width:' + pE.toFixed(2) + '%"></div>' : '') +
        '</div>' +
        '<span class="adm-traffic-counts">' +
          fmtInt(verified) + ' Verified · ' + fmtInt(unverified) + ' Unverified · ' + fmtInt(excluded) + ' Bots' +
        '</span>' +
      '</div>';
  }

  // 6. Smooth Luminous Mini-Sparkline SVG
  function renderSparklineSvg(values, { width = 84, height = 24, stroke = PALETTE.gentian } = {}) {
    const arr = Array.isArray(values) && values.length ? values.map((n) => Number(n || 0)) : [0, 0];
    const max = Math.max(1, ...arr);
    const step = arr.length > 1 ? (width - 4) / (arr.length - 1) : 0;
    const baseY = height - 2;
    const coords = arr.map((v, i) => [2 + i * step, baseY - (v / max) * (height - 6)]);
    const lineD = buildSmoothPath(coords, baseY);
    const areaD =
      lineD +
      ' L ' + coords[coords.length - 1][0].toFixed(1) + ',' + baseY.toFixed(1) +
      ' L ' + coords[0][0].toFixed(1) + ',' + baseY.toFixed(1) + ' Z';
    return (
      '<svg class="adm-spark" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" aria-hidden="true">' +
        '<path fill="' + stroke + '" fill-opacity="0.16" d="' + areaD + '" />' +
        '<path fill="none" stroke="' + stroke + '" stroke-width="1.9" stroke-linecap="round" d="' + lineD + '" />' +
      '</svg>'
    );
  }

  // 7. Standards-Compliant ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level L, Versions 1-10)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecCount - 1] = 0;
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  const QR_VERSIONS_L = [
    null,
    { cap: 17, ec: 7, b1: 1, d1: 19, b2: 0, d2: 0, align: [] },
    { cap: 32, ec: 10, b1: 1, d1: 34, b2: 0, d2: 0, align: [6, 18] },
    { cap: 53, ec: 15, b1: 1, d1: 55, b2: 0, d2: 0, align: [6, 22] },
    { cap: 78, ec: 20, b1: 1, d1: 80, b2: 0, d2: 0, align: [6, 26] },
    { cap: 106, ec: 26, b1: 1, d1: 108, b2: 0, d2: 0, align: [6, 30] },
    { cap: 134, ec: 18, b1: 2, d1: 68, b2: 0, d2: 0, align: [6, 34] },
    { cap: 154, ec: 20, b1: 2, d1: 78, b2: 0, d2: 0, align: [6, 22, 38] },
    { cap: 192, ec: 24, b1: 2, d1: 97, b2: 0, d2: 0, align: [6, 24, 42] },
    { cap: 230, ec: 30, b1: 2, d1: 116, b2: 0, d2: 0, align: [6, 26, 46] },
    { cap: 271, ec: 18, b1: 2, d1: 68, b2: 2, d2: 69, align: [6, 28, 50] }
  ];

  const QR_VERSION_BITS = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };

  function buildQrMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || 'https://theautovos.com/'));
    let ver = 1;
    while (ver <= 10 && bytes.length > QR_VERSIONS_L[ver].cap) ver++;
    if (ver > 10) ver = 10;
    const spec = QR_VERSIONS_L[ver];
    const dataBytes = bytes.slice(0, spec.cap);
    const totalData = spec.b1 * spec.d1 + spec.b2 * spec.d2;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(dataBytes.length, ver >= 10 ? 16 : 8);
    for (const b of dataBytes) pushBits(b, 8);
    const maxBits = totalData * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      codewords.push(byte);
    }
    const pads = [0xec, 0x11];
    let pIdx = 0;
    while (codewords.length < totalData) codewords.push(pads[pIdx++ & 1]);

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < spec.b1; i++) {
      const blk = codewords.slice(offset, offset + spec.d1);
      offset += spec.d1;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, spec.ec));
    }
    for (let i = 0; i < spec.b2; i++) {
      const blk = codewords.slice(offset, offset + spec.d2);
      offset += spec.d2;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, spec.ec));
    }
    const finalBytes = [];
    const maxDataLen = Math.max(spec.d1, spec.d2);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) if (i < blk.length) finalBytes.push(blk[i]);
    }
    for (let i = 0; i < spec.ec; i++) {
      for (const ec of ecBlocks) finalBytes.push(ec[i]);
    }

    const size = ver * 4 + 17;
    const mod = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mod[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark =
            inBox &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r, c, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    const al = spec.align;
    for (let i = 0; i < al.length; i++) {
      for (let j = 0; j < al.length; j++) {
        const r0 = al[i];
        const c0 = al[j];
        if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r0 + dr, c0 + dc, dist !== 1);
          }
        }
      }
    }

    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = size - 8; i < size; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    setFunc(size - 8, 8, true);

    if (ver >= 7 && QR_VERSION_BITS[ver]) {
      const vBits = QR_VERSION_BITS[ver];
      for (let i = 0; i < 18; i++) {
        const bit = ((vBits >>> i) & 1) === 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunc(r, c, bit);
        setFunc(c, r, bit);
      }
    }

    let bitIdx = 0;
    const totalBits = finalBytes.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = (((size - 1 - right) >> 1) & 1) === 0;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (isFunc[r][c]) continue;
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((finalBytes[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          if ((r + c) % 2 === 0) dark = !dark;
          mod[r][c] = dark ? 1 : 0;
        }
      }
    }

    const fmt = 0x77c4;
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    const coords2 = [
      [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8], [size - 5, 8], [size - 6, 8], [size - 7, 8],
      [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5], [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1]
    ];
    for (let i = 0; i < 15; i++) {
      const bit = ((fmt >>> (14 - i)) & 1) === 1 ? 1 : 0;
      mod[coords1[i][0]][coords1[i][1]] = bit;
      mod[coords2[i][0]][coords2[i][1]] = bit;
    }

    return mod;
  }

  function renderQrSvgString(text, { size = 168 } = {}) {
    const matrix = buildQrMatrix(text);
    const n = matrix.length;
    const quiet = 3;
    const total = n + quiet * 2;
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (matrix[r][c]) {
          d += 'M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z';
        }
      }
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + total + ' ' + total + '" role="img" aria-label="Scannable QR code for campaign link">' +
        '<rect width="' + total + '" height="' + total + '" fill="#ffffff" />' +
        '<path d="' + d + '" fill="#121212" />' +
      '</svg>'
    );
  }

  window.AVCharts = {
    PALETTE,
    CHANNEL_COLORS,
    renderTrendChart,
    renderCampaignChart,
    renderFunnelChart,
    renderServiceTopicChart,
    renderTrafficBar,
    renderSparklineSvg,
    renderQrSvgString,
    SERVICE_LABELS,
    STAGE_LABELS
  };
})();
`;
