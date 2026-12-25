'use strict';

const path = require('path');
const zip = require('../zipReader');
const xml = require('./xml');

const MAX_XML = 48 * 1024 * 1024;
const MAX_TOTAL = 160 * 1024 * 1024;

async function collect(opened) {
  if (!opened.raw) return Buffer.alloc(0);
  const stages = [opened.raw, opened.inflate, opened.limit].filter(Boolean);
  for (let index = 1; index < stages.length; index += 1) {
    stages[index - 1].on('error', (error) => stages[index].destroy(error));
    stages[index - 1].pipe(stages[index]);
  }
  const chunks = [];
  for await (const chunk of stages[stages.length - 1]) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const clean = (name) => path.posix.normalize(String(name || '').replace(/\\/g, '/')).replace(/^\/+/, '');

class Package {
  constructor(source, entries) {
    this.source = source;
    this.entries = new Map(entries.map((entry) => [clean(entry.name).toLowerCase(), entry]));
    this.parsed = new Map();
    this.total = 0;
    this.media = new Set();
  }

  static async open(source) {
    const { entries } = await zip.list(source);
    return new Package(source, entries);
  }

  has(name) {
    return this.entries.has(clean(name).toLowerCase());
  }

  async bytes(name, limit = MAX_XML) {
    const entry = this.entries.get(clean(name).toLowerCase());
    if (!entry || entry.directory) return null;
    if (!entry.supported || entry.size > limit) throw Object.assign(new Error('Zu groß'), { code: 'EOFFICE' });
    this.total += entry.size;
    if (this.total > MAX_TOTAL) throw Object.assign(new Error('Zu groß'), { code: 'EOFFICE' });
    return collect(await zip.open(this.source, entry));
  }

  async xml(name) {
    const key = clean(name).toLowerCase();
    if (this.parsed.has(key)) return this.parsed.get(key);
    const data = await this.bytes(name);
    let text = null;
    if (data) text = data[0] === 0xff && data[1] === 0xfe ? data.subarray(2).toString('utf16le') : data.toString('utf8').replace(/^﻿/, '');
    const root = text === null ? null : xml.parse(text);
    this.parsed.set(key, root);
    return root;
  }

  async rels(part) {
    const directory = path.posix.dirname(clean(part));
    const root = await this.xml(path.posix.join(directory, '_rels', `${path.posix.basename(part)}.rels`));
    const found = new Map();
    for (const entry of xml.findAll(root, 'Relationship')) {
      const external = String(entry.a.TargetMode || '').toLowerCase() === 'external';
      const target = String(entry.a.Target || '');
      found.set(entry.a.Id, {
        type: String(entry.a.Type || '')
          .split('/')
          .pop(),
        external,
        target: external ? target : target.startsWith('/') ? clean(target) : clean(path.posix.join(directory, target)),
      });
    }
    return found;
  }

  picture(name) {
    const key = clean(name);
    if (!/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(key) || !this.has(key)) return null;
    this.media.add(key);
    return key;
  }
}

module.exports = { Package, clean };
