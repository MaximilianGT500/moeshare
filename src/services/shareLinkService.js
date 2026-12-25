'use strict';

const db = require('../lib/db');
const cache = require('../lib/cache');
const { randomString } = require('../lib/slugs');
const { badRequest, forbidden, notFound } = require('../lib/errors');
const { EXPIRY_CHOICES, choiceMs } = require('../lib/expiry');
const settings = require('./settingsService');
const files = require('./fileService');
const preferences = require('./preferenceService');
const protection = require('./protectionService');
const audit = require('./auditService');

const MAX_PER_FILE = 50;
const MAX_VIEWS = 10000;
const CODE = /^[A-Za-z0-9]{10,32}$/;
const MISSING = 'Diesen Freigabelink gibt es nicht (mehr).';

const enabled = () => Boolean(settings.get('uploads.shareLinks'));

async function originFor(user) {
  const prefs = await preferences.get(user.id);
  return prefs.domain && prefs.domain !== 'random' ? files.pickDomain(prefs.domain, user.username) : settings.get('site.baseUrl');
}

function stateOf(row, now = Date.now()) {
  if (row.expires_at && Number(row.expires_at) <= now) return 'expired';
  if (row.max_views && Number(row.views) >= Number(row.max_views)) return 'used';
  return 'active';
}

const present = (row, origin) => ({
  id: Number(row.id),
  fileId: Number(row.file_id),
  code: row.code,
  url: `${origin}/f/${row.code}`,
  name: row.name || '',
  password: Boolean(row.password_hash),
  expiresAt: row.expires_at ? Number(row.expires_at) : null,
  maxViews: row.max_views ? Number(row.max_views) : null,
  views: Number(row.views) || 0,
  download: Boolean(Number(row.download)),
  createdAt: Number(row.created_at),
  lastUsedAt: row.last_used_at ? Number(row.last_used_at) : null,
  state: stateOf(row),
});

function nameOf(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw badRequest('Ungültiger Name.', { field: 'name' });
  return value.replace(/\s+/g, ' ').trim().slice(0, 80) || null;
}

function viewsOf(value) {
  if (value === undefined || value === null || value === '' || value === 0) return null;
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1 || count > MAX_VIEWS)
    throw badRequest(`Erlaubt sind 1 bis ${MAX_VIEWS} Aufrufe.`, { field: 'maxViews' });
  return count;
}

function expiryOf(value) {
  if (!EXPIRY_CHOICES.includes(value)) throw badRequest('Diese Laufzeit gibt es nicht.', { field: 'expires' });
  const ms = choiceMs(value);
  return ms ? Date.now() + ms : null;
}

async function passwordOf(value) {
  if (value === null || value === '') return null;
  const hashed = await protection.hashPassword(value);
  if (hashed && hashed.error) throw badRequest('Das Passwort ist zu lang.', { field: 'password' });
  return hashed;
}

async function setRestricted(record, on) {
  const current = Number(record.restricted) || 0;
  if (!on && !current) return record;
  return files.patch(record, { restricted: on ? protection.nextEpoch(current) : 0 });
}

async function invalidate(fileId) {
  const record = await files.findById(fileId);
  if (record && protection.isRestricted(record)) await setRestricted(record, true);
}

async function list(user, fileId) {
  const [rows, origin] = await Promise.all([
    db.all('SELECT * FROM share_links WHERE file_id = ? AND user_id = ? ORDER BY id DESC', [fileId, user.id]),
    originFor(user),
  ]);
  return rows.map((row) => present(row, origin));
}

async function overview(user) {
  const [rows, origin] = await Promise.all([
    db.all(
      `SELECT s.*, f.id AS found FROM share_links s JOIN file_data f ON f.id = s.file_id
       WHERE s.user_id = ? AND f.deleted_at IS NULL ORDER BY s.id DESC LIMIT 200`,
      [user.id]
    ),
    originFor(user),
  ]);
  const ids = [...new Set(rows.map((row) => Number(row.file_id)))];
  const records = await Promise.all(ids.map((id) => files.findById(id)));
  const decorated = new Map((await files.withTags(records.filter(Boolean))).map((file) => [Number(file.id), file]));
  return rows.map((row) => ({ ...present(row, origin), file: decorated.get(Number(row.file_id)) || null })).filter((entry) => entry.file);
}

async function create(user, record, input = {}) {
  if (!enabled()) throw forbidden('Freigabelinks sind auf diesem Server abgeschaltet.');
  const count = await db.count('SELECT COUNT(*) FROM share_links WHERE file_id = ?', [record.id]);
  if (count >= MAX_PER_FILE) throw badRequest(`Eine Datei hat höchstens ${MAX_PER_FILE} Freigabelinks. Lösche zuerst einen alten.`);
  const fields = {
    user_id: user.id,
    file_id: record.id,
    name: nameOf(input.name),
    password_hash: input.password ? await passwordOf(input.password) : null,
    expires_at: input.expires === undefined || input.expires === null ? null : expiryOf(input.expires),
    max_views: viewsOf(input.maxViews),
    views: 0,
    download: input.download === false ? 0 : 1,
    created_at: Date.now(),
  };
  let id = null;
  for (let attempt = 0; attempt < 5 && !id; attempt += 1) {
    try {
      id = await db.insertRow('share_links', { ...fields, code: randomString(16) });
    } catch (error) {
      if (!db.isUniqueViolation(error)) throw error;
    }
  }
  const file = protection.isRestricted(record) ? record : await setRestricted(record, true);
  audit.log('share_link_created', { userId: user.id, details: { file: record.filename, name: fields.name || undefined } });
  const row = await db.get('SELECT * FROM share_links WHERE id = ?', [id]);
  return { share: present(row, await originFor(user)), record: file };
}

async function owned(user, id) {
  const row = Number.isSafeInteger(Number(id))
    ? await db.get('SELECT * FROM share_links WHERE id = ? AND user_id = ?', [Number(id), user.id])
    : null;
  if (!row) throw notFound(MISSING);
  return row;
}

async function update(user, id, input = {}) {
  const row = await owned(user, id);
  const fields = {};
  if (input.name !== undefined) fields.name = nameOf(input.name);
  if (input.password !== undefined) fields.password_hash = await passwordOf(input.password);
  if (input.expires !== undefined) fields.expires_at = expiryOf(input.expires);
  if (input.maxViews !== undefined) fields.max_views = viewsOf(input.maxViews);
  if (input.download !== undefined) fields.download = input.download === false ? 0 : 1;
  const columns = Object.keys(fields);
  if (columns.length) {
    await db.run(`UPDATE share_links SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`, [
      ...columns.map((column) => fields[column]),
      row.id,
    ]);
    if (columns.some((column) => column !== 'name')) await invalidate(row.file_id);
  }
  return present(await db.get('SELECT * FROM share_links WHERE id = ?', [row.id]), await originFor(user));
}

async function remove(user, id) {
  const row = await owned(user, id);
  await db.run('DELETE FROM share_links WHERE id = ?', [row.id]);
  await invalidate(row.file_id);
  audit.log('share_link_deleted', { userId: user.id, details: { name: row.name || undefined } });
  return { fileId: Number(row.file_id) };
}

const findByCode = (code) => (CODE.test(String(code || '')) ? db.get('SELECT * FROM share_links WHERE code = ?', [code]) : null);

const visitKey = (row) => `${row.id}v`;

const seen = (req, row) => protection.granted(req, 'q', visitKey(row));

const unlocked = (req, row) => !row.password_hash || protection.granted(req, 'q', `${row.id}p`);

async function unlock(req, res, row, password) {
  if (!(await protection.checkPassword(row.password_hash, password))) {
    throw forbidden('Das Passwort stimmt nicht.', { code: 'wrong_password', field: 'password' });
  }
  protection.grant(req, res, 'q', `${row.id}p`, protection.GRANT_MS);
}

function ttlOf(row, now = Date.now()) {
  return row.expires_at ? Math.max(1000, Math.min(protection.UNLOCK_MS, Number(row.expires_at) - now)) : protection.UNLOCK_MS;
}

async function visit(req, res, row, record) {
  const ttl = ttlOf(row);
  if (!seen(req, row)) {
    const { changes } = await db.run(
      'UPDATE share_links SET views = views + 1, last_used_at = ? WHERE id = ? AND (max_views IS NULL OR views < max_views)',
      [Date.now(), row.id]
    );
    if (!changes) return false;
  }
  protection.grant(req, res, 'q', visitKey(row), ttl);
  protection.grant(req, res, 'p', protection.shareKey(record), ttl);
  cache.clear();
  return true;
}

async function purgeExpired(now = Date.now()) {
  const { changes } = await db.run('DELETE FROM share_links WHERE expires_at IS NOT NULL AND expires_at < ?', [
    now - 30 * 24 * 60 * 60 * 1000,
  ]);
  return changes;
}

module.exports = {
  enabled,
  list,
  overview,
  create,
  update,
  remove,
  setRestricted,
  findByCode,
  stateOf,
  seen,
  unlocked,
  unlock,
  visit,
  purgeExpired,
};
