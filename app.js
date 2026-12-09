(function () {
  const { ICONS, esc, safeUrl, md, fmtDate } = window.NV;
  const $ = (s) => document.querySelector(s);

  // starfield
  (function stars() {
    const el = $('.stars');
    if (!el) return;
    const pts = [];
    for (let i = 0; i < 140; i++) {
      const x = Math.round(Math.random() * 2000), y = Math.round(Math.random() * 2000);
      const a = (0.15 + Math.random() * 0.55).toFixed(2);
      pts.push(`${x}px ${y}px rgba(170,205,255,${a})`);
    }
    el.style.boxShadow = pts.join(',');
  })();

  function linkTag(l) {
    const url = safeUrl(l.url);
    const attrs = url ? `href="${esc(url)}" target="_blank" rel="noopener noreferrer"` : 'aria-disabled="true"';
    return { tag: url ? 'a' : 'div', attrs, url };
  }

  function renderGames(games) {
    const el = $('#games');
    if (!games.length) return;
    el.innerHTML = games.map((g) => {
      const { tag, attrs, url } = linkTag(g);
      const img = g.image ? `<img class="game-img" src="${esc(g.image)}" alt="" loading="lazy">` : `<div class="game-art">${ICONS[g.icon] || ICONS.game}</div>`;
      const badge = !url ? '<span class="tag">Soon</span>' : (g.tag ? `<span class="tag">${esc(g.tag)}</span>` : '');
      return `<${tag} class="game${url ? '' : ' is-soon'}" ${attrs}>
        ${img}<div class="game-shade"></div>
        <div class="game-foot"><span class="game-title">${esc(g.label)}</span>${badge}${url ? `<span class="go">${ICONS.arrow}</span>` : ''}</div>
      </${tag}>`;
    }).join('');
    el.classList.toggle('single', games.length === 1);
    el.hidden = false;
  }

  function renderLinks(links) {
    const el = $('#links');
    if (!links.length) return;
    el.innerHTML = links.map((l) => {
      const { tag, attrs, url } = linkTag(l);
      return `<${tag} class="link${url ? '' : ' is-soon'}" ${attrs}>
        <span class="ico">${ICONS[l.icon] || ICONS.link}</span>
        <span class="link-label">${esc(l.label)}</span>
        ${l.tag ? `<span class="tag">${esc(l.tag)}</span>` : (!url ? '<span class="tag">Soon</span>' : '')}
        ${url ? `<span class="go">${ICONS.arrow}</span>` : ''}
      </${tag}>`;
    }).join('');
    el.hidden = false;
  }

  function renderNews(items) {
    if (!items.length) return;
    $('#feed').innerHTML = items.map((a) => `
      <article class="post${a.pinned ? ' pinned' : ''}">
        <header class="post-head">
          <h3>${esc(a.title)}</h3>
          <div class="post-meta">${a.pinned ? `<span class="pin" title="Pinned">${ICONS.pin}</span>` : ''}<time datetime="${new Date(a.createdAt).toISOString()}">${fmtDate(a.createdAt)}</time></div>
        </header>
        <div class="md">${md(a.body)}</div>
      </article>`).join('');
    $('#news').hidden = false;
  }

  fetch('/api/public', { cache: 'no-store' })
    .then((r) => r.json())
    .then((d) => {
      const links = d.links || [];
      renderGames(links.filter((l) => l.kind === 'game'));
      renderLinks(links.filter((l) => l.kind !== 'game'));
      renderNews(d.announcements || []);
      document.body.classList.add('ready');
    })
    .catch(() => document.body.classList.add('ready'));

  // lightbox for announcement images
  const lb = $('#lightbox');
  document.addEventListener('click', (e) => {
    const img = e.target.closest('.md img');
    if (img && !img.closest('a')) { lb.querySelector('img').src = img.src; lb.hidden = false; }
  });
  lb.addEventListener('click', () => { lb.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') lb.hidden = true; });
})();
