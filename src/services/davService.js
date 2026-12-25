'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const db = require('../lib/db');
const ephemeral = require('../lib/ephemeral');
const logger = require('../lib/logger');
const { berlinDay } = require('../lib/format');
const { hashFile } = require('../lib/hash');
const { HttpError, forbidden, notFound, tooLarge } = require('../lib/errors');
const { ensureUserDirs, extensionOf, filePaths, userDirs } = require('../lib/storage');
const settings = require('./settingsService');
const files = require('./fileService');
const albums = require('./albumService');
const quota = require('./quotaService');
const storage = require('./storageService');
const uploads = require('./uploadService');

const fsp = fs.promises;
const log = logger.scope('netzlaufwerk');

const ROOTS = { files: ['Dateien', 'Files'], albums: ['Alben', 'Albums'] };
const JUNK =
  /^(?:\._.*|\.ds_store|\.localized|\.spotlight-v100|\.trashes|\.fseventsd|\.temporaryitems|\.~lock\..*#|~\$.*|~wr[a-z]\d*\..*|thumbs\.db|desktop\.ini|folder\.jpg:.*|.*\.tmp|\.metadata_never_index.*|\.hidden|autorun\.inf)$/i;
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const HOUR_MS = 60 * 60 * 1000;
const RECENT_MS = 10 * 60 * 1000;
const TRANSIENT_MS = HOUR_MS;
const LISTING_TTL_MS = 2500;
const MAX_ENTRIES = 5000;
const MAX_LOCK_SECONDS = 1800;

const enabled = () => Boolean(settings.get('uploads.webdav'));
const albumsOn = () => Boolean(settings.get('albums.enabled'));

const conflictError = (message) => new HttpError(409, message);
const preconditionError = () => new HttpError(412, 'Am Ziel liegt schon etwas.');

const kindOf = (user) => `dav${user.id}`;
const lockKindOf = (user) => `davl${user.id}`;
const keyOf = (segments) => crypto.createHash('sha256').update(segments.join('/').toLowerCase()).digest('hex');
const rootName = (kind, language) => ROOTS[kind][language === 'en' ? 1 : 0];
const rootKind = (segment) => Object.keys(ROOTS).find((kind) => ROOTS[kind].some((name) => name.toLowerCase() === segment.toLowerCase()));
const isJunk = (name) => JUNK.test(name);

function segmentsOf(pathname) {
  const parts = [];
  for (const raw of String(pathname || '').split('/')) {
    if (!raw) continue;
    let text;
    try {
      text = decodeURIComponent(raw);
    } catch {
      throw new HttpError(400, 'Ungültiger Pfad.');
    }
    text = text.normalize('NFC');
    if (text === '.' || text === '..' || /[\u0000-\u001f/\\]/.test(text) || text.length > 255) throw new HttpError(400, 'Ungültiger Pfad.');
    parts.push(text);
  }
  if (parts.length > 8) throw notFound('Diesen Ordner gibt es nicht.');
  return parts;
}

function cleanName(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 180);
}

function nameOf(record) {
  const ext = extensionOf(record.filename);
  let name = cleanName(record.original_name || (record.title ? `${record.title}${ext}` : ''));
  if (!name || name.startsWith('.')) name = record.filename;
  return extensionOf(name) || !ext ? name : `${name}${ext}`;
}

const withId = (name, id) => {
  const ext = extensionOf(name);
  return `${ext ? name.slice(0, -ext.length) : name}~${id}${ext}`;
};

function named(rows, label) {
  const entries = new Map();
  for (const row of rows) {
    const plain = label(row);
    const name = entries.has(plain.toLowerCase()) ? withId(plain, row.id) : plain;
    entries.set(name.toLowerCase(), { name, record: row });
  }
  return entries;
}

function monthRange(month) {
  const [year, index] = month.split('-').map(Number);
  const start = (y, m) => {
    const target = `${y}-${String(m).padStart(2, '0')}-01`;
    for (const hours of [2, 1, 0]) {
      const at = Date.UTC(y, m - 1, 1) - hours * HOUR_MS;
      if (berlinDay(new Date(at)) === target) return at;
    }
    return Date.UTC(y, m - 1, 1);
  };
  return [start(year, index), index === 12 ? start(year + 1, 1) : start(year, index + 1)];
}

const cache = new Map();

async function cached(user, key, load) {
  const id = `${user.id}:${key}`;
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await load();
  if (cache.size > 200) cache.clear();
  cache.set(id, { value, until: Date.now() + LISTING_TTL_MS });
  return value;
}

function forget(user) {
  for (const key of cache.keys()) if (key.startsWith(`${user.id}:`)) cache.delete(key);
}

const months = (user) =>
  cached(user, 'months', async () => {
    const rows = await db.all(
      `SELECT created_at - (created_at % ${HOUR_MS}) AS hour, MAX(created_at) AS newest FROM file_data
       WHERE username = ? AND deleted_at IS NULL AND created_at IS NOT NULL GROUP BY created_at - (created_at % ${HOUR_MS})`,
      [user.username]
    );
    const found = new Map([[berlinDay(new Date()).slice(0, 7), Date.now()]]);
    for (const row of rows) {
      const month = berlinDay(new Date(Number(row.hour))).slice(0, 7);
      found.set(month, Math.max(found.get(month) || 0, Number(row.newest)));
    }
    return new Map([...found].sort((a, b) => b[0].localeCompare(a[0])));
  });

const monthFiles = (user, month) =>
  cached(user, `month:${month}`, async () => {
    const [from, to] = monthRange(month);
    const rows = await db.all(
      `SELECT * FROM file_data WHERE username = ? AND deleted_at IS NULL AND created_at >= ? AND created_at < ? ORDER BY id LIMIT ${MAX_ENTRIES}`,
      [user.username, from, to]
    );
    return named(rows, nameOf);
  });

const albumList = (user) =>
  cached(user, 'albums', async () => {
    const rows = await db.all(
      `SELECT a.*, m.role AS member_role FROM albums a LEFT JOIN album_members m ON m.album_id = a.id AND m.user_id = ?
       WHERE a.user_id = ? OR m.user_id IS NOT NULL ORDER BY a.id`,
      [user.id, user.id]
    );
    return named(rows, (row) => cleanName(row.title) || `Album ${row.id}`);
  });

const albumFiles = (user, album) =>
  cached(user, `album:${album.id}`, async () => named((await albums.recordsOf(user, album.id)).records, nameOf));

const listEntries = (user) =>
  db.all('SELECT data FROM ephemeral WHERE kind = ? AND expires_at > ?', [kindOf(user), Date.now()]).then((rows) =>
    rows
      .map((row) => {
        try {
          return JSON.parse(row.data);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
  );

const mark = (user, segments, data, ttl = RECENT_MS) =>
  ephemeral.put(kindOf(user), keyOf(segments), { ...data, path: segments.join('/') }, ttl);
const marked = (user, segments) => ephemeral.get(kindOf(user), keyOf(segments));
const unmark = (user, segments) => ephemeral.remove(kindOf(user), keyOf(segments));

async function ownRecord(user, id) {
  const record = await files.findById(id);
  return record && !record.deleted_at ? record : null;
}

async function markedNode(user, segments, parent) {
  const entry = await marked(user, segments);
  const name = segments[segments.length - 1];
  if (!entry) return undefined;
  if (entry.type === 'hidden') return null;
  if (entry.type === 'empty') return { kind: 'empty', name, parent, segments, at: entry.at };
  if (entry.type === 'temp') return { kind: 'temp', name, parent, segments, file: entry.file, size: entry.size, at: entry.at };
  const record = await ownRecord(user, entry.fileId);
  return record ? { kind: 'file', name, record, parent, segments, alias: entry.type === 'alias' ? entry : null } : null;
}

async function folderAt(user, segments) {
  if (!segments.length) return { kind: 'root', segments };
  const top = rootKind(segments[0]);
  if (!top || (top === 'albums' && !albumsOn())) return null;
  if (segments.length === 1) return { kind: top, name: segments[0], segments };
  if (segments.length > 2) return null;
  if (top === 'files') {
    if (!MONTH.test(segments[1])) return null;
    const found = await months(user);
    return found.has(segments[1]) ? { kind: 'month', name: segments[1], month: segments[1], at: found.get(segments[1]), segments } : null;
  }
  const entry = (await albumList(user)).get(segments[1].toLowerCase());
  return entry ? { kind: 'album', name: entry.name, album: entry.record, segments } : null;
}

const contentsOf = (user, folder) =>
  folder.kind === 'month' ? monthFiles(user, folder.month) : folder.kind === 'album' ? albumFiles(user, folder.album) : new Map();

async function resolve(user, segments) {
  const folder = await folderAt(user, segments);
  if (folder) return folder;
  const parent = await folderAt(user, segments.slice(0, -1));
  if (!parent || ['root', 'albums'].includes(parent.kind)) return null;
  const special = await markedNode(user, segments, parent);
  if (special !== undefined) return special;
  const name = segments[segments.length - 1];
  const entry = (await contentsOf(user, parent)).get(name.toLowerCase());
  return entry ? { kind: 'file', name: entry.name, record: entry.record, parent, segments } : null;
}

async function children(user, folder, language) {
  if (folder.kind === 'root') {
    const list = [{ kind: 'files', name: rootName('files', language) }];
    if (albumsOn()) list.push({ kind: 'albums', name: rootName('albums', language) });
    return list.map((entry) => ({ ...entry, segments: [entry.name] }));
  }
  if (folder.kind === 'albums') {
    return [...(await albumList(user)).values()].map(({ name, record }) => ({
      kind: 'album',
      name,
      album: record,
      segments: [...folder.segments, name],
    }));
  }
  const prefix = `${folder.segments.join('/')}/`.toLowerCase();
  const own = (await listEntries(user)).filter(
    (entry) => entry.path.toLowerCase().startsWith(prefix) && !entry.path.slice(prefix.length).includes('/')
  );
  const hidden = new Set(own.filter((entry) => entry.type === 'hidden').map((entry) => entry.path.slice(prefix.length).toLowerCase()));
  const list = [];
  if (folder.kind === 'files') {
    for (const [month, at] of await months(user))
      list.push({ kind: 'month', name: month, month, at, segments: [...folder.segments, month] });
  } else {
    for (const { name, record } of (await contentsOf(user, folder)).values()) {
      if (!hidden.has(name.toLowerCase())) list.push({ kind: 'file', name, record, parent: folder, segments: [...folder.segments, name] });
    }
  }
  const present = new Set(list.filter((entry) => entry.record).map((entry) => Number(entry.record.id)));
  for (const entry of own) {
    if (!['recent', 'empty'].includes(entry.type)) continue;
    if (entry.type === 'recent' && present.has(Number(entry.fileId))) continue;
    const node = await markedNode(user, entry.path.split('/'), folder);
    if (node) list.push(node);
  }
  return list;
}

const partialPath = (user, name) => path.join(userDirs(user.username).root, '.partial', name);

async function receive(stream, target, limits) {
  let size = 0;
  const meter = new Transform({
    transform(chunk, encoding, done) {
      size += chunk.length;
      if (limits.limit !== null && size > limits.limit) return done(Object.assign(new Error('Zu groß'), { code: 'ETOOLARGE' }));
      return done(null, chunk);
    },
  });
  try {
    await pipeline(stream, meter, fs.createWriteStream(target));
  } catch (error) {
    await fsp.rm(target, { force: true });
    if (error.code === 'ETOOLARGE') throw limits.limitedBy === 'quota' ? new HttpError(507, limits.message) : tooLarge(limits.message);
    throw new HttpError(400, 'Die Übertragung wurde abgebrochen.');
  }
  return size;
}

async function writableParent(user, segments) {
  if (segments.length < 2) throw forbidden('Hier lässt sich nichts ablegen.');
  const parent = await folderAt(user, segments.slice(0, -1));
  if (!parent) throw conflictError('Diesen Ordner gibt es nicht.');
  if (!['files', 'month', 'album'].includes(parent.kind)) throw forbidden('Hier lassen sich nur Alben anlegen.');
  if (parent.kind === 'album' && parent.album.rule) throw forbidden('Smarte Alben füllen sich selbst und nehmen keine Uploads an.');
  return parent;
}

async function tempWrite(user, segments, stream, limits) {
  const dir = path.join(userDirs(user.username).root, '.partial');
  ensureUserDirs(user.username);
  await fsp.mkdir(dir, { recursive: true });
  const file = `dav-${keyOf(segments).slice(0, 32)}-${crypto.randomBytes(4).toString('hex')}`;
  const previous = await marked(user, segments);
  const size = await receive(stream, partialPath(user, file), limits);
  await mark(user, segments, { type: 'temp', file, size, at: Date.now() }, TRANSIENT_MS);
  if (previous && previous.type === 'temp') await fsp.rm(partialPath(user, previous.file), { force: true });
  return { created: !previous };
}

async function store(user, segments, parent, filename, { token = null } = {}) {
  const name = segments[segments.length - 1];
  const target = filePaths(user.username, filename).file;
  const hidden = await marked(user, segments);
  let record = null;
  if (hidden && hidden.type === 'hidden') record = await ownRecord(user, hidden.fileId);
  else {
    const node = await resolve(user, segments);
    if (node && node.kind === 'file') record = node.record;
  }
  if (record) {
    if (record.username !== user.username) {
      await fsp.rm(target, { force: true });
      throw forbidden('Diese Datei gehört jemand anderem.');
    }
    const same = record.sha256 && record.sha256 === (await hashFile(target).catch(() => null));
    if (same) await fsp.rm(target, { force: true });
    else await uploads.addVersion(user, record, filename, { originalName: record.original_name || name, via: 'webdav' });
    if (hidden && hidden.type === 'hidden') {
      await unmark(user, segments);
      if (hidden.alias) await ephemeral.remove(kindOf(user), hidden.alias);
    }
    forget(user);
    return { created: false, id: record.id };
  }
  const raw = uploads.rawOptions({ body: {}, get: () => undefined, token });
  if (parent.kind === 'album') Object.assign(raw, { album: parent.album.id, presetAlbum: false });
  const options = await uploads.resolveOptions(user, raw).catch(async (error) => {
    await fsp.rm(target, { force: true });
    throw error;
  });
  const links = await uploads.accept(user, filename, { via: 'webdav', originalName: name.slice(0, 255), options });
  await mark(user, segments, { type: 'recent', fileId: links.id });
  forget(user);
  return { created: true, id: links.id };
}

async function write(user, segments, stream, { length = null, token = null, exclusive = false } = {}) {
  const parent = await writableParent(user, segments);
  const name = segments[segments.length - 1];
  if (await folderAt(user, segments)) throw new HttpError(405, 'Dort liegt schon ein Ordner.');
  const limits = await quota.limitsFor(user);
  if (length !== null && limits.limit !== null && length > limits.limit) {
    throw limits.limitedBy === 'quota' ? new HttpError(507, limits.message) : tooLarge(limits.message);
  }
  if (isJunk(name)) return tempWrite(user, segments, stream, limits);
  const existing = await resolve(user, segments);
  if (existing && exclusive) throw preconditionError();
  if (length === 0) {
    stream.resume();
    if (existing) return { created: false };
    await mark(user, segments, { type: 'empty', at: Date.now() });
    return { created: true };
  }
  ensureUserDirs(user.username);
  const filename = uploads.newFilename(extensionOf(name) || '.bin');
  const target = filePaths(user.username, filename).file;
  const size = await receive(stream, target, limits);
  if (!size) {
    await fsp.rm(target, { force: true });
    if (!existing) await mark(user, segments, { type: 'empty', at: Date.now() });
    return { created: !existing };
  }
  const result = await store(user, segments, parent, filename, { token });
  return { created: !existing, id: result.id };
}

async function removeFile(user, node) {
  const { record, parent } = node;
  await unmark(user, node.segments);
  if (parent.kind === 'album') {
    if (parent.album.rule) throw forbidden('Smarte Alben füllen sich selbst. Ändere stattdessen die Regel.');
    await albums.removeFiles(user, parent.album.id, [record.id]);
  } else {
    if (record.username !== user.username) throw forbidden('Diese Datei gehört jemand anderem.');
    await files.discard(record, { actorId: user.id });
  }
  forget(user);
}

async function remove(user, segments) {
  const node = await resolve(user, segments);
  if (!node) {
    if (segments.length && isJunk(segments[segments.length - 1])) return;
    throw notFound('Diese Datei gibt es nicht.');
  }
  if (node.kind === 'empty') return void (await unmark(user, segments));
  if (node.kind === 'temp') {
    await unmark(user, segments);
    return void (await fsp.rm(partialPath(user, node.file), { force: true }));
  }
  if (node.kind === 'file') {
    if (node.alias && node.alias.from) await ephemeral.remove(kindOf(user), node.alias.from);
    return void (await removeFile(user, node));
  }
  if (node.kind === 'album') {
    if (node.album.member_role) throw forbidden('Das darf nur, wem das Album gehört.');
    await albums.remove(user, node.album.id);
    forget(user);
    return undefined;
  }
  throw forbidden('Diesen Ordner legt MoeShare selbst an, er lässt sich nicht löschen.');
}

async function makeFolder(user, segments) {
  if (await resolve(user, segments)) throw new HttpError(405, 'Diesen Ordner gibt es schon.');
  if (segments.length !== 2 || rootKind(segments[0]) !== 'albums' || !albumsOn()) {
    throw forbidden('Neue Ordner gibt es nur unter „Alben“, dort legen sie ein Album an.');
  }
  await albums.create(user, { title: segments[1], visibility: 'private' });
  forget(user);
}

async function duplicate(user, record, name) {
  const limits = await quota.limitsFor(user);
  const size = Number(record.size_bytes) || 0;
  if (limits.limit !== null && size > limits.limit) throw new HttpError(507, limits.message);
  ensureUserDirs(user.username);
  const filename = uploads.newFilename(extensionOf(record.filename) || extensionOf(name) || '.bin');
  const target = filePaths(user.username, filename).file;
  const { stream } = await storage.openRead(record);
  await pipeline(stream, fs.createWriteStream(target));
  return filename;
}

async function rename(user, node, name) {
  if (node.record.username !== user.username) throw forbidden('Diese Datei gehört jemand anderem.');
  const clean = cleanName(name);
  if (!clean) throw new HttpError(400, 'Ungültiger Name.');
  await files.patch(node.record, { original_name: clean.slice(0, 255) });
  await unmark(user, node.segments);
}

async function moveTemp(user, node, target, options) {
  const name = target[target.length - 1];
  const parent = await writableParent(user, target);
  if (isJunk(name)) {
    await mark(user, target, { type: 'temp', file: node.file, size: node.size, at: node.at }, TRANSIENT_MS);
    await unmark(user, node.segments);
    return { created: true };
  }
  const filename = uploads.newFilename(extensionOf(name) || '.bin');
  await fsp.rename(partialPath(user, node.file), filePaths(user.username, filename).file);
  await unmark(user, node.segments);
  return store(user, target, parent, filename, options);
}

async function moveFile(user, node, target) {
  const name = target[target.length - 1];
  const parent = await writableParent(user, target);
  const from = node.parent;
  if (node.alias && node.alias.from === keyOf(target)) {
    await unmark(user, node.segments);
    await unmark(user, target);
    forget(user);
    return { created: true };
  }
  if (isJunk(name)) {
    await mark(user, target, { type: 'alias', fileId: node.record.id, from: keyOf(node.segments) }, TRANSIENT_MS);
    await mark(user, node.segments, { type: 'hidden', fileId: node.record.id, alias: keyOf(target) }, TRANSIENT_MS);
    forget(user);
    return { created: true };
  }
  const existing = await resolve(user, target);
  if (existing && existing.kind === 'file' && Number(existing.record.id) !== Number(node.record.id)) await removeFile(user, existing);
  if (existing && existing.kind === 'empty') await unmark(user, target);
  const same = from.kind === parent.kind && (from.kind !== 'album' || Number(from.album.id) === Number(parent.album.id));
  if (cleanName(name).toLowerCase() !== node.name.toLowerCase() || cleanName(name) !== node.name) await rename(user, node, name);
  if (!same && parent.kind === 'album') await albums.addFiles(user, parent.album.id, [node.record.id]);
  if (!same && from.kind === 'album') await albums.removeFiles(user, from.album.id, [node.record.id]);
  forget(user);
  if (!same || parent.kind !== 'album') await mark(user, target, { type: 'recent', fileId: node.record.id });
  return { created: !existing };
}

async function move(user, segments, target, { overwrite = true, token = null } = {}) {
  const node = await resolve(user, segments);
  if (!node) throw notFound('Diese Datei gibt es nicht.');
  if (segments.join('/') === target.join('/')) throw forbidden('Quelle und Ziel sind gleich.');
  const occupied = await resolve(user, target);
  const renaming = segments.join('/').toLowerCase() === target.join('/').toLowerCase();
  if (occupied && !renaming && !overwrite) throw preconditionError();
  if (node.kind === 'temp') return moveTemp(user, node, target, { token });
  if (node.kind === 'empty') {
    await writableParent(user, target);
    await unmark(user, segments);
    await mark(user, target, { type: 'empty', at: Date.now() });
    return { created: !occupied };
  }
  if (node.kind === 'file') return moveFile(user, node, target);
  if (node.kind === 'album') {
    if (target.length !== 2 || rootKind(target[0]) !== 'albums') throw forbidden('Alben bleiben unter „Alben“.');
    if (occupied && !renaming) throw preconditionError();
    await albums.update(user, node.album.id, { title: target[1] });
    forget(user);
    return { created: true };
  }
  throw forbidden('Dieser Ordner lässt sich nicht verschieben.');
}

async function copy(user, segments, target, { overwrite = true, token = null } = {}) {
  const node = await resolve(user, segments);
  if (!node) throw notFound('Diese Datei gibt es nicht.');
  if (node.kind !== 'file') throw forbidden('Ordner lassen sich nicht kopieren.');
  const occupied = await resolve(user, target);
  if (occupied && !overwrite) throw preconditionError();
  const parent = await writableParent(user, target);
  const name = target[target.length - 1];
  if (isJunk(name)) throw forbidden('Dieser Name geht hier nicht.');
  if (parent.kind === 'album' && node.record.username === user.username && cleanName(name) === node.name) {
    await albums.addFiles(user, parent.album.id, [node.record.id]);
    forget(user);
    return { created: !occupied };
  }
  const filename = await duplicate(user, node.record, name);
  const result = await store(user, target, parent, filename, { token });
  return { created: result.created };
}

async function findLock(user, segments) {
  for (let depth = segments.length; depth >= 1; depth -= 1) {
    const entry = await ephemeral.get(lockKindOf(user), keyOf(segments.slice(0, depth)));
    if (entry && (depth === segments.length || entry.depth === 'infinity')) return entry;
  }
  return null;
}

async function assertUnlocked(user, segments, tokens) {
  const lock = await findLock(user, segments);
  if (lock && !tokens.includes(lock.token)) throw new HttpError(423, 'Diese Datei ist gerade in einem anderen Programm geöffnet.');
}

const secondsOf = (value) => {
  const match = /Second-(\d+)/i.exec(String(value || ''));
  return Math.max(60, Math.min(MAX_LOCK_SECONDS, match ? Number(match[1]) : MAX_LOCK_SECONDS));
};

async function lock(user, segments, { owner = '', depth = '0', timeout, tokens = [] } = {}) {
  const seconds = secondsOf(timeout);
  const current = await findLock(user, segments);
  if (current && !tokens.includes(current.token)) throw new HttpError(423, 'Diese Datei ist gerade in einem anderen Programm geöffnet.');
  const entry = current || {
    token: `opaquelocktoken:${crypto.randomUUID()}`,
    owner: String(owner).slice(0, 400),
    depth: depth === 'infinity' ? 'infinity' : '0',
    path: segments.join('/'),
  };
  const next = { ...entry, seconds, until: Date.now() + seconds * 1000 };
  await ephemeral.put(lockKindOf(user), keyOf(current ? current.path.split('/') : segments), next, seconds * 1000);
  let created = false;
  if (!current && !(await resolve(user, segments))) {
    const name = segments[segments.length - 1];
    await writableParent(user, segments);
    if (!isJunk(name)) await mark(user, segments, { type: 'empty', at: Date.now() });
    created = true;
  }
  return { lock: next, created };
}

async function unlock(user, segments, token) {
  const entry = await findLock(user, segments);
  if (entry && entry.token === token) await ephemeral.remove(lockKindOf(user), keyOf(entry.path.split('/')));
}

async function space(user) {
  const limits = await quota.limitsFor(user);
  return { available: limits.remaining, used: limits.used };
}

async function sweep(now = Date.now()) {
  const rows = await db.all('SELECT username FROM users');
  let removed = 0;
  for (const { username } of rows) {
    const dir = path.join(userDirs(username).root, '.partial');
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (!name.startsWith('dav-')) continue;
      const file = path.join(dir, name);
      const stat = await fsp.stat(file).catch(() => null);
      if (stat && now - stat.mtimeMs > TRANSIENT_MS * 2) {
        await fsp.rm(file, { force: true }).catch(() => {});
        removed += 1;
      }
    }
  }
  if (removed) log.debug('Zwischendateien des Netzlaufwerks entfernt', { removed });
  return removed;
}

module.exports = {
  enabled,
  segmentsOf,
  resolve,
  children,
  write,
  remove,
  makeFolder,
  move,
  copy,
  lock,
  unlock,
  findLock,
  assertUnlocked,
  space,
  sweep,
  partialPath,
  rootName,
};
