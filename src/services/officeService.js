'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Worker } = require('worker_threads');
const mime = require('mime-types');
const logger = require('../lib/logger');
const office = require('../lib/office');
const { OFFICE_LIMIT } = require('../lib/previewKinds');
const { Package } = require('../lib/office/package');
const { badRequest, notFound } = require('../lib/errors');
const { extensionOf, filePaths } = require('../lib/storage');
const storage = require('./storageService');

const fsp = fs.promises;
const log = logger.scope('office');

const MAX_MEDIA = 40 * 1024 * 1024;
const TIMEOUT_MS = 45 * 1000;
const CACHE_BYTES = 24 * 1024 * 1024;

const extOf = (record) => extensionOf(record.filename).toLowerCase();
const supports = (record) => Boolean(record) && office.supports(extOf(record)) && Number(record.size_bytes) <= OFFICE_LIMIT;
const extensions = () => office.extensions();

const cache = new Map();
let cached = 0;

function remember(key, value) {
  const size = value.json.length;
  if (size > CACHE_BYTES / 2) return;
  cache.set(key, value);
  cached += size;
  while (cached > CACHE_BYTES && cache.size > 1) {
    const [oldest, entry] = cache.entries().next().value;
    cache.delete(oldest);
    cached -= entry.json.length;
  }
}

async function localCopy(record) {
  const { file } = filePaths(record.username, record.filename);
  if (fs.existsSync(file)) return { file, release: async () => {} };
  const temporary = path.join(os.tmpdir(), `moeshare-office-${crypto.randomUUID()}`);
  const { stream } = await storage.openRead(record);
  await pipeline(stream, fs.createWriteStream(temporary));
  return { file: temporary, release: () => fsp.rm(temporary, { force: true }) };
}

function work(file, ext, language) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, '..', 'lib', 'office', 'worker.js'), {
      workerData: { file, ext, language },
      resourceLimits: { maxOldGenerationSizeMb: 768 },
    });
    let settled = false;
    const finish = (action) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      action();
    };
    const fail = (detail) => finish(() => reject(Object.assign(new Error(detail), { code: 'EOFFICE' })));
    const timer = setTimeout(() => fail('Zeit abgelaufen'), TIMEOUT_MS);
    worker.once('message', (message) => (message.error ? fail(message.detail) : finish(() => resolve(message))));
    worker.once('error', (error) => fail(error.message));
    worker.once('exit', () => fail('Abgebrochen'));
  });
}

const running = new Map();

async function open(record, { language = 'de' } = {}) {
  if (!supports(record)) throw notFound('Für diese Datei gibt es keine Vorschau.');
  const key = `${record.id}:${record.filename}:${language}`;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  if (!running.has(key)) {
    running.set(
      key,
      (async () => {
        const copy = await localCopy(record);
        try {
          const result = await work(copy.file, extOf(record), language);
          remember(key, result);
          return result;
        } finally {
          await copy.release().catch(() => {});
        }
      })().finally(() => running.delete(key))
    );
  }
  return running.get(key);
}

async function preview(record, options) {
  try {
    return (await open(record, options)).json;
  } catch (error) {
    if (error.status) throw error;
    log.debug('Dokument nicht lesbar', { file: record.filename, error });
    throw badRequest('Dieses Dokument lässt sich hier nicht anzeigen. Lade es herunter, um es zu öffnen.', { code: 'office' });
  }
}

const textOf = async (record) => (await open(record)).text;

async function media(record, name) {
  if (!supports(record) || !/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(String(name))) throw notFound('Dieses Bild gibt es im Dokument nicht.');
  const source = await storage.openRange(record);
  try {
    const pkg = await Package.open(source);
    const data = await pkg.bytes(String(name), MAX_MEDIA).catch(() => null);
    if (!data) throw notFound('Dieses Bild gibt es im Dokument nicht.');
    return { data, type: mime.lookup(String(name)) || 'application/octet-stream' };
  } finally {
    await source.close();
  }
}

module.exports = { supports, extensions, preview, textOf, media };
