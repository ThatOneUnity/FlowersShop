export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      const statement = (sql, args) => args.length ? env.DB.prepare(sql).bind(...args) : env.DB.prepare(sql);
      const db = makeDatabase({
        run: async (sql, ...args) => (await statement(sql, args).run()).meta.changes,
        one: (sql, ...args) => statement(sql, args).first(),
        all: async (sql, ...args) => (await statement(sql, args).all()).results,
      });
      return handleApi(request, db, { ownerKey: env.LEPESTOK_ADMIN_KEY, ip: request.headers.get('CF-Connecting-IP') || 'unknown' });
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
    return assetResponse(body, type, request.method, path);
  },
};
