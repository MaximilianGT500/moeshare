chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || message.target !== 'offscreen') return undefined;
  const field = document.querySelector('#text');
  field.value = message.copy;
  field.select();
  respond({ ok: document.execCommand('copy') });
  return undefined;
});
