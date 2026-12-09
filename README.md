# Novaris Interactive — Website

A public links page plus a private admin panel for announcements (with Markdown and images) and links.
There are no dependencies: you only need **Node.js 18 or newer**.

## Run it

```bash
node server.js            # serves on port 3000 (set PORT to change)
```

- Site: `https://novaris.strivio.cc/`
- Admin: `https://novaris.strivio.cc/admin`
- Default password: `novar1sGroup` (change it under **Security** after your first login)

## How the IP lock works

1. The panel starts with no allowed IPs, so the **first successful login locks it to your IP**.
2. Any other IP gets a plain 404 at `/admin` and on all admin API routes, even with the right password.
3. To add IPs (home, school, phone), use **Security → Allowed IP addresses**. To allow a range, end the entry with `*`, e.g. `86.12.44.*`.
4. A login session is also tied to the IP it signed in from.

**Locked out** (for example, your home IP changed)? On the server, either
- edit `data/config.json` and put your new IP in `"adminIps"`, then restart, or
- start the server with `ADMIN_IPS=1.2.3.4` (you can list several, comma-separated).

### Behind a proxy or Cloudflare (important)

Most hosts put your app behind a reverse proxy. If so, set `TRUST_PROXY` so the server sees visitors' real IPs:

| Setup | Setting |
|---|---|
| Node is reachable directly | *(leave unset)* |
| Behind nginx, Caddy, or a host's proxy | `TRUST_PROXY=1` |
| Behind Cloudflare | `TRUST_PROXY=cloudflare` |

Check it: **Security** shows "Your current IP". If that shows a server or internal address (like `127.0.0.1` or `10.x.x.x`) rather than your real IP, the setting is wrong.
Only set `TRUST_PROXY` when a proxy really is in front of the server. Otherwise, IP headers can be faked.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to bind to |
| `TRUST_PROXY` | off | `1` or `cloudflare` (see above) |
| `ADMIN_IPS` | — | IPs that are always allowed, comma-separated |
| `ADMIN_PASSWORD` | `novar1sGroup` | Starting password. Used only the first time, before `data/config.json` exists |
| `DATA_DIR` | `./data` | Where content, settings and uploads are stored |

## Files

```
server.js          the server
public/            public site (index.html, assets/)
admin/             admin panel (served only to allowed IPs)
data/              created on first run. BACK THIS UP.
  db.json          links and announcements
  config.json      password hash and allowed IPs
  uploads/         uploaded images
```

## Writing announcements

The editor supports **bold**, _italic_, ~~strike~~, ==highlight==, headings, lists, quotes, `code`, code blocks, tables, links and dividers.
To add images, use the **Image** button, or drag and drop them, or paste them into the editor (PNG, JPG, GIF or WEBP, up to 10 MB).
Raw HTML is always shown as text, so it can't break or hijack the page.

## Links

Under **Links** you can add, edit, reorder or delete links.
- **Game (large card)** shows as a big tile, and you can upload a thumbnail image for it.
- Leave the URL empty to show a link as "Soon". The *Coming Soon* game is set up this way: paste the real link in when it's ready.
- **Tag** adds a small label (e.g. "You're here", "New").

Remember to click **Save changes**.

## Keep it running (optional)

```bash
npm i -g pm2
pm2 start server.js --name novaris
pm2 save
```
