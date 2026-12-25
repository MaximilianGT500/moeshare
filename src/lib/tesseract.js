'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const sharp = require('sharp');
const config = require('../config');

const TIMEOUT_MS = 90 * 1000;
const MAX_OUTPUT = 24 * 1024 * 1024;
const MAX_SIDE = 3600;
const MAX_WORDS = 4000;

function candidates() {
  if (config.tesseractPath) return [config.tesseractPath];
  const name = process.platform === 'win32' ? 'tesseract.exe' : 'tesseract';
  const found = (process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((dir) => path.join(dir, name));
  if (process.platform === 'win32') found.push('C:\\Program Files\\Tesseract-OCR\\tesseract.exe');
  return found;
}

function detect() {
  for (const candidate of candidates()) {
    try {
      if (!fs.statSync(candidate).isFile()) continue;
      const options = { encoding: 'utf8', timeout: 10000, windowsHide: true };
      const probe = spawnSync(candidate, ['--version'], options);
      if (probe.status !== 0) continue;
      const list = spawnSync(candidate, ['--list-langs'], options);
      const languages = `${list.stdout || ''}\n${list.stderr || ''}`
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^[A-Za-z0-9_]{2,20}$/.test(line) && line !== 'osd');
      const version = (/tesseract v?(\d+(?:\.\d+)*)/i.exec(`${probe.stdout || ''}${probe.stderr || ''}`) || [])[1] || null;
      return { path: candidate, version, languages: [...new Set(languages)].sort() };
    } catch {}
  }
  return null;
}

let found;
const info = () => {
  if (found === undefined) found = detect();
  return found;
};

function run(args, input, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(info().path, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, OMP_THREAD_LIMIT: '1' },
    });
    const chunks = [];
    let size = 0;
    let stderr = '';
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_OUTPUT) chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.stdin.on('error', () => {});
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (late) return reject(new Error('Die Texterkennung hat zu lange gedauert.'));
      if (code !== 0) return reject(new Error(stderr.trim().split(/\r?\n/).pop() || `Tesseract endete mit ${code}`));
      return resolve(Buffer.concat(chunks).toString('utf8'));
    });
    child.stdin.end(input);
  });
}

async function prepare(source) {
  const upright = await sharp(source, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .greyscale()
    .png({ compressionLevel: 1 })
    .toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  if (width < 24 || height < 12) return null;
  const longest = Math.max(width, height);
  const scale = longest > MAX_SIDE ? MAX_SIDE / longest : longest < 1000 ? 3 : longest < 2000 ? 2 : 1;
  const { channels } = await sharp(upright.data).stats();
  let pipeline = sharp(upright.data);
  if (scale !== 1) pipeline = pipeline.resize({ width: Math.max(1, Math.round(width * scale)) });
  if (channels[0].mean < 105) pipeline = pipeline.negate({ alpha: false });
  const { data, info: size } = await pipeline.normalise().png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
  return { data, width: size.width, height: size.height };
}

const LETTERS = /[^\p{L}\p{N}]/gu;

function parse(tsv, { width, height }) {
  const lines = new Map();
  for (const row of String(tsv).split(/\r?\n/).slice(1)) {
    const cells = row.split('\t');
    if (cells.length < 12 || cells[0] !== '5') continue;
    const [, , block, paragraph, line, , left, top, w, h, confidence] = cells.map(Number);
    const text = cells.slice(11).join('\t').trim();
    if (!text || confidence < 38) continue;
    const letters = text.replace(LETTERS, '');
    if (letters.length < 3 && confidence < 65) continue;
    const key = `${block}.${paragraph}.${line}`;
    if (!lines.has(key)) lines.set(key, { block: `${block}.${paragraph}`, words: [] });
    lines.get(key).words.push({ text, confidence, letters: letters.length, left, top, width: w, height: h });
  }
  const words = [];
  const output = [];
  let previous = null;
  let count = 0;
  for (const { block, words: list } of lines.values()) {
    const letters = list.reduce((sum, word) => sum + word.letters, 0);
    const mean = list.reduce((sum, word) => sum + word.confidence, 0) / list.length;
    if (!letters || mean < 55 || (letters < 3 && mean < 80)) continue;
    if (previous !== null && previous !== block) output.push('');
    previous = block;
    output.push(list.map((word) => word.text).join(' '));
    for (const word of list) {
      if (words.length >= MAX_WORDS) break;
      const scaled = (value, total) => Math.round((value / total) * 10000) / 10;
      words.push([
        scaled(word.left, width),
        scaled(word.top, height),
        scaled(word.width, width),
        scaled(word.height, height),
        word.text,
        count,
      ]);
    }
    count += 1;
  }
  const text = output.join('\n').trim();
  return { text, letters: text.replace(LETTERS, '').length, words };
}

function languagesFor(wanted) {
  const available = info().languages;
  const list = (wanted || []).filter((language) => available.includes(language));
  if (list.length) return list;
  if (available.includes('eng')) return ['eng'];
  return available.slice(0, 1);
}

async function recognize(source, { languages = [] } = {}) {
  if (!info()) throw new Error('Tesseract ist nicht installiert.');
  const picture = await prepare(source);
  if (!picture) return { text: '', words: [] };
  const list = languagesFor(languages);
  const args = (mode) => ['stdin', 'stdout', ...(list.length ? ['-l', list.join('+')] : []), '--psm', String(mode), '--dpi', '200', 'tsv'];
  let result = parse(await run(args(3), picture.data), picture);
  if (result.letters < 12) {
    const sparse = parse(await run(args(11), picture.data), picture);
    if (sparse.letters > result.letters) result = sparse;
  }
  return result.letters >= 3 ? { text: result.text, words: result.words } : { text: '', words: [] };
}

module.exports = { info, recognize, parse, languagesFor };
