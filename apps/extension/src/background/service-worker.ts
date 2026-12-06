import { expireUnlock, lockAlarm, markTaskVerdict, previewImport, rememberTask, walletBalance, walletExport, walletForget, walletLock, walletSend, walletSetPolicy, walletSetup, walletSign, walletStatus, walletUnlock } from './wallet.js';
import { generatePhrase } from './import-key.js';

// The Hedera SDK browser build calls window.crypto; workers expose it on globalThis.
(globalThis as Record<string, unknown>).window ??= globalThis;

void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
let queue = Promise.resolve();
function ordered<T>(fn: () => Promise<T>) {
  const next = queue.then(fn);
  queue = next.then(() => {}, () => {});
  return next;
}
let pending: { id: string; tab: number; origin: string; agent: string; requirements: Parameters<typeof walletSign>[0] & {payTo?: string}; expires: number; signature?: unknown } | undefined;
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === lockAlarm) void ordered(expireUnlock);
});

async function openPaymentWallet(windowId: number) {
  try { await chrome.action.openPopup({ windowId }); }
  catch {
    await chrome.windows.create({ type: 'popup', url: chrome.runtime.getURL('index.html'), focused: true, width: 410, height: 610 });
  }
}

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
  if (msg.kind === 'agent-api' && sender.tab && ['route', 'run', 'rate','hcs-review'].includes(msg.path)) {
    void (async () => {
      const wallet = await walletStatus();
      const identity = wallet.configured ? (wallet.alias || wallet.accountId) : undefined;
      // The registry origin is operator-configurable for the hosted judge deployment;
      // it must stay an http(s) origin the manifest is allowed to reach.
      const { registryOrigin } = await chrome.storage.sync.get({ registryOrigin: __REGISTRY_ORIGIN__ });
      const origin = typeof registryOrigin === 'string' && /^https?:\/\/[\w.-]+(?::\d+)?$/.test(registryOrigin)
        ? registryOrigin : __REGISTRY_ORIGIN__;
      const res = await fetch(`${origin}/api/ext/${msg.path}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg.body), signal: AbortSignal.timeout(msg.path === 'route' ? 10000 : 200000)
      });
      if (msg.path==='hcs-review' && res.status===404) throw Error('This registry needs the HCS update. No rating was saved. Retry after deployment.');
      const data = await res.json();
      if (!res.ok) throw Error(data.error || 'Agent request failed.');
      if (msg.path === 'run' && typeof data.id === 'string') {
        const settled = data.payment ? data.payment.amount ?? msg.body.payment?.accepted?.amount : '0';
        const txId = typeof data.payment?.transaction === 'string' && data.payment.transaction
          ? String(data.payment.transaction).slice(0, 120)
          : undefined;
        delete data.reviewSecret;
        if (identity) {
          await ordered(() => rememberTask(identity, {
            id: data.id,
            t: Date.now(),
            agent: String(data.name).slice(0, 255),
            skill: String(data.skill).slice(0, 40),
            ...(txId ? { txId } : {}),
            amount: /^\d{1,19}$/.test(String(settled)) ? String(settled) : '0',
          }));
        }
      }
      if ((msg.path === 'rate' || msg.path==='hcs-review') && typeof msg.body?.id === 'string' && (msg.body?.verdict === 'accept' || msg.body?.verdict === 'reject')) {
        if ((msg.path==='hcs-review' || msg.body.publish==='hcs') && (!data.sequence || !data.txId || data.network!=='hedera:testnet')) throw Error('No HCS receipt returned. Rating not confirmed.');
        await ordered(() => markTaskVerdict(msg.body.id, msg.body.verdict, data.txId));
      }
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
    void ordered(async () => {
      const popup = sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('index.html');
      if (pending && pending.expires <= Date.now()) pending = undefined;
      if (!popup && !(sender.tab && ['sign','collect'].includes(msg.op))) throw Error('Use the HirePros wallet popup.');
      switch (msg.op) {
        case 'status': return respond({ data: { ...await walletStatus(), pending: pending && !pending.signature ? {
          id: pending.id, origin: pending.origin, agent: pending.agent, amount: pending.requirements.amount, payTo: pending.requirements.payTo } : undefined } });
        case 'generate-phrase': return respond({ data: await generatePhrase() });
        case 'preview-import': return respond({ data: await previewImport(String(msg.accountId ?? ''), String(msg.credential ?? ''), msg.phrase === true) });
        case 'export': return respond({ data: await walletExport(String(msg.passcode || '')) });
        case 'send': return respond({ data: await walletSend(String(msg.recipient), String(msg.amount), String(msg.passcode || '')) });
        case 'balance': return respond({ data: await walletBalance() });
        case 'setup': return respond({ data: await walletSetup(String(msg.accountId ?? ''), String(msg.credential ?? msg.privateKey ?? ''), String(msg.passcode ?? ''), msg.phrase === true) });
        case 'unlock': return respond({ data: await walletUnlock(String(msg.passcode ?? '')) });
        case 'lock': pending = undefined; return respond({ data: await walletLock() });
        case 'forget': pending = undefined; return respond({ data: await walletForget() });
        case 'policy': return respond({ data: await walletSetPolicy({ maxPerPaymentTinybars: String(msg.maxPerPaymentTinybars ?? '0'), maxPerDayTinybars: String(msg.maxPerDayTinybars ?? '0') }) });
        case 'sign': {
          if (!sender.tab?.id || msg.passcode) throw Error('Wallet passcodes belong in the extension popup.');
          const r = msg.requirements;
          if (r?.network !== 'hedera:testnet' || r.asset !== '0.0.0' || r.scheme !== 'exact' || !/^[1-9]\d{0,18}$/.test(r.amount) ||
              !/^0\.0\.[1-9]\d{0,18}$/.test(r.payTo) || !/^0\.0\.[1-9]\d{0,18}$/.test(r.extra?.feePayer) ||
              Object.keys(r.extra).some(k=>k!=='feePayer') || !Number.isSafeInteger(r.maxTimeoutSeconds) ||
              r.maxTimeoutSeconds < 1 || r.maxTimeoutSeconds > 120) throw Error('Unsupported testnet HBAR request.');
          if (pending) throw Error('Finish the previous payment request first.');
          pending = { id: crypto.randomUUID(), tab: sender.tab.id, origin: sender.origin || '', agent: String(msg.agent).slice(0,255),
            requirements: msg.requirements, expires: Date.now() + 120000 };
          // If both browser UI mechanisms are blocked, the toolbar popup still owns the request.
          void openPaymentWallet(sender.tab.windowId).catch(() => {});
          return respond({ pending: pending.id });
        }
        case 'approve':
          if (!pending || pending.id !== msg.id || pending.signature) throw Error('Request expired.');
          pending.signature = await walletSign(pending.requirements, msg.confirmedLarge === true);
          return respond({ data: true });
        case 'reject':
          if (!pending || pending.id !== msg.id || pending.signature) throw Error('Request expired.');
          pending = undefined; return respond({ data: true });
        case 'collect': {
          if (!pending || pending.id !== msg.id || pending.tab !== sender.tab?.id || pending.origin !== sender.origin) throw Error('Payment cancelled or expired.');
          if (!pending.signature) return respond({ waiting: true });
          const signature = pending.signature; pending = undefined; return respond({ data: signature });
        }
        default: return respond({ error: 'Unknown wallet operation.' });
      }
    }).catch(error => respond({ error: message(error) }));
    return true;
  }
  respond({ error: 'Unknown message.' });
});
