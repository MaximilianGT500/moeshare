'use strict';

const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
const config = require('../config');
const { ZipWriter } = require('../lib/zip');
const { slugify } = require('../lib/brand');
const icons = require('./appIconService');
const settings = require('./settingsService');
const tokens = require('./tokenService');

const fsp = fs.promises;
const SOURCE = path.join(__dirname, '..', 'extension');
const BROWSERS = { chrome: 'Chrome und Edge', firefox: 'Firefox' };
const SHARED = ['api.js', 'background.js', 'popup.html', 'popup.css', 'popup.js', '_locales/de/messages.json', '_locales/en/messages.json'];
const CHROME_ONLY = ['offscreen.html', 'offscreen.js'];
const ICONS = [16, 32, 48, 128];
const SCOPES = ['upload', 'links', 'read'];

const enabled = () => Boolean(settings.get('uploads.extension'));

function manifest(browser) {
  const base = settings.get('site.baseUrl');
  const { hostname } = new URL(base);
  const chrome = browser === 'chrome';
  const icon = Object.fromEntries(ICONS.map((size) => [String(size), `icons/${size}.png`]));
  const name = String(settings.get('site.title')).slice(0, 45);
  return {
    manifest_version: 3,
    name,
    version: config.version.replace(/[^\d.].*$/, ''),
    description: '__MSG_description__',
    default_locale: settings.get('site.language') === 'en' ? 'en' : 'de',
    icons: icon,
    permissions: ['activeTab', 'clipboardWrite', 'contextMenus', 'notifications', ...(chrome ? ['offscreen'] : []), 'scripting', 'storage'],
    host_permissions: [`${new URL(base).protocol}//${hostname}/*`],
    optional_host_permissions: ['*://*/*'],
    background: chrome ? { service_worker: 'background.js' } : { scripts: ['api.js', 'background.js'] },
    action: { default_popup: 'popup.html', default_title: name, default_icon: icon },
    commands: {
      'shot-area': { suggested_key: { default: 'Alt+Shift+S' }, description: '__MSG_commandArea__' },
      page: { suggested_key: { default: 'Alt+Shift+K' }, description: '__MSG_commandShorten__' },
    },
    ...(chrome
      ? { minimum_chrome_version: '116' }
      : {
          browser_specific_settings: {
            gecko: {
              id: `moeshare@${hostname}`,
              strict_min_version: '128.0',
              data_collection_permissions: { required: ['websiteContent'] },
            },
          },
        }),
  };
}

async function entries(browser, token) {
  const files = await Promise.all(
    [...SHARED, ...(browser === 'chrome' ? CHROME_ONLY : [])].map(async (name) => ({
      name,
      data: await fsp.readFile(path.join(SOURCE, name)),
    }))
  );
  const pictures = await Promise.all(ICONS.map(async (size) => ({ name: `icons/${size}.png`, data: await icons.sized(size) })));
  const generated = [
    { name: 'manifest.json', data: Buffer.from(`${JSON.stringify(manifest(browser), null, 2)}\n`) },
    {
      name: 'config.json',
      data: Buffer.from(`${JSON.stringify({ server: settings.get('site.baseUrl'), token, title: settings.get('site.title') }, null, 2)}\n`),
    },
  ];
  return [...generated, ...files, ...pictures];
}

async function pack(list) {
  const output = new PassThrough();
  const chunks = [];
  output.on('data', (chunk) => chunks.push(chunk));
  const ended = new Promise((resolve, reject) => {
    output.once('end', resolve);
    output.once('error', reject);
  });
  const zip = new ZipWriter(output);
  for (const { name, data } of list) await zip.add(name, [data], { size: data.length });
  await zip.finish();
  output.end();
  await ended;
  return Buffer.concat(chunks);
}

async function build(user, browser, label) {
  const { token, record } = await tokens.create(user.id, label, { scopes: SCOPES });
  try {
    return { archive: await pack(await entries(browser, token)), name: `${slugify(settings.get('site.title'))}-${browser}.zip`, record };
  } catch (error) {
    await tokens.revoke(user.id, record.id).catch(() => {});
    throw error;
  }
}

module.exports = { BROWSERS, enabled, manifest, build };
