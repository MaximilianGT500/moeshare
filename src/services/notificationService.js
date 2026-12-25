'use strict';

const db = require('../lib/db');
const logger = require('../lib/logger');
const { LANGUAGES, translate } = require('../lib/i18n');
const settings = require('./settingsService');

const log = logger.scope('glocke');

const KEEP = 200;
const PAGE = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 90 * DAY_MS;
const READ_AGE_MS = 30 * DAY_MS;

function localUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  const base = settings.get('site.baseUrl');
  if (value === base) return '/';
  if (value.startsWith(`${base}/`)) return value.slice(base.length);
  return /^(?:https?:\/\/|\/(?!\/))/.test(value) ? value.slice(0, 1000) : null;
}

const line = (value, max) =>
  String(value === undefined || value === null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function textsOf(value) {
  try {
    return JSON.parse(value) || {};
  } catch {
    return {};
  }
}

function present(row, language) {
  const texts = textsOf(row.texts);
  const text = texts[language] || Object.values(texts)[0] || {};
  return {
    id: Number(row.id),
    category: row.category,
    title: text.title || '',
    body: text.body || '',
    url: row.url || null,
    createdAt: Number(row.created_at),
    read: Boolean(row.read_at),
  };
}

async function add(userId, category, compose) {
  if (!userId) return null;
  const texts = {};
  let url = null;
  for (const language of LANGUAGES) {
    const entry = compose(language);
    const title = line(entry.title, 200);
    if (!title) return null;
    texts[language] = { title, body: line(entry.body, 600) };
    url = url || localUrl(entry.url);
  }
  const id = await db.insertRow('notifications', {
    user_id: Number(userId),
    category: String(category).slice(0, 16),
    texts: JSON.stringify(texts),
    url,
    created_at: Date.now(),
    read_at: null,
  });
  if (Number(id) % 20 === 0) await trim(userId);
  return id;
}

async function trim(userId) {
  const edge = await db.get('SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?', [Number(userId), KEEP]);
  if (edge) await db.run('DELETE FROM notifications WHERE user_id = ? AND id <= ?', [Number(userId), edge.id]);
}

function record(userId, category, compose) {
  add(userId, category, (language) => {
    const message = compose(language);
    const push = message.push || {};
    return {
      title: push.title || message.title || message.subject,
      body: push.body || (message.paragraphs || []).join(' '),
      url: push.url || (message.button && message.button.url),
    };
  }).catch((error) => log.debug('Neuigkeit nicht gespeichert', { error }));
}

async function tell(userId, category, build) {
  const row = await db.get('SELECT id, status FROM users WHERE id = ?', [Number(userId)]);
  if (!row || row.status !== 'active') return null;
  return add(row.id, category, (language) => build((text, values) => translate(language, text, values), language));
}

const unread = (userId) => db.count('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', [Number(userId)]);

async function list(userId, { before = null, limit = PAGE, language = null } = {}) {
  const size = Math.max(1, Math.min(100, Number(limit) || PAGE));
  const edge = Number(before);
  const paged = Number.isSafeInteger(edge) && edge > 0;
  const rows = await db.all(
    `SELECT * FROM notifications WHERE user_id = ?${paged ? ' AND id < ?' : ''} ORDER BY id DESC LIMIT ?`,
    paged ? [Number(userId), edge, size + 1] : [Number(userId), size + 1]
  );
  return { items: rows.slice(0, size).map((row) => present(row, language)), more: rows.length > size, unread: await unread(userId) };
}

function idsOf(input) {
  return [...new Set((Array.isArray(input) ? input : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, KEEP);
}

async function read(userId, ids = null) {
  const now = Date.now();
  if (ids === null) {
    await db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [now, Number(userId)]);
  } else {
    const list = idsOf(ids);
    if (list.length) {
      await db.run(
        `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (${list.map(() => '?').join(', ')})`,
        [now, Number(userId), ...list]
      );
    }
  }
  return unread(userId);
}

async function remove(userId, id = null) {
  if (id === null) await db.run('DELETE FROM notifications WHERE user_id = ?', [Number(userId)]);
  else await db.run('DELETE FROM notifications WHERE user_id = ? AND id = ?', [Number(userId), Number(id) || 0]);
  return unread(userId);
}

async function prune(now = Date.now()) {
  const { changes } = await db.run('DELETE FROM notifications WHERE created_at < ? OR (read_at IS NOT NULL AND read_at < ?)', [
    now - MAX_AGE_MS,
    now - READ_AGE_MS,
  ]);
  return changes;
}

module.exports = { add, record, tell, unread, list, read, remove, prune };
