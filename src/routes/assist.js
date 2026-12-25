'use strict';

const express = require('express');
const { badRequest, forbidden, notFound } = require('../lib/errors');
const { limiter } = require('../lib/limiter');
const { requireApi } = require('../middleware/auth');
const ai = require('../services/aiService');
const files = require('../services/fileService');
const jobs = require('../services/jobService');
const ocr = require('../services/ocrService');
const search = require('../services/searchService');
const audit = require('../services/auditService');

const router = express.Router();
const signedIn = requireApi();
const readable = requireApi({ scope: 'read' });
const adminOnly = requireApi({ admin: true });
const heavyLimiter = limiter({ windowMs: 60 * 1000, limit: 30 });

async function ownedFile(req) {
  const record = await files.findOwned(req.user.username, req.params.id);
  if (!record) throw notFound('Diese Datei gibt es nicht (mehr).');
  return record;
}

const typeOf = (record) => files.typeOf(record.filename, record.syntax).type;

async function textOf(record) {
  const entry = await search.get(record.id);
  const usable = entry && ['ocr', 'speech'].includes(entry.source) && entry.body;
  return {
    state: record.recognized || 'pending',
    source: usable ? entry.source : null,
    text: usable ? entry.body : '',
    words: (usable && entry.layout && entry.layout.words) || [],
    segments: (usable && entry.layout && entry.layout.segments) || [],
  };
}

router.get('/api/files/:id/text', readable, async (req, res) => {
  res.json(await textOf(await ownedFile(req)));
});

router.post('/api/files/:id/text', signedIn, heavyLimiter, async (req, res) => {
  const record = await ownedFile(req);
  const type = typeOf(record);
  if (type === 'image') {
    await ocr.again(record, (req.body || {}).languages);
    return res.json(await textOf(await files.findById(record.id)));
  }
  if (type !== 'audio' && type !== 'video') throw badRequest('Text erkennen geht nur in Bildern, Audio und Videos.');
  if (!ai.canTranscribe()) throw forbidden('Mitschriften sind auf diesem Server nicht eingerichtet.');
  const language = /^[a-z]{2}$/.test(String((req.body || {}).language || '')) ? req.body.language : null;
  const { job } = jobs.start(req.user, 'transcribe', (progress) => ai.writeDown(record, { language, onProgress: progress }));
  return res.status(202).json({ job });
});

router.delete('/api/files/:id/text', signedIn, async (req, res) => {
  const record = await ownedFile(req);
  if (typeOf(record) === 'text') throw badRequest('Der Inhalt von Textdateien gehört zur Suche.');
  await search.remove(record.id);
  await files.patch(record, { recognized: 'none' });
  res.json({ ok: true });
});

router.post('/api/files/:id/describe', signedIn, heavyLimiter, async (req, res) => {
  res.json({ suggestion: await ai.describe(await ownedFile(req), { language: req.language }) });
});

router.post('/api/files/describe', signedIn, heavyLimiter, async (req, res) => {
  if (!ai.canDescribe()) throw forbidden('Der KI-Helfer ist auf diesem Server nicht eingerichtet.');
  const ids = [...new Set((Array.isArray((req.body || {}).ids) ? req.body.ids : []).map(Number))]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, 100);
  if (!ids.length) throw badRequest('Wähle mindestens eine Datei aus.');
  const user = { ...req.user, language: req.language };
  res.status(202).json({ job: jobs.start(req.user, 'describe', (progress) => ai.describeMissing(user, ids, progress)).job });
});

router.get('/api/admin/ocr', adminOnly, async (req, res) => {
  res.json(await ocr.status());
});

router.post('/api/admin/ocr/restart', adminOnly, async (req, res) => {
  const count = await ocr.restart();
  audit.log('ocr_restarted', { userId: req.user.id, req, details: { files: count } });
  res.json({ ok: true, count, ...(await ocr.status()) });
});

router.post('/api/admin/ai/models', adminOnly, heavyLimiter, async (req, res) => {
  const { baseUrl, apiKey } = req.body || {};
  const options = {};
  if (typeof baseUrl === 'string' && baseUrl.trim()) options.baseUrl = baseUrl.trim();
  if (typeof apiKey === 'string' && apiKey) options.apiKey = apiKey;
  else if (options.baseUrl && req.body.newService === true) options.apiKey = '';
  res.json({ models: await ai.models(options) });
});

module.exports = router;
