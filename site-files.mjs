export const contentTypes = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
};

export function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

const updatedAssets = new Set(['/assets/admin.css', '/assets/admin.js', '/assets/admin-products.js',
  '/assets/catalog.js', '/assets/order-status.js', '/assets/shop.js']);

export function assetResponse(data, type, method, path) {
  const isAdmin = path === '/admin.html';
  const revalidate = type.startsWith('text/html') || updatedAssets.has(path);
  return new Response(method === 'HEAD' ? null : data, {
    headers: {
      'Content-Type': type,
      'Cache-Control': isAdmin ? 'no-store' : (revalidate ? 'no-cache' : 'public, max-age=3600'),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" +
        (isAdmin ? "; img-src 'self' data:" : ''),
      ...(isAdmin ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
    },
  });
}
