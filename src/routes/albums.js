'use strict';

const express = require('express');
const { HttpError, badRequest, forbidden, notFound } = require('../lib/errors');
const { escapeHtml } = require('../lib/format');
const { tr } = require('../lib/i18n');
const feed = require('../lib/feed');
const { limiter } = require('../lib/limiter');
const { renderPage, renderMessage } = require('../lib/render');
const { requireApi, sameOriginOnly } = require('../middleware/auth');
const albums = require('../services/albumService');
const designs = require('../services/designService');
const domains = require('../services/domainService');
const protection = require('../services/protectionService');
const reactions = require('../services/reactionService');
const comments = require('../services/commentService');
const mailShare = require('../services/mailShareService');
const audit = require('../services/auditService');
const settings = require('../services/settingsService');
const stats = require('../services/statsService');
const zips = require('../services/zipService');
const redirects = require('../services/redirectService');
const db = require('../lib/db');
const { discoveryTag } = require('../lib/oembed');
const cache = require('../lib/cache');
const subscriptions = require('../services/subscriptionService');

const router = express.Router();
const signedIn = requireApi();
const readable = requireApi({ scope: 'read' });
const editing = requireApi({ scope: 'edit' });

const MISSING = 'Dieses Album gibt es nicht (mehr).';
const BLOCKED = 'Dieses Album wurde von der Moderation gesperrt.';

const unlockLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 30 });
const reactLimiter = limiter({ windowMs: 60 * 1000, limit: 30 });
const commentLimiter = limiter({ windowMs: 60 * 1000, limit: 30 });
const mailLimiter = limiter({ windowMs: 60 * 1000, limit: 10 });
const subscribeLimiter = limiter({ windowMs: 10 * 60 * 1000, limit: 8 });
const liveLimiter = limiter({ windowMs: 60 * 1000, limit: 120 });
const mailShareOn = (req, res, next) =>
  next(mailShare.enabled() ? undefined : forbidden('Teilen per E-Mail ist auf diesem Server abgeschaltet.'));

const enabled = (req, res, next) => {
  if (!settings.get('albums.enabled')) throw notFound('Alben sind auf diesem Server abgeschaltet.');
  next();
};

const feedable = (row) => row.visibility !== 'private' && !row.password_hash && !row.blocked_at;

async function publicAlbum(req) {
  const row = settings.get('albums.enabled') ? await albums.findByCode(req.params.code) : null;
  if (!row) return null;
  if (req.customDomain && Number(row.user_id) !== req.customDomain.userId) return null;
  return row;
}

async function movedAlbum(req) {
  const entry = await redirects.moved('album', `/a/${req.params.code}`);
  const row = entry ? await db.get('SELECT id, code, user_id FROM albums WHERE id = ?', [entry.id]) : null;
  if (!row || (req.customDomain && Number(row.user_id) !== req.customDomain.userId)) return null;
  return `/a/${encodeURIComponent(row.code)}`;
}

router.get('/a/:code', async (req, res) => {
  const row = await publicAlbum(req);
  if (!row) {
    const target = await movedAlbum(req);
    return target ? res.redirect(301, target) : renderMessage(res, 404, MISSING);
  }
  const access = await albums.access(req, row);
  if (access.state === 'hidden') return renderMessage(res, 404, MISSING);
  if (access.state === 'blocked') return renderMessage(res, 451, BLOCKED, { title: 'Inhalt gesperrt' });
  if (access.state === 'locked') {
    return renderPage(res, {
      page: 'album',
      title: 'Geschütztes Album',
      head: '<meta name="robots" content="noindex" />',
      data: { locked: { kind: 'album', state: 'locked', slug: row.code, password: true } },
    });
  }
  const domain = domains.requestOrigin(req);
  const view = await albums.publicView(req, row, { domain });
  const style = await designs.forOwner(view.album.owner || '');
  if (!access.owner) stats.track(req, 'a', row.id, 'views');
  return renderPage(res, {
    page: 'album',
    titleRaw: view.album.title,
    head: [
      `<meta property="og:title" content="${escapeHtml(view.album.title)}" />`,
      '<meta property="og:type" content="website" />',
      '<meta name="robots" content="noindex" />',
      feedable(row)
        ? `<link rel="alternate" type="application/atom+xml" title="${escapeHtml(view.album.title)}" href="${escapeHtml(`${view.album.url}/feed.xml`)}" />`
        : '',
      feedable(row) ? discoveryTag(view.album.url, view.album.title) : '',
    ]
      .filter(Boolean)
      .join('\n  '),
    data: {
      ...view,
      owner: Boolean(access.owner),
      dashboard: (req.user && Number(req.user.id) === Number(row.user_id)) || access.member ? `/dashboard#album=${row.id}` : null,
      design: style.design,
      css: style.css,
      report: settings.get('reports.enabled') ? { kind: 'album', target: row.code } : null,
      feed: feedable(row) ? `${view.album.url}/feed.xml` : null,
      subscribe: access.owner || access.member ? null : subscriptions.options(row, req.user),
      subscribed: await subscriptions.stateFor(row, req.user),
      reactions: reactions.enabled() && style.design.show.reactions !== false ? await reactions.counts('a', row.id) : null,
      comments: await commentHint(req, row, style.design),
    },
    scheme: style.design.scheme,
  });
});

async function openAlbum(req) {
  const row = await publicAlbum(req);
  if (!row) throw notFound(MISSING);
  const access = await albums.access(req, row);
  if (access.state === 'hidden') throw notFound(MISSING);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state === 'locked') throw forbidden('Dieses Album ist mit einem Passwort geschützt.', { code: 'locked' });
  return { row, access };
}

router.get('/a/:code/live', liveLimiter, async (req, res) => {
  const { row } = await openAlbum(req);
  const domain = domains.requestOrigin(req);
  const view = await cache.remember(`live:${row.id}:${domain || ''}`, 2500, () => albums.publicView(req, row, { domain }));
  const signature = view.items.map((item) => `${item.id}.${item.width ? 1 : 0}.${item.preview ? 1 : 0}`).join('-');
  res.set('Cache-Control', 'no-store');
  if (req.query.v === signature) return res.json({ changed: false, v: signature });
  return res.json({ changed: true, v: signature, items: view.items });
});

router.post('/a/:code/subscribe', sameOriginOnly, subscribeLimiter, async (req, res) => {
  const { row } = await openAlbum(req);
  if (row.visibility === 'private') throw notFound(MISSING);
  const body = req.body || {};
  if (typeof body.email === 'string' && body.email.trim()) return res.json(await subscriptions.subscribeMail(row, body, req.language));
  if (!req.user) throw badRequest('Gib deine E-Mail-Adresse ein.', { field: 'email' });
  return res.json(await subscriptions.subscribeUser(row, req.user));
});

router.delete('/a/:code/subscribe', sameOriginOnly, async (req, res) => {
  const row = await publicAlbum(req);
  if (!row || !req.user) throw notFound(MISSING);
  res.json(await subscriptions.unsubscribeUser(row, req.user));
});

router.get('/a/:code/abo/:token', async (req, res) => {
  const row = await publicAlbum(req);
  if (!row) return renderMessage(res, 404, MISSING);
  const entry = await subscriptions.findByToken(row, req.params.token).catch(() => null);
  if (!entry) return renderMessage(res, 404, 'Dieses Abo gibt es nicht (mehr).');
  return renderPage(res, {
    page: 'album',
    title: 'Album-Abo',
    head: '<meta name="robots" content="noindex" />',
    data: { subscription: { code: row.code, title: row.title, token: req.params.token, confirmed: Boolean(entry.confirmed_at) } },
  });
});

router.post('/a/:code/abo/:token', sameOriginOnly, subscribeLimiter, async (req, res) => {
  const row = await publicAlbum(req);
  if (!row) throw notFound(MISSING);
  const { action } = req.body || {};
  if (!['confirm', 'remove'].includes(action)) throw badRequest('Unbekannte Aktion.');
  res.json(await (action === 'confirm' ? subscriptions.confirm(row, req.params.token) : subscriptions.cancel(row, req.params.token)));
});

router.post('/a/:code/abo/:token/ab', subscribeLimiter, async (req, res) => {
  const row = await publicAlbum(req);
  if (row) await subscriptions.cancel(row, req.params.token).catch(() => {});
  res.json({ ok: true });
});

router.get('/a/:code/feed.xml', async (req, res) => {
  const row = await publicAlbum(req);
  if (!row || row.visibility === 'private' || row.password_hash || row.blocked_at) throw notFound(MISSING);
  const domain = domains.requestOrigin(req);
  const origin = domain || settings.get('site.baseUrl');
  const view = await albums.publicView(req, row, { domain });
  const absolute = (url) => (/^https?:\/\//.test(url) ? url : `${origin}${url}`);
  const t = (text, values) => tr(req, text, values);
  res.set('Cache-Control', 'public, max-age=300');
  res.set('X-Robots-Tag', 'noindex');
  res.type('application/atom+xml; charset=utf-8');
  res.send(
    feed.atom({
      title: view.album.title,
      subtitle: view.album.description,
      link: view.album.url,
      self: `${view.album.url}/feed.xml`,
      author: view.album.owner,
      generator: settings.get('site.title'),
      entries: view.items.filter((item) => !item.locked).map((item) => feed.fileEntry(item, { t, absolute })),
    })
  );
});

router.get('/a/:code/zip', async (req, res) => {
  if (!settings.get('zip.enabled')) throw notFound('Der ZIP-Download ist auf diesem Server abgeschaltet.');
  const row = await publicAlbum(req);
  if (!row) throw notFound(MISSING);
  const access = await albums.access(req, row);
  if (access.state === 'hidden') throw notFound(MISSING);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state === 'locked') return res.redirect(302, `/a/${encodeURIComponent(row.code)}`);
  const records = await albums.zipRecords(row);
  if (!records.length) throw notFound('In diesem Album gibt es nichts zum Herunterladen.');
  if (!access.owner) stats.track(req, 'a', row.id, 'downloads');
  return zips.send(res, records, row.title);
});

router.post('/a/:code/unlock', sameOriginOnly, unlockLimiter, async (req, res) => {
  const row = await publicAlbum(req);
  if (!row || !row.password_hash || row.visibility === 'private') throw notFound(MISSING);
  if (row.blocked_at) throw new HttpError(451, BLOCKED);
  if (!(await protection.checkPassword(row.password_hash, typeof req.body.password === 'string' ? req.body.password : ''))) {
    throw forbidden('Das Passwort stimmt nicht.', { code: 'wrong_password', field: 'password' });
  }
  protection.grant(req, res, 'a', row.id);
  res.json({ ok: true });
});

async function commentHint(req, row, design) {
  const target = {
    kind: 'a',
    id: row.id,
    ownerId: row.user_id,
    override: row.comments === null || row.comments === undefined ? null : Number(row.comments),
    byDefault: !(design.show && design.show.comments === false),
  };
  const allowed = comments.rights(target, req.user || null);
  return allowed.enabled ? { ...allowed, total: await comments.count('a', row.id) } : null;
}

async function commentTarget(req, res) {
  const row = await publicAlbum(req);
  if (!row) throw notFound(MISSING);
  const access = await albums.access(req, row);
  if (access.state === 'hidden') throw notFound(MISSING);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state === 'locked') throw forbidden('Dieses Album ist mit einem Passwort geschützt.', { code: 'locked' });
  const owner = await db.get('SELECT username FROM users WHERE id = ?', [row.user_id]);
  const { design } = await designs.forOwner(owner ? owner.username : '');
  res.set('Cache-Control', 'no-store');
  return {
    kind: 'a',
    name: row.title,
    url: `${settings.get('site.baseUrl')}/a/${encodeURIComponent(row.code)}`,
    id: row.id,
    ownerId: row.user_id,
    override: row.comments === null || row.comments === undefined ? null : Number(row.comments),
    byDefault: !(design.show && design.show.comments === false),
  };
}

router.get('/a/:code/comments', async (req, res) => {
  res.json(await comments.list(await commentTarget(req, res), req.user, { before: req.query.before }));
});

router.post('/a/:code/comments', sameOriginOnly, commentLimiter, async (req, res) => {
  res.status(201).json(await comments.create(await commentTarget(req, res), req.body || {}, req));
});

router.post('/a/:code/react', sameOriginOnly, reactLimiter, async (req, res) => {
  if (!reactions.enabled()) throw forbidden('Reaktionen sind auf diesem Server abgeschaltet.');
  const row = await publicAlbum(req);
  if (!row) throw notFound(MISSING);
  const access = await albums.access(req, row);
  if (access.state === 'hidden') throw notFound(MISSING);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state === 'locked') throw forbidden('Dieses Album ist mit einem Passwort geschützt.', { code: 'locked' });
  const owner = await db.get('SELECT username FROM users WHERE id = ?', [row.user_id]);
  const { design } = await designs.forOwner(owner ? owner.username : '');
  if (design.show && design.show.reactions === false) throw forbidden('Für dieses Album sind Reaktionen abgeschaltet.');
  res.set('Cache-Control', 'no-store');
  res.json(await reactions.react({ kind: 'a', id: row.id, ownerId: row.user_id }, String((req.body || {}).reaction || ''), req));
});

router.get('/api/subscriptions', signedIn, async (req, res) =>
  res.json({ enabled: subscriptions.enabled(), albums: await subscriptions.listFor(req.user) })
);
router.get('/api/albums', readable, enabled, async (req, res) => res.json({ albums: await albums.list(req.user) }));
router.post('/api/albums', editing, enabled, async (req, res) => res.json({ album: await albums.create(req.user, req.body) }));
router.get('/api/albums/:id', readable, enabled, async (req, res) => res.json({ album: await albums.get(req.user, req.params.id) }));
router.patch('/api/albums/:id', editing, enabled, async (req, res) =>
  res.json({ album: await albums.update(req.user, req.params.id, req.body) })
);
router.delete('/api/albums/:id', signedIn, enabled, async (req, res) => {
  await albums.remove(req.user, req.params.id);
  res.json({ ok: true });
});
router.get('/api/albums/:id/stats', readable, enabled, async (req, res) => {
  const album = await albums.get(req.user, req.params.id);
  res.json(await stats.series('a', album.id, { days: req.query.days }));
});
router.get('/api/albums/:id/zip', signedIn, enabled, async (req, res) => {
  if (!settings.get('zip.enabled')) throw notFound('Der ZIP-Download ist auf diesem Server abgeschaltet.');
  const { row, records } = await albums.archiveRecords(req.user, req.params.id);
  if (!records.length) throw notFound('In diesem Album gibt es nichts zum Herunterladen.');
  return zips.send(res, records, row.title);
});
router.post('/api/albums/:id/files', editing, enabled, async (req, res) =>
  res.json({ album: await albums.addFiles(req.user, req.params.id, req.body.fileIds) })
);
router.delete('/api/albums/:id/files', editing, enabled, async (req, res) =>
  res.json({ album: await albums.removeFiles(req.user, req.params.id, req.body.fileIds) })
);
router.put('/api/albums/:id/order', editing, enabled, async (req, res) =>
  res.json({ album: await albums.reorder(req.user, req.params.id, req.body.fileIds) })
);
router.post('/api/albums/:id/email', editing, enabled, mailShareOn, mailLimiter, async (req, res) => {
  const album = await albums.get(req.user, req.params.id);
  const row = await albums.findByCode(album.code);
  const result = await mailShare.shareAlbum(req.user, row, req.body || {});
  audit.log('file_emailed', { userId: req.user.id, req, details: { album: row.title, recipients: result.sent } });
  res.json({ ok: true, ...result });
});
router.post('/api/albums/:id/members', signedIn, enabled, async (req, res) =>
  res.json({ album: await albums.addMember(req.user, req.params.id, req.body.username) })
);
router.delete('/api/albums/:id/members/:userId', signedIn, enabled, async (req, res) =>
  res.json({ album: await albums.removeMember(req.user, req.params.id, req.params.userId) })
);
router.post('/api/albums/:id/leave', signedIn, enabled, async (req, res) => res.json(await albums.leave(req.user, req.params.id)));

module.exports = router;
