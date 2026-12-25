const find = (selector) => document.querySelector(selector);
const EXPIRIES = ['', '1h', '1d', '7d', '30d'];

document.documentElement.lang = api.i18n.getUILanguage();
for (const node of document.querySelectorAll('[data-text]')) node.textContent = t(node.dataset.text);
find('#gear').setAttribute('aria-label', t('settings'));

async function send(message) {
  const answer = await api.runtime.sendMessage({ target: 'background', ...message });
  if (!answer || !answer.ok) throw new Error((answer && answer.error) || t('problem'));
  return answer.value;
}

function say(text, bad = false) {
  const node = find('#status');
  node.textContent = text;
  node.classList.toggle('bad', bad);
}

function busy(on) {
  for (const node of document.querySelectorAll('.grid button, #file')) node.disabled = on;
}

function renderRecent(list) {
  find('#recent').replaceChildren(
    ...list.map((entry) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = entry.url;
      link.target = '_blank';
      link.rel = 'noreferrer';
      link.textContent = entry.name;
      link.title = entry.url;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = t('copy');
      button.addEventListener('click', async () => {
        await navigator.clipboard.writeText(entry.url);
        button.textContent = t('copiedShort');
        setTimeout(() => {
          button.textContent = t('copy');
        }, 1500);
      });
      item.append(link, button);
      return item;
    })
  );
}

async function refresh() {
  const state = await load();
  const { recent = [] } = await api.storage.local.get('recent');
  find('#title').textContent = state.title;
  const server = find('#server');
  server.textContent = state.server.replace(/^https?:\/\//, '');
  server.href = `${state.server}/dashboard`;
  find('#address').value = state.server;
  find('#private').checked = state.private;
  find('#expires').replaceChildren(
    ...EXPIRIES.map((value) => new Option(value ? t(`expires_${value}`) : t('expires_default'), value, false, value === state.expires))
  );
  renderRecent(recent);
  if (!state.server || !state.token) {
    find('#settings').hidden = false;
    say(t('needsSetup'), true);
  }
  return state;
}

async function work(task, start) {
  busy(true);
  say(start);
  try {
    const entry = await task();
    if (entry) say(t('copied'));
    else say('');
    await refresh();
  } catch (error) {
    say(error.message, true);
  } finally {
    busy(false);
  }
}

async function uploadFiles(files) {
  const bar = find('#progress');
  for (const file of files) {
    bar.value = 0;
    bar.hidden = false;
    await work(
      async () => {
        const entry = await uploadBlob(file, file.name || 'bild.png', (fraction) => {
          bar.value = fraction;
        });
        await navigator.clipboard.writeText(entry.url);
        return entry;
      },
      t('uploading', file.name || 'bild.png')
    );
  }
  bar.hidden = true;
}

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => {
    const { action } = button.dataset;
    if (action === 'shot-area') {
      send({ type: 'action', action }).catch(() => {});
      window.close();
      return;
    }
    work(() => send({ type: 'action', action }), t('working'));
  });
}

find('#file').addEventListener('change', (event) => uploadFiles([...event.target.files]));
const drop = find('#drop');
for (const name of ['dragenter', 'dragover']) {
  drop.addEventListener(name, (event) => {
    event.preventDefault();
    drop.classList.add('over');
  });
}
for (const name of ['dragleave', 'drop']) drop.addEventListener(name, () => drop.classList.remove('over'));
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  uploadFiles([...event.dataTransfer.files]);
});
document.addEventListener('paste', (event) => {
  const files = [...event.clipboardData.files];
  if (files.length) uploadFiles(files);
});
find('#gear').addEventListener('click', () => {
  const panel = find('#settings');
  panel.hidden = !panel.hidden;
  find('#gear').setAttribute('aria-expanded', String(!panel.hidden));
});
find('#save').addEventListener('click', async () => {
  const address = find('#address').value.trim().replace(/\/+$/, '');
  const token = find('#token').value.trim();
  if (!/^https?:\/\/[^/]+$/.test(address)) return say(t('badAddress'), true);
  const origins = [`${address}/*`];
  if (!(await api.permissions.contains({ origins })) && !(await api.permissions.request({ origins }))) return say(t('noAccess'), true);
  await api.storage.local.set({ server: address, ...(token ? { token } : {}) });
  settings = null;
  try {
    const me = await call('/api/me');
    find('#settings').hidden = true;
    say(t('connected', me.username));
  } catch (error) {
    say(error.message, true);
  }
  return refresh();
});
find('#expires').addEventListener('change', (event) => api.storage.local.set({ expires: event.target.value }));
find('#private').addEventListener('change', (event) => api.storage.local.set({ private: event.target.checked }));

refresh().catch((error) => say(error.message, true));
