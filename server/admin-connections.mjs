export const chatgptPermissionsPath = '/admin/chatgpt-permissions.webp';

export const connectionsPanel = `
<section id="panel-connections" role="tabpanel" aria-labelledby="tab-connections" class="adm-panel" hidden>
  <div class="adm-card-glass">
    <div class="adm-card-bar"><h2 class="adm-card-title">Connect an agent</h2></div>
    <div class="adm-card-body adm-connections">
      <p>Use your Auto Vos sign-in to connect ChatGPT, Claude or Gemini. Clients with bearer-token support can use a token from this page.</p>
      <div class="adm-connection-actions">
        <button type="button" id="mcp-copy-endpoint" class="adm-btn">Copy MCP URL</button>
        <button type="button" id="mcp-copy-prompt" class="adm-btn">Copy agent setup prompt</button>
      </div>
      <section class="adm-chatgpt-guide" aria-labelledby="chatgpt-guide-heading">
        <h3 id="chatgpt-guide-heading">Connect ChatGPT</h3>
        <details>
          <summary>ChatGPT on the web</summary>
          <ol>
            <li>Open <a href="https://chatgpt.com/plugins">Plugins</a>, select <strong>+</strong>, then <strong>Add custom MCP server</strong>. Name it <strong>Auto Vos</strong>.</li>
            <li>Use <strong>Copy MCP URL</strong> above, paste it into the server URL field and choose <strong>OAuth</strong>. Review the connection prompt and select <strong>Create as a plugin</strong>.</li>
            <li>Install and connect the plugin. Sign in to Auto Vos, choose <strong>Analytics read-only</strong>, then select <strong>Connect</strong>. In a new chat, type <strong>@Auto Vos</strong> and select the plugin.</li>
          </ol>
          <p>If <strong>Add custom MCP server</strong> is missing, check your <a href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt">ChatGPT plan and workspace permissions</a>.</p>
        </details>
        <details>
          <summary>ChatGPT desktop app</summary>
          <ol>
            <li>Open <strong>Settings → MCP servers → Add server</strong>. Name it <strong>auto-vos</strong> and choose <strong>Streamable HTTP</strong>.</li>
            <li>Paste the URL from <strong>Copy MCP URL</strong>, save, then select <strong>Restart</strong>.</li>
            <li>Select <strong>Authenticate</strong>, sign in to Auto Vos and connect with <strong>Analytics read-only</strong>. In a new Codex chat, type <strong>/mcp</strong> to check the connection.</li>
          </ol>
        </details>
        <details>
          <summary>See the Auto Vos connection screen</summary>
          <figure class="adm-chatgpt-screenshot">
            <img src="${chatgptPermissionsPath}" width="512" height="186" loading="lazy" alt="Auto Vos permission screen. Analytics read-only is selected, with Cancel and Connect buttons below.">
            <figcaption class="adm-muted">Choose Analytics read-only to start.</figcaption>
          </figure>
        </details>
        <p>Try asking, “How many visits and inquiries did we get this week?”</p>
      </section>
      <dl class="adm-client-steps">
        <dt>Claude</dt><dd>Customize → Connectors → Add custom connector → paste the URL → connect.</dd>
        <dt>Codex</dt><dd><button id="mcp-copy-codex" type="button" class="adm-btn">Copy Codex command</button></dd>
        <dt>Gemini web</dt><dd>Settings → Connected Apps → Add a custom app → paste the URL → connect.</dd>
        <dt>Gemini CLI</dt><dd><button id="mcp-copy-gemini" type="button" class="adm-btn">Copy Gemini CLI commands</button></dd>
      </dl>
      <p id="mcp-setup-status" role="status" hidden></p>
    </div>
  </div>
  <div class="adm-card-glass">
    <div class="adm-card-bar"><h2 class="adm-card-title">Access tokens and apps</h2></div>
    <div class="adm-card-body adm-connections">
      <form id="mcp-token-form">
        <fieldset id="mcp-token-fields" disabled>
          <legend>Create a token for your account</legend>
          <label for="mcp-token-label">Name</label>
          <input id="mcp-token-label" name="label" maxlength="80" required placeholder="Work laptop">
          <label for="mcp-token-preset">Permissions</label>
          <select id="mcp-token-preset"></select>
          <fieldset id="mcp-custom" hidden>
            <legend>Custom permissions</legend><div id="mcp-scopes"></div>
          </fieldset>
          <p id="mcp-preset-summary" class="adm-muted"></p>
          <button class="adm-btn adm-btn--blue" type="submit">Create token</button>
        </fieldset>
      </form>
      <p id="mcp-connections-status" role="status">Loading connections…</p>
      <ul id="mcp-token-list" class="adm-connection-list" aria-label="Access tokens and connected apps"></ul>
    </div>
  </div>
  <div class="adm-card-glass">
    <div class="adm-card-bar"><h2 class="adm-card-title">Dashboard users</h2></div>
    <div class="adm-card-body adm-connections">
      <p>Everyone added here has full dashboard access and signs in through Cloudflare Access.</p>
      <form id="dashboard-user-form">
        <fieldset id="dashboard-user-fields" disabled>
          <legend>Add a dashboard user</legend>
          <label for="dashboard-user-email">Sign-in email</label>
          <input id="dashboard-user-email" name="email" type="email" maxlength="254" required>
          <button class="adm-btn adm-btn--blue" type="submit">Add user</button>
        </fieldset>
      </form>
      <p id="dashboard-users-status" role="status">Loading users…</p>
      <ul id="dashboard-user-list" class="adm-connection-list" aria-label="Dashboard users"></ul>
    </div>
  </div>
  <dialog id="mcp-token-dialog" class="adm-dialog" aria-labelledby="mcp-token-heading">
    <div class="adm-dialog-form">
      <h2 id="mcp-token-heading">Save your token</h2>
      <p>Copy it to your password manager or client’s credential settings. You’ll only see it once.</p>
      <label for="mcp-token-secret">Access token</label>
      <input id="mcp-token-secret" type="password" autocomplete="off" spellcheck="false" readonly>
      <div class="adm-dialog-actions">
        <form method="dialog"><button class="adm-btn" type="submit" autofocus>Done</button></form>
        <button class="adm-btn adm-btn--blue" id="mcp-copy-secret" type="button">Copy token</button>
      </div>
      <p id="mcp-secret-status" role="status"></p>
    </div>
  </dialog>
</section>`;

export const connectionsCss = `
.adm-connections { display: grid; gap: .65rem; }
.adm-connections p { margin: 0; }
.adm-connection-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.adm-chatgpt-guide { display: grid; gap: .55rem; max-width: 65ch; }
.adm-chatgpt-guide h3 { margin: 0; font-size: 1em; }
.adm-chatgpt-guide summary { font-weight: 650; }
.adm-chatgpt-guide ol { margin: .45rem 0; padding-inline-start: 1.35rem; }
.adm-chatgpt-guide li + li { margin-top: .3rem; }
.adm-chatgpt-screenshot { margin: .55rem 0 0; }
.adm-chatgpt-screenshot img { display: block; max-width: 100%; height: auto; }
.adm-chatgpt-screenshot figcaption { margin-top: .35rem; }
.adm-client-steps { display: grid; grid-template-columns: minmax(6rem,max-content) 1fr; gap: .5rem 1rem; margin: .3rem 0; }
.adm-client-steps dt { font-weight: 650; }
.adm-client-steps dd { margin: 0; overflow-wrap: anywhere; }
.adm-connections fieldset { display: grid; justify-items: start; gap: .45rem; border: 0; padding: 0; margin: 0; min-inline-size: 0; }
.adm-connections legend { margin-bottom: .35rem; font-weight: 650; }
.adm-connections input:not([type="checkbox"]), .adm-connections select, #mcp-token-secret { max-width: 100%; padding: .4rem; }
#mcp-scopes { display: grid; gap: .35rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); width: 100%; }
#mcp-custom { width: 100%; margin: .4rem 0; }
#mcp-scopes label { display: flex; align-items: start; gap: .4rem; }
.adm-connection-list { list-style: none; margin: 0; padding: 0; }
.adm-connection-list li { padding-block: .55rem; display: flex; align-items: start; justify-content: space-between; gap: .5rem; flex-wrap: wrap; }
.adm-connection-list li + li { border-top: 1px solid currentColor; }
.adm-connection-list li div { min-width: 0; overflow-wrap: anywhere; display: grid; }
.adm-connection-list li button + button { margin-inline-start: .35rem; }
.adm-consent { width: min(32rem, calc(100% - 2rem)); margin: 2rem auto; }
.adm-consent dt { font-weight: 650; }
.adm-consent dd { margin: 0 0 .4rem; }
@media(max-width:480px) {
  .adm-client-steps { display: block; }
  .adm-client-steps dd { margin-block-end: .55rem; }
}
`;

// Served to the browser as source, independent of Wrangler's Worker bundle.
export const connectionsJs = String.raw`function wireConnections({ api, showStatus }) {
  const find = (id) => document.getElementById(id);
  const endpoints = '/api/admin/mcp-tokens';
  const endpoint = location.origin + '/mcp';
  let scopeLabels = {};
  let presets = {};
  let operatorEmail = '';

  function append(parent, tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }

  function status(id, message) {
    find(id).textContent = message;
    find(id).hidden = !message;
  }

  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      status('mcp-setup-status', message);
    } catch {
      // Leave manual copy available even when the browser denies clipboard access.
      const field = append(find('mcp-setup-status'), 'textarea');
      find('mcp-setup-status').hidden = false;
      field.setAttribute('aria-label', 'Setup text');
      field.readOnly = true;
      field.value = text;
      field.select();
    }
  }

  for (const [id, text, message] of [
    ['mcp-copy-endpoint', endpoint, 'MCP URL copied.'],
    ['mcp-copy-prompt', 'Connect Auto Vos using Streamable HTTP at ' + endpoint +
      '. Use OAuth if available. If you require a bearer token, ask me to add a scoped Auto Vos token in your secure local credential settings. Discover your tools after connecting.', 'Setup prompt copied.'],
    ['mcp-copy-codex', 'codex mcp add auto-vos --url ' + endpoint, 'Codex command copied.'],
    ['mcp-copy-gemini', 'gemini mcp add --transport http auto-vos ' + endpoint + '\n' +
      '# Then enter /mcp auth auto-vos at the Gemini CLI prompt.', 'Gemini CLI setup copied.']
  ]) {
    find(id).addEventListener('click', () => { status('mcp-setup-status', ''); void copy(text, message); });
  }

  function setPreset() {
    const preset = presets[find('mcp-token-preset').value];
    find('mcp-custom').hidden = Boolean(preset);
    find('mcp-custom').disabled = Boolean(preset);
    find('mcp-preset-summary').textContent = preset
      ? preset.scopes.map((id) => scopeLabels[id]).join(' · ')
      : 'Choose the permissions this token needs.';
  }

  find('mcp-token-preset').addEventListener('change', setPreset);

  function revealToken(secret) {
    find('mcp-token-secret').value = secret;
    find('mcp-token-secret').type = 'password';
    find('mcp-secret-status').textContent = '';
    find('mcp-token-dialog').showModal();
  }

  find('mcp-token-dialog').addEventListener('close', () => {
    find('mcp-token-secret').value = '';
    find('mcp-token-secret').type = 'password';
    find('mcp-secret-status').textContent = '';
  });

  find('mcp-copy-secret').addEventListener('click', async () => {
    const field = find('mcp-token-secret');
    try {
      await navigator.clipboard.writeText(field.value);
      find('mcp-secret-status').textContent = 'Token copied.';
    } catch {
      field.type = 'text';
      field.focus();
      field.select();
      find('mcp-secret-status').textContent = 'Copy the selected token.';
    }
  });

  function button(parent, text, handler, label) {
    const control = append(parent, 'button', text);
    control.type = 'button';
    control.className = 'adm-btn';
    control.setAttribute('aria-label', label);
    control.addEventListener('click', async () => {
      control.disabled = true;
      try { await handler(); }
      catch (error) { showStatus(error.message, 'error'); }
      finally { control.disabled = false; }
    });
  }

  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });

  async function loadTokens() {
    const data = await api(endpoints);
    const menu = find('mcp-token-preset');
    scopeLabels = data.scopes;
    presets = data.presets;
    if (!menu.options.length) {
      for (const [id, preset] of Object.entries(presets)) append(menu, 'option', preset.label).value = id;
      append(menu, 'option', 'Custom permissions').value = 'custom';
      for (const [scope, label] of Object.entries(scopeLabels)) {
        const wrap = append(find('mcp-scopes'), 'label');
        const check = append(wrap, 'input');
        check.type = 'checkbox';
        check.name = 'scope';
        check.value = scope;
        append(wrap, 'span', label);
      }
      setPreset();
    }

    const list = find('mcp-token-list');
    list.replaceChildren();
    for (const entry of data.tokens) {
      const item = append(list, 'li');
      const description = append(item, 'div');
      append(description, 'strong', entry.label);
      const expired = (entry.claim_by || entry.refresh_expires_at) && new Date(entry.claim_by || entry.refresh_expires_at) <= new Date();
      const state = entry.revoked_at ? 'Revoked' : expired ? 'Expired' : entry.claim_by ? 'Ready to reveal' : 'Active';
      append(description, 'span', [entry.owner_email, entry.kind === 'oauth' ? 'Connected app' : 'Token', state].join(' · '));
      const details = append(description, 'details');
      append(details, 'summary', 'Permissions');
      append(details, 'p', entry.scopes.map((scope) => scopeLabels[scope]).filter(Boolean).join(' · '));
      if (entry.revoked_at || expired) continue;
      const actions = append(item, 'span');
      if (entry.owner_email === operatorEmail && entry.claim_by) {
        button(actions, 'Reveal', async () => {
          revealToken((await post(endpoints + '/' + entry.id + '/claim', {})).token);
          await loadTokens();
        }, 'Reveal ' + entry.label);
      }
      button(actions, 'Revoke', async () => {
        if (!window.confirm('Revoke “' + entry.label + '” for ' + entry.owner_email + '?')) return;
        await post(endpoints + '/' + entry.id + '/revoke', {});
        await loadTokens();
        status('mcp-connections-status', 'Connection revoked.');
      }, 'Revoke ' + entry.label + ' for ' + entry.owner_email);
    }
    find('mcp-token-fields').disabled = false;
    status('mcp-connections-status', data.tokens.length ? '' : 'No tokens or connected apps yet.');
  }

  async function loadUsers() {
    const data = await api('/api/admin/users');
    const list = find('dashboard-user-list');
    list.replaceChildren();
    for (const user of data.users) {
      const item = append(list, 'li');
      append(item, 'strong', user.email);
      append(item, 'span', user.ready ? 'Has access' : 'Pending · add this email again to retry');
    }
    find('dashboard-user-fields').disabled = !data.invitations_available;
    status('dashboard-users-status', data.invitations_available ? '' : 'Cloudflare Access invitations are unavailable.');
  }

  find('mcp-token-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = find('mcp-token-fields');
    const data = new FormData(event.currentTarget);
    const scopes = presets[find('mcp-token-preset').value]?.scopes || data.getAll('scope');
    fields.disabled = true;
    try {
      const result = await post(endpoints, { label: data.get('label'), scopes });
      revealToken(result.token);
      find('mcp-token-label').value = '';
      await loadTokens();
    } catch (error) {
      showStatus(error.message, 'error');
    } finally {
      fields.disabled = false;
    }
  });

  find('dashboard-user-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = find('dashboard-user-email').value.trim();
    if (!window.confirm('Give ' + email + ' full access to the Auto Vos dashboard?')) return;
    const fields = find('dashboard-user-fields');
    fields.disabled = true;
    try {
      await post('/api/admin/users', { email });
      find('dashboard-user-email').value = '';
      await loadUsers();
      status('dashboard-users-status', email + ' can sign in to the dashboard.');
    } catch (error) {
      status('dashboard-users-status', error.message);
    } finally {
      fields.disabled = false;
    }
  });

  return async () => {
    try {
      operatorEmail = (await api('/api/admin/me')).operator.email;
      await Promise.all([
        loadTokens().catch((error) => status('mcp-connections-status', error.message)),
        loadUsers().catch((error) => status('dashboard-users-status', error.message))
      ]);
    } catch (error) {
      showStatus(error.message, 'error');
    }
  };
}`;
