/* Shared helpers for the public site and the admin panel */
(function () {
  const s = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    game: s('<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.5" r=".9" fill="currentColor"/><circle cx="17.8" cy="13.8" r=".9" fill="currentColor"/>'),
    group: s('<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.8" cy="9.2" r="2.5"/><path d="M15.6 14.1c2.3-.2 4.2 1.3 4.9 4.4"/>'),
    chat: s('<path d="M20 12.2c0 4-3.6 7-8 7-1.2 0-2.3-.2-3.3-.6L4 20l1.3-3.6C4.5 15.2 4 13.8 4 12.2c0-4 3.6-7.2 8-7.2s8 3.2 8 7.2Z"/><circle cx="9" cy="12.2" r=".9" fill="currentColor"/><circle cx="15" cy="12.2" r=".9" fill="currentColor"/>'),
    globe: s('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z"/>'),
    video: s('<rect x="3" y="6" width="18" height="12" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5Z" fill="currentColor"/>'),
    link: s('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>'),
    star: s('<path d="M12 3.5 14.4 9l5.6.5-4.3 3.8 1.3 5.6L12 16l-5 2.9 1.3-5.6L4 9.5 9.6 9Z"/>'),
    arrow: s('<path d="M7 17 17 7M9 7h8v8"/>'),
    pin: s('<path d="M9 3.5h6l-1 5 3 3v1.5H7V11.5l3-3Z"/><path d="M12 13v7.5"/>')
  };

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function safeUrl(u) {
    if (!u || !String(u).trim()) return '';
    try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; }
  }

  /* ---- Markdown renderer (self-contained, escapes all raw HTML) ---- */
  // Allowed link/image targets: http(s), site-relative paths, mailto and #anchors
  const okHref = (u) => /^(https?:\/\/|\/(?!\/)|mailto:|#)/i.test(u) ? u : '';

  function inline(raw) {
    const keep = [];
    const P = (html) => '\u0000' + (keep.push(html) - 1) + '\u0000';
    let t = esc(raw);
    t = t.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, c) => P(`<code>${c.trim()}</code>`));
    t = t.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;(.*?)&quot;)?\s*\)/g, (m, alt, src, title) => {
      const u = okHref(src);
      return u ? P(`<img src="${u}" alt="${alt}"${title ? ` title="${title}"` : ''} loading="lazy">`) : m;
    });
    t = t.replace(/\[([^\]]+)\]\(\s*([^)\s]+)\s*\)/g, (m, label, href) => {
      const u = okHref(href);
      if (!u) return m;
      const ext = u[0] !== '#' && u[0] !== '/';
      return P(`<a href="${u}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>`) + label + P('</a>');
    });
    t = t.replace(/(^|[\s(])(https?:\/\/[^\s<\u0000]+[^\s<\u0000.,;:!?)\]'])/g, (_, pre, u) => pre + P(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`));
    t = t.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>')
      .replace(/\*(?=\S)([^*\n]*?\S)\*/g, '<em>$1</em>')
      .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?![\w])/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
      .replace(/==(?=\S)([^=\n]*?\S)==/g, '<mark>$1</mark>');
    for (let i = 0; i < 3 && t.includes('\u0000'); i++) t = t.replace(/\u0000(\d+)\u0000/g, (_, n) => keep[+n]);
    return t;
  }

  const RX = {
    fence: /^\s{0,3}(```|~~~)\s*([\w-]*)\s*$/,
    heading: /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
    hr: /^\s{0,3}([-*_])(\s*\1){2,}\s*$/,
    quote: /^\s{0,3}>\s?/,
    ul: /^(\s*)[-*+]\s+(.*)$/,
    ol: /^(\s*)(\d{1,9})[.)]\s+(.*)$/,
    tableSep: /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
  };
  const isBlockStart = (l) => RX.fence.test(l) || RX.heading.test(l) || RX.hr.test(l) || RX.quote.test(l) || RX.ul.test(l) || RX.ol.test(l);
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

  function blocks(lines) {
    let out = '', i = 0;
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (!line.trim()) { i++; continue; }
      if ((m = RX.fence.exec(line))) {
        const buf = []; i++;
        while (i < lines.length && !new RegExp('^\\s{0,3}' + m[1]).test(lines[i])) buf.push(lines[i++]);
        i++;
        out += `<pre><code>${esc(buf.join('\n'))}</code></pre>`;
        continue;
      }
      if ((m = RX.heading.exec(line))) { const n = m[1].length; out += `<h${n}>${inline(m[2])}</h${n}>`; i++; continue; }
      if (RX.hr.test(line)) { out += '<hr>'; i++; continue; }
      if (RX.quote.test(line)) {
        const buf = [];
        while (i < lines.length && lines[i].trim() && (RX.quote.test(lines[i]) || !isBlockStart(lines[i]))) buf.push(lines[i++].replace(RX.quote, ''));
        out += `<blockquote>${blocks(buf)}</blockquote>`;
        continue;
      }
      const lm = RX.ul.exec(line) || RX.ol.exec(line);
      if (lm) {
        const ordered = !RX.ul.test(line);
        const rx = ordered ? RX.ol : RX.ul;
        const base = lm[1].length;
        const items = [];
        while (i < lines.length) {
          const l = lines[i];
          const mm = rx.exec(l);
          if (mm && mm[1].length <= base + 1) { items.push([ordered ? mm[3] : mm[2]]); i++; continue; }
          if (!l.trim()) {
            const nx = lines[i + 1] || '';
            if (rx.test(nx) || /^\s{2,}\S/.test(nx)) { items[items.length - 1].push(''); i++; continue; }
            break;
          }
          if (/^\s{2,}/.test(l) || (!isBlockStart(l) && items.length)) { items[items.length - 1].push(l.replace(/^\s{2,4}/, '')); i++; continue; }
          break;
        }
        const start = ordered && +lm[2] !== 1 ? ` start="${+lm[2]}"` : '';
        out += `<${ordered ? 'ol' + start : 'ul'}>` + items.map((it) => {
          const nested = it.slice(1).some((l) => isBlockStart(l)) || it.includes('');
          return `<li>${nested ? blocks(it) : inline(it.join('\n')).replace(/\n/g, '<br>')}</li>`;
        }).join('') + `</${ordered ? 'ol' : 'ul'}>`;
        continue;
      }
      if (line.includes('|') && RX.tableSep.test(lines[i + 1] || '')) {
        const head = cells(line);
        const align = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : ''));
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
        const td = (tag, c, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${inline(c || '')}</${tag}>`;
        out += `<table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => td('td', r[k], k)).join('')}</tr>`).join('')}</tbody></table>`;
        continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i]))) buf.push(lines[i++]);
      out += `<p>${inline(buf.join('\n')).replace(/\n/g, '<br>')}</p>`;
    }
    return out;
  }

  function md(text) {
    return blocks(String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
  }

  const fmtDate = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

  window.NV = { ICONS, esc, safeUrl, md, fmtDate };
})();
