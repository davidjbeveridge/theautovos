// Restricted quote draft autosave, same-device resume, discard, and terminal-state protection.
// Active only in live inquiry mode; never stores or sends real entries in local simulated previews.
(() => {
  if (typeof document === 'undefined' || !document.body) return;
  const form = document.querySelector('#inquiry');
  if (!form || document.body.dataset.inquiryMode !== 'live') return;

  const statusEl = document.querySelector('#draft-status');
  const discardBtn = document.querySelector('#discard-draft');
  const DRAFT_KEY = 'av-active-draft-id';

  let draftId = '';
  let clientSeq = 0;
  let saveTimer = null;
  let terminal = false; // true after discard or submit so delayed saves never fire

  function setDraftUi(text, showDiscard) {
    if (statusEl) {
      statusEl.textContent = text || '';
      statusEl.hidden = !text;
    }
    if (discardBtn) discardBtn.hidden = !showDiscard;
  }

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'drf-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function snapshotForm() {
    return {
      service: form.elements.service?.value || '',
      vehicle: form.elements.vehicle?.value || '',
      timing: form.elements.timing?.value || '',
      message: form.elements.message?.value || '',
      name: form.elements.name?.value || '',
      reply: form.elements.reply?.value || 'email',
      email: form.elements.email?.value || '',
      phone: form.elements.phone?.value || '',
      followup_permission: Boolean(form.elements.followup_consent?.checked)
    };
  }

  function hasAnyDraftValue(snap) {
    return Boolean(snap.service || snap.vehicle.trim() || snap.timing.trim() || snap.message.trim() || snap.name.trim() || snap.email.trim() || snap.phone.trim());
  }

  async function saveNow() {
    if (terminal) return;
    const snap = snapshotForm();
    if (!hasAnyDraftValue(snap)) return;
    if (!draftId) {
      draftId = makeId();
      try { sessionStorage.setItem(DRAFT_KEY, draftId); } catch {}
    }
    clientSeq += 1;
    const seq = clientSeq;
    const targetId = draftId;
    try {
      const res = await fetch('/api/drafts/' + encodeURIComponent(targetId), {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...snap, client_seq: seq })
      });
      if (res.status === 409) {
        // Draft was already discarded, submitted, or expired — do not restore.
        terminal = true;
        draftId = '';
        try { sessionStorage.removeItem(DRAFT_KEY); } catch {}
        setDraftUi('', false);
        return;
      }
      if (res.ok && !terminal) {
        setDraftUi('Draft saved on this device (expires after 7 days).', true);
      }
    } catch {
      // Non-blocking: form stays usable offline/on transient error.
    }
  }

  function scheduleSave() {
    if (terminal) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }

  async function resumeDraft() {
    try {
      const res = await fetch('/api/drafts/current', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      const d = data?.draft;
      if (!d || d.status !== 'active') return;
      draftId = d.id;
      clientSeq = Number(d.client_seq || 0);
      try { sessionStorage.setItem(DRAFT_KEY, draftId); } catch {}
      for (const k of ['service', 'vehicle', 'timing', 'message', 'name', 'reply', 'email', 'phone']) {
        if (d[k] && form.elements[k] && !form.elements[k].value) {
          form.elements[k].value = d[k];
        }
      }
      if (form.elements.followup_consent) {
        form.elements.followup_consent.checked = Boolean(d.followup_permission);
      }
      form.elements.reply?.dispatchEvent(new Event('change'));
      setDraftUi('Resumed your saved quote draft (expires after 7 days).', true);
    } catch {}
  }

  async function discardDraft() {
    clearTimeout(saveTimer);
    const idToDiscard = draftId;
    terminal = true;
    draftId = '';
    try { sessionStorage.removeItem(DRAFT_KEY); } catch {}
    form.reset();
    form.elements.reply?.dispatchEvent(new Event('change'));
    if (idToDiscard) {
      try {
        await fetch('/api/drafts/' + encodeURIComponent(idToDiscard) + '/discard', {
          method: 'POST',
          credentials: 'same-origin'
        });
      } catch {}
    }
    setDraftUi('Saved draft discarded.', false);
    // Allow starting a brand-new draft with a fresh ID on subsequent typing.
    setTimeout(() => { terminal = false; clientSeq = 0; }, 0);
  }

  form.addEventListener('input', scheduleSave);
  form.addEventListener('change', scheduleSave);
  if (discardBtn) discardBtn.addEventListener('click', discardDraft);

  window.__avDrafts = {
    getActiveDraftId: () => (terminal ? '' : draftId),
    markSubmitted: () => {
      clearTimeout(saveTimer);
      terminal = true;
      draftId = '';
      try { sessionStorage.removeItem(DRAFT_KEY); } catch {}
      setDraftUi('', false);
    }
  };

  resumeDraft();
})();
