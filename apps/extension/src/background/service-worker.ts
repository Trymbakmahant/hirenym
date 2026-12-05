async function openPanel(tab?: chrome.tabs.Tab) {
  const [target] = tab ? [tab] : await chrome.tabs.query({ active: true, currentWindow: true });
  if (!target?.id || (target.url && !/^https?:\/\//.test(target.url))) {
    throw Error('Open an http or https website first. Chrome internal pages cannot show the panel.');
  }
  await chrome.tabs.sendMessage(target.id, { kind: 'open-panel' }, { frameId: 0 }).then(response => {
    if (!response?.ok) throw Error('Panel did not respond.');
  }).catch(async () => {
    await chrome.scripting.executeScript({ target: { tabId: target.id! }, files: ['content.js'] });
    await chrome.scripting.executeScript({ target: { tabId: target.id! }, files: ['inpage.js'], world: 'MAIN' });
    const response = await chrome.tabs.sendMessage(target.id!, { kind: 'open-panel' }, { frameId: 0 });
    if (!response?.ok) throw Error('Reload this website, then open HirePros again.');
  });
  await chrome.action.setBadgeText({ text: '' });
}

const message = (error: unknown) => error instanceof Error ? error.message : 'Unable to open HirePros. Reload the website and try again.';
chrome.commands.onCommand.addListener(command => {
  if (command === 'open-hirenym') void openPanel().catch(async error => {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setTitle({ title: message(error) });
  });
});

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  // Only these fixed operations are exposed; page callers cannot choose a fetch URL.
  if (msg.kind === 'agent-api' && sender.tab && ['route', 'run', 'rate'].includes(msg.path)) {
    void (async () => {
      const res = await fetch(`http://127.0.0.1:4173/api/ext/${msg.path}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg.body), signal: AbortSignal.timeout(200000)
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || 'Agent request failed.');
      respond({ data });
    })().catch(error => respond({ error: error instanceof TypeError
      ? 'Cannot reach HirePros. Start npm run demo and npm run maker, then try again.' : message(error) }));
    return true;
  }
  if (msg.kind === 'open-panel') {
    void openPanel().then(() => respond({ ok: true }), error => respond({ error: message(error) }));
    return true;
  }
  respond({ error: 'Unknown message.' });
});
