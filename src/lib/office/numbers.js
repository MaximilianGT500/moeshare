'use strict';

const BUILTIN = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'dd.mm.yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'dd.mm.yyyy h:mm',
  37: '#,##0;-#,##0',
  38: '#,##0;-#,##0',
  39: '#,##0.00;-#,##0.00',
  40: '#,##0.00;-#,##0.00',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
  48: '##0.0E+0',
  49: '@',
};

const LOCALES = { de: 'de-DE', en: 'en-GB' };
const DAY_MS = 86400000;

function sections(code) {
  const list = [''];
  let quoted = false;
  for (let index = 0; index < code.length; index += 1) {
    const char = code[index];
    if (char === '\\') {
      list[list.length - 1] += char + (code[index + 1] || '');
      index += 1;
      continue;
    }
    if (char === '"') quoted = !quoted;
    if (char === ';' && !quoted) list.push('');
    else list[list.length - 1] += char;
  }
  return list;
}

function tokens(section) {
  const list = [];
  for (let index = 0; index < section.length;) {
    const char = section[index];
    if (char === '"') {
      const end = section.indexOf('"', index + 1);
      list.push({ text: section.slice(index + 1, end === -1 ? section.length : end) });
      index = end === -1 ? section.length : end + 1;
    } else if (char === '\\') {
      list.push({ text: section[index + 1] || '' });
      index += 2;
    } else if (char === '_') {
      list.push({ text: ' ' });
      index += 2;
    } else if (char === '*') index += 2;
    else if (char === '[') {
      const end = section.indexOf(']', index);
      const inner = section.slice(index + 1, end === -1 ? section.length : end);
      const currency = /^\$([^-]*)/.exec(inner);
      if (currency) list.push({ text: currency[1] });
      else if (/^h+$|^m+$|^s+$/i.test(inner)) list.push({ elapsed: inner.toLowerCase()[0], size: inner.length });
      index = end === -1 ? section.length : end + 1;
    } else {
      const special = /^(?:AM\/PM|A\/P|General|Standard|E[+-]0+|y+|m+|d+|h+|s+|[0#?.,]+|%|@)/i.exec(section.slice(index));
      if (special) {
        list.push({ code: special[0] });
        index += special[0].length;
      } else {
        list.push({ text: char });
        index += 1;
      }
    }
  }
  return list;
}

const isDate = (list) => list.some((token) => token.elapsed || (token.code && /^(?:y+|d+|h+|s+|m+|AM\/PM|A\/P)$/i.test(token.code)));

function formatDate(serial, list, { language, date1904 }) {
  const base = date1904 ? serial + 1462 : serial;
  const adjusted = base < 60 ? base + 1 : base;
  const ms = Math.round((adjusted - 25569) * DAY_MS);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return String(serial);
  const locale = LOCALES[language] || LOCALES.de;
  const part = (options) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(date);
  const twelve = list.some((token) => token.code && /^(?:AM\/PM|A\/P)$/i.test(token.code));
  const pad = (value, size) => String(value).padStart(size, '0');
  let previous = null;
  return list
    .map((token, index) => {
      if (token.text !== undefined) return token.text;
      if (token.elapsed) {
        previous = token.elapsed;
        const total = Math.abs(serial) * 86400;
        const amount = token.elapsed === 'h' ? total / 3600 : token.elapsed === 'm' ? total / 60 : total;
        return pad(Math.floor(amount + 1e-6), token.size);
      }
      const code = token.code;
      const kind = code[0].toLowerCase();
      if (/^(?:AM\/PM|A\/P)$/i.test(code)) return date.getUTCHours() < 12 ? 'AM' : 'PM';
      if (kind === 'y') return code.length <= 2 ? pad(date.getUTCFullYear() % 100, 2) : String(date.getUTCFullYear());
      if (kind === 'd') {
        if (code.length >= 4) return part({ weekday: 'long' });
        if (code.length === 3) return part({ weekday: 'short' });
        return pad(date.getUTCDate(), code.length);
      }
      if (kind === 'h') {
        previous = 'h';
        const hours = date.getUTCHours();
        return pad(twelve ? hours % 12 || 12 : hours, code.length);
      }
      if (kind === 's') {
        previous = 's';
        return pad(date.getUTCSeconds(), Math.min(2, code.length));
      }
      if (kind === 'm') {
        const next = list.slice(index + 1).find((entry) => entry.code || entry.elapsed);
        const minutes = previous === 'h' || (next && next.code && /^s/i.test(next.code)) || (next && next.elapsed === 's');
        previous = null;
        if (minutes) return pad(date.getUTCMinutes(), Math.min(2, code.length));
        if (code.length >= 4) return part({ month: 'long' });
        if (code.length === 3) return part({ month: 'short' });
        return pad(date.getUTCMonth() + 1, code.length);
      }
      return /^\.0+$/.test(code) ? `.${pad(date.getUTCMilliseconds(), 3).slice(0, code.length - 1)}` : code.replace(/[0#?]/g, '');
    })
    .join('')
    .trim();
}

const plain = (value, language) => {
  if (!Number.isFinite(value)) return String(value);
  const size = Math.abs(value);
  if (size && (size >= 1e15 || size < 1e-9)) return value.toExponential(5).replace('.', language === 'en' ? '.' : ',');
  return new Intl.NumberFormat(LOCALES[language] || LOCALES.de, { useGrouping: false, maximumSignificantDigits: 11 }).format(value);
};

function formatNumber(value, code, { language = 'de', date1904 = false } = {}) {
  if (!code || /^(?:General|Standard|@)$/i.test(code)) return plain(value, language);
  const parts = sections(code);
  let section = parts[0];
  let number = value;
  if (parts.length >= 3 && value === 0) section = parts[2];
  else if (parts.length >= 2 && value < 0) {
    section = parts[1];
    number = Math.abs(value);
  }
  const list = tokens(section);
  if (isDate(list)) return formatDate(value, list, { language, date1904 });
  const pattern = list
    .filter((token) => token.code && /^[0#?.,]+$/.test(token.code))
    .map((token) => token.code)
    .join('');
  const percent = list.filter((token) => token.code === '%').length;
  const scientific = list.find((token) => token.code && /^E/i.test(token.code));
  const decimals = (/\.([0#?]*)/.exec(pattern) || ['', ''])[1];
  const scale = (/(,+)(?:\.|$)/.exec(pattern) || ['', ''])[1].length;
  const grouping = /[0#?],[0#?]/.test(pattern);
  const amount = (number * 100 ** percent) / 1000 ** (grouping || scale ? (/,+$/.test(pattern.split('.')[0]) ? scale : 0) : 0);
  let text = '';
  if (pattern) {
    if (scientific)
      text = number
        .toExponential(decimals.length)
        .toUpperCase()
        .replace('.', language === 'en' ? '.' : ',');
    else {
      text = new Intl.NumberFormat(LOCALES[language] || LOCALES.de, {
        useGrouping: grouping,
        minimumFractionDigits: Math.min(20, decimals.replace(/[#?]/g, '').length),
        maximumFractionDigits: Math.min(20, decimals.length),
        minimumIntegerDigits: Math.max(1, Math.min(21, (pattern.split('.')[0].match(/0/g) || []).length)),
      }).format(amount);
    }
  }
  let placed = false;
  const result = list
    .map((token) => {
      if (token.text !== undefined) return token.text;
      if (token.code === '%') return '%';
      if (/^(?:General|Standard|@)$/i.test(token.code)) return plain(number, language);
      if (/^E/i.test(token.code)) return '';
      if (placed) return '';
      placed = true;
      return text;
    })
    .join('');
  return result.replace(/\s+/g, ' ').trim();
}

module.exports = { formatNumber, BUILTIN };
