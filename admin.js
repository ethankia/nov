(function () {
  const { ICONS, esc, md, fmtDate } = window.NV;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  let state = { links: [], announcements: [], ip: '', adminIps: [], envIps: [] };
  let editingId = null;
  let linksDirty = false;

  /* ---------- api ---------- */
  async function api(method, url, body, file) {
    const opts = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'novaris' } };
    if (file) { opts.body = file; opts.headers['Content-Type'] = file.type || 'application/octet-stream'; }
    else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
    const r = await fetch(url, opts);
    let j = {};
    try { j = await r.json(); } catch {}
    if (r.status === 401 && url !== '/api/admin/login') { showLogin(); throw new Error('Session expired — sign in again'); }
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    return j;
  }

  let toastTimer;
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, 2800);
  }
  const fail = (e) => toast(e.message || String(e), true);

  /* ---------- auth ---------- */
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#password').focus(); }
  async function boot() {
    try {
      state = await api('GET', '/api/admin/state');
      $('#login').hidden = true; $('#app').hidden = false;
      renderPosts(); renderLinks(); renderSecurity();
    } catch { showLogin(); }
  }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginForm button'); btn.disabled = true; $('#loginError').textContent = '';
    try {
      await api('POST', '/api/admin/login', { password: $('#password').value });
      $('#password').value = '';
      await boot();
    } catch (err) { $('#loginError').textContent = err.message; }
    btn.disabled = false;
  });
  $('#logout').addEventListener('click', async () => {
    try { await api('POST', '/api/admin/logout'); } catch {}
    showLogin();
  });

  /* ---------- tabs ---------- */
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $$('.panel').forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
  }));

  /* ---------- uploads ---------- */
  async function upload(file) {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('Use PNG, JPG, GIF or WEBP images');
    if (file.size > 10 * 1024 * 1024) throw new Error('Image must be under 10 MB');
    const { url } = await api('POST', '/api/admin/upload', undefined, file);
    return url;
  }

  /* ---------- announcements ---------- */
  const ta = $('#postBody');
  const preview = () => { $('#preview').innerHTML = md(ta.value) || ''; };
  ta.addEventListener('input', preview);

  function openEditor(post) {
    editingId = post ? post.id : null;
    $('#postTitle').value = post ? post.title : '';
    ta.value = post ? post.body : '';
    $('#postPinned').checked = !!(post && post.pinned);
    $('#savePost').textContent = post ? 'Save changes' : 'Publish';
    $('#editor').hidden = false;
    preview();
    $('#editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#postTitle').focus();
  }
  function closeEditor() { editingId = null; $('#editor').hidden = true; }
  $('#newPost').addEventListener('click', () => openEditor(null));
  $('#cancelPost').addEventListener('click', () => {
    if ((ta.value || $('#postTitle').value) && !confirm('Discard this draft?')) return;
    closeEditor();
  });
  $('#savePost').addEventListener('click', async () => {
    const body = { title: $('#postTitle').value.trim(), body: ta.value, pinned: $('#postPinned').checked };
    if (!body.title) { toast('Add a title first', true); $('#postTitle').focus(); return; }
    const btn = $('#savePost'); btn.disabled = true;
    try {
      if (editingId) await api('PUT', `/api/admin/announcements/${editingId}`, body);
      else await api('POST', '/api/admin/announcements', body);
      toast(editingId ? 'Announcement updated' : 'Announcement published');
      closeEditor();
      await refresh();
    } catch (e) { fail(e); }
    btn.disabled = false;
  });

  function firstImage(text) { const m = /!\[[^\]]*\]\(([^)\s]+)/.exec(text || ''); return m ? m[1] : ''; }

  function renderPosts() {
    const list = $('#postList');
    if (!state.announcements.length) { list.innerHTML = '<div class="empty">No announcements yet</div>'; return; }
    list.innerHTML = state.announcements.map((a) => {
      const img = firstImage(a.body);
      return `<div class="post-row" data-id="${esc(a.id)}">
        ${img ? `<img class="thumb" src="${esc(img)}" alt="">` : ''}
        <div class="info"><div class="t">${esc(a.title)}</div>
          <div class="d">${a.pinned ? '<span class="badge">Pinned</span>' : ''}<span>${fmtDate(a.createdAt)}</span>${a.updatedAt > a.createdAt + 1000 ? `<span>· edited ${fmtDate(a.updatedAt)}</span>` : ''}</div></div>
        <button class="btn ghost sm" data-act="pin">${a.pinned ? 'Unpin' : 'Pin'}</button>
        <button class="btn ghost sm" data-act="edit">Edit</button>
        <button class="btn danger sm" data-act="del">Delete</button>
      </div>`;
    }).join('');
  }
  $('#postList').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]'); if (!btn) return;
    const id = btn.closest('.post-row').dataset.id;
    const post = state.announcements.find((a) => a.id === id); if (!post) return;
    try {
      if (btn.dataset.act === 'edit') openEditor(post);
      if (btn.dataset.act === 'pin') { await api('PUT', `/api/admin/announcements/${id}`, { ...post, pinned: !post.pinned }); await refresh(); }
      if (btn.dataset.act === 'del' && confirm(`Delete "${post.title}"?`)) {
        await api('DELETE', `/api/admin/announcements/${id}`);
        if (editingId === id) closeEditor();
        toast('Announcement deleted'); await refresh();
      }
    } catch (err) { fail(err); }
  });

  /* markdown toolbar */
  function surround(before, after, placeholder) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    const sel = ta.value.slice(s, e) || placeholder;
    ta.setRangeText(before + sel + after, s, e, 'end');
    ta.setSelectionRange(s + before.length, s + before.length + sel.length);
    ta.focus(); preview();
  }
  function prefixLines(fn) {
    const v = ta.value;
    const s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let e = v.indexOf('\n', ta.selectionEnd); if (e === -1) e = v.length;
    const lines = v.slice(s, e).split('\n').map(fn).join('\n');
    ta.setRangeText(lines, s, e, 'end'); ta.focus(); preview();
  }
  function insertAtCursor(text) {
    const s = ta.selectionStart;
    const needsNl = s > 0 && ta.value[s - 1] !== '\n';
    ta.setRangeText((needsNl ? '\n' : '') + text, s, ta.selectionEnd, 'end');
    ta.focus(); preview();
  }
  const actions = {
    bold: () => surround('**', '**', 'bold text'),
    italic: () => surround('_', '_', 'italic text'),
    strike: () => surround('~~', '~~', 'text'),
    h2: () => prefixLines((l) => '## ' + l.replace(/^#+\s*/, '')),
    h3: () => prefixLines((l) => '### ' + l.replace(/^#+\s*/, '')),
    ul: () => prefixLines((l) => '- ' + l),
    ol: () => { let n = 0; prefixLines((l) => `${++n}. ` + l); },
    quote: () => prefixLines((l) => '> ' + l),
    code: () => (ta.value.slice(ta.selectionStart, ta.selectionEnd).includes('\n') ? surround('```\n', '\n```', 'code') : surround('`', '`', 'code')),
    link: () => {
      const url = prompt('Link URL', 'https://'); if (!url) return;
      surround('[', `](${url})`, 'link text');
    },
    hr: () => insertAtCursor('\n---\n'),
    image: () => $('#imageInput').click()
  };
  $('#toolbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-md]'); if (b) actions[b.dataset.md]();
  });
  ta.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'b') { e.preventDefault(); actions.bold(); }
    if (k === 'i') { e.preventDefault(); actions.italic(); }
    if (k === 'k') { e.preventDefault(); actions.link(); }
  });

  async function uploadIntoEditor(files) {
    for (const f of files) {
      const token = `![Uploading ${f.name}…]()`;
      insertAtCursor(token + '\n');
      try {
        const url = await upload(f);
        ta.value = ta.value.replace(token, `![](${url})`);
      } catch (e) { ta.value = ta.value.replace(token + '\n', ''); fail(e); }
      preview();
    }
  }
  $('#imageInput').addEventListener('change', (e) => { uploadIntoEditor([...e.target.files]); e.target.value = ''; });
  ta.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); uploadIntoEditor(files); }
  });
  ta.addEventListener('dragover', (e) => { e.preventDefault(); ta.classList.add('drag'); });
  ta.addEventListener('dragleave', () => ta.classList.remove('drag'));
  ta.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    ta.classList.remove('drag');
    if (files.length) { e.preventDefault(); uploadIntoEditor(files); }
  });

  /* ---------- links ---------- */
  const ICON_NAMES = { game: 'Game', group: 'Group', chat: 'Chat', globe: 'Website', video: 'Video', link: 'Link', star: 'Star' };
  function setDirty(v) { linksDirty = v; $('#saveLinks').disabled = !v; }

  function renderLinks() {
    const list = $('#linkList');
    if (!state.links.length) { list.innerHTML = '<div class="empty">No links</div>'; return; }
    list.innerHTML = state.links.map((l, i) => `
      <div class="link-row" data-i="${i}">
        <div class="order">
          <button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button>
          <button type="button" data-act="down" ${i === state.links.length - 1 ? 'disabled' : ''} title="Move down">▼</button>
        </div>
        <div class="fields">
          <label class="field"><span>Label</span><input class="input" data-f="label" value="${esc(l.label)}" maxlength="60"></label>
          <label class="field"><span>URL <em style="text-transform:none;font-style:normal;letter-spacing:0">(leave empty for “Soon”)</em></span><input class="input" data-f="url" value="${esc(l.url)}" placeholder="https://"></label>
          <div class="sub">
            <label class="field"><span>Section</span><select class="input" data-f="kind">
              <option value="game" ${l.kind === 'game' ? 'selected' : ''}>Game (large card)</option>
              <option value="link" ${l.kind !== 'game' ? 'selected' : ''}>Link</option></select></label>
            <label class="field"><span>Icon</span><select class="input" data-f="icon">
              ${Object.entries(ICON_NAMES).map(([k, n]) => `<option value="${k}" ${l.icon === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            <label class="field"><span>Tag</span><input class="input" data-f="tag" value="${esc(l.tag)}" maxlength="24" placeholder="Optional"></label>
          </div>
          ${l.kind === 'game' ? `<div class="imgfield">
            ${l.image ? `<img src="${esc(l.image)}" alt="">` : '<span class="muted">No thumbnail</span>'}
            <button type="button" class="btn ghost sm" data-act="img">${l.image ? 'Replace' : 'Upload'} thumbnail</button>
            ${l.image ? '<button type="button" class="btn ghost sm" data-act="noimg">Remove</button>' : ''}
          </div>` : ''}
        </div>
        <div class="side"><button type="button" class="btn danger sm" data-act="del">Delete</button></div>
      </div>`).join('');
  }
  $('#linkList').addEventListener('input', (e) => {
    const f = e.target.dataset.f; if (!f) return;
    const i = +e.target.closest('.link-row').dataset.i;
    state.links[i][f] = e.target.value;
    setDirty(true);
    if (f === 'kind') renderLinks();
  });
  let imgTarget = -1;
  $('#linkList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const i = +b.closest('.link-row').dataset.i;
    const L = state.links;
    if (b.dataset.act === 'up' && i > 0) [L[i - 1], L[i]] = [L[i], L[i - 1]];
    else if (b.dataset.act === 'down' && i < L.length - 1) [L[i + 1], L[i]] = [L[i], L[i + 1]];
    else if (b.dataset.act === 'del') { if (!confirm(`Remove "${L[i].label || 'this link'}"?`)) return; L.splice(i, 1); }
    else if (b.dataset.act === 'noimg') L[i].image = '';
    else if (b.dataset.act === 'img') { imgTarget = i; $('#linkImageInput').click(); return; }
    setDirty(true); renderLinks();
  });
  $('#linkImageInput').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f || imgTarget < 0) return;
    try { state.links[imgTarget].image = await upload(f); setDirty(true); renderLinks(); toast('Thumbnail uploaded — save to apply'); }
    catch (err) { fail(err); }
  });
  $('#addLink').addEventListener('click', () => {
    state.links.push({ label: '', url: '', kind: 'link', icon: 'link', tag: '', image: '' });
    setDirty(true); renderLinks();
    const rows = $$('.link-row'); const last = rows[rows.length - 1];
    last.scrollIntoView({ behavior: 'smooth', block: 'center' }); $('[data-f="label"]', last).focus();
  });
  $('#saveLinks').addEventListener('click', async () => {
    try {
      const { links } = await api('PUT', '/api/admin/links', { links: state.links });
      state.links = links; setDirty(false); renderLinks(); toast('Links saved');
    } catch (e) { fail(e); }
  });
  window.addEventListener('beforeunload', (e) => {
    if (linksDirty || (!$('#editor').hidden && ta.value)) { e.preventDefault(); e.returnValue = ''; }
  });

  /* ---------- security ---------- */
  function renderSecurity() {
    $('#myIp').textContent = state.ip;
    $('#ipList').value = (state.adminIps || []).join('\n');
    const env = state.envIps || [];
    $('#envIps').hidden = !env.length;
    $('#envIps').textContent = env.length ? `Also allowed by server setting (ADMIN_IPS): ${env.join(', ')}` : '';
  }
  $('#addMyIp').addEventListener('click', () => {
    const lines = $('#ipList').value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!lines.includes(state.ip)) lines.push(state.ip);
    $('#ipList').value = lines.join('\n');
  });
  $('#saveIps').addEventListener('click', async () => {
    const ips = $('#ipList').value.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    try { const r = await api('PUT', '/api/admin/ips', { ips }); state.adminIps = r.adminIps; renderSecurity(); toast('Allowed IPs saved'); }
    catch (e) { fail(e); }
  });
  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($('#pwNext').value !== $('#pwConfirm').value) { toast('New passwords do not match', true); return; }
    try {
      await api('PUT', '/api/admin/password', { current: $('#pwCurrent').value, next: $('#pwNext').value });
      e.target.reset(); toast('Password updated');
    } catch (err) { fail(err); }
  });

  async function refresh() {
    const s = await api('GET', '/api/admin/state');
    state.announcements = s.announcements;
    if (!linksDirty) state.links = s.links;
    renderPosts(); if (!linksDirty) renderLinks();
  }

  boot();
})();
