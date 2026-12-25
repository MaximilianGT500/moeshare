'use strict';

const fsp = require('fs').promises;
const express = require('express');
const multer = require('multer');
const { badRequest, tooLarge } = require('../lib/errors');
const { formatBytes } = require('../lib/format');
const { limiter } = require('../lib/limiter');
const { renderPage, renderMessage } = require('../lib/render');
const { extensionOf, ensureUserDirs } = require('../lib/storage');
const { sameOriginOnly } = require('../middleware/auth');
const files = require('../services/fileService');
const guests = require('../services/guestService');
const quota = require('../services/quotaService');
const settings = require('../services/settingsService');
const uploads = require('../services/uploadService');

const router = express.Router();
const uploadLimiter = limiter({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  message: 'Zu viele Dateien in kurzer Zeit. Warte ein paar Minuten.',
});
const removeLimiter = limiter({ windowMs: 60 * 1000, limit: 20 });
const originalNameOf = (file) => (file.originalname ? String(file.originalname).replace(/[\\/]/g, '_').slice(0, 255) : null);

router.get(['/gast', '/guest'], async (req, res, next) => {
  if (req.customDomain) return next();
  const info = await guests.publicInfo();
  if (!info) return renderMessage(res, 404, guests.CLOSED);
  return renderPage(res, {
    page: 'guest',
    title: 'Hochladen ohne Konto',
    data: { guest: info, user: req.user ? { username: req.user.username } : null },
  });
});

router.get('/gast/entfernen/:token', async (req, res) => {
  const record = await guests.byToken(req.params.token).catch(() => null);
  if (!record) return renderMessage(res, 404, 'Diese Datei gibt es nicht (mehr).');
  return renderPage(res, {
    page: 'guest',
    title: 'Datei löschen',
    head: '<meta name="robots" content="noindex" />\n<meta name="referrer" content="no-referrer" />',
    data: {
      guest: null,
      removal: {
        token: req.params.token,
        name: record.title || record.original_name || record.filename,
        createdAt: Number(record.created_at),
      },
    },
  });
});

router.post('/gast/entfernen/:token', sameOriginOnly, removeLimiter, async (req, res) => {
  await guests.remove(req.params.token);
  res.json({ ok: true });
});

function receive(req, res, username, limit) {
  const storage = multer.diskStorage({
    destination(request, file, done) {
      try {
        done(null, ensureUserDirs(username).root);
      } catch (error) {
        done(error);
      }
    },
    filename(request, file, done) {
      done(null, uploads.newFilename(extensionOf(file.originalname)));
    },
  });
  const upload = multer({
    storage,
    defParamCharset: 'utf8',
    limits: { files: 1, fields: 3, fieldSize: 1024, fileSize: limit },
    fileFilter(request, file, done) {
      try {
        guests.assertType(`x${extensionOf(file.originalname)}`);
        done(null, true);
      } catch (error) {
        done(error);
      }
    },
  }).single('file');
  return new Promise((resolve, reject) => upload(req, res, (error) => (error ? reject(error) : resolve(req.file))));
}

router.post('/gast/upload', sameOriginOnly, uploadLimiter, async (req, res) => {
  const owner = await guests.assertOpen();
  await guests.assertAllowance(req);
  const limits = await quota.limitsFor(owner);
  if (limits.remaining === 0) throw tooLarge('Der Speicher für Uploads ohne Konto ist gerade voll.');
  const limit = Math.min(settings.get('guests.maxFileBytes'), ...(limits.limit === null ? [] : [limits.limit]));
  let file = null;
  let stored = false;
  try {
    try {
      file = await receive(req, res, owner.username, limit);
    } catch (error) {
      if (error.code === 'LIMIT_FILE_SIZE') throw tooLarge(`Die Datei ist größer als ${formatBytes(limit)}.`);
      throw error;
    }
    if (!file) throw badRequest('Keine Datei hochgeladen!');
    const options = await uploads.resolveOptions(
      { id: owner.id, username: owner.username },
      { expires: settings.get('guests.expiry'), private: false, tags: 'gast', password: '' }
    );
    const links = await uploads.accept(owner, file.filename, { via: 'guest', originalName: originalNameOf(file), options });
    stored = true;
    await guests.count(req);
    const record = await files.findById(links.id);
    res.status(201).json({
      ok: true,
      file: {
        name: originalNameOf(file) || links.filename,
        view: links.view,
        direct: links.file,
        preview: links.preview,
        type: files.typeOf(record.filename, record.syntax).type,
        size: Number(record.size_bytes) || 0,
        expiresAt: links.expiresAt,
        remove: `${settings.get('site.baseUrl')}/gast/entfernen/${guests.removalToken(record)}`,
      },
    });
  } catch (error) {
    if (!stored && file) await fsp.rm(file.path, { force: true }).catch(() => {});
    throw error;
  }
});

module.exports = router;
