'use strict';

const crypto = require('crypto');
const ephemeral = require('../lib/ephemeral');
const logger = require('../lib/logger');
const { notFound } = require('../lib/errors');
const bell = require('./notificationService');

const log = logger.scope('aufgaben');

const TTL = 12 * 60 * 60 * 1000;
const THROTTLE_MS = 700;
const QUIET_MS = 12 * 1000;

const LABELS = {
  clip: 'Dein Ausschnitt ist fertig',
  gif: 'Dein GIF ist fertig',
  convert: 'Dein Video ist fertig umgerechnet',
  sound: 'Die Tonspur ist fertig',
  transcribe: 'Die Mitschrift ist fertig',
  describe: 'Die Alternativtexte sind fertig',
  pdf: 'Dein PDF ist fertig',
};

function announce(user, kind, result, error) {
  if (!LABELS[kind]) return;
  const file = result && result.file;
  bell
    .tell(user.id, 'jobs', (t) => ({
      title: error ? t('Eine Aufgabe hat nicht geklappt') : t(LABELS[kind]),
      body: error ? t(error.message) : (file && (file.title || file.originalName || file.filename)) || '',
      url: file && file.urls ? file.urls.view : '/dashboard',
    }))
    .catch(() => {});
}

function start(user, kind, runner, { detail = null } = {}) {
  const id = crypto.randomBytes(12).toString('base64url');
  let job = { id, kind, userId: user.id, state: 'running', progress: 0, detail, startedAt: Date.now(), result: null, error: null };
  let queue = ephemeral.put('job', id, job, TTL);
  let finished = false;
  let last = 0;
  const save = (next) => {
    job = next;
    queue = queue.then(() => ephemeral.put('job', id, job, TTL)).catch(() => {});
    return queue;
  };
  const update = (fraction, extra = undefined) => {
    if (finished) return;
    const now = Date.now();
    if (now - last < THROTTLE_MS && extra === undefined) return;
    last = now;
    save({
      ...job,
      progress: Math.max(0, Math.min(1, Math.round((Number(fraction) || 0) * 1000) / 1000)),
      detail: extra === undefined ? job.detail : extra,
    });
  };
  const ready = queue.then(() =>
    Promise.resolve()
      .then(() => runner(update))
      .then(
        (result) => {
          finished = true;
          if (Date.now() - job.startedAt > QUIET_MS) announce(user, kind, result, null);
          return save({ ...job, state: 'done', progress: 1, result: result === undefined ? null : result, finishedAt: Date.now() });
        },
        (error) => {
          finished = true;
          if (!error.status) log.warn('Eine Aufgabe ist fehlgeschlagen', { kind, error });
          if (Date.now() - job.startedAt > QUIET_MS) announce(user, kind, null, error);
          return save({
            ...job,
            state: 'error',
            error: { message: error.message, status: error.status || 500, code: error.code || null },
            finishedAt: Date.now(),
          });
        }
      )
  );
  return { job, ready };
}

async function get(user, id, { admin = false } = {}) {
  const job = typeof id === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(id) ? await ephemeral.get('job', id) : null;
  if (!job || (!admin && job.userId !== user.id)) throw notFound('Diese Aufgabe gibt es nicht (mehr).');
  return job;
}

module.exports = { start, get };
