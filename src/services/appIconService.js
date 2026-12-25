'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const config = require('../config');
const logger = require('../lib/logger');
const appIcon = require('../lib/appIcon');
const { client: safeHttp } = require('../lib/safeFetch');
const { ico } = require('../lib/ico');
const settings = require('./settingsService');

const log = logger.scope('pwa');

const ICON_DIR = path.join(config.paths.public, 'icons');
const VARIANTS = {
  'icon-192.png': { size: 192 },
  'icon-512.png': { size: 512 },
  'maskable-512.png': { size: 512, maskable: true },
  'apple-touch-icon.png': { size: 180, maskable: true },
};
const BACKGROUND = '#2b2235';
const FAVICON_FILE = path.join(config.paths.public, 'favicon.ico');
const ICO_SIZES = [16, 32, 48];
const cache = new Map();

const customFavicon = () => {
  const favicon = settings.get('site.favicon');
  return favicon && favicon !== '/favicon.svg' ? favicon : null;
};

async function sourceImage(favicon) {
  if (favicon.startsWith('/')) {
    const file = path.normalize(path.join(config.paths.public, favicon));
    if (!file.startsWith(config.paths.public + path.sep) || !fs.existsSync(file)) return null;
    return fs.promises.readFile(file);
  }
  const response = await safeHttp({
    method: 'get',
    url: favicon,
    responseType: 'arraybuffer',
    timeout: 5000,
    maxContentLength: 5 * 1024 * 1024,
  });
  return Buffer.from(response.data);
}

async function renderIcon(name) {
  const favicon = customFavicon();
  const variant = VARIANTS[name];
  if (!favicon) return fs.promises.readFile(path.join(ICON_DIR, name));
  const key = `${favicon}|${name}|${settings.get('site.uiColor')}`;
  if (cache.has(key)) return cache.get(key);
  let output;
  try {
    const input = await sourceImage(favicon);
    if (!input) throw new Error('Das Logo wurde nicht gefunden.');
    const inner = Math.round(variant.size * (variant.maskable ? 0.78 : 1));
    const logo = await sharp(input, { density: 300 })
      .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    output = variant.maskable
      ? await sharp({ create: { width: variant.size, height: variant.size, channels: 4, background: BACKGROUND } })
          .composite([{ input: logo, gravity: 'centre' }])
          .png()
          .toBuffer()
      : logo;
  } catch (error) {
    log.debug('App-Symbol aus dem Logo nicht möglich, nutze das Standardsymbol', { error });
    output = await fs.promises.readFile(path.join(ICON_DIR, name));
  }
  if (cache.size > 40) cache.clear();
  cache.set(key, output);
  return output;
}

async function renderFavicon() {
  const favicon = customFavicon();
  if (!favicon) return fs.promises.readFile(FAVICON_FILE);
  const key = `${favicon}|ico`;
  if (cache.has(key)) return cache.get(key);
  let output;
  try {
    const input = await sourceImage(favicon);
    if (!input) throw new Error('Das Logo wurde nicht gefunden.');
    const images = [];
    for (const size of ICO_SIZES) {
      const data = await sharp(input, { density: 300 })
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      images.push({ size, data });
    }
    output = ico(images);
  } catch (error) {
    log.debug('Favicon aus dem Logo nicht möglich, nutze das Standardsymbol', { error });
    output = await fs.promises.readFile(FAVICON_FILE);
  }
  if (cache.size > 40) cache.clear();
  cache.set(key, output);
  return output;
}

async function sized(size) {
  const favicon = customFavicon();
  const key = `${favicon || ''}|${size}`;
  if (cache.has(key)) return cache.get(key);
  const draw = (input) =>
    sharp(input, { density: 300 })
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
  let output = null;
  if (favicon) {
    try {
      const input = await sourceImage(favicon);
      if (input) output = await draw(input);
    } catch (error) {
      log.debug('Symbol aus dem Logo nicht möglich, nutze das Standardsymbol', { error });
    }
  }
  output = output || (await draw(Buffer.from(appIcon.SVG)));
  if (cache.size > 40) cache.clear();
  cache.set(key, output);
  return output;
}

module.exports = { VARIANTS, customFavicon, renderIcon, renderFavicon, sized };
