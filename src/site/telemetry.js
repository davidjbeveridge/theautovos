// Small same-origin first-party telemetry module.
// Reports visible page views, active time by service topic, CTA/phone/email/shop taps,
// address views, deliberate map opens, directions clicks, and form progress milestones.
// Uses Invisible Turnstile + session-bound single-use nonces; fails open silently if blocked.
// Never sends typed form values to generic analytics or Delivr pixels.
(() => {
  if (typeof document === 'undefined' || !document.body) return;
  const isDemo = document.body.dataset.mode === 'demo';
  const liveMode = document.body.dataset.inquiryMode === 'live';
  if (isDemo && !liveMode) return;

  const serviceIds = ['tint', 'ppf', 'ceramic', 'windshield', 'general'];
  const canonicalEl = document.querySelector('link[rel="canonical"]');
  let pagePath = location.pathname;
  try {
    if (canonicalEl?.href) {
      const u = new URL(canonicalEl.href);
      if (u.origin === location.origin) pagePath = u.pathname;
    }
  } catch {}
  const serviceTopic = serviceIds.includes(document.body.dataset.serviceTopic)
    ? document.body.dataset.serviceTopic
    : serviceIds.includes(document.body.dataset.service)
      ? document.body.dataset.service
      : 'general';
  const pageVariant = document.body.dataset.pageVariant || 'default';
  const analyticsTurnstileKey = document.body.dataset.analyticsTurnstileKey || '';

  let sessionId = '';
  let consentRevision = 0;
  let consentRequest = Promise.resolve();
  let eventNonce = '';
  let pageViewSent = false;
  let flushQueue = [];
  let flushing = false;
  let activeMs = 0;
  let lastInteraction = Date.now();
  let lastTick = Date.now();
  let delivrConfig = { enabled: false, pixel_id: '', disclosed_fields: [] };
  let metaPixel = { enabled: false, pixel_id: '' };

  function makeEventId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'ev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function readConsentChoices() {
    try {
      const raw = localStorage.getItem('av-tracking-choices');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          analytics: parsed.analytics === 'granted' ? 'granted' : 'denied',
          advertising: parsed.advertising === 'granted' ? 'granted' : 'denied',
          matching: parsed.matching === 'granted' ? 'granted' : 'denied'
        };
      }
    } catch {}
    try {
      const legacy = sessionStorage.getItem('av-analytics');
      if (legacy === 'yes') return { analytics: 'granted', advertising: 'denied', matching: 'denied' };
    } catch {}
    return { analytics: 'denied', advertising: 'denied', matching: 'denied' };
  }

  function collectLandingParams() {
    const search = new URLSearchParams(location.search);
    const out = {};
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'ad_id', 'adset_id', 'campaign_id']) {
      const v = search.get(k);
      if (v && v.length <= 128) out[k] = v;
    }
    return out;
  }

  function getReferrerHost() {
    try {
      const host = new URL(document.referrer).hostname;
      return host && host !== location.hostname ? host : '';
    } catch {
      return '';
    }
  }

  function enqueue(eventType, payload = {}) {
    if (!sessionId) {
      flushQueue.push({ event_id: makeEventId(), event_type: eventType, service_topic: serviceTopic, page_path: pagePath, payload, occurred_at: new Date().toISOString() });
      return;
    }
    flushQueue.push({ event_id: makeEventId(), event_type: eventType, service_topic: serviceTopic, page_path: pagePath, payload, occurred_at: new Date().toISOString() });
    scheduleFlush(false);
  }

  async function scheduleFlush(useBeacon = false) {
    if (!flushQueue.length || !sessionId || !eventNonce) return;
    if (flushing && !useBeacon) return;
    const batch = flushQueue.splice(0, 20);
    const nonceToUse = eventNonce;
    eventNonce = '';
    const body = JSON.stringify({ session_id: sessionId, nonce: nonceToUse, events: batch });

    if (useBeacon && typeof navigator.sendBeacon === 'function') {
      try {
        navigator.sendBeacon('/api/collect/events', new Blob([body], { type: 'application/json' }));
        return;
      } catch {}
    }

    flushing = true;
    try {
      const res = await fetch('/api/collect/events', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: useBeacon,
        headers: { 'content-type': 'application/json' },
        body
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.next_event_nonce) eventNonce = data.next_event_nonce;
      }
    } catch {
      // Non-blocking: telemetry failures never disrupt browsing or forms.
    } finally {
      flushing = false;
      if (flushQueue.length && eventNonce) scheduleFlush(false);
    }
  }

  function flushActiveTime(useBeacon = false) {
    tickActive();
    if (activeMs >= 1000) {
      const delta = Math.round(activeMs);
      activeMs = 0;
      flushQueue.push({
        event_id: makeEventId(),
        event_type: 'active_time',
        service_topic: serviceTopic,
        page_path: pagePath,
        payload: { active_ms: delta },
        occurred_at: new Date().toISOString()
      });
    }
    if (flushQueue.length) scheduleFlush(useBeacon);
  }

  function tickActive() {
    const now = Date.now();
    if (document.visibilityState === 'visible' && now - lastInteraction <= 30_000) {
      activeMs += Math.min(now - lastTick, 5000);
    }
    lastTick = now;
  }

  function recordVisiblePageView() {
    if (pageViewSent || document.visibilityState !== 'visible') return;
    pageViewSent = true;
    enqueue('page_view', { page_variant: pageVariant });
  }

  async function runDelivrCaptureIfEligible() {
    if (!delivrConfig?.enabled || !delivrConfig.pixel_id || !sessionId) return;
    if (navigator.globalPrivacyControl === true) return;
    const captureId = 'dlv_' + makeEventId().replace(/-/g, '').slice(0, 20);
    // Restrict capture payload strictly to disclosed fields (zero typed form PII).
    const payload = {
      capture_id: captureId,
      session_id: sessionId,
      page_path: pagePath,
      service_topic: serviceTopic,
      occurred_at: new Date().toISOString()
    };
    try {
      await fetch('/api/collect/delivr-capture', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, payload })
      });
    } catch {}
  }

  async function runInvisibleTurnstile(verifyNonce) {
    if (!verifyNonce || !sessionId) return;
    const sendVerify = async (token, blocked) => {
      try {
        const res = await fetch('/api/collect/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ session_id: sessionId, nonce: verifyNonce, token: token || '', blocked: Boolean(blocked) })
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data.event_nonce) eventNonce = data.event_nonce;
          if (data.delivr) {
            delivrConfig = data.delivr;
            runDelivrCaptureIfEligible();
          }
          if (flushQueue.length && eventNonce) scheduleFlush(false);
        }
      } catch {}
    };

    if (!analyticsTurnstileKey || typeof window.turnstile?.render !== 'function') {
      await sendVerify('', true);
      return;
    }

    const host = document.createElement('div');
    host.hidden = true;
    host.setAttribute('aria-hidden', 'true');
    document.body.append(host);
    let settled = false;
    const finish = (token, blocked) => {
      if (settled) return;
      settled = true;
      try { host.remove(); } catch {}
      sendVerify(token, blocked);
    };
    const timer = setTimeout(() => finish('', true), 6000);
    try {
      window.turnstile.render(host, {
        sitekey: analyticsTurnstileKey,
        action: 'analytics_session',
        cData: verifyNonce,
        appearance: 'execute',
        execution: 'render',
        callback: (token) => { clearTimeout(timer); finish(token, false); },
        'error-callback': () => { clearTimeout(timer); finish('', true); },
        'expired-callback': () => { clearTimeout(timer); finish('', true); }
      });
    } catch {
      clearTimeout(timer);
      finish('', true);
    }
  }

  function loadMetaPixelIfEnabled() {
    if (!metaPixel?.enabled || !metaPixel.pixel_id || window.fbq) return;
    const f = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
    f.queue = []; f.loaded = true; f.version = '2.0';
    window.fbq = f;
    window.fbq('init', metaPixel.pixel_id);
    window.fbq('track', 'PageView', {}, { eventID: makeEventId() });
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.append(s);
  }

  async function bootstrap() {
    const revision = consentRevision;
    const consent = readConsentChoices();
    try {
      const res = await fetch('/api/collect/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          landing_path: pagePath,
          referrer_host: getReferrerHost(),
          params: collectLandingParams(),
          page_variant: pageVariant,
          consent,
          gpc: navigator.globalPrivacyControl === true
        })
      });
      if (!res.ok) return;
      const data = await res.json();
      sessionId = data.session_id || '';
      eventNonce = data.event_nonce || '';
      delivrConfig = data.delivr || delivrConfig;
      metaPixel = data.meta_pixel || metaPixel;
      if (revision === consentRevision) {
        window.__avSetAnalyticsConfig?.(data.ga4);
      } else {
        void window.__avTelemetry.updateConsent(readConsentChoices());
      }
      recordVisiblePageView();
      if (metaPixel.enabled) loadMetaPixelIfEnabled();
      if (delivrConfig.enabled) runDelivrCaptureIfEligible();
      if (data.verify_nonce) runInvisibleTurnstile(data.verify_nonce);
      if (flushQueue.length && eventNonce) scheduleFlush(false);
    } catch {}
  }

  // Interaction & active-time tracking
  for (const evName of ['pointerdown', 'keydown', 'scroll', 'touchstart']) {
    window.addEventListener(evName, () => { tickActive(); lastInteraction = Date.now(); }, { passive: true });
  }
  setInterval(tickActive, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      lastTick = Date.now();
      recordVisiblePageView();
    } else {
      flushActiveTime(true);
    }
  });
  window.addEventListener('pagehide', () => flushActiveTime(true));

  // Click tracking: CTA, phone taps, email, directions, shop
  document.addEventListener('click', (ev) => {
    const a = ev.target?.closest?.('a');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('tel:')) enqueue('phone_tap');
    else if (href.startsWith('mailto:')) enqueue('email_click');
    else if (/^https:\/\/www\.google\.com\/maps\/search\//i.test(href)) enqueue('directions_click');
    else if (href.startsWith('/get-a-quote/')) enqueue('cta_click', { cta_target: '/get-a-quote/' });
    else if (a.hasAttribute('data-shop') || /^https:\/\/(shop\.|www\.)theautovos\.com(?:\/shop|\/$)/.test(href)) enqueue('shop_click');
  });

  // Deliberate map open: Contact button click OR explicit pointer/focus interaction with footer map frame (never passive scroll).
  document.querySelectorAll('[data-map]').forEach((btn) => {
    btn.addEventListener('click', () => enqueue('map_open', { map_source: 'contact_button' }));
  });
  let footerMapInteracted = false;
  const footerMapFrame = document.getElementById('footer-map');
  if (footerMapFrame) {
    const markFooterMap = () => {
      if (footerMapInteracted) return;
      footerMapInteracted = true;
      enqueue('map_open', { map_source: 'footer_interaction' });
    };
    footerMapFrame.addEventListener('pointerdown', markFooterMap, { once: true });
    footerMapFrame.addEventListener('focusin', markFooterMap, { once: true });
  }

  // Address view tracking (IntersectionObserver: >=50% visible for >=1s while tab is visible)
  const addressBlocks = document.querySelectorAll('[data-address-block], address');
  if (addressBlocks.length && 'IntersectionObserver' in window) {
    let addressSent = false;
    let timer = null;
    const io = new IntersectionObserver((entries) => {
      if (addressSent) return;
      const anyVisible = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5 && document.visibilityState === 'visible');
      if (anyVisible && !timer) {
        timer = setTimeout(() => {
          if (!addressSent && document.visibilityState === 'visible') {
            addressSent = true;
            enqueue('address_view');
            io.disconnect();
          }
        }, 1000);
      } else if (!anyVisible && timer) {
        clearTimeout(timer);
        timer = null;
      }
    }, { threshold: 0.5 });
    addressBlocks.forEach((el) => io.observe(el));
  }

  // Form progress milestones (strictly milestone enums + bounded service ID — NEVER typed values!)
  const form = document.querySelector('#inquiry');
  if (form) {
    const formLocation = location.pathname.startsWith('/get-a-quote') ? 'quote_page' : 'footer';
    const seenSteps = new Set();
    const markStep = (step, extra = {}) => {
      if (seenSteps.has(step)) return;
      seenSteps.add(step);
      enqueue('form_progress', { step, form_location: formLocation, ...extra });
    };
    form.addEventListener('input', (ev) => {
      markStep('form_start');
      const name = ev.target?.name;
      if (name === 'service' && serviceIds.includes(ev.target.value)) markStep('service_selected', { service: ev.target.value });
      else if (name === 'vehicle' && ev.target.value.trim()) markStep('vehicle_entered');
      else if ((name === 'email' || name === 'phone' || name === 'name') && ev.target.value.trim()) markStep('contact_entered');
    });
    form.addEventListener('change', (ev) => {
      const name = ev.target?.name;
      if (name === 'service' && serviceIds.includes(ev.target.value)) markStep('service_selected', { service: ev.target.value });
      else if (name === 'consent' && ev.target.checked) markStep('consent_checked');
    });
    form.addEventListener('submit', () => markStep('submit_attempted'));
  }

  // Expose minimal coordination bridge for client.js (consent updates & deduplicated Pixel Lead eventID)
  window.__avTelemetry = {
    updateConsent: (choices) => {
      const revision = ++consentRevision;
      consentRequest = consentRequest.then(async () => {
        try {
          const res = await fetch('/api/collect/consent', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            keepalive: true,
            body: JSON.stringify({ session_id: sessionId, ...choices, gpc: navigator.globalPrivacyControl === true })
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (revision !== consentRevision) return;
            window.__avSetAnalyticsConfig?.(data.ga4);
            if (data.delivr) {
              delivrConfig = data.delivr;
              if (delivrConfig.enabled) runDelivrCaptureIfEligible();
            }
          }
        } catch {}
      });
      return consentRequest;
    },
    onLeadAccepted: (leadEventId, service) => {
      // Deduplicate browser Meta Pixel Lead with server CAPI using the exact server-issued event_id.
      if (metaPixel.enabled && typeof window.fbq === 'function' && leadEventId) {
        window.fbq('track', 'Lead', { content_category: serviceIds.includes(service) ? service : 'general' }, { eventID: leadEventId });
      }
    }
  };

  bootstrap();
})();
