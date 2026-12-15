// Serves the Veera TV admin app. Everything is bundled into this Worker;
// data access is enforced by Supabase row-level security, not by this file.
import indexHtml from './public/index.html';
import appCss from './public/app.css';
import appJs from './public/app.js';
import linkManagerJs from './public/link-manager.js';
import icon32 from './public/icon-32.png';
import icon192 from './public/icon-192.png';
import mark96 from './public/mark-96.png';

const SUPABASE = 'https://jpbgfzslmntmtzvfebiw.supabase.co';

const CSP = [
  "default-src 'none'",
  "script-src 'self' https://www.gstatic.com https://apis.google.com",
  "style-src 'self' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' https: data:",
  `connect-src ${SUPABASE} https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://apis.google.com`,
  'frame-src https://veeraplay.in https://veeratv.firebaseapp.com https://accounts.google.com https://apis.google.com',
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'"
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  // Google sign-in opens a popup that must be able to report back.
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'X-Robots-Tag': 'noindex, nofollow'
};

const FILES = {
  '/': [indexHtml, 'text/html; charset=utf-8', 'no-store'],
  '/link-manager': [indexHtml, 'text/html; charset=utf-8', 'no-store'],
  '/link-manager/': [indexHtml, 'text/html; charset=utf-8', 'no-store'],
  '/link-manager.js': [linkManagerJs, 'text/javascript; charset=utf-8', 'no-cache'],
  '/app.css': [appCss, 'text/css; charset=utf-8', 'no-cache'],
  '/app.js': [appJs, 'text/javascript; charset=utf-8', 'no-cache'],
  '/icon-32.png': [icon32, 'image/png', 'public, max-age=86400'],
  '/icon-192.png': [icon192, 'image/png', 'public, max-age=86400'],
  '/mark-96.png': [mark96, 'image/png', 'public, max-age=86400'],
  '/robots.txt': ['User-agent: *\nDisallow: /\n', 'text/plain; charset=utf-8', 'public, max-age=86400']
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { ...SECURITY_HEADERS, Allow: 'GET, HEAD' } });
    }
    if (url.pathname === '/index.html') {
      return new Response(null, { status: 301, headers: { ...SECURITY_HEADERS, Location: '/' } });
    }
    const file = FILES[url.pathname];
    if (!file) {
      return new Response('Not found', {
        status: 404,
        headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }
    const [body, type, cache] = file;
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': cache }
    });
  }
};
