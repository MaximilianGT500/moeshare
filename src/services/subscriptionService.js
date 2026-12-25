'use strict';

const crypto = require('crypto');
const db = require('../lib/db');
const logger = require('../lib/logger');
const secrets = require('../lib/secrets');
const { translate } = require('../lib/i18n');
const { badRequest, forbidden, notFound, tooManyRequests } = require('../lib/errors');
const settings = require('./settingsService');
const mail = require('./mailService');

const log = logger.scope('abos');

const QUIET_MS = 10 * 60 * 1000;
const LATEST_MS = 60 * 60 * 1000;
const PENDING_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_PER_ALBUM = 2000;
const MAX_LINES = 5;
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

const enabled = () => Boolean(settings.get('albums.enabled') && settings.get('albums.subscriptions'));
const byMail = () => enabled() && mail.ready();
const hashOf = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');

let signingKey = null;

function tokenFor(row) {
  if (!signingKey) signingKey = crypto.createHmac('sha256', secrets.loadKey()).update('moeshare-abo-v1').digest();
  return crypto.createHmac('sha256', signingKey).update(`${row.id}:${row.album_id}:${row.email}`).digest('base64url').slice(0, 40);
}

const albumUrl = (album) => `${settings.get('site.baseUrl')}/a/${encodeURIComponent(album.code)}`;
const manageUrl = (album, token) => `${albumUrl(album)}/abo/${token}`;
const quoted = (language, name) => (language === 'en' ? `“${name}”` : `„${name}“`);

function options(album, viewer) {
  if (!enabled() || album.visibility === 'private') return null;
  return { account: Boolean(viewer), email: byMail() };
}

async function stateFor(album, viewer) {
  if (!viewer) return false;
  return Boolean(await db.get('SELECT id FROM album_subscribers WHERE album_id = ? AND user_id = ?', [album.id, viewer.id]));
}

const countFor = (albumId) => db.count('SELECT COUNT(*) FROM album_subscribers WHERE album_id = ? AND confirmed_at IS NOT NULL', [albumId]);

async function assertRoom(albumId) {
  if ((await db.count('SELECT COUNT(*) FROM album_subscribers WHERE album_id = ?', [albumId])) >= MAX_PER_ALBUM) {
    throw tooManyRequests('Dieses Album hat schon sehr viele Abos.');
  }
}

async function subscribeUser(album, user) {
  if (!enabled()) throw forbidden('Abos sind auf diesem Server abgeschaltet.');
  if (await stateFor(album, user)) return { subscribed: true };
  await assertRoom(album.id);
  const now = Date.now();
  await db.insertRow('album_subscribers', {
    album_id: album.id,
    user_id: user.id,
    email: null,
    token_hash: hashOf(newToken()),
    language: null,
    created_at: now,
    confirmed_at: now,
    notified_at: now,
  });
  return { subscribed: true };
}

async function unsubscribeUser(album, user) {
  await db.run('DELETE FROM album_subscribers WHERE album_id = ? AND user_id = ?', [album.id, user.id]);
  return { subscribed: false };
}

async function subscribeMail(album, input, language) {
  if (!enabled()) throw forbidden('Abos sind auf diesem Server abgeschaltet.');
  if (!byMail()) throw forbidden('Dieser Server verschickt keine E-Mails.');
  const email = typeof input.email === 'string' ? input.email.trim() : '';
  if (email.length > 190 || !EMAIL.test(email)) throw badRequest('Das ist keine gültige E-Mail-Adresse.', { field: 'email' });
  if (typeof input.website === 'string' && input.website.trim()) return { pending: true };
  const address = email.toLowerCase();
  const known = await db.get('SELECT * FROM album_subscribers WHERE album_id = ? AND email = ?', [album.id, address]);
  if (known && (known.confirmed_at || Date.now() - Number(known.created_at) < 10 * 60 * 1000)) return { pending: true };
  const now = Date.now();
  let id = known ? known.id : null;
  if (known) await db.run('UPDATE album_subscribers SET created_at = ?, language = ? WHERE id = ?', [now, language, known.id]);
  else {
    await assertRoom(album.id);
    id = await db.insertRow('album_subscribers', {
      album_id: album.id,
      user_id: null,
      email: address,
      token_hash: hashOf(newToken()),
      language,
      created_at: now,
      confirmed_at: null,
      notified_at: null,
    });
  }
  const token = tokenFor({ id, album_id: album.id, email: address });
  await db.run('UPDATE album_subscribers SET token_hash = ? WHERE id = ?', [hashOf(token), id]);
  const t = (text, values) => translate(language, text, values);
  await mail.sendSafely(address, language, {
    subject: t('Album {name} abonnieren?', { name: quoted(language, album.title) }),
    title: t('Bitte bestätige dein Abo'),
    paragraphs: [
      t('Jemand möchte mit dieser Adresse Bescheid bekommen, wenn im Album {name} neue Dateien liegen.', {
        name: quoted(language, album.title),
      }),
      t('Warst du das, bestätige es mit dem Knopf. Sonst musst du nichts tun, die Adresse wird nach drei Tagen gelöscht.'),
    ],
    button: { label: t('Abo bestätigen'), url: manageUrl(album, token) },
  });
  return { pending: true };
}

async function findByToken(album, token) {
  const row = /^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))
    ? await db.get('SELECT * FROM album_subscribers WHERE token_hash = ? AND album_id = ?', [hashOf(token), album.id])
    : null;
  if (!row) throw notFound('Dieses Abo gibt es nicht (mehr).');
  return row;
}

async function confirm(album, token) {
  const row = await findByToken(album, token);
  const now = Date.now();
  if (!row.confirmed_at) await db.run('UPDATE album_subscribers SET confirmed_at = ?, notified_at = ? WHERE id = ?', [now, now, row.id]);
  return { confirmed: true };
}

async function cancel(album, token) {
  const row = await findByToken(album, token);
  await db.run('DELETE FROM album_subscribers WHERE id = ?', [row.id]);
  return { removed: true };
}

async function listFor(user) {
  const rows = await db.all(
    `SELECT s.id, s.created_at, a.id AS album_id, a.code, a.title FROM album_subscribers s JOIN albums a ON a.id = s.album_id
     WHERE s.user_id = ? ORDER BY s.id DESC`,
    [user.id]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    albumId: Number(row.album_id),
    title: row.title,
    code: row.code,
    url: albumUrl(row),
    createdAt: Number(row.created_at),
  }));
}

function message(language, album, names, count, { manage = null, account = false } = {}) {
  const t = (text, values) => translate(language, text, values);
  const title =
    count === 1
      ? t('Eine neue Datei im Album {name}', { name: quoted(language, album.title) })
      : t('{count} neue Dateien im Album {name}', { count, name: quoted(language, album.title) });
  const lines = names.slice(0, MAX_LINES);
  if (count > lines.length) lines.push(t('und {count} weitere', { count: count - lines.length }));
  return {
    subject: title,
    title,
    paragraphs: lines,
    button: { label: t('Album ansehen'), url: albumUrl(album) },
    footer: account
      ? t('Du bekommst das, weil du dieses Album abonniert hast. Auf der Albumseite beendest du das Abo.')
      : t('Du bekommst das, weil du dieses Album abonniert hast. Abmelden: {url}', { url: manage }),
    ...(manage ? { headers: { 'List-Unsubscribe': `<${manage}/ab>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
    push: { title, body: lines.join(' · '), url: albumUrl(album), tag: `album-${album.id}` },
  };
}

async function newFiles(album, since, now) {
  return db.all(
    `SELECT f.added_at, d.title, d.original_name, d.filename, d.password_hash, d.max_views FROM album_files f JOIN file_data d ON d.id = f.file_id
     WHERE f.album_id = ? AND f.added_at > ? AND d.deleted_at IS NULL AND d.blocked_at IS NULL AND d.restricted = 0
       AND (d.publish_at IS NULL OR d.publish_at <= ?) ORDER BY f.added_at DESC LIMIT 500`,
    [album.id, since, now]
  );
}

const nameOf = (row) => (row.password_hash || row.max_views ? null : row.title || row.original_name || row.filename);

async function deliver(album, now) {
  const rows = await db.all('SELECT * FROM album_subscribers WHERE album_id = ? AND confirmed_at IS NOT NULL', [album.id]);
  if (!rows.length) return 0;
  const oldest = Math.min(...rows.map((row) => Number(row.notified_at || row.confirmed_at)));
  const fresh = await newFiles(album, oldest, now);
  if (!fresh.length) return 0;
  const newest = Number(fresh[0].added_at);
  const first = Number(fresh[fresh.length - 1].added_at);
  if (now - newest < QUIET_MS && now - first < LATEST_MS) return 0;
  let sent = 0;
  for (const row of rows) {
    const since = Number(row.notified_at || row.confirmed_at);
    const own = fresh.filter((entry) => Number(entry.added_at) > since);
    if (!own.length) continue;
    const { changes } = await db.run('UPDATE album_subscribers SET notified_at = ? WHERE id = ? AND notified_at = ?', [
      now,
      row.id,
      row.notified_at,
    ]);
    if (!changes) continue;
    const names = own.map(nameOf).filter(Boolean);
    if (row.user_id) {
      await mail
        .notifyUser(row.user_id, 'albums', (language) => message(language, album, names, own.length, { account: true }))
        .catch(() => false);
    } else {
      const language = row.language || settings.get('site.language');
      await mail.sendSafely(row.email, language, message(language, album, names, own.length, { manage: manageUrl(album, tokenFor(row)) }));
    }
    sent += 1;
  }
  return sent;
}

async function tick(now = Date.now()) {
  if (!enabled()) return 0;
  await db.run('DELETE FROM album_subscribers WHERE confirmed_at IS NULL AND created_at < ?', [now - PENDING_MS]);
  const albums = await db.all(
    `SELECT a.* FROM albums a WHERE a.visibility <> 'private' AND a.blocked_at IS NULL AND a.rule IS NULL AND EXISTS (
       SELECT 1 FROM album_subscribers s JOIN album_files f ON f.album_id = s.album_id
       WHERE s.album_id = a.id AND s.confirmed_at IS NOT NULL AND f.added_at > s.notified_at) LIMIT 200`
  );
  let sent = 0;
  for (const album of albums) {
    sent += await deliver(album, now).catch((error) => {
      log.warn('Abos ließen sich nicht benachrichtigen', { album: album.id, error });
      return 0;
    });
  }
  return sent;
}

module.exports = {
  enabled,
  options,
  stateFor,
  countFor,
  subscribeUser,
  unsubscribeUser,
  subscribeMail,
  findByToken,
  confirm,
  cancel,
  listFor,
  tick,
};
