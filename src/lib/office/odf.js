'use strict';

const xml = require('./xml');
const color = require('./color');

const { kid, kids, nodes, at } = xml;
const MAX_BLOCKS = 8000;
const MAX_ROWS = 2000;
const MAX_COLS = 120;
const MAX_CELLS = 120000;

const UNITS = { cm: 28.3465, mm: 2.83465, in: 72, pt: 1, pc: 12, px: 0.75 };

function points(value) {
  const match = /^(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)$/.exec(String(value || ''));
  return match ? Number(match[1]) * UNITS[match[2]] : null;
}

const round = (value) => Math.round(value * 100) / 100;
const SKIPPED = new Set([
  'annotation',
  'annotation-end',
  'tracked-changes',
  'change',
  'bookmark',
  'page-number',
  'page-count',
  'date',
  'time',
  'header',
  'footer',
  'date-time',
]);

function textProps(node) {
  const props = {};
  if (!node) return props;
  const weight = node.a['fo:font-weight'];
  if (weight) props.b = weight === 'bold' || Number(weight) >= 600;
  const slant = node.a['fo:font-style'];
  if (slant) props.i = slant !== 'normal';
  const underline = node.a['style:text-underline-style'];
  if (underline) props.u = underline !== 'none';
  const strike = node.a['style:text-line-through-style'];
  if (strike) props.s = strike !== 'none';
  const tone = color.hex(node.a['fo:color']);
  if (tone) props.c = tone;
  const background = node.a['fo:background-color'];
  if (background) props.hl = color.hex(background);
  const size = points(node.a['fo:font-size']);
  if (size) props.sz = size;
  const position = String(node.a['style:text-position'] || '');
  if (/^(?:super|[1-9])/.test(position)) props.va = 'sup';
  if (/^(?:sub|-)/.test(position)) props.va = 'sub';
  if (/mono|courier|consol/i.test(node.a['style:font-name'] || '')) props.mono = true;
  return props;
}

const ALIGN = { center: 'center', end: 'right', right: 'right', justify: 'justify', start: 'left', left: 'left' };

function readStyles(...roots) {
  const styles = new Map();
  const defaults = {};
  for (const root of roots) {
    for (const node of xml.findAll(root, 'default-style')) defaults[node.a['style:family']] = textProps(kid(node, 'text-properties'));
    for (const node of xml.findAll(root, 'style')) {
      const paragraph = kid(node, 'paragraph-properties');
      const cell = kid(node, 'table-cell-properties');
      const column = kid(node, 'table-column-properties');
      const graphic = kid(node, 'graphic-properties') || kid(node, 'drawing-page-properties');
      const sheetProps = kid(node, 'table-properties');
      const own = {
        parent: node.a['style:parent-style-name'],
        text: textProps(kid(node, 'text-properties')),
        paragraph: {},
        cell: {},
        graphic: {},
      };
      if (paragraph) {
        if (paragraph.a['fo:text-align']) own.paragraph.al = ALIGN[paragraph.a['fo:text-align']];
        if (points(paragraph.a['fo:margin-left'])) own.paragraph.ind = points(paragraph.a['fo:margin-left']);
        if (paragraph.a['fo:break-before'] === 'page') own.paragraph.brk = true;
        if (color.hex(paragraph.a['fo:background-color'])) own.paragraph.bg = color.hex(paragraph.a['fo:background-color']);
      }
      if (cell && color.hex(cell.a['fo:background-color'])) own.cell.bg = color.hex(cell.a['fo:background-color']);
      if (cell && cell.a['fo:wrap-option'] === 'wrap') own.cell.wrap = true;
      if (column) own.width = points(column.a['style:column-width']);
      if (graphic) {
        if (graphic.a['draw:fill'] === 'solid') own.graphic.fill = color.hex(graphic.a['draw:fill-color']);
        else if (graphic.a['draw:fill'] === 'none') own.graphic.fill = null;
        if (graphic.a['draw:stroke'] && graphic.a['draw:stroke'] !== 'none')
          own.graphic.line = color.hex(graphic.a['svg:stroke-color']) || '000000';
        if (graphic.a['draw:stroke'] === 'none') own.graphic.line = null;
        if (graphic.a['draw:textarea-vertical-align'])
          own.graphic.va = { middle: 'center', bottom: 'bottom' }[graphic.a['draw:textarea-vertical-align']] || 'top';
        if (graphic.a['draw:fill-image-name']) own.graphic.image = graphic.a['draw:fill-image-name'];
      }
      if (sheetProps && sheetProps.a['table:display'] === 'false') own.hidden = true;
      own.outline = Number(node.a['style:default-outline-level']) || null;
      own.master = node.a['style:master-page-name'];
      styles.set(`${node.a['style:family']}:${node.a['style:name']}`, own);
    }
  }
  const memo = new Map();
  const resolve = (family, name, depth = 0) => {
    const key = `${family}:${name}`;
    if (memo.has(key)) return memo.get(key);
    const own = styles.get(key);
    if (!own || depth > 12) return { text: {}, paragraph: {}, cell: {}, graphic: {}, names: [] };
    const base = own.parent ? resolve(family, own.parent, depth + 1) : { text: {}, paragraph: {}, cell: {}, graphic: {}, names: [] };
    const merged = {
      text: { ...base.text, ...own.text },
      paragraph: { ...base.paragraph, ...own.paragraph },
      cell: { ...base.cell, ...own.cell },
      graphic: { ...base.graphic, ...own.graphic },
      width: own.width || base.width,
      hidden: own.hidden || base.hidden,
      names: [name, ...base.names],
    };
    memo.set(key, merged);
    return merged;
  };
  return { resolve, defaults };
}

function readLists(...roots) {
  const lists = new Map();
  for (const root of roots) {
    for (const node of xml.findAll(root, 'list-style')) {
      const levels = new Map();
      for (const level of nodes(node)) {
        const depth = Number(level.a['text:level']) - 1;
        if (level.n === 'list-level-style-number') {
          levels.set(depth, {
            format: level.a['style:num-format'] || '1',
            prefix: level.a['style:num-prefix'] || '',
            suffix: level.a['style:num-suffix'] || '',
          });
        } else if (level.n === 'list-level-style-bullet') levels.set(depth, { bullet: true });
      }
      lists.set(node.a['style:name'], levels);
    }
  }
  return lists;
}

const LETTER = (value) => String.fromCharCode(97 + ((value - 1) % 26));

function labelOf(level, value) {
  if (!level || level.bullet || !level.format) return null;
  const text = level.format === 'a' ? LETTER(value) : level.format === 'A' ? LETTER(value).toUpperCase() : String(value);
  return `${level.prefix}${text}${level.suffix || '.'}`;
}

function reader(pkg, styles) {
  const pictureOf = (node) => {
    const image = kid(node, 'image');
    return image ? pkg.picture(String(image.a['xlink:href'] || '').replace(/^\.\//, '')) : null;
  };

  function inline(node, props, target, { size = null } = {}) {
    const push = (text, own) => {
      if (!text) return;
      const run = { x: text };
      for (const key of ['b', 'i', 'u', 's', 'va', 'mono', 'h']) if (own[key]) run[key] = own[key];
      if (own.c && own.c !== '000000') run.c = own.c;
      if (own.hl && own.hl !== 'ffffff') run.hl = own.hl;
      if (own.sz && (size === null || Math.abs(own.sz - size) > 0.4)) run.sz = own.sz;
      target.push(run);
    };
    for (const entry of node.c) {
      if (typeof entry === 'string') push(entry.replace(/[\t\r\n ]+/g, ' '), props);
      else if (entry.n === 'span')
        inline(entry, { ...props, ...styles.resolve('text', entry.a['text:style-name']).text }, target, { size });
      else if (entry.n === 'a') {
        const href = String(entry.a['xlink:href'] || '');
        inline(entry, /^(?:https?:|mailto:)/i.test(href) ? { ...props, h: href } : props, target, { size });
      } else if (entry.n === 's') push(' '.repeat(Math.min(200, Number(entry.a['text:c']) || 1)), props);
      else if (entry.n === 'tab') push('\t', props);
      else if (entry.n === 'line-break') push('\n', props);
      else if (entry.n === 'frame') {
        const source = pictureOf(entry);
        const w = points(entry.a['svg:width']);
        const h = points(entry.a['svg:height']);
        const title = kid(entry, 'desc') || kid(entry, 'title');
        if (source)
          target.push({
            img: source,
            w: w ? Math.round(w / 0.75) : null,
            h: h ? Math.round(h / 0.75) : null,
            alt: title ? xml.textOf(title) : '',
          });
        for (const paragraph of kids(kid(entry, 'text-box'), 'p')) {
          inline(paragraph, props, target, { size });
          push('\n', {});
        }
      } else if (entry.n === 'note') push(xml.textOf(kid(entry, 'note-citation')), { ...props, va: 'sup' });
      else if (!SKIPPED.has(entry.n)) inline(entry, props, target, { size });
    }
  }
  return { inline, pictureOf };
}

async function load(pkg) {
  const content = await pkg.xml('content.xml');
  if (!content) throw Object.assign(new Error('Kein Dokument'), { code: 'EOFFICE' });
  const sheet = await pkg.xml('styles.xml');
  const styles = readStyles(sheet, content);
  return { content, sheet, styles, body: at(content, 'document-content', 'body') };
}

async function odt(pkg) {
  const { content, sheet, styles, body } = await load(pkg);
  const lists = readLists(sheet, content);
  const { inline } = reader(pkg, styles);
  const size = styles.resolve('paragraph', 'Standard').text.sz || (styles.defaults.paragraph || {}).sz || 12;
  let count = 0;
  let truncated = false;

  function paragraph(node, blocks, item = null) {
    const style = styles.resolve('paragraph', node.a['text:style-name']);
    const heading = node.n === 'h' ? Number(node.a['text:outline-level']) || 1 : null;
    if (style.paragraph.brk && blocks.length) blocks.push({ t: 'page' });
    const block = { t: heading ? 'h' : 'p', r: [] };
    if (heading) block.l = Math.min(6, heading);
    if (style.names.some((name) => name === 'Title')) Object.assign(block, { t: 'h', l: 1, title: true });
    if (style.names.some((name) => /Preformatted/.test(name))) block.code = true;
    if (style.paragraph.al && style.paragraph.al !== 'left') block.al = style.paragraph.al;
    if (style.paragraph.bg && style.paragraph.bg !== 'ffffff') block.bg = style.paragraph.bg;
    if (item) block.li = item;
    else if (style.paragraph.ind) block.ind = Math.round(style.paragraph.ind);
    inline(node, { ...(styles.defaults.paragraph || {}), ...style.text }, block.r, { size });
    blocks.push(block);
    count += 1;
  }

  function list(node, blocks, depth, name, counters) {
    const style = node.a['text:style-name'] || name;
    const levels = lists.get(style) || new Map();
    let value = counters[depth] && node.a['text:continue-numbering'] === 'true' ? counters[depth] : 0;
    for (const entry of kids(node, 'list-item')) {
      value += 1;
      counters[depth] = value;
      let first = true;
      for (const child of nodes(entry)) {
        if (child.n === 'list') list(child, blocks, depth + 1, style, counters);
        else if (child.n === 'p' || child.n === 'h') {
          const label = first ? labelOf(levels.get(depth), value) : '';
          paragraph(child, blocks, { d: depth, ...(label === null ? {} : { n: label }) });
          first = false;
        }
      }
    }
  }

  function table(node, blocks) {
    const rows = [];
    const lines = xml.findAll(node, 'table-row').slice(0, 1000);
    for (const line of lines) {
      const cells = [];
      for (const cell of kids(line, 'table-cell')) {
        const inner = [];
        walk(cell, inner);
        const entry = { c: inner };
        if (Number(cell.a['table:number-columns-spanned']) > 1) entry.cs = Number(cell.a['table:number-columns-spanned']);
        if (Number(cell.a['table:number-rows-spanned']) > 1) entry.rs = Number(cell.a['table:number-rows-spanned']);
        const { bg } = styles.resolve('table-cell', cell.a['table:style-name']).cell;
        if (bg && bg !== 'ffffff') entry.bg = bg;
        cells.push(entry);
      }
      rows.push(cells);
      count += 1;
    }
    const widths = kids(node, 'table-column').flatMap((column) => {
      const width = styles.resolve('table-column', column.a['table:style-name']).width || 1;
      return Array.from({ length: Math.min(60, Number(column.a['table:number-columns-repeated']) || 1) }, () => width);
    });
    const total = widths.reduce((sum, value) => sum + value, 0);
    blocks.push({ t: 'table', rows, ...(total ? { w: widths.map((value) => Math.round((value / total) * 1000) / 10) } : {}) });
  }

  function walk(node, blocks) {
    for (const entry of nodes(node)) {
      if (count > MAX_BLOCKS) {
        truncated = true;
        return;
      }
      if (entry.n === 'p' || entry.n === 'h') paragraph(entry, blocks);
      else if (entry.n === 'list') list(entry, blocks, 0, null, []);
      else if (entry.n === 'table') table(entry, blocks);
      else if (['section', 'index-body', 'table-of-content', 'text', 'index-title'].includes(entry.n)) walk(entry, blocks);
    }
  }

  const blocks = [];
  walk(kid(body, 'text'), blocks);
  const layout = xml.find(sheet, 'page-layout-properties');
  return { kind: 'document', size, width: Math.round((layout && points(layout.a['fo:page-width'])) || 595), blocks, truncated };
}

async function ods(pkg) {
  const { styles, body } = await load(pkg);
  const sheets = [];
  let budget = MAX_CELLS;
  for (const node of kids(kid(body, 'spreadsheet'), 'table').slice(0, 60)) {
    if (styles.resolve('table', node.a['table:style-name']).hidden) continue;
    const widths = [];
    for (const column of xml.findAll(node, 'table-column')) {
      const width = styles.resolve('table-column', column.a['table:style-name']).width;
      const repeat = Math.min(MAX_COLS - widths.length, Number(column.a['table:number-columns-repeated']) || 1);
      for (let index = 0; index < repeat; index += 1) widths.push(width ? Math.round(Math.min(600, width / 0.75)) : 85);
    }
    const rows = [];
    const merges = [];
    let columns = 0;
    let row = 0;
    let truncated = false;
    for (const line of xml.findAll(node, 'table-row')) {
      const repeat = Number(line.a['table:number-rows-repeated']) || 1;
      if (row >= MAX_ROWS || budget <= 0) {
        truncated = xml.textOf(line).trim() ? true : truncated;
        break;
      }
      const cells = [];
      let column = 0;
      for (const cell of nodes(line).filter((entry) => entry.n === 'table-cell' || entry.n === 'covered-table-cell')) {
        const times = Number(cell.a['table:number-columns-repeated']) || 1;
        const text = kids(cell, 'p').map(xml.textOf).join('\n');
        const own = styles.resolve('table-cell', cell.a['table:style-name']);
        const style = {};
        for (const key of ['b', 'i', 's', 'u']) if (own.text[key]) style[key] = true;
        if (own.text.c && own.text.c !== '000000') style.c = own.text.c;
        if (own.cell.bg && own.cell.bg !== 'ffffff') style.bg = own.cell.bg;
        if (own.paragraph.al) style.al = own.paragraph.al;
        if (own.cell.wrap) style.wrap = true;
        if (['float', 'percentage', 'currency', 'date', 'time'].includes(cell.a['office:value-type'])) style.n = 1;
        const wide = Number(cell.a['table:number-columns-spanned']) || 1;
        const tall = Number(cell.a['table:number-rows-spanned']) || 1;
        if ((wide > 1 || tall > 1) && column < MAX_COLS)
          merges.push([row, column, row + tall - 1, Math.min(MAX_COLS - 1, column + wide - 1)]);
        if (text || (style.bg && times < 50)) {
          for (let index = 0; index < Math.min(times, MAX_COLS - column); index += 1) {
            cells.push([column + index, text.slice(0, 5000), ...(Object.keys(style).length ? [style] : [])]);
            budget -= 1;
            columns = Math.max(columns, column + index + 1);
          }
        }
        column += times;
        if (column >= MAX_COLS) break;
      }
      if (cells.length) {
        for (let index = 0; index < Math.min(repeat, MAX_ROWS - row, 200); index += 1) rows.push([row + index, cells]);
      }
      row += repeat;
    }
    for (const merge of merges) columns = Math.max(columns, merge[3] + 1);
    sheets.push({
      name: node.a['table:name'] || `${sheets.length + 1}`,
      cols: columns,
      widths: Array.from({ length: columns }, (unused, index) => widths[index] || 85),
      rows,
      merges,
      truncated,
    });
  }
  return { kind: 'sheets', sheets, truncated: false };
}

async function odp(pkg) {
  const { sheet, styles, body } = await load(pkg);
  const pages = kids(kid(body, 'presentation'), 'page');
  const masters = new Map(xml.findAll(sheet, 'master-page').map((node) => [node.a['style:name'], node]));
  const used = pages.length ? masters.get(pages[0].a['draw:master-page-name']) : null;
  const layouts = xml.findAll(sheet, 'page-layout');
  const chosen = layouts.find((node) => used && node.a['style:name'] === used.a['style:page-layout-name']) || layouts[0];
  const layout = kid(chosen, 'page-layout-properties') || { a: {} };
  const width = points(layout.a['fo:page-width']) || 720;
  const height = points(layout.a['fo:page-height']) || 540;
  const { inline, pictureOf } = reader(pkg, styles);
  const images = new Map(
    xml.findAll(sheet, 'fill-image').map((node) => [node.a['draw:name'], String(node.a['xlink:href'] || '').replace(/^\.\//, '')])
  );

  function paragraphs(node, base, depth = 0, list = [], label = null) {
    for (const entry of nodes(node)) {
      if (entry.n === 'list') {
        let value = 0;
        for (const item of kids(entry, 'list-item')) {
          value += 1;
          paragraphs(item, base, depth + 1, list, '•');
        }
        if (!value) paragraphs(entry, base, depth, list, label);
      } else if (entry.n === 'p' || entry.n === 'h') {
        const style = styles.resolve('paragraph', entry.a['text:style-name']);
        const runs = [];
        inline(entry, { sz: 18, ...base, ...style.text }, runs, { size: null });
        const block = { r: runs.map((run) => ({ ...run, sz: round(((run.sz || base.sz || 18) / height) * 100) })) };
        if (!runs.length) block.sz = round(((base.sz || 18) / height) * 100);
        if (style.paragraph.al && style.paragraph.al !== 'left') block.al = style.paragraph.al;
        if (label && runs.length) {
          block.bu = label;
          block.ml = depth * 3;
          block.in = -2.5;
        }
        list.push(block);
      }
    }
    return list;
  }

  function tableOf(node) {
    const widths = kids(node, 'table-column').map((column) => styles.resolve('table-column', column.a['table:style-name']).width || 1);
    const total = widths.reduce((sum, value) => sum + value, 0) || 1;
    return {
      w2: widths.map((value) => round((value / total) * 100)),
      rows: kids(node, 'table-row').map((line) =>
        kids(line, 'table-cell').map((cell) => {
          const style = styles.resolve('table-cell', cell.a['table:style-name']);
          return {
            p: paragraphs(cell, style.text),
            ...(Number(cell.a['table:number-columns-spanned']) > 1 ? { cs: Number(cell.a['table:number-columns-spanned']) } : {}),
            ...(style.graphic.fill || style.cell.bg ? { bg: style.graphic.fill || style.cell.bg } : {}),
          };
        })
      ),
    };
  }

  function shapes(node, inherited) {
    const found = [];
    for (const entry of nodes(node)) {
      if (entry.n === 'g') {
        found.push(...shapes(entry, inherited));
        continue;
      }
      if (!['frame', 'custom-shape', 'rect', 'ellipse', 'text-box'].includes(entry.n)) continue;
      if (inherited && entry.a['presentation:class']) continue;
      const box = {
        x: round(((points(entry.a['svg:x']) || 0) / width) * 100),
        y: round(((points(entry.a['svg:y']) || 0) / height) * 100),
        w: round(((points(entry.a['svg:width']) || 0) / width) * 100),
        h: round(((points(entry.a['svg:height']) || 0) / height) * 100),
      };
      if (!box.w || !box.h) continue;
      const family = entry.a['presentation:style-name'] ? 'presentation' : 'graphic';
      const style = styles.resolve(family, entry.a['presentation:style-name'] || entry.a['draw:style-name']);
      const source = pictureOf(entry);
      const table = kid(entry, 'table');
      if (table) {
        found.push({ t: 'table', ...box, ...tableOf(table) });
        continue;
      }
      if (source) {
        const title = kid(entry, 'desc') || kid(entry, 'title');
        found.push({ t: 'img', ...box, src: source, alt: title ? xml.textOf(title) : '' });
        continue;
      }
      const holder = entry.n === 'frame' ? kid(entry, 'text-box') : entry;
      const text = holder ? paragraphs(holder, style.text) : [];
      const filled = text.some((block) => block.r.length);
      const { fill, line, va } = style.graphic;
      if (!filled && !fill && !line) continue;
      const shape = { t: 'box', ...box, pad: [1, 0.7, 1, 0.7] };
      if (fill && entry.n !== 'frame') shape.fill = fill;
      if (line && entry.n !== 'frame') shape.line = [line, 0.1];
      if (entry.n === 'ellipse') shape.geo = 'ellipse';
      const kind = entry.a['presentation:class'];
      if (kind) shape.ph = kind === 'title' ? 'title' : 'body';
      if (filled) shape.p = text;
      if (va) shape.va = va;
      found.push(shape);
    }
    return found;
  }

  const slides = [];
  for (const page of pages.slice(0, 400)) {
    const master = masters.get(page.a['draw:master-page-name']);
    const own = [...(master ? shapes(master, true) : []), ...shapes(page, false)];
    let background = null;
    for (const name of [page.a['draw:style-name'], master && master.a['draw:style-name']]) {
      const { graphic } = styles.resolve('drawing-page', name);
      if (graphic.image && images.has(graphic.image) && pkg.picture(images.get(graphic.image))) {
        background = { img: pkg.picture(images.get(graphic.image)) };
        break;
      }
      if (graphic.fill) {
        background = graphic.fill;
        break;
      }
    }
    const notes = xml
      .findAll(kid(page, 'notes'), 'frame')
      .filter((frame) => frame.a['presentation:class'] === 'notes')
      .flatMap((frame) => xml.findAll(frame, 'p'))
      .map(xml.textOf)
      .join('\n')
      .trim();
    const heading = own.find((shape) => shape.ph === 'title' && shape.p);
    slides.push({
      title: heading
        ? heading.p
            .map((entry) => entry.r.map((run) => run.x).join(''))
            .join(' ')
            .trim()
            .slice(0, 200)
        : '',
      bg: background,
      shapes: own,
      ...(notes ? { notes: notes.slice(0, 5000) } : {}),
    });
  }
  return { kind: 'slides', ratio: round(width / height), slides, truncated: pages.length > 400 };
}

module.exports = { odt, ods, odp };
