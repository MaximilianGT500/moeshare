'use strict';

const xml = require('./xml');
const color = require('./color');

const { kid, kids, nodes, at } = xml;
const MAX_SLIDES = 400;
const SHAPES = new Set(['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp']);

const round = (value) => Math.round(value * 100) / 100;

function themeOf(root) {
  const scheme = xml.find(root, 'clrScheme');
  const colors = {};
  for (const node of nodes(scheme)) {
    const entry = nodes(node)[0];
    if (entry) colors[node.n] = color.hex(entry.a.lastClr || entry.a.val);
  }
  return colors;
}

const mapOf = (node) => ({
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
  ...(node ? Object.fromEntries(Object.entries(node.a).filter(([key]) => !key.includes(':'))) : {}),
});

function colorIn(node, context) {
  if (!node) return null;
  for (const entry of nodes(node)) {
    let value = null;
    if (entry.n === 'srgbClr') value = color.hex(entry.a.val);
    else if (entry.n === 'sysClr') value = color.hex(entry.a.lastClr);
    else if (entry.n === 'prstClr') value = color.PRESETS[String(entry.a.val).toLowerCase()] || null;
    else if (entry.n === 'schemeClr') value = context.theme[context.map[entry.a.val] || entry.a.val] || context.placeholder || null;
    else continue;
    if (!value) return null;
    let mod = 1;
    let off = 0;
    let alpha = 1;
    for (const change of nodes(entry)) {
      const amount = Number(change.a.val) / 100000;
      if (change.n === 'lumMod') mod = amount;
      else if (change.n === 'lumOff') off = amount;
      else if (change.n === 'shade') value = color.shade(value, amount);
      else if (change.n === 'tint') value = color.lighten(value, amount);
      else if (change.n === 'alpha') alpha = amount;
    }
    if (mod !== 1 || off) value = color.luminance(value, mod, off);
    return alpha < 0.05
      ? null
      : alpha < 1
        ? `${value}${Math.round(alpha * 255)
            .toString(16)
            .padStart(2, '0')}`
        : value;
  }
  return null;
}

function fillOf(node, context) {
  if (!node) return undefined;
  if (kid(node, 'noFill')) return null;
  const solid = kid(node, 'solidFill');
  if (solid) return colorIn(solid, context);
  const gradient = kid(node, 'gradFill');
  if (gradient) {
    const stops = kids(kid(gradient, 'gsLst'), 'gs')
      .map((stop) => [Number(stop.a.pos) / 1000, colorIn(stop, context)])
      .filter(([, value]) => value)
      .sort((a, b) => a[0] - b[0]);
    const angle = Number((kid(gradient, 'lin') || { a: {} }).a.ang) / 60000 || 0;
    return stops.length > 1 ? { g: stops, a: Math.round(angle + 90) } : stops.length ? stops[0][1] : null;
  }
  return undefined;
}

const LEVEL_TAGS = ['lvl1pPr', 'lvl2pPr', 'lvl3pPr', 'lvl4pPr', 'lvl5pPr', 'lvl6pPr', 'lvl7pPr', 'lvl8pPr', 'lvl9pPr'];

function charProps(node, context) {
  const props = {};
  if (!node) return props;
  if (node.a.sz) props.sz = Number(node.a.sz) / 100;
  if (node.a.b !== undefined) props.b = ['1', 'true'].includes(node.a.b);
  if (node.a.i !== undefined) props.i = ['1', 'true'].includes(node.a.i);
  if (node.a.u !== undefined) props.u = node.a.u !== 'none';
  if (node.a.strike !== undefined) props.s = node.a.strike !== 'noStrike';
  if (node.a.cap === 'all') props.caps = true;
  if (Number(node.a.baseline) > 0) props.va = 'sup';
  if (Number(node.a.baseline) < 0) props.va = 'sub';
  const tone = fillOf(node, context);
  if (typeof tone === 'string') props.c = tone.slice(0, 6);
  else if (tone && tone.g) props.c = tone.g[0][1].slice(0, 6);
  return props;
}

function levelProps(node, context) {
  const props = {};
  if (!node) return props;
  if (node.a.algn) props.al = { ctr: 'center', r: 'right', just: 'justify', l: 'left' }[node.a.algn] || 'left';
  if (node.a.marL !== undefined) props.ml = Number(node.a.marL);
  if (node.a.indent !== undefined) props.in = Number(node.a.indent);
  if (kid(node, 'buNone')) props.bu = null;
  const char = kid(node, 'buChar');
  if (char) props.bu = /^[•▪■●○◦–—\-*»›‣✓]$/.test(char.a.char || '') ? char.a.char : '•';
  const auto = kid(node, 'buAutoNum');
  if (auto) props.bu = `#${auto.a.type || 'arabicPeriod'}`;
  const spacing = at(node, 'lnSpc', 'spcPct');
  if (spacing) props.ls = Number(spacing.a.val) / 100000;
  const before = at(node, 'spcBef', 'spcPts');
  if (before) props.sb = Number(before.a.val) / 100;
  return { ...props, run: charProps(kid(node, 'defRPr'), context) };
}

const levelsOf = (node, context) => LEVEL_TAGS.map((tag) => levelProps(kid(node, tag), context));

function mergeLevels(...lists) {
  return LEVEL_TAGS.map((unused, index) => {
    const result = { run: {} };
    for (const list of lists) {
      if (!list || !list[index]) continue;
      const { run, ...rest } = list[index];
      Object.assign(result, rest);
      Object.assign(result.run, run);
    }
    return result;
  });
}

const placeholderOf = (shape) => {
  const node = xml.find(
    nodes(shape).find((entry) => /^nv/.test(entry.n)),
    'ph'
  );
  return node ? { type: node.a.type || 'body', idx: node.a.idx || null } : null;
};

const alike = (a, b) =>
  a === b ||
  (['title', 'ctrTitle'].includes(a) && ['title', 'ctrTitle'].includes(b)) ||
  (['body', 'subTitle', 'obj'].includes(a) && ['body', 'obj', 'subTitle'].includes(b));

function findPlaceholder(tree, wanted) {
  if (!tree || !wanted) return null;
  const list = xml.findAll(tree, 'sp').filter((shape) => placeholderOf(shape));
  return (
    list.find((shape) => wanted.idx !== null && placeholderOf(shape).idx === wanted.idx) ||
    list.find((shape) => alike(placeholderOf(shape).type, wanted.type)) ||
    null
  );
}

function frameOf(node) {
  const transform = node ? xml.find(kid(node, 'spPr') || node, 'xfrm') || kid(node, 'xfrm') : null;
  const off = kid(transform, 'off');
  const ext = kid(transform, 'ext');
  if (!off || !ext) return null;
  return {
    x: Number(off.a.x) || 0,
    y: Number(off.a.y) || 0,
    w: Number(ext.a.cx) || 0,
    h: Number(ext.a.cy) || 0,
    rot: Math.round((Number(transform.a.rot) || 0) / 60000),
    flip: ['1', 'true'].includes(transform.a.flipH),
  };
}

const NUMBERS = {
  arabicPeriod: (value) => `${value}.`,
  arabicParenR: (value) => `${value})`,
  arabicPlain: (value) => `${value}`,
  alphaLcPeriod: (value) => `${String.fromCharCode(96 + (((value - 1) % 26) + 1))}.`,
  alphaUcPeriod: (value) => `${String.fromCharCode(64 + (((value - 1) % 26) + 1))}.`,
  alphaLcParenR: (value) => `${String.fromCharCode(96 + (((value - 1) % 26) + 1))})`,
};

async function pptx(pkg) {
  const top = await pkg.rels('');
  const main = [...top.values()].find((entry) => entry.type === 'officeDocument');
  const part = main && pkg.has(main.target) ? main.target : 'ppt/presentation.xml';
  const root = await pkg.xml(part);
  if (!root) throw Object.assign(new Error('Keine Präsentation'), { code: 'EOFFICE' });
  const rels = await pkg.rels(part);
  const deck = kid(root, 'presentation');
  const dimensions = kid(deck, 'sldSz');
  const width = Number(dimensions && dimensions.a.cx) || 9144000;
  const height = Number(dimensions && dimensions.a.cy) || 6858000;
  const points = height / 12700;
  const list = kids(kid(deck, 'sldIdLst'), 'sldId');
  const cache = new Map();

  async function layer(name) {
    if (!name) return null;
    if (!cache.has(name)) cache.set(name, { name, root: await pkg.xml(name), rels: await pkg.rels(name) });
    return cache.get(name);
  }
  const related = (entry, type) => {
    const found = entry ? [...entry.rels.values()].find((relation) => relation.type === type) : null;
    return found && !found.external ? found.target : null;
  };

  function paragraphs(body, levels, context, relations) {
    const result = [];
    const counters = [];
    for (const node of kids(body, 'p')) {
      const props = kid(node, 'pPr');
      const depth = Math.min(8, Number(props && props.a.lvl) || 0);
      const own = levelProps(props, context);
      const { run: base, ...level } = { ...levels[depth], ...own, run: { ...levels[depth].run, ...own.run } };
      const runs = [];
      for (const entry of nodes(node)) {
        if (!['r', 'br', 'fld'].includes(entry.n)) continue;
        const details = kid(entry, 'rPr');
        const style = { ...base, ...charProps(details, context) };
        const text = entry.n === 'br' ? '\n' : xml.textOf(kid(entry, 't'));
        if (!text) continue;
        const run = { x: style.caps ? text.toUpperCase() : text };
        for (const key of ['b', 'i', 'u', 's', 'va', 'c']) if (style[key]) run[key] = style[key];
        run.sz = round(((style.sz || 18) / points) * 100);
        const link = kid(details, 'hlinkClick');
        const target = link ? relations.get(link.a['r:id']) : null;
        if (target && target.external && /^(?:https?:|mailto:)/i.test(target.target)) run.h = target.target;
        runs.push(run);
      }
      const block = { r: runs };
      if (!runs.length) {
        const end = charProps(kid(node, 'endParaRPr'), context);
        block.sz = round(((end.sz || base.sz || 18) / points) * 100);
      }
      if (level.al && level.al !== 'left') block.al = level.al;
      if (level.ls) block.ls = level.ls;
      if (level.sb) block.sb = round((level.sb / points) * 100);
      if (level.bu && runs.length) {
        if (level.bu.startsWith('#')) {
          counters[depth] = (counters[depth] || 0) + 1;
          block.bu = (NUMBERS[level.bu.slice(1)] || NUMBERS.arabicPeriod)(counters[depth]);
        } else block.bu = level.bu;
      }
      counters.length = depth + 1;
      if (level.ml) block.ml = round((level.ml / width) * 100);
      if (level.in) block.in = round((level.in / width) * 100);
      result.push(block);
    }
    return result;
  }

  function shapesIn(tree, context, { inherited = false } = {}) {
    const found = [];
    const place = (frame, group) => {
      if (!frame) return null;
      const { x, y, w, h } = group
        ? {
            x: group.x + (frame.x - group.cx) * group.sx,
            y: group.y + (frame.y - group.cy) * group.sy,
            w: frame.w * group.sx,
            h: frame.h * group.sy,
          }
        : frame;
      return {
        x: round((x / width) * 100),
        y: round((y / height) * 100),
        w: round((w / width) * 100),
        h: round((h / height) * 100),
        ...(frame.rot ? { rot: frame.rot } : {}),
      };
    };
    const walk = (parent, group) => {
      for (const raw of nodes(parent)) {
        const node =
          raw.n === 'AlternateContent' ? nodes(kid(raw, 'Choice') || kid(raw, 'Fallback')).find((entry) => SHAPES.has(entry.n)) : raw;
        if (!node || !SHAPES.has(node.n)) continue;
        const holder = placeholderOf(node);
        if (inherited && holder) continue;
        if (node.n === 'grpSp') {
          const transform = at(node, 'grpSpPr', 'xfrm');
          const [off, ext, childOff, childExt] = ['off', 'ext', 'chOff', 'chExt'].map((name) => kid(transform, name));
          if (!off || !ext || !childOff || !childExt) {
            walk(node, group);
            continue;
          }
          const outer = group || { x: 0, y: 0, cx: 0, cy: 0, sx: 1, sy: 1 };
          const sx = (Number(ext.a.cx) || 0) / (Number(childExt.a.cx) || 1);
          const sy = (Number(ext.a.cy) || 0) / (Number(childExt.a.cy) || 1);
          walk(node, {
            x: outer.x + ((Number(off.a.x) || 0) - outer.cx) * outer.sx,
            y: outer.y + ((Number(off.a.y) || 0) - outer.cy) * outer.sy,
            cx: Number(childOff.a.x) || 0,
            cy: Number(childOff.a.y) || 0,
            sx: sx * outer.sx,
            sy: sy * outer.sy,
          });
          continue;
        }
        const templates = holder
          ? [
              findPlaceholder(context.master && context.master.root, holder),
              findPlaceholder(context.layout && context.layout.root, holder),
            ].filter(Boolean)
          : [];
        const frame = frameOf(node) || templates.map(frameOf).reverse().find(Boolean);
        const box = place(frame, group);
        if (!box) continue;
        const style = kid(node, 'spPr');
        if (node.n === 'pic') {
          const blip = xml.find(node, 'blip');
          const relation = blip ? context.rels.get(blip.a['r:embed']) : null;
          const source = relation && !relation.external ? pkg.picture(relation.target) : null;
          const crop = xml.find(node, 'srcRect');
          const name = xml.find(node, 'cNvPr');
          if (source) {
            const shape = { t: 'img', ...box, src: source, alt: (name && (name.a.descr || name.a.name)) || '' };
            if (crop && ['l', 't', 'r', 'b'].some((side) => Number(crop.a[side]))) {
              shape.crop = ['l', 't', 'r', 'b'].map((side) => round((Number(crop.a[side]) || 0) / 1000));
            }
            found.push(shape);
          }
          continue;
        }
        if (node.n === 'graphicFrame') {
          const table = xml.find(node, 'tbl');
          if (table) {
            const grid = kids(kid(table, 'tblGrid'), 'gridCol').map((entry) => Number(entry.a.w) || 1);
            const total = grid.reduce((sum, value) => sum + value, 0) || 1;
            const levels = mergeLevels(context.other);
            const look = kid(table, 'tblPr');
            const accent = context.theme.accent1;
            const styled = look && kid(look, 'tableStyleId') && accent;
            found.push({
              t: 'table',
              ...box,
              ...(styled && ['1', 'true'].includes(look.a.firstRow) ? { head: accent } : {}),
              ...(styled && ['1', 'true'].includes(look.a.bandRow) ? { band: color.lighten(accent, 0.2) } : {}),
              w2: grid.map((value) => round((value / total) * 100)),
              rows: kids(table, 'tr').map((line) =>
                kids(line, 'tc')
                  .filter((cell) => !cell.a.hMerge && !cell.a.vMerge)
                  .map((cell) => ({
                    p: paragraphs(kid(cell, 'txBody'), levels, context, context.rels),
                    ...(Number(cell.a.gridSpan) > 1 ? { cs: Number(cell.a.gridSpan) } : {}),
                    ...(Number(cell.a.rowSpan) > 1 ? { rs: Number(cell.a.rowSpan) } : {}),
                    ...(typeof fillOf(kid(cell, 'tcPr'), context) === 'string' ? { bg: fillOf(kid(cell, 'tcPr'), context) } : {}),
                  }))
              ),
            });
          } else found.push({ t: 'box', ...box, note: 'chart' });
          continue;
        }
        const body = kid(node, 'txBody');
        const reference = kid(node, 'style');
        const geometry = kid(style, 'prstGeom');
        const own = fillOf(style, context);
        const inheritedFill = templates
          .map((entry) => fillOf(kid(entry, 'spPr'), context))
          .reverse()
          .find((value) => value !== undefined);
        const fill =
          own !== undefined
            ? own
            : inheritedFill !== undefined
              ? inheritedFill
              : reference
                ? colorIn(kid(reference, 'fillRef'), context)
                : null;
        const line = kid(style, 'ln');
        const stroke = line
          ? fillOf(line, context)
          : reference && Number((kid(reference, 'lnRef') || { a: {} }).a.idx) > 0
            ? colorIn(kid(reference, 'lnRef'), context)
            : null;
        const kind = holder ? holder.type : null;
        const inheritedLevels = kind
          ? ['title', 'ctrTitle'].includes(kind)
            ? context.title
            : ['dt', 'ftr', 'sldNum'].includes(kind)
              ? context.other
              : context.body
          : context.other;
        const fontColor = reference ? colorIn(kid(reference, 'fontRef'), context) : null;
        const levels = mergeLevels(
          inheritedLevels,
          ...templates.map((entry) => levelsOf(at(entry, 'txBody', 'lstStyle'), context)),
          fontColor ? LEVEL_TAGS.map(() => ({ run: { c: fontColor.slice(0, 6) } })) : null,
          levelsOf(kid(body, 'lstStyle'), context)
        );
        const settings = [...templates.map((entry) => at(entry, 'txBody', 'bodyPr')), kid(body, 'bodyPr')].filter(Boolean);
        const setting = (name) =>
          settings
            .map((entry) => entry.a[name])
            .filter((value) => value !== undefined)
            .pop();
        const text = body ? paragraphs(body, levels, context, context.rels) : [];
        const filled = text.some((entry) => entry.r.length);
        if (!filled && !fill && !stroke) continue;
        const shape = { t: 'box', ...box };
        if (fill) shape.fill = fill;
        if (typeof stroke === 'string') shape.line = [stroke, round(Math.max(0.05, ((Number(line && line.a.w) || 9525) / height) * 100))];
        if (geometry && geometry.a.prst !== 'rect') shape.geo = geometry.a.prst;
        if (kind) shape.ph = ['title', 'ctrTitle'].includes(kind) ? 'title' : kind;
        if (filled) {
          shape.p = text;
          const anchor = setting('anchor');
          if (anchor) shape.va = { ctr: 'center', b: 'bottom', t: 'top' }[anchor] || 'top';
          const inset = ['lIns', 'tIns', 'rIns', 'bIns'].map((name, index) => {
            const value = setting(name);
            const amount = value === undefined ? (index % 2 ? 45720 : 91440) : Number(value);
            return round((amount / width) * 100);
          });
          shape.pad = inset;
          const shrink = settings
            .map((entry) => kid(entry, 'normAutofit'))
            .filter(Boolean)
            .pop();
          if (shrink && Number(shrink.a.fontScale)) shape.fs = round(Number(shrink.a.fontScale) / 100000);
        }
        found.push(shape);
      }
    };
    walk(tree, null);
    return found;
  }

  const slides = [];
  for (const item of list.slice(0, MAX_SLIDES)) {
    const relation = rels.get(item.a['r:id']);
    if (!relation) continue;
    const slide = await layer(relation.target);
    if (!slide || !slide.root) continue;
    const layout = await layer(related(slide, 'slideLayout'));
    const master = await layer(related(layout, 'slideMaster'));
    const theme = await layer(related(master, 'theme'));
    const context = { theme: themeOf(theme && theme.root), map: mapOf(xml.find(master && master.root, 'clrMap')), layout, master };
    const styles = xml.find(master && master.root, 'txStyles');
    context.title = levelsOf(kid(styles, 'titleStyle'), context);
    context.body = levelsOf(kid(styles, 'bodyStyle'), context);
    context.other = mergeLevels(levelsOf(xml.find(root, 'defaultTextStyle'), context), levelsOf(kid(styles, 'otherStyle'), context));
    const treeOf = (entry) => at(nodes(entry && entry.root)[0], 'cSld', 'spTree');
    const shapes = [];
    const showMaster = (entry) => entry && nodes(entry.root)[0] && nodes(entry.root)[0].a.showMasterSp !== '0';
    if (showMaster(slide)) {
      if (showMaster(layout) && master) shapes.push(...shapesIn(treeOf(master), { ...context, rels: master.rels }, { inherited: true }));
      if (layout) shapes.push(...shapesIn(treeOf(layout), { ...context, rels: layout.rels }, { inherited: true }));
    }
    shapes.push(...shapesIn(treeOf(slide), { ...context, rels: slide.rels }));
    let background = null;
    for (const entry of [slide, layout, master]) {
      const node = at(nodes(entry && entry.root)[0], 'cSld', 'bg');
      if (!node) continue;
      const props = kid(node, 'bgPr');
      const picture = xml.find(props, 'blip');
      const source = picture ? entry.rels.get(picture.a['r:embed']) : null;
      const image = source ? pkg.picture(source.target) : null;
      const fill = props ? fillOf(props, context) : colorIn(kid(node, 'bgRef'), context);
      background = image ? { img: image } : fill || null;
      break;
    }
    const notesPart = related(slide, 'notesSlide');
    let notes = '';
    if (notesPart) {
      const page = await pkg.xml(notesPart);
      const holder = xml.findAll(page, 'sp').find((shape) => (placeholderOf(shape) || {}).type === 'body');
      notes = holder
        ? kids(kid(holder, 'txBody'), 'p')
            .map((entry) => xml.findAll(entry, 't').map(xml.textOf).join(''))
            .join('\n')
            .trim()
        : '';
    }
    const heading = shapes.find((shape) => shape.ph === 'title' && shape.p);
    slides.push({
      title: heading
        ? heading.p
            .map((entry) => entry.r.map((run) => run.x).join(''))
            .join(' ')
            .trim()
            .slice(0, 200)
        : '',
      bg: background,
      shapes,
      ...(notes ? { notes: notes.slice(0, 5000) } : {}),
      ...(nodes(slide.root)[0] && nodes(slide.root)[0].a.show === '0' ? { hidden: true } : {}),
    });
  }
  return { kind: 'slides', ratio: round(width / height), slides, truncated: list.length > MAX_SLIDES };
}

module.exports = { pptx };
