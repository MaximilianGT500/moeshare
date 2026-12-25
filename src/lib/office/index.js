'use strict';

const { Package } = require('./package');
const { docx } = require('./docx');
const { xlsx } = require('./xlsx');
const { pptx } = require('./pptx');
const { odt, ods, odp } = require('./odf');

const PARSERS = {
  '.docx': docx,
  '.docm': docx,
  '.dotx': docx,
  '.xlsx': xlsx,
  '.xlsm': xlsx,
  '.xltx': xlsx,
  '.pptx': pptx,
  '.pptm': pptx,
  '.ppsx': pptx,
  '.odt': odt,
  '.ott': odt,
  '.ods': ods,
  '.ots': ods,
  '.odp': odp,
  '.otp': odp,
};

const extensions = () => Object.keys(PARSERS);
const supports = (ext) => Boolean(PARSERS[ext]);

async function parse(source, ext, options = {}) {
  const pkg = await Package.open(source);
  const result = await PARSERS[ext](pkg, options);
  return { ...result, media: [...pkg.media] };
}

function plainText(result, limit = 512 * 1024) {
  const parts = [];
  let size = 0;
  const add = (text) => {
    if (size >= limit || !text) return;
    parts.push(text);
    size += text.length + 1;
  };
  const runs = (list) => (list || []).map((run) => run.x || '').join('');
  const blocks = (list) => {
    for (const block of list || []) {
      if (block.t === 'table') for (const row of block.rows) for (const cell of row) blocks(cell.c);
      else if (block.r) add(runs(block.r));
    }
  };
  if (result.kind === 'document') blocks(result.blocks);
  else if (result.kind === 'sheets') {
    for (const sheet of result.sheets) {
      add(sheet.name);
      for (const [, cells] of sheet.rows)
        add(
          cells
            .map(([, text]) => text)
            .filter(Boolean)
            .join('\t')
        );
    }
  } else {
    for (const slide of result.slides) {
      for (const shape of slide.shapes) {
        if (shape.p) add(shape.p.map((entry) => runs(entry.r)).join('\n'));
        if (shape.rows) for (const row of shape.rows) add(row.map((cell) => cell.p.map((entry) => runs(entry.r)).join(' ')).join('\t'));
      }
      add(slide.notes);
    }
  }
  return parts.join('\n').slice(0, limit);
}

module.exports = { extensions, supports, parse, plainText };
