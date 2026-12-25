'use strict';

const crypto = require('crypto');
const config = require('../config');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { badRequest, HttpError } = require('../lib/errors');
const { readLegacyEnv } = require('../lib/legacyEnv');
const { DEFAULT_TEMPLATE, normalizeTemplate } = require('../lib/embedTemplate');
const { DEFAULT_DESIGN, normalizeDesign } = require('../lib/viewDesign');
const { STYLES, LINK_STYLES } = require('../lib/slugs');
const { MAX_PHRASES, cleanPhrase } = require('../lib/memes');
const { EXPIRY_CHOICES } = require('../lib/expiry');
const secrets = require('../lib/secrets');

const log = logger.scope('settings');

const META_IMPORTED = '_meta.importedAt';
const META_REVISION = '_meta.revision';

const WEBHOOK_EVENTS = ['upload', 'delete', 'user', 'security', 'processing', 'report', 'system', 'virus', 'album', 'import'];
const EMAIL_PATTERN = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const HOME_STATS = ['files', 'storage', 'views', 'users', 'images', 'videos', 'audio', 'today'];

const extension = (item) => {
  const ext = `.${String(item).trim().toLowerCase().replace(/^\.+/, '')}`;
  return /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : null;
};
const hostPattern = (item) => {
  let text = String(item).trim().toLowerCase();
  if (/^https?:\/\//.test(text)) {
    try {
      text = new URL(text).hostname;
    } catch {
      return null;
    }
  }
  text = text.replace(/\/.*$/, '').replace(/\.$/, '');
  return /^(\*\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(text) && text.length <= 253
    ? text
    : null;
};
const snowflake = (item) => (/^\d{5,25}$/.test(String(item).trim()) ? String(item).trim() : null);
const oidcGroup = (item) => {
  const text = String(item).trim();
  return text && text.length <= 200 && !/[\r\n]/.test(text) ? text : null;
};
const blockedWord = (item) => {
  const text = String(item).replace(/\s+/g, ' ').trim().toLowerCase();
  return text && text.length <= 60 ? text : null;
};

const clientId = (max = 200) => ({
  type: 'string',
  default: '',
  allowEmpty: true,
  max,
  pattern: /^\S+$/,
  patternMessage: 'Die Client-ID enthält keine Leerzeichen.',
});

const AI_MODEL = /^[\w./:@+-]+$/;
const AI_MODEL_MESSAGE = 'Der Name des Modells enthält keine Leerzeichen, z. B. qwen3-vl:4b.';
const ocrLanguage = (item) => {
  const text = String(item).trim();
  return /^[A-Za-z0-9_]{2,20}$/.test(text) ? text : null;
};

const OAUTH_PROVIDERS = ['discord', 'github', 'google', 'microsoft', 'gitlab', 'oidc'];

const DEFINITIONS = {
  'site.title': { type: 'string', default: 'MoeShare', max: 60 },
  'site.favicon': { type: 'url', default: '', allowEmpty: true, allowPath: true },
  'site.baseUrl': { type: 'url', default: () => `http://localhost:${config.port}`, origin: true },
  'site.redirectUrl': { type: 'url', default: '', allowEmpty: true },
  'site.copyright': { type: 'string', default: '', allowEmpty: true, max: 200 },
  'site.uiColor': { type: 'color', default: '#8b5cf6' },
  'site.links': { type: 'links', default: [], max: 8 },
  'site.language': { type: 'enum', values: ['de', 'en'], default: 'de' },
  'site.detectLanguage': { type: 'bool', default: true },
  'site.domains': { type: 'domains', default: [], max: 10 },
  'site.pwa': { type: 'bool', default: true },
  'push.enabled': { type: 'bool', default: true },
  'site.poweredBy': { type: 'bool', default: true },
  'site.showVersion': { type: 'bool', default: true },

  'legal.imprintUrl': { type: 'url', default: '', allowEmpty: true, allowPath: true },
  'legal.imprintText': { type: 'string', default: '', allowEmpty: true, multiline: true, max: 20000 },
  'legal.privacyUrl': { type: 'url', default: '', allowEmpty: true, allowPath: true },
  'legal.privacyText': { type: 'string', default: '', allowEmpty: true, multiline: true, max: 100000 },

  'home.enabled': { type: 'bool', default: () => !get('site.redirectUrl') },
  'home.headline': { type: 'string', default: '', allowEmpty: true, max: 80 },
  'home.text': {
    type: 'string',
    default: 'Bilder, Videos und Dateien teilen: schnell hochgeladen, schön verlinkt und mit einer Vorschau, die überall gut aussieht.',
    allowEmpty: true,
    multiline: true,
    max: 600,
  },
  'home.stats': { type: 'list', values: HOME_STATS, default: ['files', 'storage', 'views', 'users'] },
  'home.activity': { type: 'bool', default: true },
  'home.signIn': { type: 'bool', default: true },

  'uploads.maxFileBytes': { type: 'bytes', default: null },
  'uploads.defaultQuotaBytes': { type: 'bytes', default: null },
  'uploads.preview': { type: 'bool', default: true },
  'uploads.removeMetadata': { type: 'bool', default: true },
  'uploads.urlStyle': { type: 'enum', values: STYLES, default: 'uuid' },
  'uploads.phrases': { type: 'list', item: cleanPhrase, max: MAX_PHRASES, default: [] },
  'uploads.defaultExpiry': { type: 'enum', values: EXPIRY_CHOICES, default: 'never' },
  'uploads.maxExpiry': { type: 'enum', values: EXPIRY_CHOICES, default: 'never' },
  'uploads.texts': { type: 'bool', default: true },
  'uploads.textMaxBytes': { type: 'bytes', default: 1024 * 1024 },
  'uploads.hls': { type: 'bool', default: false },
  'uploads.webVideo': { type: 'enum', values: ['auto', 'off'], default: 'auto' },
  'uploads.dominantColor': { type: 'bool', default: true },
  'uploads.urlFetch': { type: 'bool', default: true },
  'uploads.formats.image': {
    type: 'list',
    item: extension,
    max: 40,
    default: [
      '.jpg',
      '.jpeg',
      '.png',
      '.bmp',
      '.svg',
      '.webp',
      '.tif',
      '.tiff',
      '.avif',
      '.heic',
      '.heif',
      '.psd',
      '.cr2',
      '.cr3',
      '.nef',
      '.arw',
      '.dng',
      '.orf',
      '.rw2',
      '.raf',
    ],
  },
  'uploads.formats.video': { type: 'list', item: extension, max: 40, default: ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.wmv'] },
  'uploads.formats.audio': {
    type: 'list',
    item: extension,
    max: 40,
    default: ['.mp3', '.wav', '.ogg', '.aac', '.flac', '.m4a', '.opus', '.weba'],
  },
  'uploads.blockedTypes': { type: 'list', item: extension, max: 100, default: [] },
  'uploads.blockPrograms': { type: 'bool', default: false },
  'uploads.encrypted': { type: 'bool', default: true },
  'hotlink.enabled': { type: 'bool', default: false },
  'hotlink.allowed': { type: 'list', item: hostPattern, max: 100, default: [] },
  'hotlink.allowEmpty': { type: 'bool', default: true },
  'uploads.chunked': { type: 'bool', default: true },
  'uploads.resumeHours': { type: 'int', min: 1, max: 168, default: 24 },
  'uploads.deduplicate': { type: 'bool', default: true },
  'uploads.versions': { type: 'bool', default: true },
  'uploads.versionsKeep': { type: 'int', min: 1, max: 100, default: 10 },
  'uploads.phone': { type: 'bool', default: true },
  'uploads.webdav': { type: 'bool', default: true },
  'uploads.terminal': { type: 'bool', default: true },
  'uploads.shareLinks': { type: 'bool', default: true },
  'uploads.extension': { type: 'bool', default: true },

  'images.optimize': { type: 'bool', default: false },
  'images.format': { type: 'enum', values: ['keep', 'webp', 'avif'], default: 'webp' },
  'images.quality': { type: 'int', min: 40, max: 100, default: 82 },
  'images.maxDimension': { type: 'int', min: 0, max: 30000, default: 0 },
  'images.keepOriginal': { type: 'bool', default: false },
  'images.watermarks': { type: 'bool', default: true },
  'images.convertHeic': { type: 'bool', default: true },
  'images.transforms': { type: 'bool', default: true },
  'images.transformCache': { type: 'bytes', default: 512 * 1024 * 1024 },

  'search.content': { type: 'bool', default: true },
  'ocr.enabled': { type: 'bool', default: true },
  'ocr.languages': { type: 'list', item: ocrLanguage, max: 8, default: ['deu', 'eng'] },

  'ai.enabled': { type: 'bool', default: false },
  'ai.baseUrl': { type: 'url', default: '', allowEmpty: true },
  'ai.apiKey': { type: 'secret', default: '', max: 400 },
  'ai.visionModel': { type: 'string', default: '', allowEmpty: true, max: 120, pattern: AI_MODEL, patternMessage: AI_MODEL_MESSAGE },
  'ai.autoDescribe': { type: 'bool', default: false },
  'ai.speechUrl': { type: 'url', default: '', allowEmpty: true },
  'ai.speechModel': { type: 'string', default: '', allowEmpty: true, max: 120, pattern: AI_MODEL, patternMessage: AI_MODEL_MESSAGE },
  'export.enabled': { type: 'bool', default: true },

  'clamav.enabled': { type: 'bool', default: false },
  'clamav.host': {
    type: 'string',
    default: '127.0.0.1',
    max: 191,
    pattern: /^[A-Za-z0-9.:_[\]-]+$/,
    patternMessage: 'Bitte nur einen Hostnamen oder eine IP-Adresse eingeben, z. B. clamav oder 127.0.0.1.',
  },
  'clamav.port': { type: 'int', min: 1, max: 65535, default: 3310 },
  'clamav.socket': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 300,
    pattern: /^(\/\S+|\\\\[.?]\\pipe\\\S+)$/,
    patternMessage: 'Der Socket ist ein absoluter Pfad wie /run/clamav/clamd.ctl.',
  },
  'clamav.maxBytes': { type: 'bytes', default: 25 * 1024 * 1024 },
  'clamav.onError': { type: 'enum', values: ['reject', 'allow'], default: 'reject' },

  'auth.registration': { type: 'enum', values: ['closed', 'invite', 'open'], default: 'invite' },
  'auth.sessionDays': { type: 'int', min: 1, max: 365, default: 30 },
  'auth.passwordMinLength': { type: 'int', min: 8, max: 64, default: 10 },
  'auth.breachCheck': { type: 'bool', default: false },
  'auth.enforceMfa': { type: 'enum', values: ['off', 'admins', 'all'], default: 'off' },
  'auth.passkeys': { type: 'bool', default: true },
  'auth.tokenLogin': { type: 'bool', default: false },
  'auth.passwordLogin': { type: 'bool', default: true },
  'auth.loginLinks': { type: 'bool', default: true },
  'auth.loginLinkMinutes': { type: 'int', min: 1, max: 10080, default: 15 },
  'auth.loginLinkMaxMinutes': { type: 'int', min: 1, max: 43200, default: 1440 },
  'auth.emailLinks': { type: 'bool', default: true },
  'auth.discord.enabled': { type: 'bool', default: false },
  'auth.discord.clientId': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 25,
    pattern: /^\d{5,25}$/,
    patternMessage: 'Die Client-ID besteht nur aus Ziffern.',
  },
  'auth.discord.clientSecret': { type: 'secret', default: '', max: 128 },
  'auth.discord.allowRegistration': { type: 'bool', default: false },
  'auth.discord.app': { type: 'bool', default: false },
  'auth.discord.publicKey': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 64,
    pattern: /^[0-9a-fA-F]{64}$/,
    patternMessage: 'Der Public Key besteht aus 64 Zeichen, nur 0–9 und a–f.',
  },
  'auth.discord.guildId': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 25,
    pattern: /^\d{5,25}$/,
    patternMessage: 'Die Server-ID besteht nur aus Ziffern.',
  },
  'auth.discord.roleIds': { type: 'list', item: snowflake, max: 20, default: [] },
  'auth.discord.guildSkipsInvite': { type: 'bool', default: true },

  'telegram.enabled': { type: 'bool', default: false },
  'telegram.token': {
    type: 'secret',
    default: '',
    max: 100,
    pattern: /^\d{5,15}:[\w-]{20,80}$/,
    patternMessage: 'Das Bot-Token sieht so aus: 123456789:ABC… Du bekommst es von @BotFather.',
  },

  'auth.github.enabled': { type: 'bool', default: false },
  'auth.github.clientId': clientId(100),
  'auth.github.clientSecret': { type: 'secret', default: '', max: 200 },
  'auth.github.allowRegistration': { type: 'bool', default: false },
  'auth.github.baseUrl': { type: 'url', default: 'https://github.com', origin: true },

  'auth.google.enabled': { type: 'bool', default: false },
  'auth.google.clientId': clientId(),
  'auth.google.clientSecret': { type: 'secret', default: '', max: 200 },
  'auth.google.allowRegistration': { type: 'bool', default: false },

  'auth.microsoft.enabled': { type: 'bool', default: false },
  'auth.microsoft.clientId': clientId(100),
  'auth.microsoft.clientSecret': { type: 'secret', default: '', max: 200 },
  'auth.microsoft.allowRegistration': { type: 'bool', default: false },
  'auth.microsoft.tenant': {
    type: 'string',
    default: 'common',
    max: 100,
    pattern: /^[\w.-]+$/,
    patternMessage: 'Erlaubt sind common, organizations, consumers oder die Mandanten-ID.',
  },

  'auth.gitlab.enabled': { type: 'bool', default: false },
  'auth.gitlab.clientId': clientId(),
  'auth.gitlab.clientSecret': { type: 'secret', default: '', max: 200 },
  'auth.gitlab.allowRegistration': { type: 'bool', default: false },
  'auth.gitlab.baseUrl': { type: 'url', default: 'https://gitlab.com', origin: true },

  'auth.oidc.enabled': { type: 'bool', default: false },
  'auth.oidc.name': { type: 'string', default: 'SSO', max: 40 },
  'auth.oidc.issuer': { type: 'url', default: '', allowEmpty: true },
  'auth.oidc.clientId': clientId(),
  'auth.oidc.clientSecret': { type: 'secret', default: '', max: 300 },
  'auth.oidc.scopes': {
    type: 'string',
    default: 'openid profile email',
    max: 200,
    pattern: /^openid( [\w:./-]+)*$/,
    patternMessage: 'Die Scopes beginnen mit openid und sind durch Leerzeichen getrennt.',
  },
  'auth.oidc.allowRegistration': { type: 'bool', default: false },
  'auth.oidc.groupsClaim': {
    type: 'string',
    default: 'groups',
    max: 100,
    pattern: /^[\w:./-]{1,100}$/,
    patternMessage: 'Der Name des Claims besteht aus Buchstaben, Ziffern und . : / _ -.',
  },
  'auth.oidc.allowedGroups': { type: 'list', item: oidcGroup, max: 30, default: [] },
  'auth.oidc.adminGroups': { type: 'list', item: oidcGroup, max: 30, default: [] },
  'auth.oidc.groupsSkipInvite': { type: 'bool', default: true },
  'auth.oidc.syncAdmins': { type: 'bool', default: false },

  'embed.default': { type: 'embed', default: DEFAULT_TEMPLATE },
  'embed.allowUserTemplates': { type: 'bool', default: true },

  'view.default': { type: 'design', default: DEFAULT_DESIGN },
  'view.allowUserDesigns': { type: 'bool', default: true },
  'view.customCss': { type: 'enum', values: ['off', 'admins', 'all'], default: 'off' },

  'profiles.enabled': { type: 'bool', default: true },
  'profiles.avatars': { type: 'bool', default: true },
  'profiles.animatedAvatars': { type: 'bool', default: true },
  'profiles.customIcons': { type: 'bool', default: true },
  'reactions.enabled': { type: 'bool', default: true },
  'comments.mode': { type: 'enum', values: ['off', 'accounts', 'everyone'], default: 'accounts' },
  'comments.guestLinks': { type: 'bool', default: false },
  'comments.blockedWords': { type: 'list', item: blockedWord, max: 200, default: [] },
  'sharing.email': { type: 'bool', default: true },
  'frames.enabled': { type: 'bool', default: true },
  'autoShare.enabled': { type: 'bool', default: true },

  'domains.enabled': { type: 'bool', default: false },
  'domains.maxPerUser': { type: 'int', min: 1, max: 20, default: 3 },
  'domains.target': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 191,
    pattern: /^(?=.{1,191}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\.?$/i,
    patternMessage: 'Bitte nur einen Hostnamen wie share.example.com eingeben.',
  },
  'domains.https': { type: 'bool', default: true },
  'domains.legalRequired': { type: 'bool', default: true },

  'caddy.adminUrl': { type: 'url', default: '', allowEmpty: true },
  'caddy.tlsAddress': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 200,
    pattern: /^(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i,
    patternMessage: 'Bitte einen Host wie caddy oder caddy:443 eingeben.',
  },
  'caddy.monitor': { type: 'bool', default: true },
  'caddy.warnDays': { type: 'int', min: 1, max: 60, default: 14 },

  'requests.enabled': { type: 'bool', default: true },
  'requests.maxPerUser': { type: 'int', min: 1, max: 100, default: 20 },

  'trash.enabled': { type: 'bool', default: true },
  'trash.days': { type: 'int', min: 1, max: 365, default: 30 },

  'stats.enabled': { type: 'bool', default: true },
  'stats.retentionDays': { type: 'int', min: 30, max: 1825, default: 365 },
  'retention.unused': { type: 'enum', values: ['off', '30d', '60d', '90d', '180d', '365d', '730d'], default: 'off' },
  'retention.grace': { type: 'enum', values: ['3d', '7d', '14d', '30d'], default: '7d' },
  'retention.admins': { type: 'bool', default: false },
  'terms.enabled': { type: 'bool', default: false },
  'terms.text': { type: 'string', default: '', allowEmpty: true, multiline: true, max: 100000 },
  'terms.version': { type: 'int', min: 0, max: 100000, default: 0 },
  'terms.publishedAt': { type: 'int', min: 0, max: 99999999999999, default: 0 },

  'zip.enabled': { type: 'bool', default: true },

  'reports.enabled': { type: 'bool', default: true },

  'mail.enabled': { type: 'bool', default: false },
  'mail.host': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 191,
    pattern: /^[A-Za-z0-9.:-]+$/,
    patternMessage: 'Bitte nur den Hostnamen des Mailservers eingeben, z. B. smtp.example.com.',
  },
  'mail.port': { type: 'int', min: 1, max: 65535, default: 587 },
  'mail.security': { type: 'enum', values: ['starttls', 'tls', 'none'], default: 'starttls' },
  'mail.username': { type: 'string', default: '', allowEmpty: true, max: 191 },
  'mail.password': { type: 'secret', default: '', max: 300 },
  'mail.from': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 191,
    pattern: EMAIL_PATTERN,
    patternMessage: 'Bitte eine gültige E-Mail-Adresse wie name@example.com eingeben.',
  },
  'mail.fromName': { type: 'string', default: '', allowEmpty: true, max: 80 },

  'webhook.enabled': { type: 'bool', default: false },
  'webhook.url': {
    type: 'secret',
    default: '',
    max: 300,
    pattern: /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/,
    patternMessage: 'Das ist keine Discord-Webhook-Adresse (https://discord.com/api/webhooks/…).',
  },
  'webhook.name': { type: 'string', default: '', allowEmpty: true, max: 80 },
  'webhook.successColor': { type: 'color', default: '#03fc28' },
  'webhook.errorColor': { type: 'color', default: '#fc0303' },
  'webhook.events': { type: 'list', values: WEBHOOK_EVENTS, default: WEBHOOK_EVENTS },

  'links.enabled': { type: 'bool', default: true },
  'links.urlStyle': { type: 'enum', values: LINK_STYLES, default: 'random' },
  'links.customAddresses': { type: 'bool', default: true },
  'links.personalPaths': { type: 'bool', default: true },
  'links.check': { type: 'bool', default: true },
  'links.interstitial': { type: 'enum', values: ['off', 'always'], default: 'off' },

  'albums.enabled': { type: 'bool', default: true },
  'albums.subscriptions': { type: 'bool', default: true },
  'api.docs': { type: 'enum', values: ['public', 'users', 'off'], default: 'users' },

  'guests.enabled': { type: 'bool', default: false },
  'guests.account': { type: 'string', default: '', allowEmpty: true, max: 64 },
  'guests.maxFileBytes': { type: 'bytes', default: 25 * 1024 * 1024 },
  'guests.expiry': { type: 'enum', values: EXPIRY_CHOICES.filter((choice) => choice !== 'never'), default: '7d' },
  'guests.perDay': { type: 'int', min: 1, max: 1000, default: 20 },
  'guests.types': { type: 'enum', values: ['any', 'media', 'images'], default: 'media' },

  'storage.driver': { type: 'enum', values: ['local', 's3'], default: 'local' },
  'storage.s3.endpoint': { type: 'url', default: '', allowEmpty: true },
  'storage.s3.region': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 64,
    pattern: /^[a-z0-9-]+$/,
    patternMessage: 'Die Region besteht aus Kleinbuchstaben, Ziffern und Bindestrichen, z. B. eu-central-1 oder auto.',
  },
  'storage.s3.bucket': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 63,
    pattern: /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
    patternMessage: 'Bucket-Namen bestehen aus 3 bis 63 Kleinbuchstaben, Ziffern, Punkten und Bindestrichen.',
  },
  'storage.s3.accessKeyId': clientId(128),
  'storage.s3.secretAccessKey': { type: 'secret', default: '', max: 256 },
  'storage.s3.prefix': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 100,
    pattern: /^[\w.-]+(\/[\w.-]+)*\/?$/,
    patternMessage: 'Der Ordner besteht aus Buchstaben, Ziffern, Punkten, Bindestrichen und Schrägstrichen.',
  },
  'storage.s3.pathStyle': { type: 'bool', default: false },
  'storage.s3.delivery': { type: 'enum', values: ['proxy', 'redirect'], default: 'proxy' },

  'backup.enabled': { type: 'bool', default: false },
  'backup.intervalHours': { type: 'int', min: 1, max: 720, default: 24 },
  'backup.keep': { type: 'int', min: 1, max: 100, default: 7 },
  'backup.includeUploads': { type: 'bool', default: false },
  'backup.target': { type: 'enum', values: ['local', 's3'], default: 'local' },

  'system.trustProxy': { type: 'bool', default: false },
  'system.updateCheck': { type: 'bool', default: true },

  'metrics.enabled': { type: 'bool', default: false },
  'metrics.tokenHash': {
    type: 'string',
    default: '',
    allowEmpty: true,
    max: 64,
    pattern: /^[a-f0-9]{64}$/,
    patternMessage: 'Erzeuge den Schlüssel über den Knopf.',
  },

  'maintenance.enabled': { type: 'bool', default: false },
  'maintenance.message': {
    type: 'string',
    default: 'Wir arbeiten gerade am Server. In Kürze ist alles wieder da.',
    allowEmpty: true,
    multiline: true,
    max: 500,
  },
  'maintenance.allowViews': { type: 'bool', default: true },
  'system.errorReports': { type: 'bool', default: false },
  'pulse.stats': { type: 'bool', default: false },
  'pulse.errors': { type: 'bool', default: false },
  'system.logIps': { type: 'bool', default: true },
  'system.auditRetentionDays': { type: 'int', min: 7, max: 730, default: 90 },
};

const fail = (key, message) => {
  throw badRequest(message, { field: key });
};

function parseUrl(key, text, { allowPath = false } = {}) {
  if (allowPath && text.startsWith('/') && !text.startsWith('//')) {
    if (text.length > 300) fail(key, 'Maximal 300 Zeichen.');
    return { text };
  }
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    fail(key, 'Bitte eine vollständige Adresse wie https://example.com eingeben.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) fail(key, 'Nur http- und https-Adressen sind erlaubt.');
  if (text.length > 500) fail(key, 'Maximal 500 Zeichen.');
  return { text, parsed };
}

const VALIDATORS = {
  bool(key, def, value) {
    if (typeof value !== 'boolean') fail(key, 'Erwartet wird an oder aus.');
    return value;
  },

  int(key, def, value) {
    const number = typeof value === 'string' && value.trim() ? Number(value) : value;
    if (!Number.isInteger(number)) fail(key, 'Bitte eine ganze Zahl eingeben.');
    if (number < def.min) fail(key, `Der Wert muss mindestens ${def.min} sein.`);
    if (number > def.max) fail(key, `Der Wert darf höchstens ${def.max} sein.`);
    return number;
  },

  bytes(key, def, value) {
    if (value === null || value === undefined || value === '' || value === 0) return null;
    if (!Number.isFinite(value) || value < 0) fail(key, 'Bitte eine gültige Größe eingeben.');
    if (value < 1024) fail(key, 'Die Größe muss mindestens 1 KB sein.');
    return Math.round(value);
  },

  color(key, def, value) {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.trim()))
      fail(key, 'Bitte eine Farbe als Hex-Wert wie #8b5cf6 eingeben.');
    return value.trim().toLowerCase();
  },

  enum(key, def, value) {
    if (!def.values.includes(value)) fail(key, 'Ungültige Auswahl.');
    return value;
  },

  list(key, def, value) {
    if (!Array.isArray(value)) fail(key, 'Erwartet wird eine Liste.');
    const items = [];
    for (const raw of value) {
      const item = def.values ? (def.values.includes(raw) ? raw : null) : def.item(raw);
      if (item === null) fail(key, `„${String(raw).slice(0, 30)}“ ist kein gültiger Eintrag.`);
      if (!items.includes(item)) items.push(item);
    }
    if (def.max && items.length > def.max) fail(key, `Höchstens ${def.max} Einträge.`);
    return items;
  },

  string(key, def, value) {
    if (typeof value !== 'string') fail(key, 'Ungültiger Text.');
    const text = def.multiline
      ? value
          .replace(/\r\n?/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
      : value.replace(/\s+/g, ' ').trim();
    if (!text && !def.allowEmpty) fail(key, 'Dieses Feld darf nicht leer sein.');
    if (text.length > def.max) fail(key, `Maximal ${def.max} Zeichen.`);
    if (text && def.pattern && !def.pattern.test(text)) fail(key, def.patternMessage);
    return text;
  },

  secret(key, def, value) {
    if (typeof value !== 'string') fail(key, 'Ungültiger Text.');
    const text = value.trim();
    if (text.length > def.max) fail(key, `Maximal ${def.max} Zeichen.`);
    if (text && def.pattern && !def.pattern.test(text)) fail(key, def.patternMessage);
    return text;
  },

  url(key, def, value) {
    if (typeof value !== 'string') fail(key, 'Ungültige Adresse.');
    const text = value.trim();
    if (!text) return def.allowEmpty ? '' : fail(key, 'Dieses Feld darf nicht leer sein.');
    const { parsed } = parseUrl(key, text, def);
    if (!def.origin) return text;
    if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username) {
      fail(key, 'Bitte nur Protokoll und Domain angeben, ohne Pfad (z. B. https://share.example.com).');
    }
    return parsed.origin;
  },

  domains(key, def, value) {
    if (!Array.isArray(value)) fail(key, 'Erwartet wird eine Liste.');
    const origins = [];
    for (const raw of value) {
      const text = typeof raw === 'string' ? raw.trim() : '';
      if (!text) continue;
      const { parsed } = parseUrl(key, /^https?:\/\//i.test(text) ? text : `https://${text}`);
      if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username) {
        fail(key, `„${text.slice(0, 40)}“: bitte nur die Domain angeben, ohne Pfad.`);
      }
      if (!origins.includes(parsed.origin)) origins.push(parsed.origin);
    }
    if (origins.length > def.max) fail(key, `Höchstens ${def.max} Domains.`);
    return origins;
  },

  links(key, def, value) {
    if (!Array.isArray(value)) fail(key, 'Erwartet wird eine Liste.');
    if (value.length > def.max) fail(key, `Höchstens ${def.max} Links.`);
    return value.map((link) => {
      const label = typeof link?.label === 'string' ? link.label.replace(/\s+/g, ' ').trim() : '';
      const url = typeof link?.url === 'string' ? link.url.trim() : '';
      if (!label || label.length > 40) fail(key, 'Jeder Link braucht eine Beschriftung mit höchstens 40 Zeichen.');
      if (!url) fail(key, `Für „${label}“ fehlt die Adresse.`);
      return { label, url: parseUrl(key, url, { allowPath: true }).text };
    });
  },

  embed(key, def, value) {
    try {
      return normalizeTemplate(value);
    } catch (error) {
      if (error instanceof HttpError) error.field = `${key}.${error.field}`;
      throw error;
    }
  },

  design(key, def, value) {
    try {
      return normalizeDesign(value);
    } catch (error) {
      if (error instanceof HttpError) error.field = `${key}.${error.field}`;
      throw error;
    }
  },
};

function validate(key, value) {
  const def = DEFINITIONS[key];
  if (!def) fail(key, 'Unbekannte Einstellung.');
  return VALIDATORS[def.type](key, def, value);
}

let values = {};
let revision = null;
let loaded = false;
const listeners = new Set();

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function defaultFor(key) {
  const fallback = DEFINITIONS[key].default;
  return typeof fallback === 'function' ? fallback() : fallback;
}

function get(key) {
  if (!(key in DEFINITIONS)) throw new Error(`Unbekannte Einstellung: ${key}`);
  return key in values ? values[key] : defaultFor(key);
}

function all() {
  return Object.fromEntries(Object.keys(DEFINITIONS).map((key) => [key, get(key)]));
}

function forAdmin() {
  const current = all();
  const secrets = {};
  for (const [key, def] of Object.entries(DEFINITIONS)) {
    if (def.type !== 'secret') continue;
    secrets[key] = Boolean(current[key]);
    current[key] = '';
  }
  return { values: current, secrets };
}

function validatePatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw badRequest('Ungültige Anfrage.');
  const next = {};
  for (const [key, raw] of Object.entries(patch)) {
    if (raw !== undefined) next[key] = validate(key, raw);
  }
  const merged = { ...all(), ...next };
  const touches = (...keys) => keys.some((key) => key in next);
  for (const provider of OAUTH_PROVIDERS) {
    const key = (name) => `auth.${provider}.${name}`;
    if (!touches(key('enabled'), key('clientId'), key('clientSecret'), key('issuer')) || !merged[key('enabled')]) continue;
    if (!merged[key('clientId')] || !merged[key('clientSecret')]) fail(key('enabled'), 'Dafür braucht es Client-ID und Client-Secret.');
    if (provider === 'oidc' && !merged[key('issuer')]) fail(key('enabled'), 'Trage zuerst die Adresse des Anbieters (Issuer) ein.');
  }
  if (
    touches('auth.loginLinkMinutes', 'auth.loginLinkMaxMinutes') &&
    merged['auth.loginLinkMinutes'] > merged['auth.loginLinkMaxMinutes']
  ) {
    fail(
      touches('auth.loginLinkMinutes') ? 'auth.loginLinkMinutes' : 'auth.loginLinkMaxMinutes',
      'Die übliche Gültigkeit darf nicht länger sein als die längste erlaubte.'
    );
  }
  if (touches('webhook.enabled', 'webhook.url') && merged['webhook.enabled'] && !merged['webhook.url']) {
    fail('webhook.enabled', 'Trage zuerst eine Webhook-Adresse ein.');
  }
  if (
    touches('clamav.enabled', 'clamav.host', 'clamav.socket') &&
    merged['clamav.enabled'] &&
    !merged['clamav.host'] &&
    !merged['clamav.socket']
  ) {
    fail('clamav.enabled', 'Trage zuerst ein, wo ClamAV erreichbar ist.');
  }
  if (touches('mail.enabled', 'mail.host', 'mail.from') && merged['mail.enabled']) {
    if (!merged['mail.host']) fail('mail.enabled', 'Trage zuerst den Mailserver ein.');
    if (!merged['mail.from']) fail('mail.enabled', 'Trage zuerst eine Absenderadresse ein.');
  }
  return next;
}

function notify(changed) {
  if (!changed.length) return;
  for (const listener of listeners) {
    try {
      listener(changed);
    } catch (error) {
      log.error('Die Einstellungen konnten nicht angewendet werden', { keys: changed, error });
    }
  }
}

const isSecret = (key) => DEFINITIONS[key] && DEFINITIONS[key].type === 'secret';

function sealed(key, value) {
  return isSecret(key) && typeof value === 'string' && value ? secrets.encrypt(value) : value;
}

function unsealed(key, value) {
  if (!isSecret(key) || typeof value !== 'string' || !value.startsWith('v1:')) return value;
  try {
    return secrets.decrypt(value);
  } catch (error) {
    log.warn('Ein gespeichertes Geheimnis lässt sich nicht entschlüsseln, bitte neu eintragen', { key, error });
    return '';
  }
}

async function persist(key, value, actorId = null) {
  await db.upsert('settings', { name: key, value: JSON.stringify(sealed(key, value)), updated_at: Date.now(), updated_by: actorId }, [
    'name',
  ]);
}

async function readMeta(key) {
  const row = await db.get('SELECT value FROM settings WHERE name = ?', [`_meta.${key}`]);
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

const writeMeta = (key, value) => persist(`_meta.${key}`, value);

async function readStored() {
  const rows = await db.all('SELECT name, value FROM settings');
  const stored = {};
  const meta = {};
  const plaintext = [];
  for (const row of rows) {
    if (row.name.startsWith('_meta.')) {
      meta[row.name] = row.value;
    } else if (row.name in DEFINITIONS) {
      try {
        const raw = JSON.parse(row.value);
        stored[row.name] = validate(row.name, unsealed(row.name, raw));
        if (isSecret(row.name) && typeof raw === 'string' && raw && !raw.startsWith('v1:')) plaintext.push(row.name);
      } catch (error) {
        log.warn('Gespeicherte Einstellung ist ungültig und wird ignoriert', { key: row.name, error });
      }
    }
  }
  return { stored, meta, plaintext };
}

async function importLegacyEnv(stored, legacy) {
  const imported = [];
  for (const [key, { value, source }] of Object.entries(legacy.values)) {
    if (key in stored) continue;
    try {
      stored[key] = validate(key, value);
      await persist(key, stored[key]);
      imported.push(key);
    } catch (error) {
      log.warn('Wert aus der Umgebung übersprungen', { variable: source, error });
    }
  }
  if (imported.includes('webhook.enabled') && stored['webhook.enabled'] && !stored['webhook.url']) {
    stored['webhook.enabled'] = false;
    await persist('webhook.enabled', false);
    log.warn('LOGS war an, aber ohne gültige DISCORD_WEBHOOK_URL. Der Webhook bleibt aus, bis du eine Adresse einträgst');
  }
  const count = imported.length;
  await persist(META_IMPORTED, new Date().toISOString());
  if (count) log.info(`${count} Einstellungen aus der Umgebung übernommen, ab jetzt änderst du sie in der Weboberfläche`);
}

async function load(env = process.env) {
  const { stored, meta, plaintext } = await readStored();
  for (const key of plaintext) await persist(key, stored[key]);
  const legacy = readLegacyEnv(env);
  if (!meta[META_IMPORTED]) await importLegacyEnv(stored, legacy);
  else if (legacy.present.length) {
    log.warn('Diese Umgebungsvariablen liest MoeShare nicht mehr, du kannst sie entfernen', { variables: legacy.present });
  }
  values = stored;
  revision = meta[META_REVISION] || null;
  loaded = true;
}

const hasDynamicDefault = (key) => typeof DEFINITIONS[key].default === 'function';

async function update(patch, actorId = null) {
  const next = validatePatch(patch);
  const changed = [];
  let written = false;
  for (const [key, value] of Object.entries(next)) {
    const differs = !same(value, get(key));
    if (!differs && (key in values || !hasDynamicDefault(key))) continue;
    await persist(key, value, actorId);
    values[key] = value;
    written = true;
    if (differs) changed.push(key);
  }
  if (written) {
    const token = crypto.randomBytes(9).toString('base64url');
    await persist(META_REVISION, token, actorId);
    revision = JSON.stringify(token);
  }
  notify(changed);
  return { changed };
}

function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function refresh() {
  if (!loaded) return;
  const row = await db.get('SELECT value FROM settings WHERE name = ?', [META_REVISION]);
  if ((row ? row.value : null) === revision) return;
  const before = all();
  const { stored, meta } = await readStored();
  values = stored;
  revision = meta[META_REVISION] || null;
  notify(Object.keys(DEFINITIONS).filter((key) => !same(before[key], get(key))));
}

function startSync(intervalMs = 2000) {
  setInterval(() => refresh().catch((error) => log.debug('Einstellungen nicht abgeglichen', { error })), intervalMs).unref();
}

module.exports = {
  WEBHOOK_EVENTS,
  load,
  get,
  all,
  forAdmin,
  defaultFor,
  validatePatch,
  update,
  onChange,
  startSync,
  readMeta,
  writeMeta,
  DEFINITIONS,
  EMAIL_PATTERN,
};
