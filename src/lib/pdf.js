'use strict';

const fs = require('fs');
const { once } = require('events');
const zlib = require('zlib');

const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278,
  278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
  556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const WINDOWS = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

function encodeText(text) {
  const bytes = [];
  for (const char of String(text)) {
    const code = char.codePointAt(0);
    if ((code >= 32 && code < 127) || (code >= 160 && code <= 255)) bytes.push(code);
    else if (WINDOWS[code]) bytes.push(WINDOWS[code]);
    else return null;
  }
  return bytes;
}

const widthOf = (bytes) => bytes.reduce((sum, code) => sum + (code >= 32 && code < 127 ? WIDTHS[code - 32] : 556), 0) / 1000;

const literal = (bytes) =>
  `(${bytes
    .map((code) => {
      if (code === 40 || code === 41 || code === 92) return `\\${String.fromCharCode(code)}`;
      return code < 127 ? String.fromCharCode(code) : `\\${code.toString(8).padStart(3, '0')}`;
    })
    .join('')})`;

const unicode = (text) => {
  const buffer = Buffer.from(`﻿${text}`, 'utf16le').swap16();
  return `<${buffer.toString('hex').toUpperCase()}>`;
};

const number = (value) => String(Math.round(value * 1000) / 1000);

const stamp = (date) => `D:${date.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;

class PdfWriter {
  constructor(file, { title = '', producer = 'MoeShare' } = {}) {
    this.out = fs.createWriteStream(file);
    this.failure = null;
    this.out.on('error', (error) => {
      this.failure = error;
    });
    this.offset = 0;
    this.offsets = [];
    this.pages = [];
    this.title = title;
    this.producer = producer;
    this.reserved = { catalog: this.reserve(), tree: this.reserve(), font: this.reserve(), info: this.reserve() };
  }

  reserve() {
    this.offsets.push(0);
    return this.offsets.length;
  }

  async write(chunk) {
    if (this.failure) throw this.failure;
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'latin1');
    this.offset += data.length;
    if (!this.out.write(data)) await once(this.out, 'drain');
  }

  async object(id, body, stream = null) {
    this.offsets[id - 1] = this.offset;
    if (!stream) return this.write(`${id} 0 obj\n${body}\nendobj\n`);
    await this.write(`${id} 0 obj\n${body}\nstream\n`);
    await this.write(stream);
    return this.write('\nendstream\nendobj\n');
  }

  async start() {
    await this.write(Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1'));
    await this.object(this.reserved.font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  }

  textLayer(words, box) {
    const parts = [];
    for (const [x, y, w, h, text] of words) {
      const bytes = encodeText(text);
      if (!bytes || !bytes.length || !w || !h) continue;
      const size = Math.max(1, (h / 1000) * box.height * 0.95);
      const wanted = (w / 1000) * box.width;
      const natural = widthOf(bytes) * size;
      if (!natural) continue;
      const left = box.x + (x / 1000) * box.width;
      const base = box.y + box.height - ((y + h * 0.82) / 1000) * box.height;
      parts.push(
        `/F1 ${number(size)} Tf ${number(Math.max(10, Math.min(500, (wanted / natural) * 100)))} Tz 1 0 0 1 ${number(left)} ${number(base)} Tm ${literal([...bytes, 32])} Tj`
      );
    }
    return parts.length ? `BT 3 Tr\n${parts.join('\n')}\nET\n` : '';
  }

  async addImage({ jpeg, width, height, page, box, words = [] }) {
    const image = this.reserve();
    const content = this.reserve();
    const id = this.reserve();
    await this.object(
      image,
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
      jpeg
    );
    const drawing = zlib.deflateSync(
      Buffer.from(
        `q ${number(box.width)} 0 0 ${number(box.height)} ${number(box.x)} ${number(box.y)} cm /Im0 Do Q\n${this.textLayer(words, box)}`,
        'latin1'
      )
    );
    await this.object(content, `<< /Filter /FlateDecode /Length ${drawing.length} >>`, drawing);
    await this.object(
      id,
      `<< /Type /Page /Parent ${this.reserved.tree} 0 R /MediaBox [0 0 ${number(page.width)} ${number(page.height)}] /Resources << /XObject << /Im0 ${image} 0 R >> /Font << /F1 ${this.reserved.font} 0 R >> >> /Contents ${content} 0 R >>`
    );
    this.pages.push(id);
  }

  async finish() {
    const { catalog, tree, info } = this.reserved;
    await this.object(tree, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((id) => `${id} 0 R`).join(' ')}] >>`);
    await this.object(catalog, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
    await this.object(info, `<< /Title ${unicode(this.title)} /Producer ${unicode(this.producer)} /CreationDate (${stamp(new Date())}) >>`);
    const start = this.offset;
    const count = this.offsets.length + 1;
    const rows = this.offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
    await this.write(
      `xref\n0 ${count}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${count} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF\n`
    );
    this.out.end();
    await once(this.out, 'finish');
    if (this.failure) throw this.failure;
  }

  abort() {
    this.out.destroy();
  }
}

module.exports = { PdfWriter };
