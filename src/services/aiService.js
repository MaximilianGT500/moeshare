'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const axios = require('axios');
const sharp = require('sharp');
const brand = require('../lib/brand');
const cache = require('../lib/cache');
const logger = require('../lib/logger');
const media = require('../lib/media');
const { HttpError, badGateway, badRequest, serviceUnavailable } = require('../lib/errors');
const { baseNameOf, extensionOf, filePaths } = require('../lib/storage');
const settings = require('./settingsService');
const files = require('./fileService');
const search = require('./searchService');
const storage = require('./storageService');
const subtitles = require('./subtitleService');

const fsp = fs.promises;
const log = logger.scope('ki');

const TIMEOUT_MS = 180 * 1000;
const SPEECH_TIMEOUT_MS = 30 * 60 * 1000;
const PICTURE_SIDE = 1024;
const MAX_SPEECH_SECONDS = 4 * 60 * 60;
const NOT_READY = 'Der KI-Helfer ist auf diesem Server nicht eingerichtet.';

const base = () => String(settings.get('ai.baseUrl') || '').replace(/\/+$/, '');
const speechBase = () => String(settings.get('ai.speechUrl') || settings.get('ai.baseUrl') || '').replace(/\/+$/, '');
const active = () => Boolean(settings.get('ai.enabled'));
const canDescribe = () => active() && Boolean(base() && settings.get('ai.visionModel'));
const canTranscribe = () => active() && media.ffmpegAvailable && Boolean(speechBase() && settings.get('ai.speechModel'));

const headers = (key = settings.get('ai.apiKey')) => ({
  'User-Agent': brand.userAgent(),
  ...(key ? { Authorization: `Bearer ${key}` } : {}),
});

function explain(error) {
  if (error instanceof HttpError) return error;
  const status = error.response ? error.response.status : 0;
  if (status === 401 || status === 403) return badGateway('Der KI-Dienst lehnt den Schlüssel ab.', { code: 'ai' });
  if (status === 404) return badGateway('Der KI-Dienst kennt diese Adresse oder dieses Modell nicht.', { code: 'ai' });
  if (status === 429) return badGateway('Der KI-Dienst nimmt gerade keine Anfragen mehr an.', { code: 'ai' });
  if (status) return badGateway(`Der KI-Dienst antwortet mit HTTP ${status}.`, { code: 'ai' });
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')
    return badGateway('Der KI-Dienst hat zu lange gebraucht.', { code: 'ai' });
  return badGateway('Der KI-Dienst ist nicht erreichbar.', { code: 'ai' });
}

async function request(options) {
  try {
    return (
      await axios({ proxy: false, maxRedirects: 0, maxContentLength: 20 * 1024 * 1024, maxBodyLength: 200 * 1024 * 1024, ...options })
    ).data;
  } catch (error) {
    log.debug('Der KI-Dienst hat nicht geantwortet', { status: error.response && error.response.status, code: error.code });
    throw explain(error);
  }
}

async function models({ baseUrl = base(), apiKey = settings.get('ai.apiKey') } = {}) {
  const target = String(baseUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(target)) throw badRequest('Gib zuerst die Adresse des Dienstes ein.', { field: 'ai.baseUrl' });
  const data = await request({ method: 'get', url: `${target}/models`, headers: headers(apiKey), timeout: 15000 });
  const list = Array.isArray(data && data.data) ? data.data : Array.isArray(data && data.models) ? data.models : [];
  return list
    .map((entry) => String(entry.id || entry.name || entry.model || ''))
    .filter((name) => /^[\w./:@+-]{1,120}$/.test(name))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 300);
}

async function pictureOf(record) {
  const { type } = files.typeOf(record.filename, record.syntax);
  const paths = filePaths(record.username, record.filename);
  const relative =
    type === 'image' ? `${record.username}/preview/${record.filename}` : `${record.username}/preview/${baseNameOf(record.filename)}.jpg`;
  const local = type === 'image' ? [paths.preview, paths.file] : [paths.poster];
  let source = local.find((file) => fs.existsSync(file)) || null;
  if (!source && record.storage === 's3') {
    if (storage.hasVariant(record, type === 'image' ? 'preview' : 'poster')) source = await storage.readRemote(relative);
    else if (type === 'image') source = await storage.readRemote(`${record.username}/${record.filename}`);
  }
  if (!source) throw badRequest('Von dieser Datei gibt es kein Bild, das sich beschreiben lässt.');
  return sharp(source, { failOn: 'none' })
    .rotate()
    .resize({ width: PICTURE_SIDE, height: PICTURE_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82 })
    .toBuffer();
}

const PROMPTS = {
  de: 'Beschreibe dieses Bild auf Deutsch. Antworte nur mit einem JSON-Objekt mit den Feldern "title" (kurzer Titel, höchstens 60 Zeichen, ohne Anführungszeichen), "alt" (Alternativtext in ein bis zwei sachlichen Sätzen für Menschen, die das Bild nicht sehen; steht lesbarer Text im Bild, nenne das Wichtigste) und "tags" (drei bis sechs einzelne, kleingeschriebene Schlagwörter). Kein weiterer Text.',
  en: 'Describe this image in English. Reply with a JSON object only, with the fields "title" (short title, at most 60 characters, no quotation marks), "alt" (alternative text in one or two factual sentences for people who cannot see the image; if there is readable text in it, mention the essentials) and "tags" (three to six single lower-case keywords). No other text.',
};

function parseAnswer(content) {
  const text = Array.isArray(content) ? content.map((part) => (part && part.text) || '').join('') : String(content || '');
  const clean = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const from = clean.indexOf('{');
  const to = clean.lastIndexOf('}');
  let value = null;
  if (from !== -1 && to > from) {
    try {
      value = JSON.parse(clean.slice(from, to + 1));
    } catch {}
  }
  if (!value || typeof value !== 'object') {
    if (!clean || clean.startsWith('{')) return null;
    value = { alt: clean };
  }
  const line = (entry, max) =>
    typeof entry === 'string'
      ? entry
          .replace(/\s+/g, ' ')
          .replace(/^["'„“]+|["'“”]+$/g, '')
          .trim()
          .slice(0, max)
      : '';
  const tags = Array.isArray(value.tags) ? value.tags : typeof value.tags === 'string' ? value.tags.split(',') : [];
  const result = {
    title: line(value.title, 80),
    alt: files.cleanAlt(line(value.alt || value.description, 500)) || '',
    tags: files.normalizeTags(tags.map((tag) => String(tag))).slice(0, 6),
  };
  return result.title || result.alt || result.tags.length ? result : null;
}

async function describe(record, { language = settings.get('site.language') } = {}) {
  if (!canDescribe()) throw serviceUnavailable(NOT_READY);
  const { type } = files.typeOf(record.filename, record.syntax);
  if (type !== 'image' && type !== 'video') throw badRequest('Beschreiben lassen sich nur Bilder und Videos.');
  const picture = await pictureOf(record);
  const data = await request({
    method: 'post',
    url: `${base()}/chat/completions`,
    headers: headers(),
    timeout: TIMEOUT_MS,
    data: {
      model: settings.get('ai.visionModel'),
      temperature: 0.2,
      max_tokens: 600,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: PROMPTS[language] || PROMPTS.de },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${picture.toString('base64')}` } },
          ],
        },
      ],
    },
  });
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const answer = choice && choice.message ? parseAnswer(choice.message.content) : null;
  if (!answer) throw badGateway('Der KI-Dienst hat keine brauchbare Beschreibung geliefert.', { code: 'ai' });
  return answer;
}

async function describeMissing(user, ids, progress = () => {}) {
  const result = { described: 0, skipped: 0, failed: 0 };
  let done = 0;
  for (const id of ids) {
    const record = await files.findById(id);
    const { type } = record ? files.typeOf(record.filename, record.syntax) : { type: null };
    if (!record || record.username !== user.username || record.deleted_at || !['image', 'video'].includes(type) || record.alt_text) {
      result.skipped += 1;
    } else {
      try {
        const answer = await describe(record, { language: user.language || undefined });
        if (answer.alt) await files.patch(record, { alt_text: answer.alt });
        result.described += 1;
      } catch (error) {
        result.failed += 1;
        if (!result.described && result.failed >= 3) throw error;
      }
    }
    done += 1;
    progress(done / ids.length, { ...result });
  }
  return result;
}

const automatic = () => canDescribe() && Boolean(settings.get('ai.autoDescribe'));
let chain = Promise.resolve();

function later(record) {
  if (!automatic()) return;
  chain = chain
    .then(async () => {
      const fresh = await files.findById(record.id);
      if (!fresh || fresh.deleted_at || fresh.alt_text || !automatic()) return;
      const answer = await describe(fresh);
      const latest = await files.findById(record.id);
      if (answer.alt && latest && !latest.alt_text) await files.patch(latest, { alt_text: answer.alt });
    })
    .catch((error) => log.debug('Alternativtext nicht vorgeschlagen', { file: record.filename, error }));
}

async function localSource(record) {
  const { file } = filePaths(record.username, record.filename);
  if (fs.existsSync(file)) return { file, release: async () => {} };
  const temporary = path.join(os.tmpdir(), `moeshare-speech-${crypto.randomUUID()}${extensionOf(record.filename)}`);
  const { stream } = await storage.openRead(record);
  await pipeline(stream, fs.createWriteStream(temporary));
  return { file: temporary, release: () => fsp.rm(temporary, { force: true }) };
}

const clock = (seconds) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const part = (value, size = 2) => String(value).padStart(size, '0');
  return `${part(Math.floor(ms / 3600000))}:${part(Math.floor(ms / 60000) % 60)}:${part(Math.floor(ms / 1000) % 60)}.${part(ms % 1000, 3)}`;
};

function segmentsOf(data) {
  const list = Array.isArray(data && data.segments) ? data.segments : [];
  const segments = list
    .map((entry) => [
      Math.max(0, Number(entry.start) || 0),
      Math.max(0, Number(entry.end) || 0),
      String(entry.text || '')
        .replace(/\s+/g, ' ')
        .trim(),
    ])
    .filter(([, , text]) => text);
  if (segments.length) return segments;
  const text = String((data && data.text) || (typeof data === 'string' ? data : ''))
    .replace(/\s+/g, ' ')
    .trim();
  return text ? [[0, Math.max(2, Number(data && data.duration) || 0), text]] : [];
}

async function transcribe(record, { language = null, onProgress = () => {} } = {}) {
  if (!canTranscribe()) throw serviceUnavailable(NOT_READY);
  const { type } = files.typeOf(record.filename, record.syntax);
  if (type !== 'audio' && type !== 'video') throw badRequest('Mitschreiben geht nur bei Audio und Video.');
  const source = await localSource(record);
  const sound = path.join(os.tmpdir(), `moeshare-speech-${crypto.randomUUID()}.mp3`);
  try {
    const info = await media.probe(source.file);
    if (!info.audio) throw badRequest('Diese Datei hat keinen Ton.');
    if (info.duration > MAX_SPEECH_SECONDS) throw badRequest('Mitschriften gibt es für Aufnahmen bis vier Stunden.');
    onProgress(0.05);
    await media.speechTrack(source.file, sound, { duration: info.duration, onProgress: (value) => onProgress(0.05 + value * 0.25) });
    const form = new FormData();
    form.append('model', settings.get('ai.speechModel'));
    form.append('response_format', 'verbose_json');
    if (language) form.append('language', language);
    form.append('file', new Blob([await fsp.readFile(sound)], { type: 'audio/mpeg' }), 'aufnahme.mp3');
    onProgress(0.35);
    const data = await request({
      method: 'post',
      url: `${speechBase()}/audio/transcriptions`,
      headers: headers(),
      timeout: SPEECH_TIMEOUT_MS,
      data: form,
    });
    const segments = segmentsOf(data);
    if (!segments.length) throw badGateway('Der KI-Dienst hat keine Sprache erkannt.', { code: 'ai' });
    const spoken = String((data && data.language) || language || '').toLowerCase();
    return { segments, language: spoken, duration: info.duration };
  } finally {
    await source.release().catch(() => {});
    await fsp.rm(sound, { force: true });
  }
}

const NAMES = {
  german: 'de',
  english: 'en',
  french: 'fr',
  spanish: 'es',
  italian: 'it',
  japanese: 'ja',
  dutch: 'nl',
  polish: 'pl',
  turkish: 'tr',
};
const LABELS = {
  de: 'Deutsch',
  en: 'English',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  ja: '日本語',
  nl: 'Nederlands',
  pl: 'Polski',
  tr: 'Türkçe',
};

async function writeDown(record, { language = null, onProgress } = {}) {
  const result = await transcribe(record, { language, onProgress });
  const code = NAMES[result.language] || (/^[a-z]{2,3}$/.test(result.language) ? result.language : settings.get('site.language'));
  const body = result.segments.map(([, , text]) => text).join('\n');
  const layout = { segments: result.segments.map(([start, end, text]) => [Math.round(start * 1000), Math.round(end * 1000), text]) };
  await search.put(record.id, { body, layout, source: 'speech' });
  await files.patch(record, { recognized: 'text' });
  let subtitle = null;
  if (files.typeOf(record.filename, record.syntax).type === 'video') {
    const content = `WEBVTT\n\n${result.segments.map(([start, end, text]) => `${clock(start)} --> ${clock(Math.max(end, start + 0.4))}\n${text}`).join('\n\n')}\n`;
    subtitle = await subtitles.add(record.id, { language: code, label: `${LABELS[code] || code.toUpperCase()} (KI)`, content });
  }
  cache.clear();
  log.info('Mitschrift erstellt', { user: record.username, file: record.filename, segments: result.segments.length });
  return { language: code, segments: result.segments.length, subtitle };
}

module.exports = { canDescribe, canTranscribe, models, describe, describeMissing, later, writeDown, parseAnswer };
