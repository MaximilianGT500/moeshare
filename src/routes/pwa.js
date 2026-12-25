'use strict';

const express = require('express');
const sharp = require('sharp');
const settings = require('../services/settingsService');
const icons = require('../services/appIconService');
const i18n = require('../lib/i18n');
const { escapeHtml } = require('../lib/format');
const appIcon = require('../lib/appIcon');

const router = express.Router();

router.get('/favicon.ico', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  return res.type('image/x-icon').send(await icons.renderFavicon());
});

let badgePng = null;

router.get('/icons/badge-96.png', async (req, res) => {
  if (!badgePng)
    badgePng = await sharp(Buffer.from(appIcon.badge(96)))
      .png()
      .toBuffer();
  res.set('Cache-Control', 'public, max-age=86400');
  return res.type('image/png').send(badgePng);
});

router.get('/icons/:name', async (req, res, next) => {
  if (!icons.VARIANTS[req.params.name]) return next();
  res.set('Cache-Control', 'public, max-age=3600');
  return res.type('image/png').send(await icons.renderIcon(req.params.name));
});

router.get('/manifest.webmanifest', (req, res, next) => {
  if (!settings.get('site.pwa')) return next();
  const title = settings.get('site.title');
  const language = settings.get('site.language');
  const english = language === 'en';
  res.set('Cache-Control', 'no-cache');
  res.type('application/manifest+json').send(
    JSON.stringify({
      id: '/',
      name: title,
      short_name: title.length > 12 ? title.slice(0, 12) : title,
      description: english ? 'Share screenshots, videos and files.' : 'Screenshots, Videos und Dateien teilen.',
      lang: language,
      start_url: '/dashboard?quelle=app',
      scope: '/',
      display: 'standalone',
      background_color: '#15121b',
      theme_color: settings.get('site.uiColor'),
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      shortcuts: [
        {
          name: english ? 'Upload' : 'Hochladen',
          url: '/dashboard?aktion=hochladen',
          icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
        },
        {
          name: english ? 'New text' : 'Neuer Text',
          url: '/dashboard?aktion=text',
          icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
        },
        {
          name: english ? 'Shorten link' : 'Link kürzen',
          url: '/dashboard?aktion=link',
          icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
        },
      ],
      share_target: {
        action: '/share-target',
        method: 'POST',
        enctype: 'multipart/form-data',
        params: {
          title: 'title',
          text: 'text',
          url: 'url',
          files: [{ name: 'files', accept: ['image/*', 'video/*', 'audio/*', 'text/*', 'application/pdf', '*/*'] }],
        },
      },
    })
  );
  return undefined;
});

const offlinePage = (language) =>
  `<!DOCTYPE html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>` +
  '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#15121b;color:#e7e0ed;font-family:system-ui,sans-serif;padding:24px;text-align:center}svg{width:72px;height:72px}</style></head>' +
  `<body><main>${icons.customFavicon() ? '' : appIcon.svg({ id: 'offline' })}<h1>${escapeHtml(i18n.translate(language, 'Keine Verbindung'))}</h1><p>${escapeHtml(i18n.translate(language, 'Sobald du wieder online bist, geht es weiter.'))}</p></main></body></html>`;

const workerLanguage = (req) => {
  const match = /(?:^|;\s*)ms_lang=(de|en)(?:;|$)/.exec(req.get('cookie') || '');
  return match ? match[1] : i18n.detect(req, settings);
};

const pushWorker = (language) => `
const PUSH_ICON = '/icons/icon-192.png';
const PUSH_BADGE = ${icons.customFavicon() ? 'null' : "'/icons/badge-96.png'"};
const PUSH_TITLE = ${JSON.stringify(settings.get('site.title'))};

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const options = { body: data.body || '', icon: PUSH_ICON, data: { url: data.url || '/' }, lang: ${JSON.stringify(language)}, timestamp: data.at || Date.now() };
  if (PUSH_BADGE) options.badge = PUSH_BADGE;
  if (data.tag) {
    options.tag = data.tag;
    options.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(data.title || PUSH_TITLE, options));
});

async function openTarget(href) {
  const target = new URL(href, self.location.origin);
  if (target.origin === self.location.origin) {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const match = windows.find((client) => new URL(client.url).pathname === target.pathname);
    if (match) {
      await match.focus();
      if (match.url !== target.href && 'navigate' in match) await match.navigate(target.href).catch(() => null);
      return;
    }
  }
  await self.clients.openWindow(target.href);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const href = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(openTarget(href).catch(() => self.clients.openWindow('/')));
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription || null;
      let fresh = event.newSubscription || null;
      if (!fresh && old && old.options) fresh = await self.registration.pushManager.subscribe(old.options);
      if (!fresh) return;
      await fetch('/api/account/push', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscription: fresh.toJSON(), replaces: old ? old.endpoint : null }),
      });
    })().catch(() => null)
  );
});
`;

const appWorker = (language) => `
const SHARE_CACHE = 'moeshare-share';
const OFFLINE = ${JSON.stringify(offlinePage(language))};

async function storeShare(request) {
  const data = await request.formData();
  const cache = await caches.open(SHARE_CACHE);
  for (const key of await cache.keys()) await cache.delete(key);
  let index = 0;
  for (const file of data.getAll('files')) {
    if (!file || typeof file === 'string' || !file.size) continue;
    await cache.put('/__share/file/' + index, new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-name': encodeURIComponent(file.name || 'datei') } }));
    index += 1;
  }
  const text = ['title', 'text', 'url'].map((name) => data.get(name)).filter((value) => typeof value === 'string' && value.trim()).join('\\n');
  if (text) await cache.put('/__share/text', new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } }));
  return Response.redirect('/dashboard?teilen=1', 303);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(storeShare(event.request).catch(() => Response.redirect('/dashboard?teilen=fehler', 303)));
    return;
  }
  if (event.request.mode === 'navigate' && event.request.method === 'GET') {
    event.respondWith(fetch(event.request).catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
  }
});
`;

const serviceWorker = (language, { app, push }) =>
  `'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
${app ? appWorker(language) : ''}${push ? pushWorker(language) : ''}`;

router.get('/sw.js', (req, res) => {
  const app = settings.get('site.pwa');
  const push = settings.get('push.enabled');
  res.set('Cache-Control', 'no-cache');
  if (!app && !push) {
    return res
      .type('application/javascript')
      .send(
        "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', () => self.registration.unregister());\n"
      );
  }
  res.set('Service-Worker-Allowed', '/');
  return res.type('application/javascript').send(serviceWorker(workerLanguage(req), { app, push }));
});

router.post('/share-target', (req, res) => res.redirect(303, '/dashboard?teilen=fehler'));

module.exports = router;
