export const contentTypes = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
};

export function assetResponse(data, type, method, isAdmin = false) {
  return new Response(method === 'HEAD' ? null : data, {
    headers: {
      'Content-Type': type,
      'Cache-Control': isAdmin ? 'no-store' : (type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600'),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      ...(isAdmin ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
    },
  });
}
