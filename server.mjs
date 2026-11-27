import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';
import { insertOrder, findOrder, listOrders, handleApi } from './app.mjs';
import { assetResponse, contentTypes } from './site-files.mjs';

const publicDir = fileURLToPath(new URL('./dist/', import.meta.url));
const dataDir = fileURLToPath(new URL('./data/', import.meta.url));
const port = Number(process.env.PORT || 4173);
const bind = process.env.HOST || '127.0.0.1';
await mkdir(dataDir, { recursive: true });
const sqlite = new DatabaseSync(join(dataDir, 'orders.sqlite'));
sqlite.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
sqlite.exec(await readFile(new URL('./drizzle/0000_orders.sql', import.meta.url), 'utf8'));
const insert = sqlite.prepare(insertOrder);
const find = sqlite.prepare(findOrder);
const list = sqlite.prepare(listOrders);
const db = {
  add: (...params) => insert.run(...params),
  find: (key) => find.get(key),
  list: () => list.all(),
};

async function route(request) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return handleApi(request, db, process.env.LEPESTOK_ADMIN_KEY);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const path = pathname === '/' ? '/index.html' : pathname;
  if (!/^\/(?:index\.html|bouquets\.html|order\.html|admin\.html|assets\/[a-z-]+\.(?:css|js|svg|jpg))$/.test(path)) {
    return new Response('Страница не найдена', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  try {
    const data = await readFile(join(publicDir, path.slice(1)));
    return assetResponse(data, contentTypes[extname(path).slice(1)], request.method, path === '/admin.html');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return new Response('Страница не найдена', { status: 404 });
  }
}

const server = createServer(async (incoming, outgoing) => {
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(key, value);
    const hasBody = !['GET', 'HEAD'].includes(incoming.method);
    const request = new Request(new URL(incoming.url, 'http://' + (incoming.headers.host || `localhost:${port}`)), {
      method: incoming.method, headers,
      ...(hasBody ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    });
    const response = await route(request);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    outgoing.writeHead(500).end('Server error');
  }
});
server.requestTimeout = 30000;
server.listen(port, bind, () => console.log(`http://${bind}:${port}/`));
