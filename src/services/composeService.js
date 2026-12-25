'use strict';

const fs = require('fs');
const sharp = require('sharp');
const { PdfWriter } = require('../lib/pdf');
const stills = require('../lib/stills');
const { badRequest, notFound, tooLarge } = require('../lib/errors');
const { ensureUserDirs, extensionOf, filePaths } = require('../lib/storage');
const settings = require('./settingsService');
const files = require('./fileService');
const jobs = require('./jobService');
const quota = require('./quotaService');
const search = require('./searchService');
const storage = require('./storageService');
const uploads = require('./uploadService');

const fsp = fs.promises;

const MAX_PAGES = 200;
const MAX_REMOTE = 80 * 1024 * 1024;
const PAGES = { a4: [595.276, 841.89], letter: [612, 792] };
const MARGINS = { none: 0, small: 18, large: 48 };
const QUALITIES = { small: { side: 1400, quality: 70 }, normal: { side: 2400, quality: 84 }, best: { side: 6000, quality: 93 } };

const pick = (value, allowed, fallback, field) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (!allowed.includes(value)) throw badRequest('Ungültige Auswahl.', { field });
  return value;
};

function planOf(input = {}) {
  const title = typeof input.title === 'string' ? input.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  return {
    page: pick(input.page, ['fit', 'a4', 'letter'], 'a4', 'page'),
    margin: MARGINS[pick(input.margin, Object.keys(MARGINS), 'small', 'margin')],
    quality: QUALITIES[pick(input.quality, Object.keys(QUALITIES), 'normal', 'quality')],
    searchable: input.searchable !== false,
    title,
  };
}

async function pictureOf(record) {
  const { file, preview } = filePaths(record.username, record.filename);
  const ext = extensionOf(record.filename);
  if (fs.existsSync(file)) return stills.special(ext) ? stills.source(file, ext) : file;
  if (fs.existsSync(preview)) return preview;
  if (record.storage !== 's3') return null;
  if (stills.special(ext) || Number(record.size_bytes) > MAX_REMOTE) {
    return storage.hasVariant(record, 'preview') ? storage.readRemote(`${record.username}/preview/${record.filename}`) : null;
  }
  return storage.readRemote(`${record.username}/${record.filename}`);
}

function layoutFor(plan, width, height) {
  if (plan.page === 'fit') {
    const scale = 72 / 144;
    const page = { width: width * scale + plan.margin * 2, height: height * scale + plan.margin * 2 };
    return { page, box: { x: plan.margin, y: plan.margin, width: width * scale, height: height * scale } };
  }
  const [short, long] = PAGES[plan.page];
  const page = width > height ? { width: long, height: short } : { width: short, height: long };
  const room = { width: page.width - plan.margin * 2, height: page.height - plan.margin * 2 };
  const scale = Math.min(room.width / width, room.height / height);
  const box = { width: width * scale, height: height * scale };
  return { page, box: { ...box, x: (page.width - box.width) / 2, y: (page.height - box.height) / 2 } };
}

async function buildPdf(records, target, plan, progress) {
  const writer = new PdfWriter(target, { title: plan.title, producer: settings.get('site.title') });
  try {
    await writer.start();
    for (const [index, record] of records.entries()) {
      const source = await pictureOf(record);
      if (!source) continue;
      const { data, info } = await sharp(source, { failOn: 'none' })
        .rotate()
        .resize({ width: plan.quality.side, height: plan.quality.side, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .toColourspace('srgb')
        .jpeg({ quality: plan.quality.quality, mozjpeg: true, chromaSubsampling: plan.quality.quality > 90 ? '4:4:4' : '4:2:0' })
        .toBuffer({ resolveWithObject: true });
      const known = plan.searchable && record.recognized === 'text' ? await search.get(record.id) : null;
      const words = known && known.source === 'ocr' && known.layout ? known.layout.words || [] : [];
      await writer.addImage({ jpeg: data, width: info.width, height: info.height, ...layoutFor(plan, info.width, info.height), words });
      progress((index + 1) / records.length);
    }
    if (!writer.pages.length) throw badRequest('Von diesen Dateien gibt es kein Bild für das PDF.');
    await writer.finish();
  } catch (error) {
    writer.abort();
    throw error;
  }
}

async function start(user, ids, input) {
  const plan = planOf(input);
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!wanted.length) throw badRequest('Wähle mindestens ein Bild aus.');
  if (wanted.length > MAX_PAGES) throw badRequest(`Ein PDF fasst höchstens ${MAX_PAGES} Bilder.`);
  const records = [];
  for (const id of wanted) {
    const record = await files.findById(id);
    if (!record || record.username !== user.username || record.deleted_at) throw notFound('Eine der Dateien gibt es nicht (mehr).');
    if (files.typeOf(record.filename, record.syntax).type !== 'image') throw badRequest('Ein PDF entsteht nur aus Bildern.');
    records.push(record);
  }
  const limits = await quota.limitsFor(user);
  if (limits.remaining === 0) throw tooLarge(limits.message);
  if (!plan.title) plan.title = (records[0].title || String(records[0].original_name || 'Bilder').replace(/\.[^.]+$/, '')).slice(0, 120);
  return jobs.start(user, 'pdf', async (progress) => {
    ensureUserDirs(user.username);
    const filename = uploads.newFilename('.pdf');
    const target = filePaths(user.username, filename).file;
    try {
      await buildPdf(records, target, plan, (value) => progress(value * 0.95));
      const { size } = await fsp.stat(target);
      if (limits.limit && size > limits.limit) throw tooLarge(limits.message);
    } catch (error) {
      await fsp.rm(target, { force: true });
      throw error;
    }
    const restricted = records.some((record) => Number(record.restricted));
    const options = { ...(await uploads.resolveOptions(user, restricted ? { private: true } : {})), title: plan.title };
    const links = await uploads.accept(user, filename, {
      via: 'compose',
      originalName: `${plan.title.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`,
      options,
    });
    const [file] = await files.withTags([await files.findById(links.id)]);
    return { kind: 'file', links, file };
  }).job;
}

module.exports = { start, MAX_PAGES };
