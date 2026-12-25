'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const mime = require('mime-types');
const config = require('../config');
const xml = require('../lib/davXml');
const logger = require('../lib/logger');
const { escapeHtml } = require('../lib/format');
const { tr } = require('../lib/i18n');
const { HttpError, forbidden, notFound } = require('../lib/errors');
const { tokenLogin, may } = require('../middleware/basicAuth');
const domains = require('../services/domainService');
const settings = require('../services/settingsService');
const storage = require('../services/storageService');
const dav = require('../services/davService');

const log = logger.scope('netzlaufwerk');
const router = express.Router({ caseSensitive: true });

const METHODS = 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, MOVE, COPY, LOCK, UNLOCK';
const BODY_LIMIT = 128 * 1024;
const SCOPES = { GET: 'read', HEAD: 'read', PROPFIND: 'read', DELETE: 'delete' };

const collection = (node) => ['root', 'files', 'albums', 'month', 'album'].includes(node.kind);
const hrefOf = (segments, folder) => {
  const joined = segments.map((segment) => encodeURIComponent(segment)).join('/');
  return `/dav/${joined}${folder && joined ? '/' : ''}`;
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= BODY_LIMIT) chunks.push(chunk);
    });
    req.on('end', () =>
      size > BODY_LIMIT ? reject(new HttpError(413, 'Die Anfrage ist zu groß.')) : resolve(Buffer.concat(chunks).toString('utf8'))
    );
    req.on('error', reject);
  });
}

const etagOf = (record) => `"${record.id}-${Number(record.version) || 1}-${Number(record.size_bytes) || 0}"`;
const modifiedOf = (node) => {
  if (node.record) return Number(node.record.version_at || node.record.created_at) || 0;
  if (node.album) return Number(node.album.updated_at) || 0;
  return Number(node.at) || 0;
};
const typeOfNode = (node) => mime.lookup(node.name) || 'application/octet-stream';
const sizeOf = (node) => (node.record ? Number(node.record.size_bytes) || 0 : node.size || 0);

async function propsOf(user, node, space) {
  const modified = new Date(modifiedOf(node) || Date.now());
  const created = new Date(
    (node.record && Number(node.record.created_at)) || (node.album && Number(node.album.created_at)) || modified.getTime()
  );
  const props = {
    displayname: escapeHtml(node.name || settings.get('site.title')),
    creationdate: created.toISOString().replace(/\.\d+Z$/, 'Z'),
    getlastmodified: modified.toUTCString(),
    resourcetype: collection(node) ? '<D:collection/>' : '',
    supportedlock: '<D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry>',
    lockdiscovery: '',
  };
  if (collection(node)) {
    if (space) {
      if (space.available !== null) props['quota-available-bytes'] = String(space.available);
      props['quota-used-bytes'] = String(space.used);
    }
    return props;
  }
  const lock = await dav.findLock(user, node.segments);
  return {
    ...props,
    lockdiscovery: lock ? xml.lockXml(lock, hrefOf(node.segments, false)) : '',
    getcontentlength: String(sizeOf(node)),
    getcontenttype: escapeHtml(typeOfNode(node)),
    getetag: escapeHtml(node.record ? etagOf(node.record) : `"${node.kind}-${sizeOf(node)}-${node.at || 0}"`),
  };
}

const sendXml = (res, status, body) => res.status(status).type('application/xml; charset=utf-8').send(body);

async function propfind(req, res, segments) {
  const depth = String(req.get('depth') || '1').toLowerCase();
  if (depth === 'infinity') return sendXml(res, 403, xml.errorXml('propfind-finite-depth'));
  const wanted = xml.requested(await readBody(req));
  const node = await dav.resolve(req.user, segments);
  if (!node) throw notFound('Diese Datei gibt es nicht.');
  const space = collection(node) ? await dav.space(req.user) : null;
  const nodes = [node];
  if (depth === '1' && collection(node)) nodes.push(...(await dav.children(req.user, node, req.language)));
  const responses = [];
  for (const entry of nodes) {
    responses.push(
      xml.response(
        hrefOf(entry === node ? segments : entry.segments, collection(entry)),
        await propsOf(req.user, entry, entry === node ? space : null),
        wanted
      )
    );
  }
  return sendXml(res, 207, xml.multistatus(responses));
}

async function index(req, res, node) {
  const list = await dav.children(req.user, node, req.language);
  const items = list
    .map((entry) => {
      const folder = collection(entry);
      return `<li><a href="${escapeHtml(hrefOf(entry.segments, folder))}">${escapeHtml(entry.name)}${folder ? '/' : ''}</a></li>`;
    })
    .join('');
  const heading = escapeHtml(node.name || settings.get('site.title'));
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  return res
    .type('html')
    .send(
      `<!DOCTYPE html><html lang="${req.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${heading}</title><style>body{font:16px/1.6 system-ui,sans-serif;margin:32px;background:#15121b;color:#e7e0ed}a{color:#cfbcff}</style></head><body><h1>${heading}</h1><p>${escapeHtml(
        tr(req, 'Diese Adresse ist ein Netzlaufwerk. Verbinde sie im Explorer, im Finder oder in einem WebDAV-Programm.')
      )}</p><ul>${items}</ul></body></html>`
    );
}

async function read(req, res, segments) {
  const node = await dav.resolve(req.user, segments);
  if (!node) throw notFound('Diese Datei gibt es nicht.');
  if (collection(node)) {
    if (req.method === 'HEAD') return res.status(200).end();
    return index(req, res, node);
  }
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  if (node.kind === 'empty') return res.type(typeOfNode(node)).send('');
  if (node.kind === 'temp') {
    res.type('application/octet-stream');
    return res.sendFile(dav.partialPath(req.user, node.file), { dotfiles: 'allow', cacheControl: false });
  }
  const { record } = node;
  const relative = `${record.username}/${record.filename}`;
  const local = path.join(config.paths.uploads, relative);
  res.set('ETag', etagOf(record));
  res.set('Last-Modified', new Date(modifiedOf(node)).toUTCString());
  if (record.storage === 's3' && !fs.existsSync(local)) {
    return storage.sendRemote(req, res, relative, { cacheControl: 'private, no-store', proxy: true });
  }
  if (!fs.existsSync(local)) throw notFound('Diese Datei gibt es nicht.');
  res.type(typeOfNode(node));
  return res.sendFile(local, { dotfiles: 'deny', cacheControl: false, lastModified: false });
}

function tokensIn(req) {
  const text = `${req.get('if') || ''} ${req.get('lock-token') || ''}`;
  return [...text.matchAll(/<?(opaquelocktoken:[0-9a-f-]{36})>?/gi)].map((match) => match[1]);
}

function targetOf(req) {
  const value = req.get('destination');
  if (!value) throw new HttpError(400, 'Es fehlt das Ziel.');
  let pathname;
  try {
    pathname = new URL(value, settings.get('site.baseUrl')).pathname;
  } catch {
    throw new HttpError(400, 'Ungültiges Ziel.');
  }
  const at = pathname.indexOf('/dav/');
  if (at === -1) throw new HttpError(502, 'Das Ziel liegt nicht auf diesem Laufwerk.');
  return dav.segmentsOf(pathname.slice(at + 5));
}

const handlers = {
  GET: read,
  HEAD: read,
  PROPFIND: propfind,
  async PUT(req, res, segments) {
    if (req.get('content-range')) throw new HttpError(501, 'Teilweise Übertragungen gehen hier nicht.');
    await dav.assertUnlocked(req.user, segments, tokensIn(req));
    const declared = req.get('content-length');
    const expected = req.get('x-expected-entity-length');
    const length =
      declared !== undefined && /^\d+$/.test(declared) ? Number(declared) : expected && /^\d+$/.test(expected) ? Number(expected) : null;
    const chunked = Boolean(req.get('transfer-encoding'));
    const result = await dav.write(req.user, segments, req, {
      length: length === 0 && chunked ? null : length === null && !chunked ? 0 : length,
      token: req.token,
      exclusive: req.get('if-none-match') === '*',
    });
    res.status(result.created ? 201 : 204).end();
  },
  async DELETE(req, res, segments) {
    await dav.assertUnlocked(req.user, segments, tokensIn(req));
    await dav.remove(req.user, segments);
    res.status(204).end();
  },
  async MKCOL(req, res, segments) {
    if (Number(req.get('content-length')) > 0) throw new HttpError(415, 'Hier wird kein Inhalt erwartet.');
    await dav.makeFolder(req.user, segments);
    res.status(201).end();
  },
  async MOVE(req, res, segments) {
    const target = targetOf(req);
    await dav.assertUnlocked(req.user, segments, tokensIn(req));
    await dav.assertUnlocked(req.user, target, tokensIn(req));
    const result = await dav.move(req.user, segments, target, {
      overwrite: String(req.get('overwrite') || 'T').toUpperCase() !== 'F',
      token: req.token,
    });
    res.status(result.created ? 201 : 204).end();
  },
  async COPY(req, res, segments) {
    const target = targetOf(req);
    await dav.assertUnlocked(req.user, target, tokensIn(req));
    const result = await dav.copy(req.user, segments, target, {
      overwrite: String(req.get('overwrite') || 'T').toUpperCase() !== 'F',
      token: req.token,
    });
    res.status(result.created ? 201 : 204).end();
  },
  async PROPPATCH(req, res, segments) {
    const props = xml.patched(await readBody(req));
    const node = await dav.resolve(req.user, segments);
    if (!node) throw notFound('Diese Datei gibt es nicht.');
    sendXml(res, 207, xml.accepted(hrefOf(segments, collection(node)), props));
  },
  async LOCK(req, res, segments) {
    if (!segments.length) throw forbidden('Dieser Ordner lässt sich nicht sperren.');
    const body = await readBody(req);
    const { lock, created } = await dav.lock(req.user, segments, {
      owner: xml.ownerOf(body),
      depth: String(req.get('depth') || '0').toLowerCase(),
      timeout: req.get('timeout'),
      tokens: tokensIn(req),
    });
    res.set('Lock-Token', `<${lock.token}>`);
    sendXml(res, created ? 201 : 200, xml.lockDiscovery(lock, hrefOf(segments, false)));
  },
  async UNLOCK(req, res, segments) {
    const [token] = tokensIn(req);
    if (token) await dav.unlock(req.user, segments, token);
    res.status(204).end();
  },
};

const davHeaders = (res) => {
  res.set('DAV', '1, 2');
  res.set('MS-Author-Via', 'DAV');
  res.set('Allow', METHODS);
  res.set('Accept-Ranges', 'bytes');
};

router.use((req, res, next) => {
  if (!dav.enabled() || domains.ownerOfHost(domains.hostOf(req))) return res.status(404).type('text/plain').send('Not Found');
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'OPTIONS') return next();
  davHeaders(res);
  return res.status(200).end();
});

router.use(tokenLogin('MoeShare'));

router.use(async (req, res) => {
  const handler = handlers[req.method];
  davHeaders(res);
  if (!handler) return res.status(405).end();
  const scope = SCOPES[req.method] || 'upload';
  if (!['UNLOCK', 'OPTIONS'].includes(req.method) && !may(req, scope)) throw forbidden('Dieses Token darf das nicht.', { code: 'scope' });
  return handler(req, res, dav.segmentsOf(req.path));
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (!(error instanceof HttpError)) {
    log.error(`${req.method} /dav ist fehlgeschlagen`, { id: req.id, error });
    return res
      .status(500)
      .type('text/plain; charset=utf-8')
      .send(tr(req, 'Hier ist etwas schiefgelaufen. Versuche es gleich noch einmal.'));
  }
  req.resume();
  return res.status(error.status).type('text/plain; charset=utf-8').send(tr(req, error.message));
});

function rootProbe(req, res, next) {
  if (!dav.enabled() || req.path !== '/' || !/Microsoft-WebDAV|DavClnt/i.test(req.get('user-agent') || '')) return next();
  if (req.method === 'OPTIONS') {
    davHeaders(res);
    return res.status(200).end();
  }
  if (req.method !== 'PROPFIND') return next();
  req.resume();
  davHeaders(res);
  const now = new Date();
  const props = { resourcetype: '<D:collection/>', displayname: '', getlastmodified: now.toUTCString(), creationdate: now.toISOString() };
  return sendXml(res, 207, xml.multistatus([xml.response('/', props, { mode: 'all', props: [] })]));
}

module.exports = router;
module.exports.rootProbe = rootProbe;
