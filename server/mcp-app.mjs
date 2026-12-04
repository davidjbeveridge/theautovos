export const analyticsResource = {
  uri: 'ui://auto-vos/analytics-v1.html',
  name: 'Auto Vos analytics',
  description: 'Traffic and business performance with an interactive daily view.',
  mimeType: 'text/html;profile=mcp-app',
  _meta: { ui: { csp: { connectDomains: [], resourceDomains: [], frameDomains: [] }, prefersBorder: true } }
};

export const analyticsHtml = `<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><title>Auto Vos analytics</title>
<style>
body { margin: 0; font: 1rem/1.5 system-ui, sans-serif; color: CanvasText; background: Canvas; }
main { padding: 1rem; max-width: 56rem; margin: auto; }
h1 { margin: 0; font-size: 1.25rem; }
p { margin: .35rem 0 .9rem; }
dl { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(9rem,100%),1fr)); gap: .75rem; }
dl div { border: 1px solid GrayText; padding: .6rem .75rem; }
dd { margin: 0; font-size: 1.3rem; font-weight: 650; }
button, select, summary { font: inherit; }
select { margin-inline-start: .35rem; }
details { margin-top: .8rem; }
summary { cursor: pointer; }
table { width: 100%; border-collapse: collapse; margin-top: .5rem; }
th, td { text-align: start; padding: .25rem .5rem; border-bottom: 1px solid GrayText; }
td { text-align: end; font-variant-numeric: tabular-nums; }
tbody tr:last-child * { border: 0; }
.chart { display: flex; gap: 2px; align-items: end; height: 6rem; margin-top: .75rem; }
.bar { flex: 1; min-width: 0; background: CanvasText; }
</style>
<body><main>
<h1>Auto Vos analytics</h1><p id="period" role="status">Loading analytics…</p>
<dl id="totals" hidden></dl>
<section id="trend" hidden aria-label="Daily performance">
<label for="metric">Daily metric</label><select id="metric">
<option value="visits">Visits</option><option value="inquiries">Inquiries</option>
<option value="paid_jobs">Paid jobs</option><option value="net_revenue_cents">Net revenue</option></select>
<div id="chart" class="chart" aria-hidden="true"></div>
<details><summary>Daily values</summary><table aria-label="Daily metric values">
<thead><tr><th scope="col">Date</th><th scope="col" id="column">Visits</th></tr></thead><tbody id="rows"></tbody>
</table></details></section>
</main>
<script>
(() => {
  const get = (id) => document.getElementById(id);
  const append = (parent, tag, text) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  };
  const number = new Intl.NumberFormat('en-US');
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const format = (value, dollars = false) => typeof value === 'number' && Number.isFinite(value)
    ? (dollars ? currency.format(value / 100) : number.format(value)) : 'Unavailable';
  let series = [];
  let connected = false;
  let lastSize = '';
  const post = (method, params) => parent.postMessage({ jsonrpc: '2.0', method, params }, '*');
  const renderTrend = () => {
    const metric = get('metric').value;
    get('column').textContent = get('metric').selectedOptions[0].textContent;
    const values = series.map((day) => Number(day[metric]) || 0);
    const max = Math.max(1, ...values.map(Math.abs));
    get('rows').replaceChildren();
    get('chart').replaceChildren();
    series.forEach((day, i) => {
      const bar = append(get('chart'), 'div');
      bar.className = 'bar';
      bar.style.height = Math.max(2, Math.abs(values[i]) * 100 / max) + '%';
      if (values[i] < 0) bar.style.opacity = '0.5';
      const row = append(get('rows'), 'tr');
      append(row, 'th', day.stat_date).scope = 'row';
      append(row, 'td', format(day[metric], metric === 'net_revenue_cents'));
    });
  };
  function render(result) {
    const data = result?.structuredContent;
    get('totals').hidden = true;
    get('trend').hidden = true;
    if (!data || result.isError) { get('period').textContent = 'Analytics unavailable.'; return; }
    get('period').textContent = 'Last ' + format(data.window_days) + ' days';
    if (data.metrics) {
      const metrics = data.metrics;
      const totals = get('totals');
      totals.replaceChildren();
      for (const [label, value, dollars] of [
        ['Human visits', metrics.visits?.human],
        ['Inquiries', metrics.inquiries?.accepted],
        ['Paid jobs', metrics.paid_jobs?.count],
        ['Net revenue', metrics.paid_jobs?.net_revenue_cents, true]
      ]) {
        const row = append(totals, 'div');
        append(row, 'dt', label);
        append(row, 'dd', format(value, dollars));
      }
      totals.hidden = false;
    }
    if (Array.isArray(data.series) && data.series.length) {
      series = data.series;
      renderTrend();
      get('trend').hidden = false;
    }
  }
  get('metric').addEventListener('change', renderTrend);
  window.addEventListener('message', ({ source, data }) => {
    if (source !== parent || data?.jsonrpc !== '2.0') return;
    if (!connected && data.id === 'auto-vos-ui' && data.result) {
      connected = true;
      post('ui/notifications/initialized', {});
      new ResizeObserver(() => {
        const size = { width: document.documentElement.clientWidth, height: Math.ceil(document.querySelector('main').getBoundingClientRect().height) };
        const key = size.width + 'x' + size.height;
        if (key !== lastSize) { lastSize = key; post('ui/notifications/size-changed', size); }
      }).observe(document.querySelector('main'));
    }
    if (connected && data.method === 'ui/notifications/tool-result') render(data.params);
    if (connected && data.method === 'ui/notifications/tool-cancelled') get('period').textContent = 'Analytics request canceled.';
    if (connected && (data.method === 'ui/resource-teardown' || data.method === 'ping') && data.id !== undefined) {
      parent.postMessage({ jsonrpc: '2.0', id: data.id, result: {} }, '*');
    }
  });
  parent.postMessage({ jsonrpc: '2.0', id: 'auto-vos-ui', method: 'ui/initialize', params: {
    appInfo: { name: 'Auto Vos analytics', version: '1.0.0' }, appCapabilities: { availableDisplayModes: ['inline'] }, protocolVersion: '2026-01-26'
  } }, '*');
})();
</script></body></html>`;
