'use strict';

const fsp = require('fs').promises;
const path = require('path');
const { Worker } = require('worker_threads');
const sharp = require('sharp');
const exif = require('./exif');

const KINDS = {
  '.heic': 'heic',
  '.heif': 'heic',
  '.psd': 'psd',
  '.cr2': 'raw',
  '.cr3': 'raw',
  '.nef': 'raw',
  '.arw': 'raw',
  '.dng': 'raw',
  '.orf': 'raw',
  '.rw2': 'raw',
  '.raf': 'raw',
};
const BROWSER = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.svg', '.bmp', '.ico', '.jfif']);
const MAX_BYTES = 300 * 1024 * 1024;
const TIMEOUT_MS = 90 * 1000;
const EXIF_HEAD = 2 * 1024 * 1024;

const lower = (ext) => String(ext || '').toLowerCase();
const kindOf = (ext) => KINDS[lower(ext)] || null;
const special = (ext) => Boolean(kindOf(ext));
const browserReady = (ext) => BROWSER.has(lower(ext));
const isHeic = (ext) => kindOf(ext) === 'heic';
const extensions = () => Object.keys(KINDS);

let chain = Promise.resolve();

function work(file, kind) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'stillsWorker.js'), {
      workerData: { file, kind },
      resourceLimits: { maxOldGenerationSizeMb: 1024 },
    });
    let settled = false;
    const finish = (action) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      action();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('Das Umwandeln hat zu lange gedauert.'))), TIMEOUT_MS);
    worker.once('message', (message) => finish(() => (message.error ? reject(new Error(message.error)) : resolve(message))));
    worker.once('error', (error) => finish(() => reject(error)));
    worker.once('exit', () => finish(() => reject(new Error('Das Bild ließ sich nicht lesen.'))));
  });
}

function queued(file, kind) {
  const run = chain.then(
    () => work(file, kind),
    () => work(file, kind)
  );
  chain = run.catch(() => {});
  return run;
}

async function open(file, ext) {
  const kind = kindOf(ext);
  if (!kind) return sharp(file, { failOn: 'none' }).rotate();
  const { size } = await fsp.stat(file);
  if (size > MAX_BYTES) throw new Error('Das Bild ist zu groß zum Umwandeln.');
  const result = await queued(file, kind);
  const data = Buffer.from(result.data.buffer, result.data.byteOffset, result.data.byteLength);
  if (result.kind === 'pixels') {
    return sharp(data, { raw: { width: result.width, height: result.height, channels: result.channels } });
  }
  const angle = { 3: 180, 6: 90, 8: 270 }[result.orientation];
  const own = await sharp(data, { failOn: 'none' })
    .metadata()
    .catch(() => ({}));
  if (!angle || (own.orientation && own.orientation !== 1)) return sharp(data, { failOn: 'none' }).rotate();
  return sharp(data, { failOn: 'none' }).rotate(angle);
}

async function source(file, ext) {
  if (!special(ext)) return file;
  return (await open(file, ext)).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer();
}

function withoutOrientation(source) {
  const copy = Buffer.from(source);
  const base = copy.toString('latin1', 0, 6) === 'Exif\0\0' ? 6 : 0;
  const order = copy.toString('latin1', base, base + 2);
  if (order !== 'II' && order !== 'MM') return copy;
  const little = order === 'II';
  const u16 = (at) => (little ? copy.readUInt16LE(at) : copy.readUInt16BE(at));
  const u32 = (at) => (little ? copy.readUInt32LE(at) : copy.readUInt32BE(at));
  const start = base + u32(base + 4);
  if (start + 2 > copy.length) return copy;
  const count = Math.min(u16(start), 200);
  for (let index = 0; index < count; index += 1) {
    const at = start + 2 + index * 12;
    if (at + 12 > copy.length) break;
    if (u16(at) !== 0x0112) continue;
    if (little) copy.writeUInt16LE(1, at + 8);
    else copy.writeUInt16BE(1, at + 8);
  }
  return copy;
}

function embedExif(jpeg, details) {
  if (!details || details.length < 14 || details.length > 65000) return jpeg;
  const body = details.toString('latin1', 0, 6) === 'Exif\0\0' ? details : Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), details]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}

async function exifOf(file, ext) {
  if (kindOf(ext) === 'raw') {
    const handle = await fsp.open(file, 'r');
    try {
      const { size } = await handle.stat();
      const buffer = Buffer.alloc(Math.min(size, EXIF_HEAD));
      await handle.read(buffer, 0, buffer.length, 0);
      return buffer;
    } finally {
      await handle.close();
    }
  }
  const meta = await sharp(file, { failOn: 'none' })
    .metadata()
    .catch(() => null);
  return meta && meta.exif ? meta.exif : null;
}

async function inspect(file, ext) {
  if (special(ext)) {
    const buffer = await exifOf(file, ext).catch(() => null);
    return { camera: buffer ? exif.parse(buffer) : null, projection: '' };
  }
  const meta = await sharp(file, { failOn: 'none' }).metadata();
  return { camera: meta && meta.exif ? exif.parse(meta.exif) : null, projection: exif.projectionOf(meta) };
}

async function toJpeg(file, ext, target, { quality = 92 } = {}) {
  const jpeg = await (await open(file, ext)).flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
  const details = await exifOf(file, ext).catch(() => null);
  let output = jpeg;
  if (details && kindOf(ext) === 'heic') {
    try {
      output = embedExif(jpeg, withoutOrientation(details));
    } catch {
      output = jpeg;
    }
  }
  await fsp.writeFile(target, output);
  return output.length;
}

module.exports = { special, browserReady, isHeic, extensions, kindOf, source, open, exifOf, inspect, toJpeg };
