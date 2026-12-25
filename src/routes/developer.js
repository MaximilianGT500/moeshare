'use strict';

const express = require('express');
const { forbidden, notFound, badRequest } = require('../lib/errors');
const { text } = require('../lib/input');
const { limiter } = require('../lib/limiter');
const i18n = require('../lib/i18n');
const brand = require('../lib/brand');
const openapi = require('../lib/openapi');
const { renderPage, renderMessage } = require('../lib/render');
const { requireApi, requireRecentAuth } = require('../middleware/auth');
const config = require('../config');
const audit = require('../services/auditService');
const extension = require('../services/extensionService');
const settings = require('../services/settingsService');
const tokens = require('../services/tokenService');

const router = express.Router();
const sudo = [requireApi(), requireRecentAuth];
const buildLimiter = limiter({ windowMs: 10 * 60 * 1000, limit: 20 });
const CLOSED = 'Die Beschreibung der API ist auf diesem Server abgeschaltet.';

const mayRead = (req) => {
  const mode = settings.get('api.docs');
  return mode === 'public' || (mode === 'users' && Boolean(req.user));
};

const describe = (language) =>
  openapi.build({
    t: (value) => i18n.translate(language, value),
    base: settings.get('site.baseUrl'),
    title: settings.get('site.title'),
    version: brand.showVersion() ? config.version : null,
  });

router.get(['/api', '/api/docs'], (req, res, next) => {
  if (req.customDomain) return next();
  if (settings.get('api.docs') === 'off') return renderMessage(res, 404, CLOSED);
  if (!mayRead(req)) return res.redirect(`/login?next=${encodeURIComponent('/api/docs')}`);
  if (req.path !== '/api/docs') return res.redirect('/api/docs');
  return renderPage(res, {
    page: 'developer',
    title: 'API',
    data: {
      spec: describe(req.language),
      scopes: tokens.SCOPES,
      user: req.user ? { username: req.user.username, isAdmin: Boolean(req.user.isAdmin) } : null,
    },
  });
});

router.get(['/api/openapi.json', '/openapi.json'], (req, res) => {
  if (settings.get('api.docs') === 'off') throw notFound(CLOSED);
  if (!mayRead(req)) throw forbidden('Die Beschreibung der API gibt es hier nur für angemeldete Konten.', { code: 'unauthenticated' });
  res.set('Cache-Control', 'private, max-age=300');
  res.json(describe(req.language));
});

router.post('/api/account/extension', sudo, buildLimiter, async (req, res) => {
  if (!extension.enabled()) throw forbidden('Die Browser-Erweiterung ist auf diesem Server abgeschaltet.');
  const browser = text(req.body.browser, 20);
  if (!Object.hasOwn(extension.BROWSERS, browser)) throw badRequest('Diesen Browser gibt es hier nicht.', { field: 'browser' });
  const label = `${i18n.tr(req, 'Browser-Erweiterung')} (${browser === 'firefox' ? 'Firefox' : 'Chrome'})`;
  const { archive, name, record } = await extension.build(req.user, browser, label);
  audit.log('token_created', { userId: req.user.id, req, details: { name: record.name } });
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.attachment(name);
  res.type('application/zip').send(archive);
});

module.exports = router;
