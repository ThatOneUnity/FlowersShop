import './dist/assets/catalog.js';
import { adminOrder, dateInYerevan, deliveryCalendar, orderList } from './dashboard.mjs';
import { manageStaff, signIn, signOut, staffSession } from './staff.mjs';
import { json } from './site-files.mjs';
import { checkOrderProduct, manageProducts, maxProductBody, publicProducts } from './products.mjs';

const { flowers, palettes, price: originalPrice, weeks } = globalThis.Lepestok;
const flowerIds = new Set(flowers.map(([id]) => id));
const MAX_BODY = 8192;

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

  if (!/^[a-f0-9]{32}$/.test(key) || !/^[a-z][a-z0-9-]{0,47}$/.test(bouquet) || !Object.hasOwn(palettes, palette)) {
    return { error: 'Выберите букет и оттенки.' };
  }
  const expectedPrice = input.expectedPrice ?? originalPrice;
  if (!Number.isInteger(expectedPrice) || expectedPrice < 1 || expectedPrice > 100000000) {
    return { error: 'Обновите страницу, чтобы проверить стоимость подписки.' };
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
    || parsedDate.toISOString().slice(0, 10) !== date) {
    return { error: 'Выберите дату доставки начиная с завтрашнего дня.' };
  }
  if (input.consent !== true) return { error: 'Подтвердите согласие с условиями подписки.' };

  return { key, expectedPrice, details: { bouquet, palette, flowers: [...new Set(requestedFlowers)].sort(),
    name, phone, address, date, comment, weeks, consent: true } };
}

async function readBody(request, limit = MAX_BODY) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function wrongOrigin(request, origin) {
  const supplied = request.headers.get('Origin');
  return Boolean((supplied && supplied !== origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site');
}

function isJson(request) {
  return /^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '');
}

async function dashboardApi(request, db, options, url) {
  const path = url.pathname;
  const orderId = path.match(/^\/api\/admin\/orders\/(LP-[A-F0-9]{12})$/)?.[1];
  const methods = {
    '/api/admin/login': ['POST'],
    '/api/admin/logout': ['POST'],
    '/api/admin/session': ['GET'],
    '/api/admin/orders': ['GET'],
    '/api/admin/calendar': ['GET'],
    '/api/admin/staff': ['GET', 'POST', 'PATCH'],
    '/api/admin/assignees': ['GET'],
    '/api/admin/products': ['GET', 'POST', 'PATCH'],
  };
  const allowed = orderId ? ['GET', 'PATCH'] : methods[path];
  if (!allowed) return json({ error: 'Страница не найдена.' }, 404);
  if (!allowed.includes(request.method)) return json({ error: 'Метод не поддерживается.' }, 405, { Allow: allowed.join(', ') });
  let body;
  if (request.method !== 'GET') {
    if (wrongOrigin(request, url.origin)) return json({ error: 'Откройте кабинет на сайте «Лепесток».' }, 403);
    if (!isJson(request)) return json({ error: 'Проверьте формат запроса.' }, 415);
    if (path !== '/api/admin/products') {
      try { body = await readBody(request); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Проверьте данные запроса.' }, 400);
    }
  }
  try {
    if (path === '/api/admin/login') return await signIn(request, body, db, options);
    if (path === '/api/admin/logout') return await signOut(request, db, options.ownerKey);
    const user = await staffSession(request, db, options.ownerKey);
    if (!user) return json({ error: 'Войдите в кабинет флориста.' }, 401);
    if (path === '/api/admin/products') {
      if (!user.owner) return json({ error: 'Раздел доступен владельцу.' }, 403);
      if (request.method !== 'GET') {
        try { body = await readBody(request, maxProductBody); } catch { body = null; }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return json({ error: 'Проверьте данные товара и размер фото.' }, 400);
        }
      }
      return await manageProducts(request, body, db);
    }
    if (orderId) return await adminOrder(request, db, user, orderId, body);
    if (path === '/api/admin/session') return json({ user });
    if (path === '/api/admin/staff') return await manageStaff(request, body, db, user);
    if (path === '/api/admin/assignees') {
      const staff = await db.all('SELECT login, name FROM florist_accounts WHERE active = 1 ORDER BY name, login');
      return json({ staff: [{ login: 'admin', name: 'Владелец' }, ...staff] });
    }
    if (path === '/api/admin/calendar') return await deliveryCalendar(url.searchParams, db, user);
    return await orderList(url.searchParams, db, user);
  } catch (error) {
    console.error('Dashboard request failed:', error.name);
    return json({ error: 'Хранилище временно недоступно. Попробуйте снова.' }, 503);
  }
}

export async function handleApi(request, db, options) {
  const url = new URL(request.url);
  const { pathname, origin } = url;
  if (pathname.startsWith('/api/admin/')) return dashboardApi(request, db, options, url);
  if (pathname === '/api/catalog' || pathname.startsWith('/api/catalog/')) {
    try { return await publicProducts(request, db, pathname); }
    catch { return json({ error: 'Не удалось загрузить каталог. Попробуйте ещё раз.' }, 503); }
  }
  if (pathname !== '/api/orders') return json({ error: 'Страница не найдена.' }, 404);
  if (request.method !== 'POST') return json({ error: 'Метод не поддерживается.' }, 405, { Allow: 'POST' });
  if (wrongOrigin(request, origin)) {
    return json({ error: 'Откройте форму на сайте «Лепесток».' }, 403);
  }
  if (!isJson(request)) {
    return json({ error: 'Откройте форму заказа и отправьте её повторно.' }, 415);
  }

  let input;
  try { input = await readBody(request); } catch { return json({ error: 'Проверьте данные заявки.' }, 400); }
  if (!input) return json({ error: 'Проверьте данные заявки.' }, 400);
  const order = validate(input);
  if (order.error) return json({ error: order.error }, 400);

  try {
    const details = JSON.stringify(order.details);
    const identifyOrder = (saved, status) => {
      const { price, bouquetName, ...submitted } = JSON.parse(saved.details);
      return JSON.stringify(submitted) === details
        ? json({ id: saved.id }, status)
        : json({ error: 'Данные ранее отправленной заявки отличаются. Обновите страницу.' }, 409);
    };
    const existing = await db.find(order.key);
    if (existing) return identifyOrder(existing, 200);
    if (order.details.date <= dateInYerevan.format(new Date())) {
      return json({ error: 'Выберите дату доставки начиная с завтрашнего дня.' }, 400);
    }
    const id = 'LP-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
    await db.add(id, order.key, new Date().toISOString(), details, order.details.bouquet, order.expectedPrice);
    const saved = await db.find(order.key);
    if (saved) return identifyOrder(saved, saved.id === id ? 201 : 200);
    const product = await checkOrderProduct(db, order.details.bouquet);
    return product
      ? json({ error: 'Цена изменилась. Проверьте новую сумму и отправьте заявку ещё раз.', product }, 409)
      : json({ error: 'Этот букет больше недоступен. Выберите другой.', unavailable: true }, 409);
  } catch {
    return json({ error: 'Заявку пока не удалось сохранить. Попробуйте отправить её ещё раз.' }, 503);
  }
}
