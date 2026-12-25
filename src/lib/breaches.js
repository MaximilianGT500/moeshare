'use strict';

const crypto = require('crypto');
const axios = require('axios');
const config = require('../config');
const brand = require('./brand');
const logger = require('./logger');

const log = logger.scope('datenlecks');
const TIMEOUT_MS = 4000;

async function occurrences(password) {
  const digest = crypto.createHash('sha1').update(String(password), 'utf8').digest('hex').toUpperCase();
  const prefix = digest.slice(0, 5);
  const suffix = digest.slice(5);
  try {
    const { data } = await axios.get(`${config.breachUrl}/range/${prefix}`, {
      timeout: TIMEOUT_MS,
      responseType: 'text',
      transformResponse: (value) => value,
      maxContentLength: 4 * 1024 * 1024,
      headers: { 'Add-Padding': 'true', 'User-Agent': brand.userAgent() },
    });
    for (const line of String(data).split(/\r?\n/)) {
      const [candidate, count] = line.split(':');
      if (candidate && candidate.trim().toUpperCase() === suffix) return Number(count) || 0;
    }
    return 0;
  } catch (error) {
    log.warn('Die Prüfung auf Datenlecks ist gerade nicht erreichbar', {
      status: error.response && error.response.status,
      code: error.code,
    });
    return null;
  }
}

module.exports = { occurrences };
