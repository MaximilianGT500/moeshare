if (typeof importScripts === 'function') importScripts('api.js');

const PAGE_LIMIT = 24;
const PAGE_MEDIA_LIMIT = 24 * 1024 * 1024;

async function readInPage(url, limit) {
  try {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.size || blob.size > limit || /^text\/html/.test(blob.type)) return null;
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

const EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
};

async function saveMedia(url, tab) {
  if (tab && tab.id !== undefined && !/^data:/.test(url)) {
    const [result] = await api.scripting
      .executeScript({ target: { tabId: tab.id }, func: readInPage, args: [url, PAGE_MEDIA_LIMIT] })
      .catch(() => [null]);
    if (result && result.result) {
      const blob = await (await fetch(result.result)).blob();
      const name = nameOf(url);
      return uploadBlob(blob, /\.\w{2,5}$/.test(name) ? name : `${name}${EXTENSIONS[blob.type.split(';')[0]] || ''}`);
    }
  }
  if (/^data:/.test(url)) {
    const blob = await (await fetch(url)).blob();
    return uploadBlob(blob, `bild${EXTENSIONS[blob.type] || '.png'}`);
  }
  return uploadRemote(url);
}

const stamp = () => new Date().toLocaleString('sv-SE').replace(/[: ]/g, '-');
const shot = (windowId) => api.tabs.captureVisibleTab(windowId, { format: 'png' });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bitmapOf(dataUrl) {
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

function pickArea(labels) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(10,8,16,.35)';
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;border:2px solid #fff;box-shadow:0 0 0 9999px rgba(10,8,16,.45);display:none;border-radius:4px';
    const hint = document.createElement('div');
    hint.textContent = labels.hint;
    hint.style.cssText =
      'position:absolute;top:16px;left:50%;transform:translateX(-50%);background:#1d1a23;color:#fff;font:600 14px system-ui;padding:10px 16px;border-radius:999px';
    host.append(box, hint);
    document.documentElement.append(host);
    let start = null;
    const rect = (event) => ({
      x: Math.min(start.x, event.clientX),
      y: Math.min(start.y, event.clientY),
      width: Math.abs(event.clientX - start.x),
      height: Math.abs(event.clientY - start.y),
    });
    const finish = (value) => {
      host.remove();
      document.removeEventListener('keydown', onKey, true);
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(value)));
    };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(null);
    };
    document.addEventListener('keydown', onKey, true);
    host.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      host.setPointerCapture(event.pointerId);
      start = { x: event.clientX, y: event.clientY };
      host.style.background = 'transparent';
      hint.remove();
    });
    host.addEventListener('pointermove', (event) => {
      if (!start) return;
      const area = rect(event);
      Object.assign(box.style, {
        display: 'block',
        left: `${area.x}px`,
        top: `${area.y}px`,
        width: `${area.width}px`,
        height: `${area.height}px`,
      });
    });
    host.addEventListener('pointerup', (event) => {
      if (!start) return;
      const area = rect(event);
      finish(area.width > 4 && area.height > 4 ? { ...area, ratio: window.innerWidth } : null);
    });
  });
}

function measurePage() {
  const root = document.scrollingElement || document.documentElement;
  return { height: root.scrollHeight, view: window.innerHeight, width: window.innerWidth, top: root.scrollTop };
}

function scrollPage(top, hide) {
  const root = document.scrollingElement || document.documentElement;
  if (hide) {
    for (const node of document.querySelectorAll('body *')) {
      const position = getComputedStyle(node).position;
      if ((position === 'fixed' || position === 'sticky') && !node.dataset.moeshareHidden) {
        node.dataset.moeshareHidden = node.style.visibility || 'none-set';
        node.style.visibility = 'hidden';
      }
    }
  }
  root.scrollTo({ top, behavior: 'instant' });
  return root.scrollTop;
}

function restorePage(top) {
  for (const node of document.querySelectorAll('[data-moeshare-hidden]')) {
    node.style.visibility = node.dataset.moeshareHidden === 'none-set' ? '' : node.dataset.moeshareHidden;
    delete node.dataset.moeshareHidden;
  }
  (document.scrollingElement || document.documentElement).scrollTo({ top, behavior: 'instant' });
}

const inPage = async (tab, func, args = []) => {
  const [entry] = await api.scripting.executeScript({ target: { tabId: tab.id }, func, args });
  return entry ? entry.result : null;
};

async function captureArea(tab) {
  const area = await inPage(tab, pickArea, [{ hint: t('dragHint') }]);
  if (!area) return null;
  const bitmap = await bitmapOf(await shot(tab.windowId));
  const scale = bitmap.width / area.ratio;
  const canvas = new OffscreenCanvas(Math.round(area.width * scale), Math.round(area.height * scale));
  canvas.getContext('2d').drawImage(bitmap, area.x * scale, area.y * scale, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function capturePage(tab) {
  const page = await inPage(tab, measurePage);
  const pieces = [];
  try {
    for (let top = 0, index = 0; top < page.height && index < PAGE_LIMIT; top += page.view, index += 1) {
      const reached = await inPage(tab, scrollPage, [top, index > 0]);
      await pause(550);
      pieces.push({ top: reached, bitmap: await bitmapOf(await shot(tab.windowId)) });
      if (reached + page.view >= page.height) break;
    }
  } finally {
    await inPage(tab, restorePage, [page.top]);
  }
  const scale = pieces[0].bitmap.width / page.width;
  const last = pieces[pieces.length - 1];
  const canvas = new OffscreenCanvas(pieces[0].bitmap.width, Math.min(32000, Math.round((last.top + page.view) * scale)));
  const context = canvas.getContext('2d');
  for (const piece of pieces) context.drawImage(piece.bitmap, 0, Math.round(piece.top * scale));
  return canvas.convertToBlob({ type: 'image/png' });
}

async function capture(kind, tab) {
  const name = `${stamp()}.png`;
  if (kind === 'area') {
    const blob = await captureArea(tab);
    return blob ? uploadBlob(blob, name) : null;
  }
  if (kind === 'page') return uploadBlob(await capturePage(tab), name);
  return uploadBlob(await (await fetch(await shot(tab.windowId))).blob(), name);
}

async function copy(text) {
  if (globalThis.navigator?.clipboard?.writeText && !api.offscreen) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  if (!api.offscreen) return false;
  const open = await api.offscreen.hasDocument?.();
  if (!open) {
    await api.offscreen.createDocument({ url: 'offscreen.html', reasons: ['CLIPBOARD'], justification: t('clipboardReason') });
  }
  await api.runtime.sendMessage({ target: 'offscreen', copy: text });
  return true;
}

let clearing = null;

function badge(text, color) {
  clearTimeout(clearing);
  api.action.setBadgeBackgroundColor({ color });
  api.action.setBadgeText({ text });
  if (text && text !== '…') clearing = setTimeout(() => api.action.setBadgeText({ text: '' }), 4000);
}

async function tell(title, message, url = '') {
  await api.notifications
    .create(url || `hinweis-${Date.now()}`, { type: 'basic', iconUrl: api.runtime.getURL('icons/128.png'), title, message })
    .catch(() => {});
}

async function perform(work) {
  badge('…', '#6750a4');
  try {
    const entry = await work();
    if (!entry) {
      badge('', '#6750a4');
      return null;
    }
    const copied = await copy(entry.url).catch(() => false);
    badge('✓', '#2e7d32');
    await tell(copied ? t('copied') : t('done'), entry.url, entry.url);
    return entry;
  } catch (error) {
    badge('!', '#b3261e');
    await tell(t('problem'), error.message);
    throw error;
  }
}

const MENUS = [
  ['image', ['image'], 'menuImage'],
  ['media', ['video', 'audio'], 'menuMedia'],
  ['target', ['link'], 'menuTarget'],
  ['short', ['link'], 'menuShorten'],
  ['text', ['selection'], 'menuText'],
  ['shot-area', ['page', 'image'], 'menuArea'],
  ['shot-view', ['page'], 'menuView'],
  ['shot-page', ['page'], 'menuPage'],
  ['page', ['page'], 'menuShortenPage'],
];

async function createMenus() {
  await api.contextMenus.removeAll();
  for (const [id, contexts, title] of MENUS) api.contextMenus.create({ id, contexts, title: t(title) });
}

api.runtime.onInstalled.addListener(createMenus);
api.runtime.onStartup.addListener(createMenus);

const ACTIONS = {
  image: (info, tab) => saveMedia(info.srcUrl, tab),
  media: (info, tab) => saveMedia(info.srcUrl, tab),
  target: (info, tab) => saveMedia(info.linkUrl, tab),
  short: (info) => shorten(info.linkUrl),
  text: (info, tab) => uploadText(info.selectionText, tab && tab.title ? tab.title.slice(0, 120) : ''),
  page: (info, tab) => shorten(tab.url || info.pageUrl),
  'shot-area': (info, tab) => capture('area', tab),
  'shot-view': (info, tab) => capture('view', tab),
  'shot-page': (info, tab) => capture('page', tab),
};

api.contextMenus.onClicked.addListener((info, tab) => {
  const action = ACTIONS[info.menuItemId];
  if (action) perform(() => action(info, tab)).catch(() => {});
});

api.commands.onCommand.addListener(async (command) => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab && ACTIONS[command]) perform(() => ACTIONS[command]({ pageUrl: tab.url }, tab)).catch(() => {});
});

api.notifications.onClicked.addListener((id) => {
  if (/^https?:/.test(id)) api.tabs.create({ url: id });
  api.notifications.clear(id);
});

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || message.target !== 'background') return undefined;
  (async () => {
    if (message.type === 'action') {
      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      if (!tab || !ACTIONS[message.action]) throw new Error(t('noTab'));
      return perform(() => ACTIONS[message.action]({ pageUrl: tab.url }, tab));
    }
    return null;
  })().then(
    (value) => respond({ ok: true, value }),
    (error) => respond({ ok: false, error: error.message })
  );
  return true;
});
