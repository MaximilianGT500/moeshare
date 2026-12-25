'use strict';

const fsp = require('fs').promises;
const fs = require('fs');
const { parentPort, workerData } = require('worker_threads');
const office = require('./index');

async function open(file) {
  const handle = await fsp.open(file, 'r');
  const { size } = await handle.stat();
  return {
    size,
    async read(start, length) {
      const buffer = Buffer.alloc(Math.max(0, Math.min(length, size - start)));
      if (!buffer.length) return buffer;
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      return buffer.subarray(0, bytesRead);
    },
    stream: async (start, end) => fs.createReadStream(file, { start, end }),
    close: () => handle.close(),
  };
}

(async () => {
  const source = await open(workerData.file);
  try {
    const result = await office.parse(source, workerData.ext, { language: workerData.language });
    return { json: JSON.stringify(result), text: office.plainText(result) };
  } finally {
    await source.close();
  }
})()
  .then((message) => parentPort.postMessage(message))
  .catch((error) => parentPort.postMessage({ error: error.code || 'EOFFICE', detail: error.message }));
