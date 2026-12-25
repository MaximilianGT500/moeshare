'use strict';

const xml = require('./xml');
const color = require('./color');

const { kid, kids, nodes, at } = xml;
const MAX_BLOCKS = 8000;
const EMU_PER_PX = 9525;
const TWIPS_PER_PT = 20;

const on = (node) =>
  Boolean(node) && !['0', 'false', 'off', 'none'].includes(String(node.a.val === undefined ? '1' : node.a.val).toLowerCase());
const valueOf = (node) => (node ? node.a.val : undefined);

function runProps(node) {
  const props = {};
  if (!node) return props;
  for (const [name, key] of [
    ['b', 'b'],
    ['i', 'i'],
    ['strike', 's'],
    ['dstrike', 's'],
    ['caps', 'caps'],
    ['smallCaps', 'small'],
    ['vanish', 'hidden'],
  ]) {
    const found = kid(node, name);
    if (found) props[key] = on(found);
  }
  const underline = kid(node, 'u');
  if (underline) props.u = valueOf(underline) !== 'none';
  const tone = kid(node, 'color');
  if (tone) props.c = color.hex(valueOf(tone));
  const marker = kid(node, 'highlight');
  if (marker) props.hl = color.HIGHLIGHTS[String(valueOf(marker)).toLowerCase()] || null;
  const shading = kid(node, 'shd');
  if (shading && color.hex(shading.a.fill)) props.hl = color.hex(shading.a.fill);
  const size = Number(valueOf(kid(node, 'sz')));
  if (size > 0) props.sz = size / 2;
  const position = valueOf(kid(node, 'vertAlign'));
  if (position) props.va = position === 'superscript' ? 'sup' : position === 'subscript' ? 'sub' : null;
  const fonts = kid(node, 'rFonts');
  if (fonts && /mono|courier|consol|menlo/i.test(fonts.a.ascii || '')) props.mono = true;
  return props;
}

function paragraphProps(node) {
  const props = {};
  if (!node) return props;
  const align = valueOf(kid(node, 'jc'));
  if (align) props.al = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[align] || 'left';
  const indent = kid(node, 'ind');
  if (indent) {
    const left = Number(indent.a.left === undefined ? indent.a.start : indent.a.left);
    if (Number.isFinite(left)) props.ind = Math.max(0, Math.min(400, left / TWIPS_PER_PT));
  }
  const numbering = kid(node, 'numPr');
  if (numbering) {
    props.num = valueOf(kid(numbering, 'numId'));
    props.lvl = Number(valueOf(kid(numbering, 'ilvl'))) || 0;
  }
  const outline = kid(node, 'outlineLvl');
  if (outline) props.level = Number(valueOf(outline)) + 1;
  const shading = kid(node, 'shd');
  if (shading) props.bg = color.hex(shading.a.fill);
  if (on(kid(node, 'pageBreakBefore'))) props.brk = true;
  const spacing = kid(node, 'spacing');
  if (spacing) {
    if (Number.isFinite(Number(spacing.a.before))) props.before = Math.min(60, Number(spacing.a.before) / TWIPS_PER_PT);
    if (Number.isFinite(Number(spacing.a.after))) props.after = Math.min(60, Number(spacing.a.after) / TWIPS_PER_PT);
  }
  return props;
}

function readStyles(root) {
  const styles = new Map();
  const defaults = {
    run: runProps(xml.find(at(xml.find(root, 'docDefaults'), 'rPrDefault'), 'rPr')),
    paragraph: paragraphProps(xml.find(at(xml.find(root, 'docDefaults'), 'pPrDefault'), 'pPr')),
  };
  let normal = null;
  for (const node of xml.findAll(root, 'style')) {
    const name = String(valueOf(kid(node, 'name')) || '');
    const heading = /^(?:heading|überschrift) (\d)$/i.exec(name);
    styles.set(node.a.styleId, {
      base: valueOf(kid(node, 'basedOn')),
      run: runProps(kid(node, 'rPr')),
      paragraph: paragraphProps(kid(node, 'pPr')),
      heading: heading ? Number(heading[1]) : /^title$/i.test(name) ? 1 : null,
      title: /^title$/i.test(name),
      code: /code|html preformatted|source/i.test(name),
    });
    if (node.a.type === 'paragraph' && ['1', 'true'].includes(node.a.default)) normal = node.a.styleId;
  }
  const memo = new Map();
  const resolve = (id, depth = 0) => {
    if (!id || !styles.has(id) || depth > 12) return { run: {}, paragraph: {}, heading: null, title: false, code: false };
    if (memo.has(id)) return memo.get(id);
    const own = styles.get(id);
    const base = resolve(own.base, depth + 1);
    const merged = {
      run: { ...base.run, ...own.run },
      paragraph: { ...base.paragraph, ...own.paragraph },
      heading: own.heading || own.paragraph.level || base.heading,
      title: own.title || base.title,
      code: own.code || base.code,
    };
    memo.set(id, merged);
    return merged;
  };
  return { defaults, normal, resolve };
}

const roman = (value) => {
  let rest = value;
  let text = '';
  for (const [amount, sign] of [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ]) {
    while (rest >= amount) {
      text += sign;
      rest -= amount;
    }
  }
  return text;
};

const letters = (value) => {
  let rest = value;
  let text = '';
  while (rest > 0) {
    text = String.fromCharCode(97 + ((rest - 1) % 26)) + text;
    rest = Math.floor((rest - 1) / 26);
  }
  return text;
};

function counterText(value, format) {
  if (format === 'lowerLetter') return letters(value);
  if (format === 'upperLetter') return letters(value).toUpperCase();
  if (format === 'lowerRoman') return roman(value);
  if (format === 'upperRoman') return roman(value).toUpperCase();
  if (format === 'decimalZero') return String(value).padStart(2, '0');
  return String(value);
}

function readNumbering(root) {
  const abstracts = new Map();
  for (const node of xml.findAll(root, 'abstractNum')) {
    const levels = new Map();
    for (const level of kids(node, 'lvl')) {
      levels.set(Number(level.a.ilvl), {
        start: Number(valueOf(kid(level, 'start'))) || 1,
        format: valueOf(kid(level, 'numFmt')) || 'decimal',
        text: valueOf(kid(level, 'lvlText')) || '',
        indent: paragraphProps(kid(level, 'pPr')).ind,
      });
    }
    abstracts.set(node.a.abstractNumId, levels);
  }
  const lists = new Map();
  for (const node of xml.findAll(root, 'num')) {
    const levels = new Map(abstracts.get(valueOf(kid(node, 'abstractNumId'))) || []);
    for (const override of kids(node, 'lvlOverride')) {
      const start = Number(valueOf(kid(override, 'startOverride')));
      const index = Number(override.a.ilvl);
      if (start && levels.has(index)) levels.set(index, { ...levels.get(index), start });
    }
    lists.set(node.a.numId, { levels, counters: [], key: valueOf(kid(node, 'abstractNumId')) });
  }
  return (id, depth) => {
    const list = lists.get(id);
    const level = list && list.levels.get(depth);
    if (!level || level.format === 'none') return null;
    if (level.format === 'bullet') return { bullet: true, depth, indent: level.indent };
    list.counters[depth] = (list.counters[depth] === undefined ? level.start - 1 : list.counters[depth]) + 1;
    list.counters.length = depth + 1;
    const label = level.text.replace(/%(\d)/g, (match, digit) => {
      const index = Number(digit) - 1;
      const source = list.levels.get(index);
      const value = list.counters[index] === undefined ? (source ? source.start : 1) : list.counters[index];
      return counterText(value, source ? source.format : 'decimal');
    });
    return { bullet: false, label, depth, indent: level.indent };
  };
}

async function docx(pkg) {
  const top = await pkg.rels('');
  const main = [...top.values()].find((entry) => entry.type === 'officeDocument');
  const part = main && pkg.has(main.target) ? main.target : 'word/document.xml';
  const root = await pkg.xml(part);
  if (!root) throw Object.assign(new Error('Kein Dokument'), { code: 'EOFFICE' });
  const rels = await pkg.rels(part);
  const partOf = (type) => {
    const found = [...rels.values()].find((entry) => entry.type === type);
    return found && !found.external ? found.target : null;
  };
  const read = async (type) => {
    const name = partOf(type);
    return name ? pkg.xml(name) : null;
  };
  const styles = readStyles(await read('styles'));
  const numbering = readNumbering(await read('numbering'));
  const base = { sz: styles.defaults.run.sz || 10, ...styles.resolve(styles.normal).run };
  let count = 0;
  let truncated = false;
  const notes = [];

  const link = (id) => {
    const entry = rels.get(id);
    return entry && entry.external && /^(?:https?:|mailto:)/i.test(entry.target) ? entry.target : null;
  };

  function image(id, size, alt, target) {
    const entry = rels.get(id);
    const source = entry && !entry.external ? pkg.picture(entry.target) : null;
    if (source) target.push({ img: source, w: size.w || null, h: size.h || null, alt: alt || '' });
    else if (size.w > 20) target.push({ x: '🖼', c: '808080' });
  }

  function drawing(node, target) {
    for (const frame of nodes(node)) {
      const extent = kid(frame, 'extent');
      const size = extent ? { w: Math.round(Number(extent.a.cx) / EMU_PER_PX), h: Math.round(Number(extent.a.cy) / EMU_PER_PX) } : {};
      const details = kid(frame, 'docPr');
      const blip = xml.find(frame, 'blip');
      if (blip) image(blip.a['r:embed'] || blip.a.embed, size, details && (details.a.descr || details.a.title), target);
      for (const box of xml.findAll(frame, 'txbxContent')) {
        for (const paragraph of kids(box, 'p')) {
          inline(paragraph, {}, target);
          target.push({ x: '\n' });
        }
      }
    }
  }

  function push(target, text, props) {
    if (!text || props.hidden) return;
    const run = { x: props.caps ? text.toUpperCase() : text };
    for (const key of ['b', 'i', 'u', 's', 'va', 'mono', 'small']) if (props[key]) run[key] = props[key];
    if (props.c && props.c !== base.c && props.c !== '000000') run.c = props.c;
    if (props.hl && props.hl !== 'ffffff') run.hl = props.hl;
    if (props.sz && Math.abs(props.sz - base.sz) > 0.4) run.sz = props.sz;
    if (props.h) run.h = props.h;
    const last = target[target.length - 1];
    if (last && last.x !== undefined && run.x !== '\n') {
      const { x: before, ...a } = last;
      const { x: after, ...b } = run;
      if (JSON.stringify(a) === JSON.stringify(b)) {
        last.x = before + after;
        return;
      }
    }
    target.push(run);
  }

  function inline(node, inherited, target, state = { field: [] }) {
    for (const entry of nodes(node)) {
      if (entry.n === 'r') {
        const own = kid(entry, 'rPr');
        const style = own ? styles.resolve(valueOf(kid(own, 'rStyle'))).run : {};
        const props = { ...inherited, ...style, ...runProps(own) };
        const field = state.field[state.field.length - 1];
        if (field && field.href) props.h = field.href;
        for (const piece of nodes(entry)) {
          if (piece.n === 'fldChar') {
            if (piece.a.fldCharType === 'begin') state.field.push({ code: '', href: null, result: false });
            else if (piece.a.fldCharType === 'separate' && field) {
              field.result = true;
              const match = /HYPERLINK\s+"([^"]+)"/i.exec(field.code);
              if (match && /^(?:https?:|mailto:)/i.test(match[1])) field.href = match[1];
            } else if (piece.a.fldCharType === 'end') state.field.pop();
          } else if (piece.n === 'instrText') {
            if (field) field.code += xml.textOf(piece);
          } else if (field && !field.result) continue;
          else if (piece.n === 't') push(target, xml.textOf(piece), props);
          else if (piece.n === 'tab') push(target, '\t', props);
          else if (piece.n === 'br' || piece.n === 'cr') {
            if (piece.a.type === 'page') target.push({ page: true });
            else push(target, '\n', props);
          } else if (piece.n === 'noBreakHyphen') push(target, '‑', props);
          else if (piece.n === 'sym') push(target, '•', props);
          else if (piece.n === 'drawing') drawing(piece, target);
          else if (piece.n === 'AlternateContent') {
            const shape = xml.find(kid(piece, 'Choice') || piece, 'drawing');
            if (shape) drawing(shape, target);
          } else if (piece.n === 'pict' || piece.n === 'object') {
            const data = xml.find(piece, 'imagedata');
            if (data) image(data.a['r:id'], {}, data.a.title, target);
          } else if (piece.n === 'footnoteReference' || piece.n === 'endnoteReference') {
            notes.push({ kind: piece.n === 'footnoteReference' ? 'footnotes' : 'endnotes', id: piece.a.id });
            push(target, String(notes.length), { va: 'sup' });
          }
        }
      } else if (entry.n === 'hyperlink') {
        const href = link(entry.a['r:id']);
        inline(entry, href ? { ...inherited, h: href } : inherited, target, state);
      } else if (entry.n === 'fldSimple') {
        const match = /HYPERLINK\s+"([^"]+)"/i.exec(entry.a.instr || '');
        inline(entry, match && /^https?:/i.test(match[1]) ? { ...inherited, h: match[1] } : inherited, target, state);
      } else if (['ins', 'smartTag', 'sdtContent', 'moveTo', 'bdo', 'dir'].includes(entry.n)) inline(entry, inherited, target, state);
      else if (entry.n === 'sdt') inline(kid(entry, 'sdtContent'), inherited, target, state);
      else if (entry.n === 'oMath' || entry.n === 'oMathPara') push(target, xml.textOf(entry), { ...inherited, i: true });
    }
  }

  function paragraph(node, blocks) {
    const own = kid(node, 'pPr');
    const style = styles.resolve(valueOf(kid(own, 'pStyle')) || styles.normal);
    const props = { ...styles.defaults.paragraph, ...style.paragraph, ...paragraphProps(own) };
    const runs = [];
    inline(node, { ...styles.defaults.run, ...style.run }, runs);
    if (props.brk && blocks.length) blocks.push({ t: 'page' });
    const heading = style.heading || props.level || null;
    const block = { t: heading && heading <= 6 ? 'h' : 'p', r: [] };
    if (block.t === 'h') block.l = heading;
    if (style.title) block.title = true;
    if (style.code) block.code = true;
    if (props.al && props.al !== 'left') block.al = props.al;
    if (props.bg && props.bg !== 'ffffff') block.bg = props.bg;
    if (props.num && props.num !== '0') {
      const item = numbering(props.num, props.lvl || 0);
      if (item) {
        block.li = { d: item.depth, ...(item.bullet ? {} : { n: item.label }) };
      }
    } else if (props.ind) block.ind = Math.round(props.ind);
    let current = block;
    for (const run of runs) {
      if (run.page) {
        if (current.r.length) blocks.push(current);
        blocks.push({ t: 'page' });
        current = { ...block, r: [] };
      } else current.r.push(run);
    }
    blocks.push(current);
    count += 1;
  }

  function table(node, blocks) {
    const widths = kids(kid(node, 'tblGrid'), 'gridCol').map((entry) => Number(entry.a.w) || 0);
    const total = widths.reduce((sum, value) => sum + value, 0);
    const rows = [];
    const open = new Map();
    const lines = nodes(node).flatMap((entry) => (entry.n === 'tr' ? [entry] : entry.n === 'sdt' ? xml.findAll(entry, 'tr') : []));
    for (const line of lines) {
      const cells = [];
      let column = 0;
      const list = nodes(line).flatMap((entry) => (entry.n === 'tc' ? [entry] : entry.n === 'sdt' ? xml.findAll(entry, 'tc') : []));
      for (const cell of list) {
        const props = kid(cell, 'tcPr');
        const span = Math.max(1, Math.min(60, Number(valueOf(kid(props, 'gridSpan'))) || 1));
        const merge = kid(props, 'vMerge');
        if (merge && valueOf(merge) !== 'restart' && open.has(column)) {
          open.get(column).rs = (open.get(column).rs || 1) + 1;
          column += span;
          continue;
        }
        const inner = [];
        content(cell, inner);
        const entry = { c: inner };
        if (span > 1) entry.cs = span;
        const background = color.hex((kid(props, 'shd') || { a: {} }).a.fill);
        if (background && background !== 'ffffff') entry.bg = background;
        if (merge) open.set(column, entry);
        else open.delete(column);
        cells.push(entry);
        column += span;
      }
      rows.push(cells);
      count += 1;
      if (count > MAX_BLOCKS) {
        truncated = true;
        break;
      }
    }
    blocks.push({ t: 'table', rows, ...(total ? { w: widths.map((value) => Math.round((value / total) * 1000) / 10) } : {}) });
  }

  function content(node, blocks) {
    for (const entry of nodes(node)) {
      if (count > MAX_BLOCKS) {
        truncated = true;
        return;
      }
      if (entry.n === 'p') paragraph(entry, blocks);
      else if (entry.n === 'tbl') table(entry, blocks);
      else if (entry.n === 'sdt') content(kid(entry, 'sdtContent'), blocks);
      else if (['ins', 'moveTo', 'customXml'].includes(entry.n)) content(entry, blocks);
    }
  }

  const blocks = [];
  const body = xml.find(root, 'body');
  content(body, blocks);
  if (notes.length) {
    const sources = { footnotes: await read('footnotes'), endnotes: await read('endnotes') };
    blocks.push({ t: 'hr' });
    for (const [index, note] of notes.slice(0, 500).entries()) {
      const source = xml
        .findAll(sources[note.kind], note.kind === 'footnotes' ? 'footnote' : 'endnote')
        .find((entry) => entry.a.id === note.id);
      const inner = [];
      if (source) content(source, inner);
      if (inner.length) blocks.push({ ...inner[0], note: index + 1 }, ...inner.slice(1));
    }
  }
  const page = xml.find(body, 'pgSz');
  return {
    kind: 'document',
    size: base.sz,
    width: page ? Math.round(Number(page.a.w) / TWIPS_PER_PT) : 595,
    blocks,
    truncated,
  };
}

module.exports = { docx, on, valueOf };
