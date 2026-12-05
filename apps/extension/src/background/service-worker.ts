import { walletBalance, walletForget, walletLock, walletSetPolicy, walletSetup, walletSign, walletStatus, walletUnlock } from './wallet.js';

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
      // The registry origin is operator-configurable for the hosted judge deployment;
      // it must stay an http(s) origin the manifest is allowed to reach.
      const { registryOrigin } = await chrome.storage.sync.get({ registryOrigin: 'http://127.0.0.1:4173' });
      const origin = typeof registryOrigin === 'string' && /^https?:\/\/[\w.-]+(?::\d+)?$/.test(registryOrigin)
        ? registryOrigin : 'http://127.0.0.1:4173';
      const res = await fetch(`${origin}/api/ext/${msg.path}`, {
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
  // Wallet operations run only here in the worker: keys never enter a content script.
  if (msg.kind === 'wallet') {
    void (async () => {
      switch (msg.op) {
        case 'status': return respond({ data: await walletStatus() });
        case 'balance': return respond({ data: await walletBalance() });
        case 'setup': return respond({ data: await walletSetup(String(msg.accountId ?? ''), String(msg.privateKey ?? ''), String(msg.passcode ?? '')) });
        case 'unlock': return respond({ data: await walletUnlock(String(msg.passcode ?? '')) });
        case 'lock': return respond({ data: await walletLock() });
        case 'forget': return respond({ data: await walletForget() });
        case 'policy': return respond({ data: await walletSetPolicy({ maxPerPaymentTinybars: String(msg.maxPerPaymentTinybars ?? '0'), maxPerDayTinybars: String(msg.maxPerDayTinybars ?? '0') }) });
        case 'sign': return respond({ data: await walletSign(msg.requirements ?? {}, typeof msg.passcode === 'string' && msg.passcode ? msg.passcode : undefined) });
        default: return respond({ error: 'Unknown wallet operation.' });
      }
    })().catch(error => respond({ error: message(error), code: error instanceof Error && (error as { code?: string }).code === 'passcode' ? 'passcode' : undefined }));
    return true;
  }
  respond({ error: 'Unknown message.' });
});
