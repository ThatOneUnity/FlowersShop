import { json } from './site-files.mjs';

const productIdPattern = '[a-z][a-z0-9-]{0,47}';
const maxPhotoSize = 384 * 1024;
export const maxProductBody = Math.ceil(maxPhotoSize / 3) * 4 + 8192;
const productFields = 'id, name, notes, group_id, price, sort_order, active, stock_photo, photo IS NOT NULL AS uploaded, revision';
const productGroups = new Set(['soft', 'bright', 'seasonal']);

function productData(row) {
  return {
    id: row.id, name: row.name, notes: row.notes, group: row.group_id, price: row.price,
    image: row.uploaded ? '/api/catalog/photos/' + row.id + '?v=' + row.revision : '/assets/' + (row.stock_photo || 'flower.svg'),
  };
}

async function productList(db, includeHidden = false) {
  const rows = await db.all(`SELECT ${productFields} FROM products
    ${includeHidden ? '' : 'WHERE active = 1'} ORDER BY sort_order, id`);
  return rows.map((row) => includeHidden ? {
    ...productData(row), active: Boolean(row.active), sortOrder: row.sort_order,
    uploaded: Boolean(row.uploaded), revision: row.revision,
  } : productData(row));
}

export async function publicProducts(request, db, path) {
  if (path === '/api/catalog') {
    if (request.method !== 'GET') return json({ error: 'Метод не поддерживается.' }, 405, { Allow: 'GET' });
    return json({ products: await productList(db) });
  }
  const id = path.match(new RegExp('^/api/catalog/photos/(' + productIdPattern + ')$'))?.[1];
  if (!id) return json({ error: 'Страница не найдена.' }, 404);
  if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'Метод не поддерживается.' }, 405, { Allow: 'GET, HEAD' });
  const row = await db.one('SELECT photo, revision FROM products WHERE id = ? AND photo IS NOT NULL', id);
  if (!row) return json({ error: 'Фото не найдено.' }, 404);
  const etag = '"photo-' + id + '-' + row.revision + '"';
  const headers = { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff' };
  if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(row.photo), (char) => char.charCodeAt(0)), { headers });
}

function validateProduct(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const { price, group, sortOrder, active, photo } = body;
  if (!name || name.length > 100 || notes.length > 500 || !productGroups.has(group)) {
    return { error: 'Укажите название до 100 символов, категорию и описание до 500 символов.' };
  }
  if (!Number.isInteger(price) || price < 1 || price > 100000000 || !Number.isInteger(sortOrder)
    || sortOrder < 0 || sortOrder > 9999 || typeof active !== 'boolean') {
    return { error: 'Укажите цену в целых драмах и порядок от 0 до 9999.' };
  }
  if (photo !== undefined && photo !== null) {
    if (typeof photo !== 'string' || photo.length > Math.ceil(maxPhotoSize / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) {
      return { error: 'Загрузите фото JPEG размером до 384 КБ после сжатия.' };
    }
    let bytes;
    try { bytes = atob(photo); } catch { return { error: 'Файл фото повреждён.' }; }
    if (bytes.length < 32 || bytes.length > maxPhotoSize || !bytes.startsWith('\xff\xd8\xff') || !bytes.endsWith('\xff\xd9')) {
      return { error: 'Файл фото повреждён или имеет неподдерживаемый формат.' };
    }
  }
  return { args: [name, notes, group, price, sortOrder, Number(active)], photo };
}

export async function manageProducts(request, body, db) {
  if (request.method === 'GET') return json({ products: await productList(db, true) });
  const validation = validateProduct(body);
  if (validation.error) return json({ error: validation.error }, 400);
  const { args, photo } = validation;
  if (request.method === 'POST') {
    const id = 'bouquet-' + crypto.randomUUID().replaceAll('-', '');
    await db.run('INSERT INTO products (id, name, notes, group_id, price, sort_order, active, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, ...args, photo ?? null);
    return json({ id }, 201);
  }
  const { id, revision } = body;
  if (typeof id !== 'string' || !new RegExp('^' + productIdPattern + '$').test(id) || !Number.isInteger(revision)) {
    return json({ error: 'Выберите позицию для редактирования.' }, 400);
  }
  const photoChange = photo === undefined ? [] : [photo];
  const changed = await db.run(`UPDATE products SET name = ?, notes = ?, group_id = ?, price = ?, sort_order = ?, active = ?,
    revision = revision + 1 ${photoChange.length ? ', photo = ?' : ''} WHERE id = ? AND revision = ?`, ...args, ...photoChange, id, revision);
  if (!changed) return json({ error: 'Позиция уже изменена. Обновите список и откройте её снова.' }, 409);
  return json({ id });
}

export async function checkOrderProduct(db, id) {
  const row = await db.one(`SELECT ${productFields} FROM products WHERE id = ? AND active = 1`, id);
  return row ? productData(row) : null;
}
