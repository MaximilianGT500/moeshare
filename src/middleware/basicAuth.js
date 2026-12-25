'use strict';

const { Throttle } = require('../lib/throttle');
const { HttpError, forbidden, unauthorized } = require('../lib/errors');
const { isSameOrigin } = require('../lib/request');
const i18n = require('../lib/i18n');
const settings = require('../services/settingsService');
const tokens = require('../services/tokenService');

const throttle = new Throttle({ limit: 25, windowMs: 10 * 60 * 1000, lockMs: 10 * 60 * 1000 });

function credentialsOf(req) {
  const header = String(req.get('authorization') || '');
  const bearer = /^Bearer\s+(\S+)$/i.exec(header);
  if (bearer) return { name: null, token: bearer[1] };
  const basic = /^Basic\s+([A-Za-z0-9+/=_-]+)$/i.exec(header);
  if (!basic) return null;
  const text = Buffer.from(basic[1], 'base64').toString('utf8');
  const split = text.indexOf(':');
  return split === -1 ? null : { name: text.slice(0, split), token: text.slice(split + 1) };
}

function sameName(given, username) {
  const name = String(given || '')
    .replace(/^.*\\/, '')
    .trim()
    .toLowerCase();
  return !name || name === 'token' || name === String(username).toLowerCase();
}

function tokenLogin(realm) {
  return async (req, res, next) => {
    const refuse = () => {
      res.set('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
      return next(unauthorized('Melde dich mit deinem Benutzernamen und einem Token an.', { code: 'unauthenticated' }));
    };
    if (!['GET', 'HEAD', 'OPTIONS', 'PROPFIND'].includes(req.method) && !isSameOrigin(req)) {
      return next(forbidden('Die Anfrage kam nicht von dieser Seite und wurde blockiert.', { code: 'csrf' }));
    }
    const given = credentialsOf(req);
    if (!given || !given.token) return refuse();
    const key = String(req.ip || '');
    if (throttle.lockedFor(key)) return next(new HttpError(429, 'Zu viele Versuche. Warte ein paar Minuten und versuche es dann erneut.'));
    const resolved = await tokens.resolve(given.token);
    if (!resolved || (given.name !== null && !sameName(given.name, resolved.user.username))) {
      throttle.fail(key);
      return refuse();
    }
    throttle.reset(key);
    if (resolved.user.status !== 'active') return next(forbidden('Dieses Konto ist gesperrt.'));
    if (settings.get('maintenance.enabled') && !resolved.user.isAdmin) {
      res.set('Retry-After', '600');
      return next(new HttpError(503, 'Wir arbeiten gerade am Server. In Kürze ist alles wieder da.', { code: 'maintenance' }));
    }
    req.user = resolved.user;
    req.token = { id: resolved.tokenId, scopes: resolved.scopes, preset: resolved.preset };
    req.language = i18n.detect(req, settings);
    return next();
  };
}

const may = (req, scope) => tokens.allows(req.token.scopes, scope);

module.exports = { tokenLogin, may };
