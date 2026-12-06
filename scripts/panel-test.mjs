// Exercise the owner onboarding UI without submitting transactions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--no-first-run',
  `--user-data-dir=/tmp/hirepros-paneltest-${Date.now()}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((res, rej) => {
  chrome.stderr.on('data', d => { const m = String(d).match(/DevTools listening on (ws:\/\/[^\s]+)/); if (m) res(m[1]); });
  setTimeout(() => rej(Error('no devtools url')), 10000);
});
const ws = new WebSocket(wsUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise(res => {
  const mid = ++id; pending.set(mid, res);
  ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const errors = [];
const { result: { targetId } } = await send('Target.createTarget', { url: process.env.DASHBOARD_URL || 'http://127.0.0.1:4173/dashboard' });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Runtime.enable', {}, sessionId);
await send('Page.enable', {}, sessionId);
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXC: ' + JSON.stringify(m.params.exceptionDetails?.exception?.description || '').slice(0, 150));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('ERR: ' + (m.params.args[0]?.value || m.params.args[0]?.description || '').slice(0, 150));
});
const evaluate = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId)).result?.result?.value;
await new Promise(r => setTimeout(r, 4000));

const click = async (selector, text) => {
  assert.equal(await evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.getClientRects().length && el.textContent.trim().includes(${JSON.stringify(text)}));
    if (el) el.click(); return !!el;
  })()`), true, `Missing control: ${text}`);
};
const expectText = async text => {
  for (let i = 0; i < 40; i++) {
    if (await evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`)) return;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail(`Missing text: ${text}`);
};
try {
  for (const width of [1280, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false }, sessionId);
    await click('[role="tab"]', 'Overview');
    await click('.owner-actions button', 'Add new agent');
    if (width !== 1280 && await evaluate(`document.body.innerText.includes('List an existing agent')`)) {
      await click('button', 'Back to creating a fleet name');
    }
    await expectText('Register a new agent');
    await click('button', 'List it instead');
    await expectText('List an existing agent');
    await click('[role="tab"]', 'Agent status');
    await expectText('Check endpoints');
    await click('[role="tab"]', 'Earnings');
    await expectText('Show earnings for');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Overflow at ${width}px`);
    console.log(`Owner overview, registration paths, status and earnings passed at ${width}px.`);
  }
  if (process.env.LOCAL_LISTING_SMOKE === '1') {
    assert.equal(new URL(process.env.DASHBOARD_URL).hostname, '127.0.0.1');
    await click('[role="tab"]', 'Add new agent');
    await expectText('List an existing agent');
    await evaluate(`(() => {
      const input = document.querySelector('input[placeholder="studio.yourname.eth"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'alpha.hirepro.eth');
      input.dispatchEvent(new Event('input', {bubbles:true}));
    })()`);
    await click('button', 'List agent');
    for (let i = 0; i < 60 && !await evaluate(`document.body.innerText.includes('Agent successfully registered')`); i++) {
      await new Promise(r => setTimeout(r, 500));
    }
    await expectText('alpha.hirepro.eth is listed');
    assert.equal(await evaluate(`document.body.innerText.includes('Register on Sepolia')`), false);
    console.log('Existing ENS listing succeeded without minting; success replaces the form.');
  }
  assert.deepEqual(errors.filter(e => !e.includes('Error checking Cross-Origin-Opener-Policy')), []);
} finally {
  ws.close();
  chrome.kill();
}
