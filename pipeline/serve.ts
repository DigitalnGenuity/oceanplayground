/** Serves the built site the way the host does: folders, 404 page, and byte ranges for the map file. For preview and tests only. */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import zlib from 'node:zlib';

const root = path.resolve(process.argv[2] ?? 'dist'), port = Number(process.argv[3] ?? 4321);
const TYPE: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', xml: 'application/xml', txt: 'text/plain; charset=utf-8', pbf: 'application/x-protobuf', pmtiles: 'application/vnd.pmtiles' };
http.createServer((q, r) => {
  let p: string;
  try { p = path.join(root, decodeURIComponent(new URL(q.url!, 'http://x').pathname)); } catch { r.writeHead(400).end(); return; }
  if (p !== root && !p.startsWith(root + path.sep) || /\/\./.test(p.slice(root.length))) { r.writeHead(403).end(); return; }
  let code = 200, s = fs.statSync(p, { throwIfNoEntry: false });
  if (s?.isDirectory()) { if (!q.url!.split('?')[0]!.endsWith('/')) { r.writeHead(301, { location: q.url!.replace(/(\?|$)/, '/$1') }).end(); return; } p = path.join(p, 'index.html'); s = fs.statSync(p, { throwIfNoEntry: false }); }
  if (!s) { code = 404; p = path.join(root, '404.html'); s = fs.statSync(p); }
  const ext = path.extname(p).slice(1), h: http.OutgoingHttpHeaders = { 'content-type': TYPE[ext] ?? 'application/octet-stream', 'cache-control': p.includes('_astro') ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff' };
  const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '');
  if (m && ext === 'pmtiles') { const a = +m[1]!, b = Math.min(m[2] ? +m[2] : Infinity, s.size - 1); if (a > b) { r.writeHead(416).end(); return; } r.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${s.size}`, 'content-length': b - a + 1, 'accept-ranges': 'bytes', etag: `"${s.mtimeMs}"` }); pipeline(fs.createReadStream(p, { start: a, end: b }), r, () => {}); return; }
  if (/html|js|css|json|svg|xml/.test(ext) && /gzip/.test(String(q.headers['accept-encoding']))) { r.writeHead(code, { ...h, 'content-encoding': 'gzip' }); pipeline(fs.createReadStream(p), zlib.createGzip({ level: 5 }), r, () => {}); return; }
  r.writeHead(code, { ...h, 'content-length': s.size }); pipeline(fs.createReadStream(p), r, () => {});
}).listen(port, () => console.log(`http://localhost:${port}`));
