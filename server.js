'use strict';
/*
 * Novaris Interactive website — zero-dependency Node.js server (Node 18+).
 * Run: node server.js
 */
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const ADMIN_DIR = path.join(ROOT, 'admin');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
// '' = use the socket address, '1' = behind a reverse proxy (X-Forwarded-For), 'cloudflare' = CF-Connecting-IP
const TRUST_PROXY = String(process.env.TRUST_PROXY || '').toLowerCase();
const DEFAULT_PASSWORD = process.env.ADMIN_PASSWORD || 'novar1sGroup';
const ENV_IPS = String(process.env.ADMIN_IPS || '').split(',').map(s => s.trim()).filter(Boolean);

const SESSION_TTL = 12 * 60 * 60 * 1000;
const MAX_JSON = 1024 * 1024;
const MAX_UPLOAD = 10 * 1024 * 1024;
const LINK_KINDS = ['game', 'link'];
const LINK_ICONS = ['game', 'group', 'chat', 'globe', 'video', 'link', 'star'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

/* ---------------- storage ---------------- */
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
let writeChain = Promise.resolve();
function writeJson(file, data) {
  const json = JSON.stringify(data, null, 2);
  writeChain = writeChain.catch(() => {}).then(async () => {
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, json);
    await fsp.rename(tmp, file);
  });
  return writeChain;
}
const uid = (n = 9) => crypto.randomBytes(n).toString('base64url');

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { passwordSalt: salt, passwordHash: crypto.scryptSync(String(pw), salt, 64).toString('hex') };
}
function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length > 256) return false;
  const got = crypto.scryptSync(pw, config.passwordSalt, 64);
  const want = Buffer.from(config.passwordHash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function defaultDb() {
  return {
    links: [
      { id: uid(), label: 'Dealership Dynasty', url: 'https://www.roblox.com/games/113244783233873/Dealership-Dynasty#!/about', kind: 'game', icon: 'game', tag: '', image: '' },
      { id: uid(), label: 'Coming Soon', url: '', kind: 'game', icon: 'game', tag: '', image: '' },
      { id: uid(), label: 'Roblox Group', url: 'https://www.roblox.com/communities/357402499/Novaris-Interactive-Group#!/about', kind: 'link', icon: 'group', tag: '', image: '' },
      { id: uid(), label: 'Discord', url: 'https://discord.gg/NtYDpbbHkS', kind: 'link', icon: 'chat', tag: '', image: '' },
      { id: uid(), label: 'Website', url: 'https://novaris.strivio.cc', kind: 'link', icon: 'globe', tag: "You're here", image: '' }
    ],
    announcements: []
  };
}

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
let config = readJson(CONFIG_FILE, null);
if (!config || !config.passwordHash) {
  config = { ...hashPassword(DEFAULT_PASSWORD), adminIps: [] };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}
if (!Array.isArray(config.adminIps)) config.adminIps = [];
let db = readJson(DB_FILE, null);
if (!db) { db = defaultDb(); fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
db.links = Array.isArray(db.links) ? db.links : [];
db.announcements = Array.isArray(db.announcements) ? db.announcements : [];

/* ---------------- IP lock ---------------- */
function normIp(ip) {
  ip = String(ip || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip.toLowerCase();
}
function clientIp(req) {
  if (TRUST_PROXY === 'cloudflare' && req.headers['cf-connecting-ip']) return normIp(req.headers['cf-connecting-ip']);
  if ((TRUST_PROXY === '1' || TRUST_PROXY === 'true') && req.headers['x-forwarded-for']) {
    const parts = String(req.headers['x-forwarded-for']).split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return normIp(parts[parts.length - 1]);
  }
  return normIp(req.socket.remoteAddress);
}
const validIpRule = r => /^[0-9a-fA-F:.]{1,45}\*?$/.test(r) || r === '*';
function ipMatches(ip, rule) {
  rule = normIp(rule);
  if (!rule) return false;
  if (rule.endsWith('*')) return ip.startsWith(rule.slice(0, -1));
  return ip === rule;
}
const allRules = () => [...ENV_IPS, ...config.adminIps];
function ipAllowed(ip) {
  const rules = allRules();
  return rules.length === 0 || rules.some(r => ipMatches(ip, r));
}

/* ---------------- sessions & rate limit ---------------- */
const sessions = new Map();
const fails = new Map();
function rateLimited(ip) {
  const f = fails.get(ip);
  return !!(f && f.count >= 5 && Date.now() < f.until);
}
function recordFail(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() > f.until) fails.set(ip, { count: 1, until: Date.now() + 15 * 60 * 1000 });
  else f.count++;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, s] of sessions) if (s.expires < now) sessions.delete(k);
  for (const [k, f] of fails) if (f.until < now) fails.delete(k);
}, 10 * 60 * 1000).unref();

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isHttps(req) {
  if (req.socket.encrypted) return true;
  return !!TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}
function getSession(req, ip) {
  const token = parseCookies(req).nv_sess;
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.expires < Date.now() || s.ip !== ip) return null;
  s.expires = Date.now() + SESSION_TTL;
  return { token, ...s };
}
function sessionCookie(req, token, maxAge) {
  return `nv_sess=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}

/* ---------------- helpers ---------------- */
function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"
  ].join('; '));
}
function sendJson(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(PUBLIC_DIR, '404.html')).on('error', () => res.end('Not found')).pipe(res);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0; let done = false;
    req.on('data', c => {
      if (done) return;
      size += c.length;
      if (size > limit) { done = true; reject(Object.assign(new Error('Too large'), { status: 413 })); req.resume(); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', e => { if (!done) { done = true; reject(e); } });
  });
}
async function readJsonBody(req) {
  if (!String(req.headers['content-type'] || '').includes('application/json')) throw Object.assign(new Error('Expected JSON'), { status: 415 });
  const buf = await readBody(req, MAX_JSON);
  try { return JSON.parse(buf.toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
}
async function serveStatic(req, res, baseDir, rel, { cache = 'public, max-age=3600', fallback404 = true } = {}) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  const file = path.normalize(path.join(baseDir, rel));
  if (!file.startsWith(baseDir + path.sep) && file !== baseDir) return notFound(res);
  let st;
  try { st = await fsp.stat(file); } catch { return fallback404 ? notFound(res) : (res.writeHead(404), res.end()); }
  if (!st.isFile()) return notFound(res);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': cache, 'Last-Modified': st.mtime.toUTCString() });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
function cleanUrl(u) {
  u = clean(u, 2000);
  if (!u) return '';
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
}
const cleanImage = v => { v = clean(v, 200); return /^\/uploads\/[A-Za-z0-9_-]+\.(png|jpg|gif|webp)$/.test(v) ? v : ''; };

function validateLinks(list) {
  if (!Array.isArray(list) || list.length > 50) throw Object.assign(new Error('Invalid links'), { status: 400 });
  return list.map(l => {
    const label = clean(l.label, 60);
    if (!label) throw Object.assign(new Error('Every link needs a label'), { status: 400 });
    const url = cleanUrl(l.url);
    if (url === null) throw Object.assign(new Error(`Invalid URL for "${label}"`), { status: 400 });
    return {
      id: /^[A-Za-z0-9_-]{4,20}$/.test(l.id || '') ? l.id : uid(),
      label, url,
      kind: LINK_KINDS.includes(l.kind) ? l.kind : 'link',
      icon: LINK_ICONS.includes(l.icon) ? l.icon : 'link',
      tag: clean(l.tag, 24),
      image: cleanImage(l.image)
    };
  });
}
function validateAnnouncement(a) {
  const title = clean(a.title, 150);
  const body = String(a.body == null ? '' : a.body).slice(0, 50000);
  if (!title) throw Object.assign(new Error('Title is required'), { status: 400 });
  return { title, body, pinned: !!a.pinned };
}
function sortedAnnouncements() {
  return [...db.announcements].sort((a, b) => (b.pinned - a.pinned) || (b.createdAt - a.createdAt));
}
function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 4).toString() === 'GIF8') return 'gif';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

/* ---------------- API ---------------- */
async function api(req, res, p, ip) {
  const m = req.method;

  if (p === '/api/public' && m === 'GET') {
    return sendJson(res, 200, { links: db.links, announcements: sortedAnnouncements() });
  }
  if (!p.startsWith('/api/admin/')) return sendJson(res, 404, { error: 'Not found' });
  if (!ipAllowed(ip)) return sendJson(res, 404, { error: 'Not found' });

  if (p === '/api/admin/login' && m === 'POST') {
    if (rateLimited(ip)) return sendJson(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const { password } = await readJsonBody(req);
    if (!checkPassword(password)) {
      recordFail(ip);
      await new Promise(r => setTimeout(r, 500));
      return sendJson(res, 401, { error: 'Incorrect password' });
    }
    fails.delete(ip);
    if (allRules().length === 0) { // first login locks the panel to this IP
      config.adminIps = [ip];
      await writeJson(CONFIG_FILE, config);
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { ip, expires: Date.now() + SESSION_TTL });
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, token, SESSION_TTL / 1000) });
  }

  const session = getSession(req, ip);
  if (!session) return sendJson(res, 401, { error: 'Not signed in' });
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'novaris') return sendJson(res, 403, { error: 'Forbidden' });

  if (p === '/api/admin/logout' && m === 'POST') {
    sessions.delete(session.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (p === '/api/admin/state' && m === 'GET') {
    return sendJson(res, 200, {
      links: db.links, announcements: sortedAnnouncements(),
      ip, adminIps: config.adminIps, envIps: ENV_IPS, trustProxy: TRUST_PROXY || 'off'
    });
  }
  if (p === '/api/admin/links' && m === 'PUT') {
    const { links } = await readJsonBody(req);
    db.links = validateLinks(links);
    await writeJson(DB_FILE, db);
    return sendJson(res, 200, { links: db.links });
  }
  if (p === '/api/admin/announcements' && m === 'POST') {
    const a = validateAnnouncement(await readJsonBody(req));
    const now = Date.now();
    const item = { id: uid(), ...a, createdAt: now, updatedAt: now };
    db.announcements.push(item);
    await writeJson(DB_FILE, db);
    return sendJson(res, 200, { announcement: item });
  }
  const am = p.match(/^\/api\/admin\/announcements\/([A-Za-z0-9_-]+)$/);
  if (am) {
    const idx = db.announcements.findIndex(a => a.id === am[1]);
    if (idx < 0) return sendJson(res, 404, { error: 'Not found' });
    if (m === 'PUT') {
      const a = validateAnnouncement(await readJsonBody(req));
      db.announcements[idx] = { ...db.announcements[idx], ...a, updatedAt: Date.now() };
      await writeJson(DB_FILE, db);
      return sendJson(res, 200, { announcement: db.announcements[idx] });
    }
    if (m === 'DELETE') {
      db.announcements.splice(idx, 1);
      await writeJson(DB_FILE, db);
      return sendJson(res, 200, { ok: true });
    }
  }
  if (p === '/api/admin/upload' && m === 'POST') {
    const buf = await readBody(req, MAX_UPLOAD);
    const ext = sniffImage(buf);
    if (!ext) return sendJson(res, 400, { error: 'Only PNG, JPG, GIF or WEBP images are allowed' });
    const name = `${Date.now().toString(36)}-${uid(6)}.${ext}`;
    await fsp.writeFile(path.join(UPLOAD_DIR, name), buf);
    return sendJson(res, 200, { url: `/uploads/${name}` });
  }
  if (p === '/api/admin/ips' && m === 'PUT') {
    const { ips } = await readJsonBody(req);
    if (!Array.isArray(ips) || ips.length > 50) return sendJson(res, 400, { error: 'Invalid list' });
    const list = [...new Set(ips.map(s => clean(s, 50)).filter(Boolean))];
    const bad = list.find(r => !validIpRule(r));
    if (bad) return sendJson(res, 400, { error: `Invalid IP: ${bad}` });
    if (![...ENV_IPS, ...list].some(r => ipMatches(ip, r))) {
      return sendJson(res, 400, { error: `Your current IP (${ip}) must stay on the list, or you would be locked out` });
    }
    config.adminIps = list;
    await writeJson(CONFIG_FILE, config);
    return sendJson(res, 200, { adminIps: config.adminIps });
  }
  if (p === '/api/admin/password' && m === 'PUT') {
    const { current, next } = await readJsonBody(req);
    if (!checkPassword(current)) return sendJson(res, 400, { error: 'Current password is incorrect' });
    if (typeof next !== 'string' || next.length < 8 || next.length > 128) return sendJson(res, 400, { error: 'New password must be 8–128 characters' });
    Object.assign(config, hashPassword(next));
    await writeJson(CONFIG_FILE, config);
    for (const k of sessions.keys()) if (k !== session.token) sessions.delete(k);
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { error: 'Not found' });
}

/* ---------------- router ---------------- */
async function handle(req, res) {
  securityHeaders(res);
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://local').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p.includes('\0')) { res.writeHead(400); return res.end(); }
  const ip = clientIp(req);

  if (p.startsWith('/api/')) return api(req, res, p, ip);

  if (p === '/admin' || p.startsWith('/admin/')) {
    if (!ipAllowed(ip)) return notFound(res);
    if (p === '/admin') { res.writeHead(302, { Location: '/admin/' }); return res.end(); }
    const rel = p === '/admin/' ? 'index.html' : p.slice('/admin/'.length);
    return serveStatic(req, res, ADMIN_DIR, rel, { cache: 'no-store' });
  }
  if (p.startsWith('/uploads/')) {
    return serveStatic(req, res, UPLOAD_DIR, p.slice('/uploads/'.length), { cache: 'public, max-age=31536000, immutable' });
  }
  if (p === '/' || p === '/index.html') return serveStatic(req, res, PUBLIC_DIR, 'index.html', { cache: 'no-cache' });
  if (p === '/404.html') return notFound(res);
  return serveStatic(req, res, PUBLIC_DIR, p.slice(1));
}

http.createServer((req, res) => {
  handle(req, res).catch(err => {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) sendJson(res, status, { error: status === 500 ? 'Server error' : err.message });
    else res.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`Novaris site running on http://${HOST}:${PORT}`);
  console.log(`Admin panel: /admin  |  IP mode: ${TRUST_PROXY || 'direct'}  |  Allowed IPs: ${allRules().join(', ') || '(none yet — first successful login locks it)'}`);
});
