'use strict';

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

const decode = (text) =>
  text.indexOf('&') === -1
    ? text
    : text.replace(/&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|(\w+));/g, (match, hex, decimal, name) => {
        if (name) return ENTITIES[name] || match;
        const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      });

const local = (name) => {
  const at = name.indexOf(':');
  return at === -1 ? name : name.slice(at + 1);
};

const ATTRIBUTE = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function attributesOf(text) {
  const result = {};
  ATTRIBUTE.lastIndex = 0;
  for (let match = ATTRIBUTE.exec(text); match; match = ATTRIBUTE.exec(text)) {
    const value = decode(match[2] === undefined ? match[3] : match[2]);
    result[match[1]] = value;
    const short = local(match[1]);
    if (!(short in result)) result[short] = value;
  }
  return result;
}

const EMPTY = Object.freeze({});

function parse(source) {
  const text = String(source || '');
  const root = { n: '', a: EMPTY, c: [] };
  const stack = [root];
  let at = 0;
  const { length } = text;
  while (at < length) {
    const open = text.indexOf('<', at);
    if (open === -1) break;
    const top = stack[stack.length - 1];
    if (open > at) top.c.push(decode(text.slice(at, open)));
    const next = text.charCodeAt(open + 1);
    if (next === 0x21) {
      if (text.startsWith('<!--', open)) {
        const end = text.indexOf('-->', open + 4);
        at = end === -1 ? length : end + 3;
      } else if (text.startsWith('<![CDATA[', open)) {
        const end = text.indexOf(']]>', open + 9);
        top.c.push(text.slice(open + 9, end === -1 ? length : end));
        at = end === -1 ? length : end + 3;
      } else {
        const end = text.indexOf('>', open);
        at = end === -1 ? length : end + 1;
      }
      continue;
    }
    if (next === 0x3f) {
      const end = text.indexOf('?>', open);
      at = end === -1 ? length : end + 2;
      continue;
    }
    let close = text.indexOf('>', open);
    if (close === -1) break;
    if (next === 0x2f) {
      if (stack.length > 1) stack.pop();
      at = close + 1;
      continue;
    }
    let tag = text.slice(open + 1, close);
    while ((tag.split('"').length - 1) % 2) {
      close = text.indexOf('>', close + 1);
      if (close === -1) return root;
      tag = text.slice(open + 1, close);
    }
    const empty = tag.charCodeAt(tag.length - 1) === 0x2f;
    if (empty) tag = tag.slice(0, -1);
    const space = tag.search(/\s/);
    const name = space === -1 ? tag : tag.slice(0, space);
    const node = { n: local(name), p: name, a: space === -1 ? EMPTY : attributesOf(tag.slice(space)), c: [] };
    top.c.push(node);
    if (!empty) {
      if (stack.length > 400) throw new Error('Zu tief verschachtelt');
      stack.push(node);
    }
    at = close + 1;
  }
  return root;
}

const nodes = (node) => (node ? node.c.filter((entry) => typeof entry !== 'string') : []);
const kids = (node, name) => (node ? node.c.filter((entry) => typeof entry !== 'string' && entry.n === name) : []);
const kid = (node, name) => (node ? node.c.find((entry) => typeof entry !== 'string' && entry.n === name) || null : null);
const at = (node, ...names) => names.reduce((current, name) => kid(current, name), node);

function textOf(node) {
  if (!node) return '';
  let result = '';
  for (const entry of node.c) result += typeof entry === 'string' ? entry : textOf(entry);
  return result;
}

function find(node, name) {
  for (const entry of nodes(node)) {
    if (entry.n === name) return entry;
    const inner = find(entry, name);
    if (inner) return inner;
  }
  return null;
}

function findAll(node, name, found = []) {
  for (const entry of nodes(node)) {
    if (entry.n === name) found.push(entry);
    else findAll(entry, name, found);
  }
  return found;
}

module.exports = { parse, nodes, kids, kid, at, textOf, find, findAll };
