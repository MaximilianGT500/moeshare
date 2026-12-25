'use strict';

const fs = require('fs');
const cache = require('../lib/cache');
const db = require('../lib/db');
const logger = require('../lib/logger');
const stills = require('../lib/stills');
const tesseract = require('../lib/tesseract');
const { extensionOf, filePaths } = require('../lib/storage');
const { serviceUnavailable } = require('../lib/errors');
const settings = require('./settingsService');
const files = require('./fileService');
const search = require('./searchService');
const storage = require('./storageService');

const log = logger.scope('texterkennung');

const MAX_REMOTE_BYTES = 40 * 1024 * 1024;
const MAX_QUEUE = 500;

const available = () => Boolean(tesseract.info());
const enabled = () => Boolean(settings.get('ocr.enabled')) && available();

const queue = [];
let running = false;

async function sourceOf(record) {
  const { file, preview } = filePaths(record.username, record.filename);
  const plain = stills.browserReady(extensionOf(record.filename));
  if (plain && fs.existsSync(file)) return file;
  if (fs.existsSync(preview)) return preview;
  if (fs.existsSync(file)) return plain ? file : stills.source(file, extensionOf(record.filename));
  if (record.storage !== 's3') return null;
  if (plain && Number(record.size_bytes) <= MAX_REMOTE_BYTES) return storage.readRemote(`${record.username}/${record.filename}`);
  if (storage.hasVariant(record, 'preview')) return storage.readRemote(`${record.username}/preview/${record.filename}`);
  return null;
}

async function setState(record, state) {
  await db.run('UPDATE file_data SET recognized = ? WHERE id = ? AND filename = ?', [state, record.id, record.filename]);
}

async function process(record, { languages = settings.get('ocr.languages') } = {}) {
  const { type } = files.typeOf(record.filename, record.syntax);
  if (type !== 'image') {
    await setState(record, 'skip');
    return { text: '', words: [] };
  }
  const source = await sourceOf(record);
  if (!source) {
    await setState(record, 'skip');
    return { text: '', words: [] };
  }
  const started = Date.now();
  const result = await tesseract.recognize(source, { languages });
  const fresh = await files.findById(record.id);
  if (!fresh || fresh.filename !== record.filename) return result;
  if (result.text) await search.put(record.id, { body: result.text, layout: { words: result.words }, source: 'ocr' });
  else await search.remove(record.id);
  await setState(record, result.text ? 'text' : 'none');
  cache.clear();
  if (result.text) {
    log.debug('Text im Bild erkannt', {
      user: record.username,
      file: record.filename,
      words: result.words.length,
      ms: Date.now() - started,
    });
  }
  return result;
}

async function attempt(record) {
  try {
    await process(record);
  } catch (error) {
    log.debug('Texterkennung fehlgeschlagen', { file: record.filename, error });
    await setState(record, 'error');
  }
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const record = await files.findById(queue.shift());
      if (record && !record.deleted_at && record.recognized === null && enabled()) await attempt(record);
    }
  } catch (error) {
    log.debug('Texterkennung angehalten', { error });
  } finally {
    running = false;
  }
}

function later(record) {
  if (!enabled() || queue.length >= MAX_QUEUE) return;
  queue.push(record.id);
  pump();
}

async function backfill({ budgetMs = 40 * 1000 } = {}) {
  if (!enabled() || running) return 0;
  const image = files.typeFilter('image');
  const end = Date.now() + budgetMs;
  let done = 0;
  while (Date.now() < end && enabled()) {
    const rows = await db.all(
      `SELECT * FROM file_data WHERE recognized IS NULL AND deleted_at IS NULL AND resolution_width > 0 AND ${image.sql} ORDER BY id DESC LIMIT 5`,
      image.params
    );
    if (!rows.length) break;
    for (const row of rows) {
      if (Date.now() >= end) break;
      await attempt(row);
      done += 1;
    }
  }
  return done;
}

async function again(record, languages = null) {
  if (!available()) throw serviceUnavailable('Für die Texterkennung braucht der Server Tesseract.');
  const known = tesseract.info().languages;
  const wanted = (Array.isArray(languages) ? languages : []).filter((language) => known.includes(language)).slice(0, 5);
  const result = await process(record, wanted.length ? { languages: wanted } : {});
  return { text: result.text, words: result.words };
}

async function status() {
  const info = tesseract.info();
  const image = files.typeFilter('image');
  const rows = await db.all(
    `SELECT recognized, COUNT(*) AS files FROM file_data WHERE deleted_at IS NULL AND ${image.sql} GROUP BY recognized`,
    image.params
  );
  const count = (state) => Number((rows.find((row) => (row.recognized || null) === state) || { files: 0 }).files);
  return {
    available: Boolean(info),
    version: info ? info.version : null,
    languages: info ? info.languages : [],
    enabled: enabled(),
    pending: count(null),
    found: count('text'),
    empty: count('none'),
  };
}

const restart = () =>
  db.run("UPDATE file_data SET recognized = NULL WHERE recognized IN ('none', 'error', 'skip')").then((result) => result.changes);

module.exports = { available, enabled, later, backfill, again, status, restart };
