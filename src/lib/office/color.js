'use strict';

const HIGHLIGHTS = {
  yellow: 'ffff00',
  green: '00ff00',
  cyan: '00ffff',
  magenta: 'ff00ff',
  blue: '0000ff',
  red: 'ff0000',
  darkblue: '000080',
  darkcyan: '008080',
  darkgreen: '008000',
  darkmagenta: '800080',
  darkred: '800000',
  darkyellow: '808000',
  darkgray: '808080',
  lightgray: 'c0c0c0',
  black: '000000',
  white: 'ffffff',
};

const PRESETS = {
  ...HIGHLIGHTS,
  orange: 'ffa500',
  gray: '808080',
  grey: '808080',
  purple: '800080',
  navy: '000080',
  teal: '008080',
  silver: 'c0c0c0',
};

const INDEXED = (
  '000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 800000 008000 000080 808000 800080 008080 c0c0c0 808080 ' +
  '9999ff 993366 ffffcc ccffff 660066 ff8080 0066cc ccccff 000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff 00ccff ccffff ccffcc ffff99 99ccff ff99cc cc99ff ffcc99 ' +
  '3366ff 33cccc 99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
).split(' ');

const hex = (value) => {
  const text = String(value || '')
    .replace(/^#/, '')
    .toLowerCase();
  if (/^[0-9a-f]{6}$/.test(text)) return text;
  if (/^[0-9a-f]{8}$/.test(text)) return text.slice(2);
  return null;
};

const channels = (value) => [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16));
const join = (parts) =>
  parts
    .map((part) =>
      Math.max(0, Math.min(255, Math.round(part)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

function toHsl(value) {
  const [r, g, b] = channels(value).map((part) => part / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]) {
  if (!s) return join([l * 255, l * 255, l * 255]);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const part = (offset) => {
    let t = h + offset;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return join([part(1 / 3) * 255, part(0) * 255, part(-1 / 3) * 255]);
}

function tint(value, amount) {
  if (!value || !amount) return value;
  const [h, s, l] = toHsl(value);
  return fromHsl([h, s, amount < 0 ? l * (1 + amount) : l + (1 - l) * amount]);
}

const luminance = (value, mod, off) => {
  const [h, s, l] = toHsl(value);
  return fromHsl([h, s, Math.max(0, Math.min(1, l * mod + off))]);
};

const shade = (value, factor) => join(channels(value).map((part) => part * factor));
const lighten = (value, factor) => join(channels(value).map((part) => part * factor + 255 * (1 - factor)));
const css = (value) => (value ? `#${value}` : null);

module.exports = { HIGHLIGHTS, PRESETS, INDEXED, hex, tint, luminance, shade, lighten, css };
