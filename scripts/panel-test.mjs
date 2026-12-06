// Interactive render test: open the live dashboard, click the Health tab, verify the
// ParentSetup + MakerMint panels render, capture console errors, take a screenshot.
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
const { result: { targetId } } = await send('Target.createTarget', { url: 'http://127.0.0.1:4173/dashboard' });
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

// click the Health & ENSv2 tab
const clicked = await evaluate(`(() => {
  const tabs = [...document.querySelectorAll('[role="tab"], button')];
  const health = tabs.find(t => /health/i.test(t.textContent));
  if (health) { health.click(); return 'clicked: ' + health.textContent.trim().slice(0, 40); }
  return 'tab not found — buttons: ' + tabs.map(t => t.textContent.trim().slice(0, 20)).join('|');
})()`);
console.log(clicked);
await new Promise(r => setTimeout(r, 2500));

const check = await evaluate(`(() => {
  const text = document.body.innerText;
  return {
    parentSetup: text.includes('Parent Name Setup'),
    provisionBtn: text.includes('Provision fleet subregistry'),
    connectBtn: text.includes('Connect'),
    mintPanel: /Agent label|Mint/i.test(text),
    pricingNote: text.includes('quotes the real price per task'),
    advertisedLabel: text.includes('Advertised base rate'),
    fleetLive: text.includes('Fleet live'),
    grantLabel: text.includes('Grant a maker minting access'),
    roleNote: text.includes('ROLE_REGISTRAR'),
  };
})()`);
console.log('render checks:', JSON.stringify(check, null, 1));
await evaluate('window.scrollTo(0, document.body.scrollHeight)');
await new Promise(r => setTimeout(r, 800));
const shot = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
if (shot.result?.data) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync('/tmp/panel-health-tab.png', Buffer.from(shot.result.data, 'base64'));
  console.log('screenshot: /tmp/panel-health-tab.png');
}
console.log('console errors:', errors.length ? errors.slice(0, 4) : 'none');
chrome.kill();
process.exit(0);
