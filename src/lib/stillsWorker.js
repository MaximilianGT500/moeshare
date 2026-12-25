'use strict';

const fs = require('fs');
const { parentPort, workerData } = require('worker_threads');

const MAX_PIXELS = 200_000_000;

function fail(message) {
  const error = new Error(message);
  error.code = 'ESTILL';
  return error;
}

async function heic(buffer) {
  const libheif = require('libheif-js/wasm-bundle');
  const decoder = new libheif.HeifDecoder();
  const images = decoder.decode(buffer);
  if (!images || !images.length) throw fail('Das HEIC-Bild ließ sich nicht lesen.');
  const image = images[0];
  const width = image.get_width();
  const height = image.get_height();
  if (!width || !height || width * height > MAX_PIXELS) throw fail('Das HEIC-Bild ist zu groß.');
  const pixels = await new Promise((resolve, reject) => {
    image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (result) =>
      result ? resolve(result.data) : reject(fail('Das HEIC-Bild ließ sich nicht dekodieren.'))
    );
  });
  return { kind: 'pixels', width, height, channels: 4, data: pixels };
}

function unpackRow(source, at, length, target, offset, width) {
  let read = at;
  let write = offset;
  const end = at + length;
  const stop = offset + width;
  while (read < end && write < stop) {
    const code = source.readInt8(read);
    read += 1;
    if (code >= 0) {
      const count = Math.min(code + 1, stop - write, end - read);
      source.copy(target, write, read, read + count);
      read += code + 1;
      write += count;
    } else if (code !== -128) {
      const count = Math.min(1 - code, stop - write);
      target.fill(source[read], write, write + count);
      read += 1;
      write += count;
    }
  }
}

function thumbnailOf(buffer, start, length) {
  let at = start;
  const end = Math.min(buffer.length, start + length);
  while (at + 12 <= end && buffer.toString('latin1', at, at + 4) === '8BIM') {
    const id = buffer.readUInt16BE(at + 4);
    const nameLength = buffer[at + 6] + 1;
    const dataAt = at + 6 + nameLength + (nameLength % 2);
    const size = buffer.readUInt32BE(dataAt);
    if (id === 1036 && buffer.readUInt32BE(dataAt + 4) === 1) return buffer.subarray(dataAt + 4 + 28, dataAt + 4 + size);
    at = dataAt + 4 + size + (size % 2);
  }
  return null;
}

function psd(buffer) {
  if (buffer.length < 30 || buffer.toString('latin1', 0, 4) !== '8BPS') throw fail('Das ist keine Photoshop-Datei.');
  const large = buffer.readUInt16BE(4) === 2;
  const channels = buffer.readUInt16BE(12);
  const height = buffer.readUInt32BE(14);
  const width = buffer.readUInt32BE(18);
  const depth = buffer.readUInt16BE(22);
  const mode = buffer.readUInt16BE(24);
  if (!width || !height || width * height > MAX_PIXELS) throw fail('Das Bild ist zu groß.');
  let at = 26;
  at += 4 + buffer.readUInt32BE(at);
  const resources = buffer.readUInt32BE(at);
  const thumbnail = thumbnailOf(buffer, at + 4, resources);
  at += 4 + resources;
  at += large ? 8 + Number(buffer.readBigUInt64BE(at)) : 4 + buffer.readUInt32BE(at);
  const wanted = mode === 1 ? 1 : mode === 3 ? 3 : mode === 4 ? 4 : 0;
  const compression = at + 2 <= buffer.length ? buffer.readUInt16BE(at) : -1;
  at += 2;
  if (!wanted || ![8, 16].includes(depth) || ![0, 1].includes(compression) || channels < wanted) {
    if (thumbnail) return { kind: 'jpeg', data: Buffer.from(thumbnail) };
    throw fail('Diese Photoshop-Datei enthält kein fertiges Gesamtbild.');
  }
  const count = Math.min(channels, wanted + 1);
  const bytes = depth / 8;
  const rowBytes = width * bytes;
  const planes = [];
  if (compression === 0) {
    for (let channel = 0; channel < count; channel += 1)
      planes.push(buffer.subarray(at + channel * rowBytes * height, at + (channel + 1) * rowBytes * height));
  } else {
    const lengthBytes = large ? 4 : 2;
    let data = at + channels * height * lengthBytes;
    for (let channel = 0; channel < count; channel += 1) {
      const plane = Buffer.alloc(rowBytes * height);
      for (let row = 0; row < height; row += 1) {
        const index = at + (channel * height + row) * lengthBytes;
        const length = large ? buffer.readUInt32BE(index) : buffer.readUInt16BE(index);
        unpackRow(buffer, data, length, plane, row * rowBytes, rowBytes);
        data += length;
      }
      planes.push(plane);
    }
  }
  const alpha = mode !== 4 && count > wanted;
  const target = mode === 1 ? (alpha ? 2 : 1) : alpha ? 4 : 3;
  const pixels = Buffer.alloc(width * height * target);
  const total = width * height;
  for (let pixel = 0; pixel < total; pixel += 1) {
    const from = pixel * bytes;
    const to = pixel * target;
    if (mode === 4) {
      const black = planes[3][from];
      pixels[to] = (planes[0][from] * black) / 255;
      pixels[to + 1] = (planes[1][from] * black) / 255;
      pixels[to + 2] = (planes[2][from] * black) / 255;
    } else {
      for (let channel = 0; channel < target; channel += 1) pixels[to + channel] = planes[channel][from];
    }
  }
  return { kind: 'pixels', width, height, channels: target, data: pixels };
}

function orientationOf(buffer) {
  const order = buffer.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return 1;
  const little = order === 'II';
  const u16 = (at) => (little ? buffer.readUInt16LE(at) : buffer.readUInt16BE(at));
  const u32 = (at) => (little ? buffer.readUInt32LE(at) : buffer.readUInt32BE(at));
  const start = u32(4);
  if (start < 8 || start + 2 > buffer.length) return 1;
  const entries = Math.min(u16(start), 200);
  for (let index = 0; index < entries; index += 1) {
    const at = start + 2 + index * 12;
    if (at + 12 > buffer.length) break;
    if (u16(at) === 0x0112) return u16(at + 8);
  }
  return 1;
}

function jpegAt(buffer, start) {
  let at = start + 2;
  let size = null;
  while (at + 4 <= buffer.length) {
    if (buffer[at] !== 0xff) return null;
    const marker = buffer[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) return size ? { ...size, end: at + 2 } : null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    const length = buffer.readUInt16BE(at + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (![0xc0, 0xc1, 0xc2].includes(marker) || buffer[at + 4] !== 8) return null;
      size = { height: buffer.readUInt16BE(at + 5), width: buffer.readUInt16BE(at + 7) };
    }
    if (marker === 0xda) {
      let scan = at + 2 + length;
      while (scan + 1 < buffer.length) {
        scan = buffer.indexOf(0xff, scan);
        if (scan < 0 || scan + 1 >= buffer.length) return null;
        const next = buffer[scan + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7) || next === 0xff) {
          scan += next === 0xff ? 1 : 2;
          continue;
        }
        break;
      }
      at = scan;
      continue;
    }
    at += 2 + length;
  }
  return null;
}

function raw(buffer) {
  const signature = Buffer.from([0xff, 0xd8, 0xff]);
  let best = null;
  for (let at = buffer.indexOf(signature); at !== -1; at = buffer.indexOf(signature, at)) {
    const found = jpegAt(buffer, at);
    if (found && found.width && found.height && (!best || found.width * found.height > best.width * best.height)) {
      best = { start: at, ...found };
    }
    at = found ? found.end : at + 2;
  }
  if (!best) throw fail('Diese RAW-Datei enthält keine Vorschau.');
  const data = Buffer.from(buffer.subarray(best.start, best.end));
  return { kind: 'jpeg', data, orientation: orientationOf(buffer) };
}

const HANDLERS = { heic, psd, raw };

(async () => {
  const buffer = fs.readFileSync(workerData.file);
  return HANDLERS[workerData.kind](buffer);
})()
  .then((result) => {
    const data = Uint8Array.from(result.data);
    parentPort.postMessage({ ...result, data }, [data.buffer]);
  })
  .catch((error) => parentPort.postMessage({ error: error.message || 'Das Bild ließ sich nicht lesen.' }));
