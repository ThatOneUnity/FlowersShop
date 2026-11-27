export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      const db = {
        add: (...params) => env.DB.prepare(insertOrder).bind(...params).run(),
        find: (key) => env.DB.prepare(findOrder).bind(key).first(),
        list: async () => (await env.DB.prepare(listOrders).all()).results,
      };
      return handleApi(request, db, env.LEPESTOK_ADMIN_KEY);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const path = pathname === '/' ? '/index.html' : pathname;
    if (!Object.hasOwn(files, path)) {
      return new Response('Страница не найдена', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    const { type, binary, data } = files[path];
    const body = binary && request.method !== 'HEAD'
      ? Uint8Array.from(atob(data), (char) => char.charCodeAt(0)) : data;
    return assetResponse(body, type, request.method, path === '/admin.html');
  },
};
