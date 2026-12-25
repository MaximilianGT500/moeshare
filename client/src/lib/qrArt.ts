import { QrCodeDataType, encode } from 'uqr';

export type QrDots = 'square' | 'fluid' | 'round' | 'diamond';
export type QrEyes = 'square' | 'soft' | 'round';

export interface QrLook {
  dots: QrDots;
  eyes: QrEyes;
  color: string;
  second: string | null;
  background: string;
  transparent: boolean;
  logo: 'none' | 'site' | 'own';
}

export const PLAIN_LOOK: QrLook = {
  dots: 'square',
  eyes: 'square',
  color: '#000000',
  second: null,
  background: '#ffffff',
  transparent: false,
  logo: 'none',
};

const STORE = 'ms-qr-look';
const HEX = /^#[0-9a-f]{6}$/i;

export function readLook(): QrLook {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE) || 'null') as Partial<QrLook> | null;
    if (!raw) return PLAIN_LOOK;
    return {
      dots: ['square', 'fluid', 'round', 'diamond'].includes(String(raw.dots)) ? (raw.dots as QrDots) : 'square',
      eyes: ['square', 'soft', 'round'].includes(String(raw.eyes)) ? (raw.eyes as QrEyes) : 'square',
      color: HEX.test(String(raw.color)) ? String(raw.color) : '#000000',
      second: HEX.test(String(raw.second)) ? String(raw.second) : null,
      background: HEX.test(String(raw.background)) ? String(raw.background) : '#ffffff',
      transparent: raw.transparent === true,
      logo: raw.logo === 'site' ? 'site' : 'none',
    };
  } catch {
    return PLAIN_LOOK;
  }
}

export function storeLook(look: QrLook) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(look));
  } catch {}
}

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function scanRisk(look: QrLook): 'contrast' | 'inverted' | null {
  const back = luminance(look.background);
  const inks = [look.color, ...(look.second ? [look.second] : [])].map(luminance);
  if (inks.some((ink) => ink > back)) return 'inverted';
  return inks.some((ink) => (back + 0.05) / (ink + 0.05) < 3.5) ? 'contrast' : null;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

function dotsPath(dark: (x: number, y: number) => boolean, solid: (x: number, y: number) => boolean, size: number, style: QrDots) {
  let path = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!dark(x, y)) continue;
      if (style === 'square') {
        const start = x;
        while (x + 1 < size && dark(x + 1, y)) x += 1;
        path += `M${start} ${y}h${x - start + 1}v1h-${x - start + 1}z`;
      } else if (solid(x, y)) {
        path += `M${x} ${y}h1v1h-1z`;
      } else if (style === 'round') {
        path += `M${round(x + 0.01)} ${y + 0.5}a.49 .49 0 1 0 .98 0a.49 .49 0 1 0-.98 0z`;
      } else if (style === 'diamond') {
        path += `M${x + 0.5} ${round(y - 0.1)}l.6 .6l-.6 .6l-.6-.6z`;
      } else {
        const [up, right, down, left] = [dark(x, y - 1), dark(x + 1, y), dark(x, y + 1), dark(x - 1, y)];
        const [tl, tr, br, bl] = [!up && !left, !up && !right, !down && !right, !down && !left].map((soft) => (soft ? 0.5 : 0));
        path +=
          `M${x + tl} ${y}h${1 - tl - tr}` +
          (tr ? 'a.5 .5 0 0 1 .5 .5' : '') +
          `v${1 - tr - br}` +
          (br ? 'a.5 .5 0 0 1-.5 .5' : '') +
          `h-${1 - br - bl}` +
          (bl ? 'a.5 .5 0 0 1-.5-.5' : '') +
          `v-${1 - bl - tl}` +
          (tl ? 'a.5 .5 0 0 1 .5-.5' : '') +
          'z';
      }
    }
  }
  return path;
}

const box = (x: number, y: number, side: number, corner: number) =>
  corner
    ? `M${round(x + corner)} ${y}h${round(side - corner * 2)}a${corner} ${corner} 0 0 1 ${corner} ${corner}v${round(side - corner * 2)}a${corner} ${corner} 0 0 1-${corner} ${corner}h-${round(side - corner * 2)}a${corner} ${corner} 0 0 1-${corner}-${corner}v-${round(side - corner * 2)}a${corner} ${corner} 0 0 1 ${corner}-${corner}z`
    : `M${x} ${y}h${side}v${side}h-${side}z`;

function eyePath(x: number, y: number, style: QrEyes) {
  const [outer, inner, core] = style === 'round' ? [3.5, 2.5, 1.5] : style === 'soft' ? [2, 1.3, 0.9] : [0, 0, 0];
  return box(x, y, 7, outer) + box(x + 1, y + 1, 5, inner) + box(x + 2, y + 2, 3, core);
}

export function qrMarkup(
  text: string,
  look: QrLook,
  { logo = null, quiet = 4, pixels }: { logo?: string | null; quiet?: number; pixels?: number } = {}
) {
  const { data, types, size } = encode(text, { ecc: logo ? 'H' : look.dots === 'square' ? 'M' : 'Q', border: 0 });
  const hole = logo ? Math.max(5, Math.floor(size * 0.24) | 1) : 0;
  const from = (size - hole) / 2;
  const inEye = (x: number, y: number) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  const inHole = (x: number, y: number) => hole > 0 && x >= from && x < from + hole && y >= from && y < from + hole;
  const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && data[y][x] && !inEye(x, y) && !inHole(x, y);
  const solid = (x: number, y: number) => types[y][x] === QrCodeDataType.Alignment;
  const total = size + quiet * 2;
  const ink = look.second ? 'url(#ink)' : look.color;
  const crisp = look.dots === 'square' && look.eyes === 'square' ? ' shape-rendering="crispEdges"' : '';
  const measure = pixels ? ` width="${pixels}" height="${pixels}"` : '';
  const gradient = look.second
    ? `<defs><linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${size}" y2="${size}"><stop offset="0" stop-color="${look.color}"/><stop offset="1" stop-color="${look.second}"/></linearGradient></defs>`
    : '';
  const back = look.transparent ? '' : `<rect x="${-quiet}" y="${-quiet}" width="${total}" height="${total}" fill="${look.background}"/>`;
  const eyes = eyePath(0, 0, look.eyes) + eyePath(size - 7, 0, look.eyes) + eyePath(0, size - 7, look.eyes);
  const picture = logo
    ? `<image href="${logo}" x="${from + 0.5}" y="${from + 0.5}" width="${hole - 1}" height="${hole - 1}" preserveAspectRatio="xMidYMid meet"/>`
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-quiet} ${-quiet} ${total} ${total}"${measure}${crisp} role="img">${gradient}${back}` +
    `<path fill="${ink}" d="${dotsPath(dark, solid, size, look.dots)}"/><path fill="${ink}" fill-rule="evenodd" d="${eyes}"/>${picture}</svg>`
  );
}

export const svgUrl = (markup: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;

export async function qrPng(markup: string, size = 1200): Promise<Blob> {
  const image = new Image();
  image.decoding = 'async';
  image.src = svgUrl(markup.replace('<svg ', `<svg width="${size}" height="${size}" `));
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d')?.drawImage(image, 0, 0, size, size);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png'));
}

export async function pictureUrl(source: Blob | string, side = 256): Promise<string> {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/png');
}
