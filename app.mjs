import './dist/assets/catalog.js';

const { bouquets, flowers, palettes, price, weeks } = globalThis.Lepestok;
const bouquetIds = new Set(bouquets.map(({ id }) => id));
const flowerIds = new Set(flowers.map(([id]) => id));
const MAX_BODY = 8192;
const dateInYerevan = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yerevan' });

export const insertOrder = 'INSERT INTO orders (id, submission_key, created_at, details) VALUES (?, ?, ?, ?) ON CONFLICT(submission_key) DO NOTHING';
export const findOrder = 'SELECT id, details FROM orders WHERE submission_key = ?';
export const listOrders = 'SELECT id, created_at, details FROM orders ORDER BY created_at DESC LIMIT 200';

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

function validate(input) {
  const field = (name) => typeof input?.[name] === 'string' ? input[name].trim() : '';
  const key = field('key');
  const name = field('name');
  const phone = field('phone');
  const address = field('address');
  const date = field('date');
  const comment = field('comment');
  const bouquet = field('bouquet');
  const palette = field('palette');
  const requestedFlowers = input?.flowers;
  const digits = phone.replace(/\D/g, '').length;

  if (!/^[a-f0-9]{32}$/.test(key) || !bouquetIds.has(bouquet) || !Object.hasOwn(palettes, palette)) {
    return { error: 'Выберите букет и оттенки.' };
  }
  if (!Array.isArray(requestedFlowers) || requestedFlowers.length > flowers.length || requestedFlowers.some((id) => !flowerIds.has(id))) {
    return { error: 'Проверьте выбранные цветы.' };
  }
  if (!name || name.length > 80 || !address || address.length > 220 || comment.length > 600) {
    return { error: 'Проверьте имя, адрес и комментарий.' };
  }
  if (!/^\+?[0-9\s()-]+$/.test(phone) || phone.length > 24 || digits < 7 || digits > 15) {
    return { error: 'Укажите номер телефона из 7–15 цифр.' };
  }
  const parsedDate = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime())
    || parsedDate.toISOString().slice(0, 10) !== date || date <= dateInYerevan.format(new Date())) {
    return { error: 'Выберите дату доставки начиная с завтрашнего дня.' };
  }
  if (input.consent !== true) return { error: 'Подтвердите согласие с условиями подписки.' };

  return { key, details: { bouquet, palette, flowers: [...new Set(requestedFlowers)].sort(),
    name, phone, address, date, comment, price, weeks, consent: true } };
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.byteLength;
    if (size > MAX_BODY) {
      void reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function authorized(request, key) {
  const supplied = request.headers.get('Authorization') || '';
  if (!key || supplied.length !== key.length + 7) return false;
  const expected = 'Bearer ' + key;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= supplied.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function handleApi(request, db, adminKey) {
  const { pathname, origin } = new URL(request.url);
  if (pathname === '/api/admin/orders') {
    if (request.method !== 'GET') return json({ error: 'Метод не поддерживается.' }, 405, { Allow: 'GET' });
    if (!authorized(request, adminKey)) return json({ error: 'Проверьте ключ доступа.' }, 401);
    try {
      const rows = await db.list();
      return json({ orders: rows.map(({ id, created_at, details }) => ({
        id, createdAt: created_at, ...JSON.parse(details),
      })) });
    } catch {
      return json({ error: 'Хранилище временно недоступно.' }, 503);
    }
  }
  if (pathname !== '/api/orders') return json({ error: 'Страница не найдена.' }, 404);
  if (request.method !== 'POST') return json({ error: 'Метод не поддерживается.' }, 405, { Allow: 'POST' });
  const originHeader = request.headers.get('Origin');
  if (originHeader && originHeader !== origin && request.headers.get('Sec-Fetch-Site') !== 'same-origin') {
    return json({ error: 'Откройте форму на сайте «Лепесток».' }, 403);
  }
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    return json({ error: 'Откройте форму заказа и отправьте её повторно.' }, 415);
  }

  let input;
  try { input = await readBody(request); } catch { return json({ error: 'Проверьте данные заявки.' }, 400); }
  if (!input) return json({ error: 'Проверьте данные заявки.' }, 400);
  const order = validate(input);
  if (order.error) return json({ error: order.error }, 400);

  try {
    const id = 'LP-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
    const details = JSON.stringify(order.details);
    await db.add(id, order.key, new Date().toISOString(), details);
    const saved = await db.find(order.key);
    if (saved.details !== details) return json({ error: 'Данные ранее отправленной заявки отличаются. Обновите страницу.' }, 409);
    return json({ id: saved.id }, saved.id === id ? 201 : 200);
  } catch {
    return json({ error: 'Заявку пока не удалось сохранить. Попробуйте отправить её ещё раз.' }, 503);
  }
}
