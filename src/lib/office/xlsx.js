'use strict';

const xml = require('./xml');
const color = require('./color');
const { formatNumber, BUILTIN } = require('./numbers');
const { on, valueOf } = require('./docx');

const { kid, kids, nodes, at } = xml;
const MAX_ROWS = 2000;
const MAX_COLS = 120;
const MAX_SHEETS = 60;
const MAX_CELLS = 120000;

function columnOf(reference) {
  let column = 0;
  for (const char of String(reference)) {
    const code = char.charCodeAt(0);
    if (code < 65 || code > 90) break;
    column = column * 26 + code - 64;
  }
  return column - 1;
}

const rowOf = (reference) => Number(String(reference).replace(/^[A-Z]+/, '')) - 1;

function themeColors(root) {
  const scheme = xml.find(root, 'clrScheme');
  const names = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  return names.map((name) => {
    const entry = nodes(kid(scheme, name))[0];
    return entry ? color.hex(entry.a.lastClr || entry.a.val) : null;
  });
}

function colorReader(theme) {
  return (node) => {
    if (!node) return null;
    if (node.a.rgb) return color.hex(node.a.rgb);
    if (node.a.theme !== undefined) return color.tint(theme[Number(node.a.theme)] || null, Number(node.a.tint) || 0);
    if (node.a.indexed !== undefined) return color.INDEXED[Number(node.a.indexed)] || null;
    return null;
  };
}

function readStyles(root, tone) {
  const formats = new Map(Object.entries(BUILTIN).map(([id, code]) => [Number(id), code]));
  for (const node of xml.findAll(kid(at(root, 'styleSheet'), 'numFmts'), 'numFmt')) formats.set(Number(node.a.numFmtId), node.a.formatCode);
  const sheet = kid(root, 'styleSheet');
  const fonts = kids(kid(sheet, 'fonts'), 'font').map((node) => ({
    b: on(kid(node, 'b')),
    i: on(kid(node, 'i')),
    s: on(kid(node, 'strike')),
    u: Boolean(kid(node, 'u')),
    c: tone(kid(node, 'color')),
    sz: Number(valueOf(kid(node, 'sz'))) || null,
  }));
  const fills = kids(kid(sheet, 'fills'), 'fill').map((node) => {
    const pattern = kid(node, 'patternFill');
    return pattern && pattern.a.patternType === 'solid' ? tone(kid(pattern, 'fgColor')) : null;
  });
  const base = fonts[0] || {};
  return kids(kid(sheet, 'cellXfs'), 'xf').map((node) => {
    const font = fonts[Number(node.a.fontId)] || {};
    const alignment = kid(node, 'alignment');
    const style = {};
    for (const key of ['b', 'i', 's', 'u']) if (font[key]) style[key] = true;
    if (font.c && font.c !== '000000') style.c = font.c;
    if (font.sz && base.sz && Math.abs(font.sz - base.sz) >= 1) style.sz = font.sz;
    const fill = fills[Number(node.a.fillId)];
    if (fill && fill !== 'ffffff') style.bg = fill;
    if (alignment) {
      const side = { center: 'center', right: 'right', left: 'left', centerContinuous: 'center' }[alignment.a.horizontal];
      if (side) style.al = side;
      if (['1', 'true'].includes(alignment.a.wrapText)) style.wrap = true;
    }
    return { style: Object.keys(style).length ? style : null, code: formats.get(Number(node.a.numFmtId)) || null };
  });
}

function readStrings(root) {
  return kids(kid(root, 'sst'), 'si').map((node) => {
    let text = '';
    for (const entry of nodes(node)) {
      if (entry.n === 't') text += xml.textOf(entry);
      else if (entry.n === 'r') text += xml.textOf(kid(entry, 't'));
    }
    return text;
  });
}

async function xlsx(pkg, { language = 'de' } = {}) {
  const top = await pkg.rels('');
  const main = [...top.values()].find((entry) => entry.type === 'officeDocument');
  const part = main && pkg.has(main.target) ? main.target : 'xl/workbook.xml';
  const root = await pkg.xml(part);
  if (!root) throw Object.assign(new Error('Keine Mappe'), { code: 'EOFFICE' });
  const rels = await pkg.rels(part);
  const read = async (type) => {
    const found = [...rels.values()].find((entry) => entry.type === type);
    return found ? pkg.xml(found.target) : null;
  };
  const tone = colorReader(themeColors(await read('theme')));
  const styles = readStyles(await read('styles'), tone);
  const strings = readStrings(await read('sharedStrings'));
  const workbook = kid(root, 'workbook');
  const properties = kid(workbook, 'workbookPr');
  const date1904 = Boolean(properties) && ['1', 'true'].includes(properties.a.date1904);
  const listed = kids(kid(workbook, 'sheets'), 'sheet').filter((node) => !node.a.state || node.a.state === 'visible');
  const sheets = [];
  let budget = MAX_CELLS;
  for (const entry of listed.slice(0, MAX_SHEETS)) {
    const relation = rels.get(entry.a['r:id']);
    if (!relation || relation.type !== 'worksheet') continue;
    const sheet = kid(await pkg.xml(relation.target), 'worksheet');
    if (!sheet) continue;
    const widths = [];
    const hidden = new Set();
    for (const node of kids(kid(sheet, 'cols'), 'col')) {
      for (let index = Number(node.a.min) - 1; index < Math.min(Number(node.a.max), MAX_COLS); index += 1) {
        if (['1', 'true'].includes(node.a.hidden)) hidden.add(index);
        else if (node.a.width) widths[index] = Math.round(Math.max(24, Math.min(600, Number(node.a.width) * 7 + 5)));
      }
    }
    const rows = [];
    let columns = 0;
    let truncated = false;
    let next = 0;
    for (const line of kids(kid(sheet, 'sheetData'), 'row')) {
      const index = line.a.r ? Number(line.a.r) - 1 : next;
      next = index + 1;
      if (index >= MAX_ROWS || budget <= 0) {
        truncated = true;
        break;
      }
      if (['1', 'true'].includes(line.a.hidden)) continue;
      const cells = [];
      let position = 0;
      for (const cell of kids(line, 'c')) {
        const column = cell.a.r ? columnOf(cell.a.r) : position;
        position = column + 1;
        if (column >= MAX_COLS) {
          truncated = true;
          break;
        }
        const { style, code } = styles[Number(cell.a.s)] || { style: null, code: null };
        const raw = kid(cell, 'v') ? xml.textOf(kid(cell, 'v')) : null;
        let text = '';
        let numeric = false;
        if (cell.a.t === 's') text = strings[Number(raw)] || '';
        else if (cell.a.t === 'inlineStr') text = xml.findAll(kid(cell, 'is'), 't').map(xml.textOf).join('');
        else if (cell.a.t === 'str') text = raw || '';
        else if (cell.a.t === 'b') text = raw === '1' ? (language === 'en' ? 'TRUE' : 'WAHR') : language === 'en' ? 'FALSE' : 'FALSCH';
        else if (cell.a.t === 'e') text = raw || '';
        else if (cell.a.t === 'd') text = raw || '';
        else if (raw !== null && raw !== '') {
          numeric = true;
          text = Number.isFinite(Number(raw)) ? formatNumber(Number(raw), code, { language, date1904 }) : raw;
        }
        if (!text && !style) continue;
        budget -= 1;
        columns = Math.max(columns, column + 1);
        cells.push([column, text.slice(0, 5000), ...(style || numeric ? [{ ...style, ...(numeric ? { n: 1 } : {}) }] : [])]);
      }
      if (cells.length || line.a.ht) rows.push([index, cells]);
    }
    const merges = kids(kid(sheet, 'mergeCells'), 'mergeCell')
      .map((node) => String(node.a.ref || '').split(':'))
      .filter((pair) => pair.length === 2)
      .map(([from, to]) => [rowOf(from), columnOf(from), rowOf(to), columnOf(to)])
      .filter((entry) => entry.every((value) => Number.isInteger(value) && value >= 0) && entry[1] < MAX_COLS && entry[0] < MAX_ROWS)
      .slice(0, 2000);
    for (const merge of merges) columns = Math.max(columns, Math.min(MAX_COLS, merge[3] + 1));
    sheets.push({
      name: entry.a.name || `${sheets.length + 1}`,
      cols: columns,
      widths: Array.from({ length: columns }, (unused, index) => (hidden.has(index) ? 0 : widths[index] || 72)),
      rows,
      merges,
      truncated,
    });
  }
  return { kind: 'sheets', sheets, truncated: listed.length > MAX_SHEETS };
}

module.exports = { xlsx };
