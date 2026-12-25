'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../config');
const cache = require('../lib/cache');
const db = require('../lib/db');
const { HttpError, notFound, gone, forbidden } = require('../lib/errors');
const { limiter } = require('../lib/limiter');
const { tr } = require('../lib/i18n');
const { renderPage, renderMessage } = require('../lib/render');
const { isSafeFilename, isValidUsername, baseNameOf } = require('../lib/storage');
const { isCrawler } = require('../lib/crawlers');
const { requireApi, sameOriginOnly } = require('../middleware/auth');
const { protectUpload } = require('../middleware/security');
const files = require('../services/fileService');
const embeds = require('../services/embedService');
const protection = require('../services/protectionService');
const storage = require('../services/storageService');
const domains = require('../services/domainService');
const stats = require('../services/statsService');
const { viewPage, blurredPreview } = require('../services/viewService');
const redirects = require('../services/redirectService');
const paths = require('../services/pathService');
const profiles = require('../services/profileService');
const subtitles = require('../services/subtitleService');
const archives = require('../services/archiveService');
const { isSealedName } = require('../lib/sealed');
const hotlink = require('../services/hotlinkService');
const settings = require('../services/settingsService');
const shares = require('../services/shareLinkService');
const office = require('../services/officeService');
const search = require('../services/searchService');
const reactions = require('../services/reactionService');
const comments = require('../services/commentService');
const transforms = require('../services/transformService');
const designs = require('../services/designService');
const { displayPath } = require('../lib/slugs');

const router = express.Router();

const MISSING = 'Diese Datei gibt es nicht (mehr).';
const EXPIRED = 'Diese Datei ist abgelaufen und wurde gelöscht.';
const USED = 'Diese Datei ließ sich nur einmal abrufen und ist nicht mehr verfügbar.';
const PRIVATE = 'Diese Datei ist privat. Zugang gibt es nur über einen Freigabelink.';
const BLOCKED = 'Diese Datei wurde von der Moderation gesperrt.';

const unlockLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 30 });
const reactLimiter = limiter({ windowMs: 60 * 1000, limit: 30 });
const commentLimiter = limiter({ windowMs: 60 * 1000, limit: 30 });

async function existing(req, slug) {
  const record = await files.findBySlug(slug);
  if (!record || !storage.exists(record)) return null;
  return domains.servesOwner(req, record.username) ? record : null;
}

function scheduledText(req, at) {
  const locale = req.language === 'en' ? 'en-GB' : 'de-DE';
  const date = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Berlin', dateStyle: 'long' }).format(new Date(at));
  const time = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Berlin', timeStyle: 'short' }).format(new Date(at));
  return { date, time };
}

function refuse(req, res, access) {
  if (access.state === 'scheduled') {
    return renderMessage(res, 404, 'Diese Datei erscheint am {date} um {time} Uhr.', {
      title: 'Noch nicht veröffentlicht',
      params: scheduledText(req, access.at),
      data: { scheduled: true },
    });
  }
  if (access.state === 'expired') return renderMessage(res, 410, EXPIRED, { title: 'Abgelaufen' });
  if (access.state === 'blocked') return renderMessage(res, 451, BLOCKED, { title: 'Inhalt gesperrt' });
  if (access.state === 'missing') return renderMessage(res, 404, MISSING);
  if (access.state === 'private')
    return renderMessage(res, 403, 'Diese Datei ist privat.', { title: 'Private Datei', data: { private: true } });
  return renderMessage(res, 410, USED, { title: 'Nicht mehr verfügbar' });
}

const unavailable = (access) => ['expired', 'used', 'blocked', 'missing', 'scheduled', 'private'].includes(access.state);

async function movedTarget(req, slug, variant = 'view') {
  const entry = await redirects.moved('file', `/${variant}/${slug}`);
  if (!entry) return null;
  const record = await files.findById(entry.id);
  if (!record || record.deleted_at || !domains.servesOwner(req, record.username)) return null;
  const host = domains.requestOrigin(req);
  if (variant === 'download') return `/download/${displayPath(record.slug || record.filename)}`;
  return files.viewPathOf(record, host);
}

async function showFile(req, res, record, { share = null } = {}) {
  const access = share
    ? {
        state: 'open',
        shared: true,
        download: Boolean(Number(share.download)),
        url: `${domains.requestOrigin(req) || settings.get('site.baseUrl')}/f/${share.code}`,
      }
    : protection.fileAccess(req, record);
  if (unavailable(access)) return refuse(req, res, access);

  const domain = domains.requestOrigin(req);
  const page = await viewPage(record, { access, domain, locale: req.language === 'en' ? 'en_GB' : 'de_DE' });
  const crawler = isCrawler(req.get('user-agent'));
  if (access.state === 'open' && !access.owner) {
    if (crawler) stats.track(req, 'f', record.id, 'views');
    else if (!record.max_views) {
      files.incrementViews(record.id).catch(() => {});
      stats.track(req, 'f', record.id, 'views');
    }
  }
  if (
    access.state === 'open' &&
    crawler &&
    !protection.isProtected(record) &&
    !embeds.hasWarning(record) &&
    !page.embed.enabled &&
    ['image', 'video'].includes(page.type)
  ) {
    return res.redirect(302, page.directUrl);
  }
  return renderPage(res, {
    page: 'view',
    title: page.type === 'locked' ? page.title : null,
    titleRaw: page.type === 'locked' ? null : page.title,
    head: page.head,
    data: page.data,
    noscript: page.noscript,
    scheme: page.data.design ? page.data.design.scheme : null,
  });
}

router.get('/view/:slug', async (req, res) => {
  const record = await existing(req, req.params.slug);
  if (record) return showFile(req, res, record);
  const target = await movedTarget(req, req.params.slug);
  if (target) return res.redirect(301, target);
  return renderMessage(res, 404, MISSING);
});

const SHARE_MISSING = 'Diesen Freigabelink gibt es nicht (mehr).';
const SHARE_EXPIRED = 'Dieser Freigabelink ist abgelaufen.';
const SHARE_USED = 'Dieser Freigabelink wurde schon so oft geöffnet, wie er darf.';

async function sharedFile(req) {
  const share = shares.enabled() ? await shares.findByCode(req.params.code) : null;
  const record = share ? await files.findById(share.file_id) : null;
  if (!record || record.deleted_at || !storage.exists(record) || !domains.servesOwner(req, record.username)) return null;
  return { share, record };
}

router.get('/f/:code', async (req, res) => {
  const found = await sharedFile(req);
  if (!found) return renderMessage(res, 404, SHARE_MISSING);
  const { share, record } = found;
  const access = protection.fileAccess(req, record);
  if (access.owner) return showFile(req, res, record);
  if (['expired', 'blocked', 'scheduled', 'missing'].includes(access.state)) return refuse(req, res, access);
  if (!protection.isRestricted(record)) return res.redirect(302, files.viewPathOf(record, domains.requestOrigin(req)));
  const seen = shares.seen(req, share);
  const state = shares.stateOf(share);
  if (state === 'expired') return renderMessage(res, 410, SHARE_EXPIRED, { title: 'Abgelaufen' });
  if (state === 'used' && !seen) return renderMessage(res, 410, SHARE_USED, { title: 'Nicht mehr verfügbar' });
  if (!seen && !shares.unlocked(req, share)) {
    return renderPage(res, {
      page: 'view',
      title: 'Geschützte Datei',
      head: '<meta name="robots" content="noindex" />',
      data: {
        locked: {
          kind: 'share',
          state: 'locked',
          slug: share.code,
          password: true,
          once: false,
          expiresAt: share.expires_at ? Number(share.expires_at) : null,
        },
      },
    });
  }
  if (!isCrawler(req.get('user-agent')) && !(await shares.visit(req, res, share, record))) {
    return renderMessage(res, 410, SHARE_USED, { title: 'Nicht mehr verfügbar' });
  }
  return showFile(req, res, record, { share });
});

router.post('/f/:code/unlock', sameOriginOnly, unlockLimiter, async (req, res) => {
  const found = await sharedFile(req);
  if (!found || !found.share.password_hash) throw notFound(SHARE_MISSING);
  if (shares.stateOf(found.share) !== 'active') throw gone(SHARE_EXPIRED);
  await shares.unlock(req, res, found.share, typeof req.body.password === 'string' ? req.body.password : '');
  res.json({ ok: true });
});

router.get('/view/:slug/blur.jpg', async (req, res) => {
  const record = await existing(req, req.params.slug);
  if (!record || !embeds.hasWarning(record) || protection.isProtected(record)) throw notFound('Datei nicht gefunden');
  const access = protection.fileAccess(req, record);
  if (access.state !== 'open') throw notFound('Datei nicht gefunden');
  const buffer = await blurredPreview(record);
  if (!buffer) throw notFound('Datei nicht gefunden');
  res.removeHeader('Content-Security-Policy');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('image/jpeg');
  return res.send(buffer);
});

router.post('/view/:slug/unlock', sameOriginOnly, unlockLimiter, async (req, res) => {
  const record = await existing(req, req.params.slug);
  if (!record || !record.password_hash) throw notFound(MISSING);
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state === 'private') throw forbidden(PRIVATE, { code: 'private' });
  if (!(await protection.checkPassword(record.password_hash, typeof req.body.password === 'string' ? req.body.password : ''))) {
    throw forbidden('Das Passwort stimmt nicht.', { code: 'wrong_password', field: 'password' });
  }
  protection.grant(req, res, 'f', record.id);
  res.json({ ok: true });
});

router.post('/view/:slug/open', sameOriginOnly, unlockLimiter, async (req, res) => {
  const record = await existing(req, req.params.slug);
  if (!record) throw notFound(MISSING);
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state === 'private') throw forbidden(PRIVATE, { code: 'private' });
  if (access.state === 'locked') throw forbidden('Diese Datei ist mit einem Passwort geschützt.', { code: 'locked' });
  if (access.state === 'open') return res.json({ ok: true });
  if (access.state === 'used' || !(await files.consumeView(record, protection.GRANT_MS))) throw gone(USED, { code: 'used' });
  stats.track(req, 'f', record.id, 'views');
  protection.grant(req, res, 'g', record.id, protection.GRANT_MS);
  return res.json({ ok: true, until: Date.now() + protection.GRANT_MS });
});

router.get('/oembed/:slug', async (req, res) => {
  const record = await existing(req, req.params.slug);
  if (!record) throw notFound('Datei nicht gefunden');
  if (protection.isProtected(record) || record.blocked_at || isSealedName(record.filename))
    return res.json({ version: '1.0', type: 'link' });
  if (embeds.hasWarning(record)) return res.json({ version: '1.0', type: 'link', title: embeds.warningTitle(record) });
  return res.json(embeds.oembedFor(await embeds.embedFor(record)));
});

function downloadName(record) {
  if (record.original_name) return record.original_name;
  if (record.title) return `${record.title.replace(/[\\/:*?"<>|]+/g, '-')}${path.extname(record.filename)}`;
  return record.filename;
}

function inlineDisposition(name) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

function sendDownload(req, res, record) {
  const relative = `${record.username}/${record.filename}`;
  const local = path.join(config.paths.uploads, relative);
  if (record.storage === 's3' && !fs.existsSync(local)) {
    return storage.sendRemote(req, res, relative, { cacheControl: 'private, no-store', downloadName: downloadName(record) });
  }
  return res.download(local, downloadName(record));
}

router.get('/api/files/:id/download', requireApi({ scope: 'read' }), async (req, res) => {
  const record = await files.findOwned(req.user.username, req.params.id);
  if (!record || !storage.exists(record)) throw notFound(MISSING);
  return sendDownload(req, res, record);
});

router.get('/download/:slug', async (req, res) => {
  const record = await existing(req, req.params.slug);
  if (!record) {
    const target = await movedTarget(req, req.params.slug, 'download');
    if (target) return res.redirect(301, target);
    throw notFound('Datei nicht gefunden');
  }
  const access = protection.fileAccess(req, record);
  if (unavailable(access)) return refuse(req, res, access);
  if (access.state !== 'open') return res.redirect(302, `/view/${encodeURIComponent(record.slug || record.filename)}`);
  if (!access.owner) stats.track(req, 'f', record.id, 'downloads');
  return sendDownload(req, res, record);
});

async function openArchive(req, slug) {
  const record = await existing(req, slug);
  if (!record || !archives.isZip(record)) throw notFound('Datei nicht gefunden');
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state !== 'open') throw forbidden('Diese Datei ist geschützt. Öffne sie über ihre Ansichtsseite.', { code: 'protected' });
  return { record, access };
}

router.post('/view/:slug/react', sameOriginOnly, reactLimiter, async (req, res) => {
  if (!reactions.enabled()) throw forbidden('Reaktionen sind auf diesem Server abgeschaltet.');
  const record = await existing(req, req.params.slug);
  if (!record || isSealedName(record.filename)) throw notFound('Datei nicht gefunden');
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state !== 'open') throw forbidden('Diese Datei ist geschützt. Öffne sie über ihre Ansichtsseite.', { code: 'protected' });
  const { design } = await designs.forOwner(record.username);
  if (design.show && design.show.reactions === false) throw forbidden('Für diese Datei sind Reaktionen abgeschaltet.');
  res.set('Cache-Control', 'no-store');
  const owner = await db.get('SELECT id FROM users WHERE username = ?', [record.username]);
  res.json(await reactions.react({ kind: 'f', id: record.id, ownerId: owner && owner.id }, String((req.body || {}).reaction || ''), req));
});

async function commentTarget(req, res) {
  const record = await existing(req, req.params.slug);
  if (!record || isSealedName(record.filename)) throw notFound('Datei nicht gefunden');
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state !== 'open') throw forbidden('Diese Datei ist geschützt. Öffne sie über ihre Ansichtsseite.', { code: 'protected' });
  const { design } = await designs.forOwner(record.username);
  const owner = await db.get('SELECT id FROM users WHERE username = ?', [record.username]);
  res.set('Cache-Control', 'no-store');
  return {
    kind: 'f',
    type: files.typeOf(record.filename, record.syntax).type,
    name: record.title || record.original_name || record.filename,
    url: files.urlsFor(record).view,
    id: record.id,
    ownerId: owner ? owner.id : null,
    override: record.comments === null || record.comments === undefined ? null : Number(record.comments),
    byDefault: !(design.show && design.show.comments === false),
  };
}

router.get('/view/:slug/comments', async (req, res) => {
  res.json(await comments.list(await commentTarget(req, res), req.user, { before: req.query.before }));
});

router.post('/view/:slug/comments', sameOriginOnly, commentLimiter, async (req, res) => {
  res.status(201).json(await comments.create(await commentTarget(req, res), req.body || {}, req));
});

router.get('/view/:slug/zip', async (req, res) => {
  const { record } = await openArchive(req, req.params.slug);
  res.set('Cache-Control', 'private, no-store');
  res.json(await archives.listing(record));
});

router.get('/view/:slug/zip/:index', async (req, res) => {
  const { record, access } = await openArchive(req, req.params.slug);
  const index = /^\d{1,6}$/.test(req.params.index) ? Number(req.params.index) : -1;
  if (index < 0) throw notFound('Diese Datei gibt es im Archiv nicht.');
  if (!access.owner) stats.track(req, 'f', record.id, 'downloads');
  return archives.sendEntry(res, record, index);
});

async function openFile(req, slug) {
  const record = await existing(req, slug);
  if (!record || isSealedName(record.filename)) throw notFound('Datei nicht gefunden');
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state !== 'open') throw forbidden('Diese Datei ist geschützt. Öffne sie über ihre Ansichtsseite.', { code: 'protected' });
  return record;
}

router.get('/view/:slug/office', async (req, res) => {
  const record = await openFile(req, req.params.slug);
  const json = await office.preview(record, { language: req.language });
  res.set('Cache-Control', 'private, no-store');
  res.type('application/json').send(json);
});

router.get('/view/:slug/office/media', async (req, res) => {
  const record = await openFile(req, req.params.slug);
  const { data, type } = await office.media(record, req.query.name);
  res.set('Cache-Control', protection.isProtected(record) ? 'private, no-store' : 'private, max-age=3600');
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(type).send(data);
});

router.get('/view/:slug/text', async (req, res) => {
  const record = await openFile(req, req.params.slug);
  const entry = record.recognized === 'text' ? await search.get(record.id) : null;
  if (!entry || !['ocr', 'speech'].includes(entry.source) || !entry.body) throw notFound('Zu dieser Datei gibt es keinen erkannten Text.');
  res.set('Cache-Control', 'private, no-store');
  res.json({
    source: entry.source,
    text: entry.body,
    words: (entry.layout && entry.layout.words) || [],
    segments: (entry.layout && entry.layout.segments) || [],
  });
});

router.get('/delete/:slug', async (req, res) => {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(`/delete/${encodeURIComponent(req.params.slug)}`)}`);
  const record = await files.findBySlug(req.params.slug);
  const target = `/dashboard#loeschen=${encodeURIComponent(record ? record.filename : req.params.slug)}`;
  return res.redirect(target);
});

const FOLDERS = { original: '', preview: 'preview/', hls: 'm3u8/', web: 'web/' };

function stemsOf(name) {
  const stem = name.replace(/\.[^.]+$/, '');
  const stems = [stem];
  const segment = /^(.*)_\d+$/.exec(stem);
  if (segment) stems.push(segment[1]);
  for (let cut = stem; /\d$/.test(cut) && cut.length > 1;) {
    cut = cut.slice(0, -1);
    stems.push(cut);
  }
  return [...new Set(stems)];
}

async function lookupOwner(user, kind, name) {
  const exact = await db.get('SELECT * FROM file_data WHERE username = ? AND filename = ?', [user, name]);
  if (exact || kind === 'original') return exact || null;
  for (const stem of stemsOf(name)) {
    const row = await db.get("SELECT * FROM file_data WHERE username = ? AND filename LIKE ? ESCAPE '!' ORDER BY id LIMIT 1", [
      user,
      `${db.escapeLike(stem)}.%`,
    ]);
    if (row && baseNameOf(row.filename) === stem) return row;
  }
  return null;
}

const ownerOf = (user, kind, name) => cache.remember(`owner:${kind}:${user}/${name}`, 10000, () => lookupOwner(user, kind, name));

async function replacedName(user, name) {
  if (!name.includes('.')) return null;
  const row = await db.get('SELECT filename FROM file_data WHERE username = ? AND slug = ? AND filename <> ? AND deleted_at IS NULL', [
    user,
    name,
    name,
  ]);
  if (row) return row.filename;
  const version = await db.get(
    'SELECT f.filename FROM file_versions v JOIN file_data f ON f.id = v.file_id WHERE v.filename = ? AND f.username = ? AND f.deleted_at IS NULL',
    [name, user]
  );
  return version ? version.filename : null;
}

function countsAsDirect(req) {
  if (req.method !== 'GET' || stats.isInternal(req)) return false;
  const range = req.get('range');
  return !range || /^bytes=0-/.test(range);
}

function serveUpload(kind) {
  return async (req, res) => {
    const { user, name } = req.params;
    if (!isValidUsername(user) || !isSafeFilename(name)) throw notFound('Datei nicht gefunden');
    if (!domains.servesOwner(req, user)) throw notFound('Datei nicht gefunden');
    const record = await ownerOf(user, kind, name);
    if (!record) {
      const current = kind === 'original' ? await replacedName(user, name) : null;
      if (!current) throw notFound('Datei nicht gefunden');
      res.set('Cache-Control', 'no-cache');
      return res.redirect(302, `/uploads/${encodeURIComponent(user)}/${encodeURIComponent(current)}`);
    }
    const access = protection.fileAccess(req, record);
    if (access.state === 'expired') throw gone(EXPIRED);
    if (access.state === 'missing' || access.state === 'scheduled') throw notFound('Datei nicht gefunden');
    if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
    if (access.state !== 'open') throw forbidden('Diese Datei ist geschützt. Öffne sie über ihre Ansichtsseite.', { code: 'protected' });
    if (hotlink.enabled()) res.vary('Referer');
    if (!access.owner && !hotlink.allowed(req)) {
      res.set('Cache-Control', 'no-store');
      if (hotlink.isNavigation(req)) return res.redirect(302, files.viewPathOf(record, domains.requestOrigin(req)));
      return res
        .status(403)
        .type('text/plain; charset=utf-8')
        .send(tr(req, 'Diese Datei darf nicht auf anderen Seiten eingebunden werden.'));
    }

    const guarded =
      protection.isProtected(record) || Boolean(record.expires_at) || Boolean(record.deleted_at) || Boolean(record.publish_at);
    const cacheControl = guarded ? 'private, no-store' : name.endsWith('.m3u8') ? 'no-cache' : storage.IMMUTABLE;
    const relative = `${user}/${FOLDERS[kind]}${name}`;
    const file = path.join(config.paths.uploads, relative);
    if (kind === 'original' && !access.owner && countsAsDirect(req)) stats.track(req, 'f', record.id, 'direct');
    res.removeHeader('Content-Security-Policy');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    protectUpload(res, name);
    if (kind === 'original' && /\.pdf$/i.test(name)) res.setHeader('Content-Disposition', inlineDisposition(downloadName(record)));
    if (kind === 'original' && transforms.wanted(req.query) && (await transforms.send(req, res, record, { relative, file, cacheControl })))
      return;
    const webpPreview = kind === 'preview' && name === record.filename && files.typeOf(name, record.syntax).type === 'image';
    if (record.storage === 's3' && !fs.existsSync(file))
      return storage.sendRemote(req, res, relative, { cacheControl, contentType: webpPreview ? 'image/webp' : null });
    if (!fs.existsSync(file)) {
      const original = path.join(config.paths.uploads, user, record.filename);
      if (kind !== 'preview' || name !== record.filename || !fs.existsSync(original)) throw notFound('Datei nicht gefunden');
      res.setHeader('Cache-Control', guarded ? 'private, no-store' : 'no-cache');
      return res.sendFile(original, { cacheControl: false, dotfiles: 'deny' });
    }
    res.setHeader('Cache-Control', cacheControl);
    if (webpPreview) res.type('image/webp');
    if (name.endsWith('.m3u8')) res.type('application/vnd.apple.mpegurl');
    return res.sendFile(file, { cacheControl: false, dotfiles: 'deny' });
  };
}

router.get('/subtitles/:id.vtt', async (req, res) => {
  const row = await subtitles.content(req.params.id);
  if (!row) throw notFound('Datei nicht gefunden');
  const record = await files.findById(row.file_id);
  if (!record || !domains.servesOwner(req, record.username)) throw notFound('Datei nicht gefunden');
  const access = protection.fileAccess(req, record);
  if (access.state === 'expired') throw gone(EXPIRED);
  if (access.state === 'blocked') throw new HttpError(451, BLOCKED);
  if (access.state !== 'open') throw notFound('Datei nicht gefunden');
  const guarded = protection.isProtected(record) || Boolean(record.expires_at);
  res.set('Cache-Control', guarded ? 'private, no-store' : 'public, max-age=300');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  return res.type('text/vtt; charset=utf-8').send(row.content);
});

router.get('/uploads/:user/preview/:name', serveUpload('preview'));
router.get('/uploads/:user/m3u8/:name', serveUpload('hls'));
router.get('/uploads/:user/web/:name', serveUpload('web'));
router.get('/uploads/:user/:name', serveUpload('original'));

const tail = express.Router();

const withQuery = (req, target) => {
  const index = req.originalUrl.indexOf('?');
  return index === -1 ? target : `${target}${req.originalUrl.slice(index)}`;
};

tail.get('/:path/:slug', async (req, res, next) => {
  const owner = await paths.resolve(req.params.path);
  if (!owner || (req.customDomain && req.customDomain.username !== owner.username)) return next();
  const record = await existing(req, req.params.slug);
  const own = record && record.username === owner.username ? record : null;
  if (!own) {
    const target = await movedTarget(req, req.params.slug);
    return target ? res.redirect(301, withQuery(req, target)) : next();
  }
  const preferred = files.viewPathOf(own, domains.requestOrigin(req));
  const here = `/${owner.path}/${displayPath(own.slug || own.filename)}`;
  if (!paths.enabled() || owner.retired || !owner.exact) return res.redirect(owner.retired ? 301 : 302, withQuery(req, preferred));
  if (preferred !== here && req.customDomain) return res.redirect(302, withQuery(req, preferred));
  return showFile(req, res, own);
});

tail.get('/:slug', async (req, res, next) => {
  if (!req.customDomain) {
    const owner = await paths.resolve(req.params.slug);
    if (!owner || !paths.enabled()) return next();
    const found = await profiles.findPublic(owner.username);
    return found ? res.redirect(302, `/u/${encodeURIComponent(owner.username)}`) : next();
  }
  const record = await existing(req, req.params.slug);
  if (record) return showFile(req, res, record);
  const target = await movedTarget(req, req.params.slug);
  return target ? res.redirect(301, withQuery(req, target)) : next();
});

module.exports = router;
module.exports.tail = tail;
