'use strict';

const { escapeHtml } = require('./format');

const DAV = 'DAV:';
const DECLARATION = '<?xml version="1.0" encoding="utf-8"?>';

const decode = (text) =>
  String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d{1,7});/g, (match, code) => (Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : ''))
    .replace(/&amp;/g, '&');

const TAG = /<(\/?)([A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const XMLNS = /xmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parse(text) {
  const root = { name: null, space: null, children: [], text: '' };
  const stack = [{ node: root, spaces: {} }];
  const source = String(text || '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');
  let last = 0;
  TAG.lastIndex = 0;
  for (let match = TAG.exec(source); match; match = TAG.exec(source)) {
    const [whole, closing, prefix, name, attributes, empty] = match;
    const top = stack[stack.length - 1];
    top.node.text += decode(source.slice(last, match.index));
    last = match.index + whole.length;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const spaces = { ...top.spaces };
    for (const [, key, double, single] of attributes.matchAll(XMLNS)) spaces[key || ''] = decode(double === undefined ? single : double);
    const node = { name, space: spaces[prefix ? prefix.slice(0, -1) : ''] || '', children: [], text: '' };
    top.node.children.push(node);
    if (!empty) {
      if (stack.length > 32) throw new Error('Zu tief verschachtelt');
      stack.push({ node, spaces });
    }
  }
  return root.children[0] || null;
}

const child = (node, name) => (node ? node.children.find((entry) => entry.name.toLowerCase() === name) : null);

function requested(text) {
  const root = parse(text);
  if (!root) return { mode: 'all', props: [] };
  if (child(root, 'propname')) return { mode: 'names', props: [] };
  const prop = child(root, 'prop');
  if (!prop) return { mode: 'all', props: [] };
  return { mode: 'some', props: prop.children.map(({ name, space }) => ({ name, space })) };
}

function patched(text) {
  const root = parse(text);
  if (!root) return [];
  return root.children
    .filter((entry) => ['set', 'remove'].includes(entry.name.toLowerCase()))
    .flatMap((entry) => (child(entry, 'prop') || { children: [] }).children.map(({ name, space }) => ({ name, space })));
}

function ownerOf(text) {
  const owner = child(parse(text), 'owner');
  if (!owner) return '';
  const href = child(owner, 'href');
  return (href ? href.text : owner.text).trim();
}

const blank = ({ name, space }) =>
  space === DAV ? `<D:${name}/>` : space ? `<x:${name} xmlns:x="${escapeHtml(space)}"/>` : `<${name} xmlns=""/>`;

function lockXml(lock, href) {
  return (
    '<D:activelock><D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope>' +
    `<D:depth>${lock.depth}</D:depth>${lock.owner ? `<D:owner>${escapeHtml(lock.owner)}</D:owner>` : ''}` +
    `<D:timeout>Second-${lock.seconds}</D:timeout><D:locktoken><D:href>${escapeHtml(lock.token)}</D:href></D:locktoken>` +
    `<D:lockroot><D:href>${escapeHtml(href)}</D:href></D:lockroot></D:activelock>`
  );
}

const propstat = (status, inner) => `<D:propstat><D:prop>${inner}</D:prop><D:status>HTTP/1.1 ${status}</D:status></D:propstat>`;

function response(href, props, wanted) {
  const known = Object.keys(props);
  const render = (name) => (props[name] === '' ? `<D:${name}/>` : `<D:${name}>${props[name]}</D:${name}>`);
  let body;
  if (wanted.mode === 'names') body = propstat('200 OK', known.map((name) => `<D:${name}/>`).join(''));
  else if (wanted.mode === 'all') body = propstat('200 OK', known.map(render).join(''));
  else {
    const found = wanted.props.filter(({ name, space }) => space === DAV && known.includes(name));
    const missing = wanted.props.filter((entry) => !found.includes(entry));
    body = `${found.length ? propstat('200 OK', found.map(({ name }) => render(name)).join('')) : ''}${
      missing.length ? propstat('404 Not Found', missing.map(blank).join('')) : ''
    }`;
  }
  return `<D:response><D:href>${escapeHtml(href)}</D:href>${body || propstat('200 OK', '')}</D:response>`;
}

const multistatus = (responses) => `${DECLARATION}\n<D:multistatus xmlns:D="DAV:">${responses.join('\n')}</D:multistatus>`;

const accepted = (href, props) =>
  multistatus([`<D:response><D:href>${escapeHtml(href)}</D:href>${propstat('200 OK', props.map(blank).join(''))}</D:response>`]);

const lockDiscovery = (lock, href) =>
  `${DECLARATION}\n<D:prop xmlns:D="DAV:"><D:lockdiscovery>${lockXml(lock, href)}</D:lockdiscovery></D:prop>`;

const errorXml = (condition) => `${DECLARATION}\n<D:error xmlns:D="DAV:"><D:${condition}/></D:error>`;

module.exports = { requested, patched, ownerOf, response, multistatus, accepted, lockXml, lockDiscovery, errorXml };
