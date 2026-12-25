const api = globalThis.browser ?? globalThis.chrome;
const t = (key, ...values) => api.i18n.getMessage(key, values) || key;

const MAX_RECENT = 12;
const OPTION_KEYS = ['server', 'token', 'expires', 'private'];

let settings = null;

async function load() {
  if (settings) return settings;
  const base = await (await fetch(api.runtime.getURL('config.json'))).json();
  const saved = (await api.storage.local.get(OPTION_KEYS)) || {};
  settings = {
    server: String(saved.server || base.server || '').replace(/\/+$/, ''),
    token: saved.token || base.token || '',
    title: base.title || 'MoeShare',
    expires: saved.expires || '',
    private: saved.private === true,
  };
  return settings;
}

api.storage.onChanged.addListener((changes) => {
  if (OPTION_KEYS.some((key) => key in changes)) settings = null;
});

function answerOf(status, body) {
  let data = {};
  try {
    data = JSON.parse(body);
  } catch {
    data = {};
  }
  if (status < 200 || status > 299) throw new Error(data.error || data.message || t('failed', String(status)));
  return data;
}

async function connection() {
  const { server, token } = await load();
  if (!server || !token) throw new Error(t('needsSetup'));
  return { server, token };
}

async function call(path, options = {}) {
  const { server, token } = await connection();
  let response;
  try {
    response = await fetch(`${server}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
      credentials: 'omit',
    });
  } catch {
    throw new Error(t('unreachable', new URL(server).host));
  }
  return answerOf(response.status, await response.text());
}

const callJson = (path, body) =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function callWithProgress(path, form, onProgress) {
  const { server, token } = await connection();
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `${server}${path}`);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onerror = () => reject(new Error(t('unreachable', new URL(server).host)));
    request.onload = () => {
      try {
        resolve(answerOf(request.status, request.responseText));
      } catch (error) {
        reject(error);
      }
    };
    request.send(form);
  });
}

async function extras() {
  const { expires, private: hidden } = await load();
  return { ...(expires ? { expires } : {}), ...(hidden ? { private: '1' } : {}) };
}

async function remember(entry) {
  const { recent = [] } = await api.storage.local.get('recent');
  await api.storage.local.set({ recent: [{ ...entry, at: Date.now() }, ...recent].slice(0, MAX_RECENT) });
  return entry;
}

function nameOf(url) {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
    return last.slice(0, 120) || new URL(url).hostname;
  } catch {
    return 'datei';
  }
}

async function uploadBlob(blob, name, onProgress = null) {
  const form = new FormData();
  for (const [key, value] of Object.entries(await extras())) form.append(key, value);
  form.append('file', blob, name);
  const data = onProgress ? await callWithProgress('/upload', form, onProgress) : await call('/upload', { method: 'POST', body: form });
  return remember({ kind: 'file', name, url: data.view });
}

async function uploadRemote(url) {
  const data = await callJson('/api/fetch', { url, ...(await extras()) });
  return remember({ kind: 'file', name: nameOf(url), url: data.view });
}

async function uploadText(content, title) {
  const data = await callJson('/api/texts', { content, title, ...(await extras()) });
  return remember({ kind: 'text', name: title || t('selection'), url: data.view });
}

async function shorten(url) {
  const data = await callJson('/api/shorten', { url });
  return remember({ kind: 'link', name: url.replace(/^https?:\/\//, ''), url: data.url });
}
