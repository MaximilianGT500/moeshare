'use strict';

const crypto = require('crypto');
const db = require('../lib/db');
const i18n = require('../lib/i18n');
const tpl = require('../lib/embedTemplate');
const { escapeHtml, formatBytes, splitBerlinDate } = require('../lib/format');
const { extensionOf } = require('../lib/storage');
const { isSealedName } = require('../lib/sealed');
const { isCrawler } = require('../lib/crawlers');
const { discoveryTag } = require('../lib/oembed');
const settings = require('./settingsService');
const files = require('./fileService');
const storage = require('./storageService');

const MIME = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/opus',
};

function parseTemplate(raw) {
  if (!raw) return null;
  try {
    return tpl.normalizeTemplate(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function templateFor(username) {
  if (settings.get('embed.allowUserTemplates')) {
    const row = await db.get('SELECT embed FROM users WHERE username = ?', [username]);
    const own = parseTemplate(row && row.embed);
    if (own) return own;
  }
  return settings.get('embed.default');
}

function valuesForRecord(record) {
  const { date, time } = splitBerlinDate(record.creation_date);
  return tpl.valuesFor(
    {
      filename: record.filename,
      sizeText: formatBytes(record.size_bytes || 0),
      dateText: date,
      timeText: time,
      username: record.username,
      views: record.views || 0,
      width: record.resolution_width || 0,
      height: record.resolution_height || 0,
      type: files.typeOf(record.filename).type,
    },
    settings.get('site.title'),
    settings.get('site.language')
  );
}

const ENGLISH_DESCRIPTION = '{size}, uploaded on {date}';

function localized(template) {
  if (settings.get('site.language') !== 'en' || template.description !== tpl.DEFAULT_TEMPLATE.description) return template;
  return { ...template, description: ENGLISH_DESCRIPTION };
}

const meaningfulColor = (hex) => (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== '#ffffff' ? hex : null);

function colorFor(template, record) {
  if (template.color.mode === 'random') return `#${crypto.randomBytes(3).toString('hex')}`;
  if (template.color.mode === 'dominant') return meaningfulColor(record.dominant_color) || template.color.value;
  return template.color.value;
}

async function embedFor(record) {
  const template = await templateFor(record.username);
  return { ...tpl.render(localized(template), valuesForRecord(record)), themeColor: colorFor(template, record) };
}

function lockedTags(record, urls, locale) {
  const tag = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  const title = i18n.translate(
    settings.get('site.language'),
    record.password_hash ? 'Geschützte Datei' : Number(record.restricted) ? 'Private Datei' : 'Datei zum einmaligen Abruf'
  );
  return [
    tag('property', 'og:url', urls.view),
    tag('property', 'og:locale', locale),
    tag('property', 'og:type', 'website'),
    tag('property', 'og:title', title),
    tag('property', 'og:site_name', settings.get('site.title')),
    tag('name', 'robots', 'noindex'),
  ].join('\n  ');
}

const hasWarning = (record) => record.warning !== null && record.warning !== undefined;

function warningTitle(record) {
  const language = settings.get('site.language');
  const label = i18n.translate(language, 'Inhaltswarnung');
  return record.warning ? `⚠️ ${label}: ${record.warning}` : `⚠️ ${label}`;
}

function warningTags(record, embed, urls, type, locale) {
  const tag = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  const tags = [
    tag('property', 'og:url', urls.view),
    tag('property', 'og:locale', locale),
    tag('property', 'og:type', 'website'),
    tag('property', 'og:title', warningTitle(record)),
    tag('property', 'og:description', i18n.translate(settings.get('site.language'), 'Öffne den Link, um den Inhalt zu sehen.')),
    tag('property', 'og:site_name', (embed.enabled && embed.siteName) || settings.get('site.title')),
    tag('name', 'theme-color', embed.themeColor),
  ];
  if (type === 'image' || type === 'video') {
    tags.push(
      tag('property', 'og:image', `${urls.view}/blur.jpg`),
      tag('name', 'twitter:image', `${urls.view}/blur.jpg`),
      tag('name', 'twitter:card', 'summary_large_image')
    );
  }
  return tags.join('\n  ');
}

function sealedTags(urls, locale) {
  const tag = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  const language = settings.get('site.language');
  return [
    tag('property', 'og:url', urls.view),
    tag('property', 'og:locale', locale),
    tag('property', 'og:type', 'website'),
    tag('property', 'og:title', i18n.translate(language, 'Verschlüsselte Datei')),
    tag('property', 'og:description', i18n.translate(language, 'Wird erst im Browser entschlüsselt. Den Schlüssel enthält nur der Link.')),
    tag('property', 'og:site_name', settings.get('site.title')),
    tag('name', 'robots', 'noindex'),
  ].join('\n  ');
}

function metaTags(record, embed, { domain = null, locale = 'de_DE' } = {}) {
  const { type } = files.typeOf(record.filename, record.syntax);
  const ext = extensionOf(record.filename);
  const urls = files.urlsFor(record, { domain });
  if (record.password_hash || record.max_views || Number(record.restricted)) return lockedTags(record, urls, locale);
  if (isSealedName(record.filename)) return sealedTags(urls, locale);
  if (hasWarning(record)) return warningTags(record, embed, urls, type, locale);
  const width = record.resolution_width || 0;
  const height = record.resolution_height || 0;
  const tag = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  const tags = [tag('property', 'og:url', urls.view), tag('property', 'og:locale', locale)];

  const own = record.description ? String(record.description).replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (embed.enabled) {
    if (embed.siteName) tags.push(tag('property', 'og:site_name', embed.siteName));
    if (embed.title) tags.push(tag('property', 'og:title', embed.title));
    if (embed.description && !own) tags.push(tag('property', 'og:description', embed.description));
  }
  if (own) tags.push(tag('property', 'og:description', own), tag('name', 'description', own));
  tags.push(tag('name', 'theme-color', embed.themeColor));

  if (type === 'image') {
    tags.push(tag('property', 'og:type', 'website'), tag('property', 'og:image', urls.display), tag('name', 'twitter:image', urls.display));
    if (width && height) tags.push(tag('property', 'og:image:width', width), tag('property', 'og:image:height', height));
    if (record.alt_text) tags.push(tag('property', 'og:image:alt', record.alt_text), tag('name', 'twitter:image:alt', record.alt_text));
    tags.push(tag('name', 'twitter:card', embed.largeImage ? 'summary_large_image' : 'summary'));
  } else if (type === 'video') {
    const source = urls.playback || urls.direct;
    tags.push(
      tag('property', 'og:type', 'video.other'),
      tag('property', 'og:video', source),
      tag('property', 'og:video:url', source),
      tag('property', 'og:video:type', urls.playback ? 'video/mp4' : MIME[ext] || 'video/mp4')
    );
    if (source.startsWith('https://')) tags.push(tag('property', 'og:video:secure_url', source));
    if (width && height) tags.push(tag('property', 'og:video:width', width), tag('property', 'og:video:height', height));
    if (storage.hasVariant(record, 'poster')) tags.push(tag('property', 'og:image', urls.preview));
  } else if (type === 'audio') {
    tags.push(
      tag('property', 'og:type', 'music.song'),
      tag('property', 'og:audio', urls.direct),
      tag('property', 'og:audio:type', MIME[ext] || 'audio/mpeg')
    );
    const meta = files.audioOf(record.audio_meta);
    if (meta && meta.cover && storage.hasVariant(record, 'poster')) {
      tags.push(
        tag('property', 'og:image', urls.preview),
        tag('name', 'twitter:image', urls.preview),
        tag('name', 'twitter:card', 'summary')
      );
    }
    if (meta && meta.artist) tags.push(tag('property', 'music:musician', meta.artist));
    if (meta && meta.album) tags.push(tag('property', 'music:album', meta.album));
    if (meta && meta.title && !(embed.enabled && embed.title) && !record.title)
      tags.push(tag('property', 'og:title', meta.artist ? `${meta.artist} – ${meta.title}` : meta.title));
  } else {
    tags.push(tag('property', 'og:type', 'website'));
  }

  tags.push(discoveryTag(urls.view, (embed.enabled && embed.title) || record.title || record.original_name || record.filename));
  return tags.join('\n  ');
}

function oembedFor(embed) {
  const doc = { version: '1.0', type: 'link' };
  if (!embed.enabled) return doc;
  if (embed.title) doc.title = embed.title;
  if (embed.author) doc.author_name = embed.author;
  if (embed.authorUrl) doc.author_url = embed.authorUrl;
  if (embed.siteName) doc.provider_name = embed.siteName;
  if (embed.siteUrl) doc.provider_url = embed.siteUrl;
  return doc;
}

async function userTemplate(userId) {
  const row = await db.get('SELECT embed FROM users WHERE id = ?', [userId]);
  return parseTemplate(row && row.embed);
}

async function setUserTemplate(userId, template) {
  const value = template === null ? null : JSON.stringify(tpl.normalizeTemplate(template));
  await db.run('UPDATE users SET embed = ? WHERE id = ?', [value, userId]);
}

async function builderData(user) {
  const [own, recent] = await Promise.all([userTemplate(user.id), files.listForUser(user.username, { page: 1, limit: 12 })]);
  return {
    own,
    defaultTemplate: localized(settings.get('embed.default')),
    builtinTemplate: tpl.DEFAULT_TEMPLATE,
    allowCustom: settings.get('embed.allowUserTemplates'),
    samples: recent.files,
    siteTitle: settings.get('site.title'),
    dominantColors: settings.get('uploads.dominantColor'),
  };
}

module.exports = {
  embedFor,
  metaTags,
  oembedFor,
  isCrawler,
  userTemplate,
  setUserTemplate,
  localized,
  builderData,
  hasWarning,
  warningTitle,
};
