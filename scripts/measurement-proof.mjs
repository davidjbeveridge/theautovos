import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
  : 'playwright');
const origin = 'https://theautovos.com';
const live = process.argv.includes('--live');
const measurementId = 'G-EPXNMKTC39';
const googleHost = /(^|\.)(googletagmanager|google-analytics|analytics\.google)\.com$/;
const privacyLink = 'https://policies.google.com/technologies/partner-sites';
const types = new Map([['.html', 'text/html'], ['.js', 'text/javascript'], ['.css', 'text/css']]);
const browser = await chromium.launch({ channel: 'chrome', headless: true });

try {
  const ctx = await browser.newContext();
  if (!live) {
    await ctx.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'www.googletagmanager.com') {
        return route.fulfill({ contentType: 'text/javascript', body: `
          document.cookie='_ga=fixture; Path=/';
          document.cookie='_ga_EPXNMKTC39=fixture; Path=/';
          fetch('https://www.google-analytics.com/g/collect?en=page_view',{method:'POST',mode:'no-cors'});
        ` });
      }
      if (url.origin !== origin) return route.fulfill({ status: 204 });
      if (url.pathname.startsWith('/api/collect/')) {
        const body = route.request().postDataJSON();
        const enabled = (body.analytics || body.consent?.analytics) === 'granted';
        return route.fulfill({ json: {
          ga4: enabled ? { enabled, measurement_id: measurementId } : { enabled },
          session_id: 'fixture',
          event_nonce: 'fixture'
        } });
      }
      const file = path.join('dist-production', url.pathname, url.pathname.endsWith('/') ? 'index.html' : '');
      try {
        return await route.fulfill({
          body: await fs.readFile(file),
          contentType: types.get(path.extname(file)) || 'application/octet-stream'
        });
      } catch {
        return route.fulfill({ status: 404 });
      }
    });
  }
  const googleRequests = [];
  ctx.on('request', request => {
    const url = new URL(request.url());
    if (googleHost.test(url.hostname)) googleRequests.push(url.pathname);
  });
  const page = await ctx.newPage();
  const choice = page.locator('#analytics-choice');
  const decline = () => choice.getByRole('button', { name: 'No thanks', exact: true });
  const openChoices = () => page.getByRole('button', { name: 'Analytics choices', exact: true }).click();
  async function navigate(target, route) {
    const session = target.waitForResponse(response =>
      response.url() === origin + '/api/collect/session' && response.ok());
    await target.goto(origin + route, { waitUntil: 'domcontentloaded' });
    await session;
  }
  const consent = value => page.waitForResponse(response =>
    response.url() === origin + '/api/collect/consent' &&
    response.request().postDataJSON().analytics === value && response.ok());

  await navigate(page, '/privacy/');
  assert.equal(await page.getByRole('link', { name: /How Google uses this data/ }).getAttribute('href'), privacyLink);
  assert.deepEqual(googleRequests, []);
  const denied = consent('denied');
  await decline().click();
  assert.equal((await (await denied).json()).ga4.enabled, false);
  await navigate(page, '/contact/');
  assert.deepEqual(googleRequests, []);
  console.log('Declining produced zero Google Analytics requests.');

  await openChoices();
  const allowed = consent('granted');
  const sent = page.waitForRequest(request => {
    const url = new URL(request.url());
    return googleHost.test(url.hostname) && url.pathname.endsWith('/collect');
  }, { timeout: 15000 });
  await choice.getByRole('button', { name: 'Allow analytics', exact: true }).click();
  assert.deepEqual((await (await allowed).json()).ga4, { enabled: true, measurement_id: measurementId });
  await sent;
  const second = await ctx.newPage();
  await navigate(second, '/privacy/');
  await second.waitForFunction(id => window['ga-disable-' + id] === false, measurementId);
  console.log('Opt-in loaded GA4 and sent an Analytics request.');

  await openChoices();
  const withdrawn = consent('denied');
  await decline().click();
  assert.equal((await (await withdrawn).json()).ga4.enabled, false);
  await second.waitForFunction(id => window['ga-disable-' + id] === true, measurementId);
  const sentBeforeNavigation = googleRequests.length;
  await navigate(page, '/privacy/');
  await navigate(second, '/contact/');
  assert.equal(googleRequests.length, sentBeforeNavigation);
  assert.deepEqual((await ctx.cookies(origin)).filter(cookie => /^_ga(?:_|$)/.test(cookie.name)), []);
  console.log('Withdrawal disabled GA4 across tabs, cleared GA cookies and stopped new Analytics requests.');
} finally {
  await browser.close();
}
