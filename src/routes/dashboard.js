'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../config');
const { badRequest, forbidden, notFound, tooLarge } = require('../lib/errors');
const { qrSvg } = require('../lib/qr');
const { greeting } = require('../lib/format');
const { tr } = require('../lib/i18n');
const { text } = require('../lib/input');
const { resolveExpiry } = require('../lib/expiry');
const { renderPage } = require('../lib/render');
const { requirePage, requireApi } = require('../middleware/auth');
const settings = require('../services/settingsService');
const files = require('../services/fileService');
const preferences = require('../services/preferenceService');
const protection = require('../services/protectionService');
const quota = require('../services/quotaService');
const rules = require('../services/uploadRules');
const uploads = require('../services/uploadService');
const viewer = require('../services/viewerService');
const webhook = require('../services/webhookService');
const audit = require('../services/auditService');
const stats = require('../services/statsService');
const storage = require('../services/storageService');
const zips = require('../services/zipService');
const versions = require('../services/versionService');
const resumable = require('../services/resumableService');
const watermarks = require('../services/watermarkService');
const clips = require('../services/clipService');
const compose = require('../services/composeService');
const jobs = require('../services/jobService');
const search = require('../services/searchService');
const addresses = require('../services/addressService');
const paths = require('../services/pathService');
const domains = require('../services/domainService');
const subtitles = require('../services/subtitleService');
const publishing = require('../services/publishService');
const years = require('../services/yearService');
const mailShare = require('../services/mailShareService');
const { limiter } = require('../lib/limiter');
const reactions = require('../services/reactionService');
const posters = require('../services/posterService');
const phone = require('../services/phoneService');
const comments = require('../services/commentService');
const transforms = require('../services/transformService');
const shares = require('../services/shareLinkService');
const ocr = require('../services/ocrService');
const ai = require('../services/aiService');
const media = require('../lib/media');
const slugs = require('../lib/slugs');
const { lineDiff } = require('../lib/diff');

const router = express.Router();
const mailLimiter = limiter({ windowMs: 60 * 1000, limit: 10 });
const mailShareOn = (req, res, next) =>
  next(mailShare.enabled() ? undefined : forbidden('Teilen per E-Mail ist auf diesem Server abgeschaltet.'));
const signedIn = requireApi();
const readable = requireApi({ scope: 'read' });
const editing = requireApi({ scope: 'edit' });
const uploading = requireApi({ scope: 'upload' });
const deleting = requireApi({ scope: 'delete' });

const GALLERY_PAGE_SIZE = 40;

const quotaInfo = (limits) => ({ quotaBytes: limits.quotaBytes, usedBytes: limits.used });

function uploadOptions(prefs, user, watermark) {
  return {
    chunked: resumable.enabled(),
    chunkSize: resumable.CHUNK_BYTES,
    versions: versions.enabled(),
    versionsKeep: settings.get('uploads.versionsKeep'),
    optimize: settings.get('images.optimize'),
    optimizeFormat: settings.get('images.format'),
    optimizePreference: prefs.optimize !== false,
    watermark: Boolean(watermark),
    watermarks: watermarks.allowed(),
    contentSearch: search.enabled(),
    deduplicate: settings.get('uploads.deduplicate'),
    clips: media.ffmpegAvailable,
    urlStyle: prefs.urlStyle || settings.get('uploads.urlStyle'),
    expiry: prefs.expiry || settings.get('uploads.defaultExpiry'),
    maxExpiry: settings.get('uploads.maxExpiry'),
    domain: prefs.domain || 'base',
    domains: files.originsFor(user.username),
    texts: settings.get('uploads.texts'),
    textMaxBytes: settings.get('uploads.textMaxBytes'),
    links: settings.get('links.enabled'),
    albums: settings.get('albums.enabled'),
    trash: files.trashEnabled(),
    trashDays: settings.get('trash.days'),
    zip: settings.get('zip.enabled'),
    stats: settings.get('stats.enabled'),
    profiles: settings.get('profiles.enabled'),
    editable: uploads.EDITABLE,
    customAddresses: settings.get('links.customAddresses'),
    linkPath: paths.currentFor(user.username),
    requests: settings.get('requests.enabled'),
    encrypted: settings.get('uploads.encrypted'),
    linkChecks: settings.get('links.check'),
    interstitial: settings.get('links.interstitial'),
    phone: phone.enabled(),
    comments: comments.mode(),
    transforms: transforms.enabled(),
    shareLinks: shares.enabled(),
    ocr: ocr.enabled(),
    describe: ai.canDescribe(),
    transcribe: ai.canTranscribe(),
    private: prefs.private === true,
  };
}

async function domainNotices(user) {
  if (!domains.enabled()) return [];
  return (await domains.listForUser(user.id))
    .filter((item) => item.status === 'verified' && item.legal.required && !item.legal.complete)
    .map((item) => ({ id: item.id, domain: item.domain, graceUntil: item.legal.graceUntil, active: item.active }));
}

const displayDomain = (prefs, username) => (prefs.domain && prefs.domain !== 'random' ? files.pickDomain(prefs.domain, username) : null);

router.get('/dashboard', requirePage(), async (req, res) => {
  const prefs = await preferences.get(req.user.id);
  const [userStats, list, limits, tags, watermark, notices] = await Promise.all([
    files.userStats(req.user.username),
    files.listForUser(req.user.username, { page: 1, limit: GALLERY_PAGE_SIZE, domain: displayDomain(prefs, req.user.username) }),
    quota.limitsFor(req.user),
    files.tagsFor(req.user.username),
    watermarks.forUser(req.user.id),
    domainNotices(req.user),
  ]);
  renderPage(res, {
    page: 'dashboard',
    title: 'Dashboard',
    data: {
      user: viewer.summary(req.user),
      greeting: tr(req, greeting()),
      stats: userStats,
      files: list,
      maxUploadBytes: limits.maxFileBytes || null,
      uploadRules: rules.rulesFor(req.user),
      quota: quotaInfo(limits),
      urlFetch: settings.get('uploads.urlFetch'),
      options: uploadOptions(prefs, req.user, watermark),
      tags,
      domainNotices: notices,
    },
  });
});

router.get('/api/qr.svg', signedIn, (req, res) => {
  const value = typeof req.query.text === 'string' ? req.query.text : '';
  if (!value || value.length > 1000) throw badRequest('Für einen QR-Code braucht es einen Text mit höchstens 1000 Zeichen.');
  res.set('Cache-Control', 'private, max-age=86400');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.type('image/svg+xml').send(qrSvg(value, { quietZone: 4 }));
});

router.get('/api/url-styles/examples', signedIn, async (req, res) => {
  const style = String(req.query.style || '');
  if (!slugs.STYLES.includes(style)) throw badRequest('Diesen Adressstil gibt es nicht.', { field: 'style' });
  const prefs = style === 'own' ? await preferences.get(req.user.id) : null;
  const phrases = prefs ? (prefs.phrases.length ? prefs.phrases : settings.get('uploads.phrases')) : [];
  res.set('Cache-Control', 'no-store');
  res.json({
    style,
    examples: slugs.examples(style, {
      count: Math.max(1, Math.min(20, Number(req.query.count) || 6)),
      language: settings.get('site.language'),
      phrases,
    }),
    phrases: phrases.length,
  });
});

router.get('/api/files', readable, async (req, res) => {
  const prefs = await preferences.get(req.user.id);
  res.json(
    await files.listForUser(req.user.username, {
      page: req.query.page,
      limit: req.query.limit,
      search: text(req.query.search, 200),
      type: text(req.query.type, 10),
      sort: text(req.query.sort, 10) || 'newest',
      tag: text(req.query.tag, 40),
      album: req.query.album ? Number.parseInt(req.query.album, 10) || null : null,
      trash: req.query.trash === '1',
      starred: req.query.starred === '1',
      scheduled: req.query.scheduled === '1',
      missingAlt: req.query.alt === 'missing',
      color: text(req.query.color, 16),
      from: req.query.from ? Number.parseInt(req.query.from, 10) || null : null,
      to: req.query.to ? Number.parseInt(req.query.to, 10) || null : null,
      domain: displayDomain(prefs, req.user.username),
    })
  );
});

router.get('/api/stats/calendar', readable, async (req, res) => {
  const year = Number.parseInt(req.query.year, 10);
  res.json(
    await files.calendar(req.user.username, {
      year: Number.isInteger(year) ? year : undefined,
      offsetMinutes: Number.parseInt(req.query.offset, 10) || 0,
      timeZone: typeof req.query.tz === 'string' ? req.query.tz : null,
    })
  );
});

router.get('/api/files/year', readable, async (req, res) => {
  const prefs = await preferences.get(req.user.id);
  res.json(await years.review(req.user.username, req.query.year, { domain: displayDomain(prefs, req.user.username) }));
});

router.get('/api/files/memories', readable, async (req, res) => {
  const prefs = await preferences.get(req.user.id);
  res.json({ memories: await files.memoriesFor(req.user.username, { domain: displayDomain(prefs, req.user.username) }) });
});

router.get('/api/files/cleanup', readable, async (req, res) => {
  const kind = files.CLEANUP_KINDS.includes(req.query.kind) ? req.query.kind : 'large';
  const prefs = await preferences.get(req.user.id);
  const result = await files.cleanupFor(req.user.username, {
    kind,
    page: req.query.page,
    limit: req.query.limit,
    domain: displayDomain(prefs, req.user.username),
  });
  res.json({ ...result, kind, stats: settings.get('stats.enabled'), trash: files.trashEnabled() });
});

function idList(raw) {
  const values = Array.isArray(raw) ? raw : String(raw || '').split(',');
  return [...new Set(values.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 500);
}

async function ownedRecords(user, ids, { deleted = false } = {}) {
  const records = [];
  for (const id of ids) {
    const record = await files.findById(id);
    if (record && record.username === user.username && Boolean(record.deleted_at) === deleted) records.push(record);
  }
  return records;
}

router.get('/api/files/zip', signedIn, async (req, res) => {
  if (!settings.get('zip.enabled')) throw notFound('Der ZIP-Download ist auf diesem Server abgeschaltet.');
  const records = await ownedRecords(req.user, idList(req.query.ids));
  if (!records.length) throw badRequest('Wähle mindestens eine Datei aus.');
  return zips.send(
    res,
    records,
    req.query.name ? text(req.query.name, 80) : `${req.user.username}-${new Date().toISOString().slice(0, 10)}`
  );
});

router.get('/api/files/duplicates', readable, async (req, res) => {
  res.json(await files.duplicates(req.user.username));
});

router.get('/api/stats/overview', readable, async (req, res) => {
  const overview = await stats.overview(req.user.username, { days: req.query.days });
  const records = await Promise.all(overview.top.map((entry) => files.findById(entry.id)));
  const top = overview.top
    .map((entry, index) => ({ ...entry, file: records[index] ? files.toFile(records[index]) : null }))
    .filter((entry) => entry.file);
  const reacted = reactions.enabled() ? await reactions.top(req.user.username, { limit: 5 }) : [];
  const reactedRecords = await Promise.all(reacted.map((entry) => files.findById(entry.id)));
  res.json({
    ...overview,
    top,
    reactions: reactions.enabled()
      ? {
          total: await reactions.sum(req.user.username),
          top: reacted
            .map((entry, index) => ({ ...entry, file: reactedRecords[index] ? files.toFile(reactedRecords[index]) : null }))
            .filter((entry) => entry.file),
        }
      : null,
  });
});

router.get('/api/trash', readable, async (req, res) => {
  res.json({
    ...(await files.listForUser(req.user.username, { page: req.query.page, limit: req.query.limit, trash: true })),
    summary: await files.trashSummary(req.user.username),
  });
});

async function trashedFile(req) {
  const record = await files.findOwned(req.user.username, req.params.id, { deleted: true });
  if (!record) throw notFound('Diese Datei liegt nicht (mehr) im Papierkorb.');
  return record;
}

router.post('/api/trash/:id/restore', signedIn, async (req, res) => {
  const restored = await files.restore(await trashedFile(req));
  const [file] = await files.withTags([restored]);
  res.json({ ok: true, file });
});

router.delete('/api/trash/:id', signedIn, async (req, res) => {
  const record = await trashedFile(req);
  await files.removeRecord(record, 'trash');
  res.json({ ok: true, summary: await files.trashSummary(req.user.username) });
});

router.delete('/api/trash', signedIn, async (req, res) => {
  const count = await files.emptyTrash(req.user.username);
  if (count) webhook.notify('delete', 'Papierkorb geleert', `Nutzername: **${req.user.username}**\nAnzahl: **${count}**`);
  res.json({ ok: true, count, summary: await files.trashSummary(req.user.username) });
});

router.get('/api/tags', readable, async (req, res) => {
  res.json({ tags: await files.tagsFor(req.user.username) });
});

router.patch('/api/tags/:tag', editing, async (req, res) => {
  const name = typeof (req.body || {}).name === 'string' ? req.body.name : '';
  const result = await files.renameTag(req.user.username, req.params.tag, name);
  res.json({ ok: true, ...result, tags: await files.tagsFor(req.user.username) });
});

router.delete('/api/tags/:tag', editing, async (req, res) => {
  const removed = await files.deleteTag(req.user.username, req.params.tag);
  res.json({ ok: true, files: removed, tags: await files.tagsFor(req.user.username) });
});

async function ownedFile(req) {
  const record = await files.findOwned(req.user.username, req.params.id);
  if (!record) throw notFound('Diese Datei gibt es nicht (mehr).');
  return record;
}

router.get('/api/files/:id', readable, async (req, res) => {
  const [file] = await files.withTags([await ownedFile(req)]);
  res.json({ file });
});

async function ownedVideo(req) {
  const record = await ownedFile(req);
  if (files.typeOf(record.filename, record.syntax).type !== 'video') throw badRequest('Untertitel gibt es nur für Videos.');
  return record;
}

function posterBody(req, res, next) {
  if (req.is('application/json')) return next();
  return express.raw({ type: () => true, limit: posters.MAX_IMAGE_BYTES })(req, res, (error) => {
    if (error && error.type === 'entity.too.large') return next(tooLarge('Das Bild ist zu groß. Erlaubt sind bis zu 15 MB.'));
    return next(error);
  });
}

router.post('/api/files/:id/poster', editing, posterBody, async (req, res) => {
  const record = await ownedFile(req);
  const updated = Buffer.isBuffer(req.body)
    ? await posters.useImage(record, req.body)
    : await posters.chooseFrame(record, req.body && req.body.at);
  const [file] = await files.withTags([updated]);
  res.json({ file });
});

router.delete('/api/files/:id/poster', editing, async (req, res) => {
  const [file] = await files.withTags([await posters.reset(await ownedFile(req))]);
  res.json({ file });
});

router.get('/api/files/:id/subtitles', readable, async (req, res) => {
  const record = await ownedVideo(req);
  res.json({ subtitles: await subtitles.list(record.id) });
});

router.post('/api/files/:id/subtitles', editing, async (req, res) => {
  const record = await ownedVideo(req);
  const created = await subtitles.add(record.id, req.body);
  res.status(201).json({ subtitle: created, subtitles: await subtitles.list(record.id) });
});

router.patch('/api/files/:id/subtitles/:subtitleId', editing, async (req, res) => {
  const record = await ownedVideo(req);
  const updated = await subtitles.update(record.id, req.params.subtitleId, req.body);
  res.json({ subtitle: updated, subtitles: await subtitles.list(record.id) });
});

router.delete('/api/files/:id/subtitles/:subtitleId', editing, async (req, res) => {
  const record = await ownedVideo(req);
  await subtitles.remove(record.id, req.params.subtitleId);
  res.json({ ok: true, subtitles: await subtitles.list(record.id) });
});

router.post('/api/files/:id/email', editing, mailShareOn, mailLimiter, async (req, res) => {
  const record = await ownedFile(req);
  const result = await mailShare.shareFile(req.user, record, req.body || {});
  audit.log('file_emailed', { userId: req.user.id, req, details: { file: record.filename, recipients: result.sent } });
  res.json({ ok: true, ...result });
});

router.get('/api/files/:id/shares', readable, async (req, res) => {
  const record = await ownedFile(req);
  res.json({ enabled: shares.enabled(), shares: await shares.list(req.user, record.id) });
});

router.post('/api/files/:id/shares', editing, async (req, res) => {
  const created = await shares.create(req.user, await ownedFile(req), req.body || {});
  const [file] = await files.withTags([created.record]);
  res.status(201).json({ share: created.share, shares: await shares.list(req.user, created.record.id), file });
});

router.get('/api/shares', readable, async (req, res) => {
  res.json({ enabled: shares.enabled(), shares: await shares.overview(req.user) });
});

router.patch('/api/shares/:id', editing, async (req, res) => {
  res.json({ share: await shares.update(req.user, req.params.id, req.body || {}) });
});

router.delete('/api/shares/:id', editing, async (req, res) => {
  const { fileId } = await shares.remove(req.user, req.params.id);
  res.json({ ok: true, shares: await shares.list(req.user, fileId) });
});

router.get('/api/files/:id/stats', readable, async (req, res) => {
  const record = await ownedFile(req);
  res.json(await stats.series('f', record.id, { days: req.query.days }));
});

router.get('/api/files/:id/versions', readable, async (req, res) => {
  const record = await ownedFile(req);
  const [file] = await files.withTags([record]);
  res.json({ file, versions: await versions.list(record), enabled: versions.enabled(), keep: settings.get('uploads.versionsKeep') });
});

async function ownedVersion(req) {
  const record = await ownedFile(req);
  return { record, version: await versions.find(record, req.params.versionId) };
}

router.post('/api/files/:id/versions/:versionId/restore', editing, async (req, res) => {
  const { record } = await ownedVersion(req);
  const updated = await versions.restore(record, req.params.versionId);
  const { type } = files.typeOf(updated.filename, updated.syntax);
  search.indexLater(updated);
  if (!Number(updated.resolution_width) && (type === 'image' || type === 'video')) uploads.analyzeLater(updated, type);
  const [file] = await files.withTags([updated]);
  res.json({ ok: true, file, versions: await versions.list(updated) });
});

router.delete('/api/files/:id/versions/:versionId', signedIn, async (req, res) => {
  const { record } = await ownedVersion(req);
  await versions.remove(record, req.params.versionId);
  const [file] = await files.withTags([await files.findById(record.id)]);
  res.json({ ok: true, file, versions: await versions.list(record) });
});

router.get('/api/files/:id/versions/:versionId/content', readable, async (req, res) => {
  const { record, version } = await ownedVersion(req);
  const relative = `${record.username}/${version.filename}`;
  const local = path.join(config.paths.uploads, relative);
  const name = version.original_name || version.filename;
  if (version.storage === 's3' && !fs.existsSync(local)) {
    return storage.sendRemote(req, res, relative, {
      cacheControl: 'private, no-store',
      proxy: true,
      downloadName: req.query.download ? name : null,
    });
  }
  if (!fs.existsSync(local)) throw notFound('Diese Version gibt es nicht (mehr).');
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  if (req.query.download) return res.download(local, name);
  return res.sendFile(local, { dotfiles: 'deny', cacheControl: false });
});

router.post('/api/files/:id/clip', editing, async (req, res) => {
  const record = await ownedFile(req);
  res.status(202).json({ job: await clips.start(req.user, record, req.body || {}) });
});

router.post('/api/files/:id/convert', editing, async (req, res) => {
  const record = await ownedFile(req);
  res.status(202).json({ job: await clips.convert(req.user, record, req.body || {}) });
});

router.post('/api/files/pdf', editing, async (req, res) => {
  const body = req.body || {};
  res.status(202).json({ job: await compose.start(req.user, body.ids, body) });
});

router.get('/api/jobs/:id', readable, async (req, res) => {
  const job = await jobs.get(req.user, req.params.id, { admin: req.user.isAdmin });
  if (job.error) job.error = { ...job.error, message: tr(req, job.error.message) };
  res.json({ job });
});

const COMPARE_MAX_BYTES = 1024 * 1024;

async function readText(entry) {
  const relative = `${entry.username}/${entry.filename}`;
  const local = path.join(config.paths.uploads, relative);
  if (Number(entry.size_bytes) > COMPARE_MAX_BYTES) throw tooLarge('Zum Vergleichen sind die Fassungen zu groß (höchstens 1 MB).');
  let buffer;
  if (fs.existsSync(local)) buffer = await fs.promises.readFile(local);
  else if (entry.storage === 's3') buffer = await storage.readRemote(relative);
  else throw notFound('Diese Fassung gibt es nicht (mehr).');
  if (buffer.includes(0)) throw badRequest('Nur Texte lassen sich Zeile für Zeile vergleichen.');
  return buffer.toString('utf8');
}

router.get('/api/files/:id/versions/:versionId/diff', readable, async (req, res) => {
  const { record, version } = await ownedVersion(req);
  if (files.typeOf(record.filename, record.syntax).type !== 'text' || files.typeOf(version.filename, record.syntax).type !== 'text') {
    throw badRequest('Nur Texte lassen sich Zeile für Zeile vergleichen.');
  }
  const [before, after] = await Promise.all([readText({ ...version, username: record.username }), readText(record)]);
  res.json({
    before: {
      version: Number(version.version),
      name: version.original_name || version.filename,
      sizeBytes: Number(version.size_bytes) || 0,
    },
    after: {
      version: Number(record.version) || 1,
      name: record.original_name || record.filename,
      sizeBytes: Number(record.size_bytes) || 0,
    },
    diff: lineDiff(before, after),
  });
});

router.get('/api/files/:id/content', readable, async (req, res) => {
  const record = await ownedFile(req);
  const relative = `${record.username}/${record.filename}`;
  const local = path.join(config.paths.uploads, relative);
  if (record.storage === 's3' && !fs.existsSync(local)) {
    return storage.sendRemote(req, res, relative, { cacheControl: 'private, no-store', proxy: true });
  }
  if (!fs.existsSync(local)) throw notFound('Diese Datei gibt es nicht (mehr).');
  res.set('Cache-Control', 'private, no-store');
  return res.sendFile(local, { dotfiles: 'deny', cacheControl: false });
});

router.delete('/api/files/:id', deleting, async (req, res) => {
  const { trashed } = await files.discard(await ownedFile(req), { actorId: req.user.id });
  res.json({ ok: true, trashed });
});

router.patch('/api/files/:id', editing, async (req, res) => {
  const record = await ownedFile(req);
  const body = req.body || {};
  const fields = {};
  if (body.title !== undefined) fields.title = body.title ? String(body.title).replace(/\s+/g, ' ').trim().slice(0, 255) || null : null;
  if (body.expires !== undefined) {
    const expiry = resolveExpiry(body.expires, { max: settings.get('uploads.maxExpiry') });
    if (expiry.error)
      throw badRequest(expiry.error === 'too_long' ? 'So lange darf hier nichts bleiben.' : 'Ungültige Ablaufzeit.', { field: 'expires' });
    fields.expires_at = expiry.ms ? Date.now() + expiry.ms : null;
    fields.retention_at = null;
  }
  if (body.password !== undefined) {
    const hashed = body.password ? await protection.hashPassword(body.password) : null;
    if (hashed && hashed.error) throw badRequest('Das Passwort ist zu lang.', { field: 'password' });
    fields.password_hash = hashed;
  }
  if (body.maxViews !== undefined) {
    const count = body.maxViews === null || body.maxViews === '' ? 0 : Number(body.maxViews);
    if (!Number.isInteger(count) || count < 0 || count > 1000) throw badRequest('Erlaubt sind 1 bis 1000 Aufrufe.', { field: 'maxViews' });
    fields.max_views = count || null;
  }
  if (body.syntax !== undefined) {
    const syntax = body.syntax ? String(body.syntax).trim().toLowerCase() : null;
    if (syntax && !/^[a-z0-9+#-]{1,32}$/.test(syntax)) throw badRequest('Unbekannte Sprache.', { field: 'syntax' });
    fields.syntax = syntax;
  }
  if (body.listed !== undefined) {
    if (typeof body.listed !== 'boolean') throw badRequest('Erwartet wird an oder aus.', { field: 'listed' });
    fields.listed = body.listed ? 1 : 0;
  }
  if (body.warning !== undefined) fields.warning = warningValue(body.warning);
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== 'string')
      throw badRequest('Ungültige Beschreibung.', { field: 'description' });
    if (body.description && body.description.length > files.MAX_DESCRIPTION * 2) {
      throw badRequest(`Höchstens ${files.MAX_DESCRIPTION} Zeichen.`, { field: 'description' });
    }
    fields.description = files.cleanDescription(body.description);
  }
  if (body.alt !== undefined) {
    if (body.alt !== null && typeof body.alt !== 'string') throw badRequest('Ungültiger Alternativtext.', { field: 'alt' });
    fields.alt_text = files.cleanAlt(body.alt);
  }
  if (body.starred !== undefined) {
    if (typeof body.starred !== 'boolean') throw badRequest('Erwartet wird an oder aus.', { field: 'starred' });
    fields.starred_at = body.starred ? record.starred_at || Date.now() : null;
    if (body.starred && record.retention_at && body.expires === undefined) Object.assign(fields, { expires_at: null, retention_at: null });
  }
  if (body.comments !== undefined) {
    if (body.comments !== null && typeof body.comments !== 'boolean')
      throw badRequest('Erwartet wird an, aus oder Standard.', { field: 'comments' });
    fields.comments = body.comments === null ? null : body.comments ? 1 : 0;
  }
  if (body.private !== undefined) {
    if (typeof body.private !== 'boolean') throw badRequest('Erwartet wird an oder aus.', { field: 'private' });
    if (body.private !== protection.isRestricted(record)) fields.restricted = body.private ? protection.nextEpoch(record.restricted) : 0;
  }
  if (body.projection !== undefined) {
    if (body.projection !== null && body.projection !== 'equirect') throw badRequest('Unbekannte Darstellung.', { field: 'projection' });
    fields.projection = body.projection || '';
  }
  const releaseNow = body.publishAt === null && Boolean(record.publish_at);
  if (body.publishAt !== undefined && body.publishAt !== null) fields.publish_at = files.publishTime(body.publishAt);
  const renamed =
    typeof body.slug === 'string' && body.slug.trim() !== (record.slug || record.filename)
      ? await addresses.rename('file', record, body.slug)
      : null;
  let updated = await files.patch(renamed ? (await files.findById(record.id)) || record : record, fields);
  if (body.tags !== undefined) {
    await files.setTags(updated, body.tags);
    updated = await files.findById(record.id);
  }
  if (releaseNow && (await publishing.publishNow(record))) updated = await files.findById(record.id);
  const [file] = await files.withTags([updated]);
  res.json({ file });
});

function warningValue(value) {
  if (value === null || value === false) return null;
  if (value === true) return '';
  if (typeof value !== 'string') throw badRequest('Ungültige Inhaltswarnung.', { field: 'warning' });
  return value.replace(/\s+/g, ' ').trim().slice(0, 100);
}

const BULK_ACTIONS = [
  'delete',
  'tag',
  'untag',
  'expire',
  'protect',
  'unprotect',
  'list',
  'unlist',
  'restore',
  'purge',
  'warn',
  'unwarn',
  'star',
  'unstar',
  'private',
  'public',
];
const TRASH_ACTIONS = ['restore', 'purge'];

router.post('/api/files/bulk', signedIn, async (req, res) => {
  const { action, ids } = req.body || {};
  if (!BULK_ACTIONS.includes(action)) throw badRequest('Unbekannte Aktion.');
  const wanted = idList(ids);
  if (!wanted.length) throw badRequest('Wähle mindestens eine Datei aus.');
  const records = await ownedRecords(req.user, wanted, { deleted: TRASH_ACTIONS.includes(action) });
  let expiresAt;
  if (action === 'expire') {
    const expiry = resolveExpiry(req.body.expires, { max: settings.get('uploads.maxExpiry') });
    if (expiry.error) throw badRequest('Ungültige Ablaufzeit.', { field: 'expires' });
    expiresAt = expiry.ms ? Date.now() + expiry.ms : null;
  }
  let passwordHash = null;
  if (action === 'protect') {
    passwordHash = await protection.hashPassword(req.body.password);
    if (!passwordHash || passwordHash.error) throw badRequest('Gib ein Passwort ein.', { field: 'password' });
  }
  const warning = action === 'warn' ? warningValue(req.body.warning === undefined ? true : req.body.warning) : null;
  let trashed = false;
  for (const record of records) {
    if (action === 'delete') trashed = (await files.discard(record, { actorId: req.user.id })).trashed || trashed;
    else if (action === 'restore') await files.restore(record);
    else if (action === 'purge') await files.removeRecord(record, 'trash');
    else if (action === 'list') await files.patch(record, { listed: 1 });
    else if (action === 'unlist') await files.patch(record, { listed: 0 });
    else if (action === 'tag') await files.addTags(record, req.body.tags);
    else if (action === 'untag') await files.removeTags(record, req.body.tags);
    else if (action === 'expire') await files.patch(record, { expires_at: expiresAt, retention_at: null });
    else if (action === 'protect') await files.patch(record, { password_hash: passwordHash });
    else if (action === 'unprotect') await files.patch(record, { password_hash: null, max_views: null });
    else if (action === 'warn') await files.patch(record, { warning });
    else if (action === 'unwarn') await files.patch(record, { warning: null });
    else if (action === 'star')
      await files.patch(record, {
        starred_at: record.starred_at || Date.now(),
        ...(record.retention_at ? { expires_at: null, retention_at: null } : {}),
      });
    else if (action === 'unstar') await files.patch(record, { starred_at: null });
    else if (action === 'private') await shares.setRestricted(record, true);
    else if (action === 'public') await shares.setRestricted(record, false);
  }
  if (action === 'delete' && records.length) {
    webhook.notify(
      'delete',
      trashed ? 'Dateien in den Papierkorb gelegt' : 'Dateien gelöscht',
      `Nutzername: **${req.user.username}**\nAnzahl: **${records.length}**`
    );
  }
  res.json({ ok: true, count: records.length, trashed });
});

router.get('/api/stats-cards', readable, async (req, res) => {
  const [userStats, limits] = await Promise.all([files.userStats(req.user.username), quota.limitsFor(req.user)]);
  res.json({ ...userStats, quota: quotaInfo(limits) });
});

router.get('/api/me', readable, async (req, res) => {
  const limits = await quota.limitsFor(req.user);
  res.json({
    username: req.user.username,
    admin: Boolean(req.user.isAdmin),
    usedBytes: limits.used,
    quotaBytes: limits.quotaBytes,
    maxFileBytes: limits.maxFileBytes,
    scopes: req.token ? req.token.scopes : null,
    server: { title: settings.get('site.title'), url: settings.get('site.baseUrl'), links: Boolean(settings.get('links.enabled')) },
  });
});

router.post('/api/fetch', uploading, async (req, res) => {
  if (!settings.get('uploads.urlFetch')) throw forbidden('Das Hochladen per Link ist auf diesem Server abgeschaltet.');
  const limits = await quota.limitsFor(req.user);
  if (limits.remaining === 0) throw tooLarge(limits.message);
  res.json(await uploads.fetchRemote(req.user, req.body.url, limits, uploads.rawOptions(req)));
});

module.exports = router;
