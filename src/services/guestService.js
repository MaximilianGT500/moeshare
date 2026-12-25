'use strict';

const crypto = require('crypto');
const db = require('../lib/db');
const ephemeral = require('../lib/ephemeral');
const secrets = require('../lib/secrets');
const { berlinDay } = require('../lib/format');
const { badRequest, gone, notFound, tooManyRequests } = require('../lib/errors');
const settings = require('./settingsService');
const files = require('./fileService');
const users = require('./userService');

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSED = 'Hochladen ohne Konto ist auf diesem Server abgeschaltet.';

let signingKey = null;

function sign(record) {
  if (!signingKey) signingKey = crypto.createHmac('sha256', secrets.loadKey()).update('moeshare-guest-v1').digest();
  return crypto.createHmac('sha256', signingKey).update(`${record.id}:${record.created_at}`).digest('base64url').slice(0, 32);
}

async function account() {
  if (!settings.get('guests.enabled')) return null;
  const name = settings.get('guests.account');
  const user = name ? await users.findByName(name) : null;
  return user && user.status === 'active' ? user : null;
}

async function publicInfo() {
  if (!(await account())) return null;
  return {
    maxFileBytes: settings.get('guests.maxFileBytes'),
    expiry: settings.get('guests.expiry'),
    types: settings.get('guests.types'),
    perDay: settings.get('guests.perDay'),
  };
}

async function assertOpen() {
  const user = await account();
  if (!user) throw gone(CLOSED);
  return user;
}

const visitorKey = (req) =>
  crypto
    .createHmac('sha256', secrets.loadKey())
    .update(`guest:${berlinDay(new Date())}:${req.ip || ''}`)
    .digest('hex')
    .slice(0, 40);

async function assertAllowance(req) {
  const entry = await ephemeral.get('guest', visitorKey(req));
  if (entry && entry.count >= settings.get('guests.perDay')) {
    throw tooManyRequests('Für heute sind es genug Uploads ohne Konto. Morgen geht es weiter.', { code: 'guest_limit' });
  }
}

async function count(req) {
  const key = visitorKey(req);
  const entry = await ephemeral.get('guest', key);
  await ephemeral.put('guest', key, { count: ((entry && entry.count) || 0) + 1 }, DAY_MS);
}

function assertType(filename) {
  const { type } = files.typeOf(filename);
  const allowed = settings.get('guests.types');
  if (allowed === 'any') return;
  if (allowed === 'images' && type === 'image') return;
  if (allowed === 'media' && ['image', 'video', 'audio'].includes(type)) return;
  throw badRequest(allowed === 'images' ? 'Hier gehen nur Bilder.' : 'Hier gehen nur Bilder, Videos und Audio.', { code: 'type' });
}

const removalToken = (record) => `${record.id}.${sign(record)}`;

async function byToken(token) {
  const match = /^(\d{1,15})\.([A-Za-z0-9_-]{32})$/.exec(String(token || ''));
  const record = match ? await db.get('SELECT * FROM file_data WHERE id = ?', [Number(match[1])]) : null;
  const valid = record && crypto.timingSafeEqual(Buffer.from(sign(record)), Buffer.from(match[2]));
  if (!valid || record.deleted_at) throw notFound('Diese Datei gibt es nicht (mehr).');
  return record;
}

async function remove(token) {
  const record = await byToken(token);
  await files.discard(record, { permanent: true });
}

module.exports = { CLOSED, account, publicInfo, assertOpen, assertAllowance, count, assertType, removalToken, byToken, remove };
