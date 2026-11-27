import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { contentTypes } from './site-files.mjs';

const root = new URL('./', import.meta.url);
const publicRoot = new URL('dist/', root);
const assets = await readdir(new URL('assets/', publicRoot));
const publicPaths = ['index.html', 'bouquets.html', 'order.html', 'admin.html', ...assets.map((name) => 'assets/' + name)];
const files = {};
for (const path of publicPaths) {
  const extension = extname(path).slice(1);
  const binary = extension === 'jpg';
  files['/' + path] = {
    type: contentTypes[extension], binary,
    data: await readFile(new URL(path, publicRoot), binary ? 'base64' : 'utf8'),
  };
}

const catalog = await readFile(new URL('assets/catalog.js', publicRoot), 'utf8');
const statuses = await readFile(new URL('assets/order-status.js', publicRoot), 'utf8');
const modules = await Promise.all(['database.mjs', 'staff.mjs', 'dashboard.mjs', 'products.mjs', 'app.mjs'].map(async (path) =>
  (await readFile(new URL(path, root), 'utf8')).replace(/^import[^\n]*\n/gm, '')));
const siteFiles = await readFile(new URL('site-files.mjs', root), 'utf8');
const worker = await readFile(new URL('worker.mjs', root), 'utf8');
const output = new URL('server/', publicRoot);
await mkdir(output, { recursive: true });
await writeFile(new URL('index.js', output),
  [catalog, statuses, ...modules, siteFiles, `const files = ${JSON.stringify(files)};`, worker].join('\n'));
