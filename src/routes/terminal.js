'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { HttpError, badRequest, forbidden, tooLarge } = require('../lib/errors');
const { ensureUserDirs, extensionOf, filePaths } = require('../lib/storage');
const { tr } = require('../lib/i18n');
const logger = require('../lib/logger');
const { tokenLogin, may } = require('../middleware/basicAuth');
const dav = require('../services/davService');
const domains = require('../services/domainService');
const quota = require('../services/quotaService');
const settings = require('../services/settingsService');
const uploads = require('../services/uploadService');

const fsp = fs.promises;
const log = logger.scope('terminal');
const router = express.Router();
const enabled = () => Boolean(settings.get('uploads.terminal'));

function nameFrom(req) {
  let name;
  try {
    name = decodeURIComponent(req.path.replace(/^\/+/, ''));
  } catch {
    throw badRequest('Ungültiger Dateiname.');
  }
  return name
    .replace(/[\\/\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, 255);
}

function help(req) {
  const base = settings.get('site.baseUrl');
  const t = (text) => tr(req, text);
  return [
    `${settings.get('site.title')}: ${t('Hochladen aus dem Terminal')}`,
    '',
    `  curl -u name:token -T bild.png ${base}/up/`,
    `  dmesg | curl -u name:token -T - ${base}/up/dmesg.txt`,
    `  curl -u name:token -T bild.png "${base}/up/?expires=7d&private=1"`,
    '',
    t('Dein Token legst du unter „Konto › ShareX und API“ an. Die Antwort ist der Link zur Datei.'),
    t('Angaben: expires, once, password, album, tags, title, slug, private, warning. Mit json=1 kommt JSON zurück.'),
    '',
  ].join('\n');
}

const OPTIONS = ['slug', 'expires', 'password', 'maxViews', 'once', 'urlStyle', 'domain', 'title', 'description', 'alt', 'publishAt'];
const MORE = ['syntax', 'tags', 'album', 'warning', 'optimize', 'watermark', 'private'];

function optionsFrom(req) {
  const body = {};
  for (const key of [...OPTIONS, ...MORE]) if (typeof req.query[key] === 'string') body[key] = req.query[key];
  return uploads.rawOptions({ body, get: (name) => req.get(name), token: req.token });
}

function looksLikeText(buffer) {
  if (!buffer.length || buffer.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, Math.max(0, buffer.length - 4)));
    return true;
  } catch {
    return false;
  }
}

async function headOf(file) {
  const handle = await fsp.open(file, 'r');
  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

router.use((req, res, next) => {
  if (!enabled() || domains.ownerOfHost(domains.hostOf(req)) || !['GET', 'HEAD', 'PUT', 'POST'].includes(req.method)) return next('router');
  if (['GET', 'HEAD'].includes(req.method)) {
    if (req.path !== '/') return next('router');
    res.set('Cache-Control', 'no-store');
    return res.type('text/plain; charset=utf-8').send(help(req));
  }
  return next();
});

router.use(tokenLogin('MoeShare'));

router.use(async (req, res) => {
  if (!may(req, 'upload'))
    throw forbidden('Dieses Token darf nicht: Dateien und Texte hochladen.', { code: 'scope', extra: { scope: 'upload' } });
  const limits = await quota.limitsFor(req.user);
  const declared = Number.parseInt(req.get('content-length'), 10);
  if (limits.remaining === 0 || (limits.limit !== null && declared > limits.limit)) throw tooLarge(limits.message);
  const options = await uploads.resolveOptions(req.user, optionsFrom(req));
  const given = nameFrom(req);
  ensureUserDirs(req.user.username);
  const partial = dav.partialPath(req.user, `dav-up-${crypto.randomUUID()}`);
  await fsp.mkdir(path.dirname(partial), { recursive: true });
  let size = 0;
  const meter = new Transform({
    transform(chunk, encoding, done) {
      size += chunk.length;
      if (limits.limit !== null && size > limits.limit) return done(Object.assign(new Error('Zu groß'), { code: 'ETOOLARGE' }));
      return done(null, chunk);
    },
  });
  try {
    await pipeline(req, meter, fs.createWriteStream(partial));
    if (!size) throw badRequest('Keine Datei hochgeladen!');
    const text = !extensionOf(given) && looksLikeText(await headOf(partial));
    const ext = extensionOf(given) || (text ? '.txt' : '.bin');
    const name = given ? (extensionOf(given) ? given : `${given}${ext}`) : null;
    const filename = uploads.newFilename(ext);
    await fsp.rename(partial, filePaths(req.user.username, filename).file);
    if (ext === '.txt' && !options.syntax) options.syntax = 'plaintext';
    const links = await uploads.accept(req.user, filename, { via: 'terminal', originalName: name, options });
    res.set('Cache-Control', 'no-store');
    if (req.query.json === '1' || /application\/json/.test(req.get('accept') || '')) return res.json(links);
    res.set('X-Delete-Url', links.delete);
    return res.type('text/plain; charset=utf-8').send(`${req.query.direct === '1' ? links.file : links.view}\n`);
  } catch (error) {
    await fsp.rm(partial, { force: true });
    if (error.code === 'ETOOLARGE') throw tooLarge(limits.message);
    throw error;
  }
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  req.resume();
  if (!(error instanceof HttpError)) {
    log.error('Hochladen aus dem Terminal ist fehlgeschlagen', { id: req.id, error });
    return res
      .status(500)
      .type('text/plain; charset=utf-8')
      .send(`${tr(req, 'Hier ist etwas schiefgelaufen. Versuche es gleich noch einmal.')}\n`);
  }
  return res
    .status(error.status)
    .type('text/plain; charset=utf-8')
    .send(`${tr(req, error.message)}\n`);
});

module.exports = router;
