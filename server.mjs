import { createServer } from 'node:http';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { join, extname, resolve } from 'node:path';
import { handleApi } from './app.mjs';
import { makeDatabase } from './database.mjs';
import { assetResponse, contentTypes } from './site-files.mjs';

const publicDir = fileURLToPath(new URL('./dist/', import.meta.url));
const dataDir = process.env.LEPESTOK_DATA_DIR ? resolve(process.env.LEPESTOK_DATA_DIR)
  : fileURLToPath(new URL('./data/', import.meta.url));
const port = Number(process.env.PORT || 4173);
const bind = process.env.HOST || '127.0.0.1';
await mkdir(dataDir, { recursive: true });
const sqlite = new DatabaseSync(join(dataDir, 'orders.sqlite'));
sqlite.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
const migrationsDir = new URL('./drizzle/', import.meta.url);
for (const name of (await readdir(migrationsDir)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort()) {
  const migration = await readFile(new URL(name, migrationsDir), 'utf8');
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    if (!sqlite.prepare('SELECT 1 FROM local_migrations WHERE name = ?').get(name)) {
      sqlite.exec(migration);
      sqlite.prepare('INSERT INTO local_migrations (name) VALUES (?)').run(name);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}
const db = makeDatabase({
  run: (sql, ...args) => Number(sqlite.prepare(sql).run(...args).changes),
  one: (sql, ...args) => sqlite.prepare(sql).get(...args),
  all: (sql, ...args) => sqlite.prepare(sql).all(...args),
});

export async function route(request, ip = 'local') {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return handleApi(request, db, { ownerKey: process.env.LEPESTOK_ADMIN_KEY, ip });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const path = pathname === '/' ? '/index.html' : pathname;
  if (!/^\/(?:index\.html|bouquets\.html|order\.html|admin\.html|assets\/[a-z-]+\.(?:css|js|svg|jpg))$/.test(path)) {
    return new Response('Страница не найдена', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  try {
    const data = await readFile(join(publicDir, path.slice(1)));
    return assetResponse(data, contentTypes[extname(path).slice(1)], request.method, path);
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
    const publicOrigin = process.env.LEPESTOK_PUBLIC_ORIGIN || 'http://' + (incoming.headers.host || `localhost:${port}`);
    const request = new Request(new URL(incoming.url, publicOrigin), {
      method: incoming.method, headers,
      ...(hasBody ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    });
    const response = await route(request, incoming.socket.remoteAddress);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    outgoing.writeHead(500).end('Server error');
  }
});
server.requestTimeout = 30000;
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(port, bind, () => console.log(`http://${bind}:${port}/`));
}
