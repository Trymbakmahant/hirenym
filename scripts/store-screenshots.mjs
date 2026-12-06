// Chrome Web Store screenshots: real extension running in headless Chrome at exactly
// 1280x800, interacting with the live demo stack. Output: store-shots/*.png
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const profile = mkdtempSync(join(tmpdir(), 'hirepros-shots-'));
mkdirSync('store-shots', { recursive: true });
const browser = spawn(process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--enable-unsafe-extension-debugging', '--remote-debugging-port=0',
  '--window-size=1280,800', '--force-device-scale-factor=1', '--hide-scrollbars',
  `--user-data-dir=${profile}`, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

const url = await new Promise((resolveP, reject) => {
  let output = '';
  const timer = setTimeout(() => reject(Error('chrome start timeout')), 15000);
  browser.stderr.on('data', data => {
    output += data;
    const m = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (m) { clearTimeout(timer); resolveP(m[1]); }
  });
});
const socket = new WebSocket(url);
await new Promise(r => socket.addEventListener('open', r, { once: true }));
let next = 0;
const pending = new Map();
socket.addEventListener('message', event => {
  const result = JSON.parse(event.data);
  const req = pending.get(result.id);
  if (!req) return;
  pending.delete(result.id);
  result.error ? req.reject(Error(JSON.stringify(result.error))) : req.resolve(result.result);
});
function call(method, params = {}, sessionId) {
  return new Promise((res, rej) => {
    const id = ++next;
    const timer = setTimeout(() => { pending.delete(id); rej(Error(`${method} timeout`)); }, 20000);
    pending.set(id, { resolve: v => { clearTimeout(timer); res(v); }, reject: e => { clearTimeout(timer); rej(e); } });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
}
async function page(u) {
  const { targetId } = await call('Target.createTarget', { url: u });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  await call('Page.enable', {}, sessionId);
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
  return sessionId;
}
async function evaluate(session, expression) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
}
async function wait(session, expression, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { if (await evaluate(session, `Boolean(${expression})`)) return; } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw Error(`timeout waiting: ${expression.slice(0, 80)}`);
}
async function shot(session, name) {
  const r = await call('Page.captureScreenshot', { format: 'png' }, session);
  writeFileSync(`store-shots/${name}.png`, Buffer.from(r.data, 'base64'));
  console.log(`captured: store-shots/${name}.png`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  const { id } = await call('Extensions.loadUnpacked', { path: resolve('apps/extension/dist') });
  const panel = `(document.querySelector('#hirepros-host')?.shadowRoot)`;
  const field = sel => `${panel}.querySelector('${sel}')`;

  // Scene: the demo maker page with a real form, pin the launcher, open the panel.
  const maker = await page('http://127.0.0.1:4174/');
  await wait(maker, panel);
  const popup = await page(`chrome-extension://${id}/index.html`);
  await wait(popup, 'document.querySelector(' + "'button'" + ')');
  await evaluate(popup, `chrome.storage.sync.set({ pinLauncher: true })`);
  await wait(maker, `${field('[data-bot]')}.getBoundingClientRect().width === 52`);
  await evaluate(maker, `${field('[data-bot]')}.click()`);
  await wait(maker, `${field('.wrap')}.dataset.step`);
  await sleep(700);
  await shot(maker, '1-panel-on-website');

  // Drive the real flow: skill + task → route to agents → bids → run → result.
  await evaluate(maker, `
    ${field('[data-skill]')}.value = 'notes';
    ${field('[data-skill]')}.dispatchEvent(new Event('change'));
    ${field('[data-task]')}.value = 'Summarize what this page offers and how the editor workflow fits together.';
    ${field('[data-route]')}.click();
  `);
  await wait(maker, `!${field('[data-run]')}.disabled`, 30000);
  await sleep(900);
  await shot(maker, '2-agent-quotes');

  await evaluate(maker, `${field('[data-run]')}.click()`);
  await sleep(2500);
  await shot(maker, '3-run-progress');
  console.log('waiting for notes result (real Ollama generation)...');
  await wait(maker, `${field('[data-err]')}.textContent.includes('Notes ready')`, 120000).catch(() => console.log('result wait timed out — capturing anyway'));
  await sleep(800);
  await shot(maker, '3-result');

  // Popup: compose a marketing-style frame — headline + centered real wallet UI.
  await evaluate(popup, 'window.location.reload()');
  await sleep(1500);
  await evaluate(popup, `(() => {
    const style = document.createElement('style');
    style.textContent = 'body { max-width: 400px !important; margin: 0 auto !important; padding-top: 170px !important; }';
    document.head.appendChild(style);
    const hero = document.createElement('div');
    hero.style.cssText = 'position:fixed;top:48px;left:0;right:0;text-align:center;font-family:inherit;pointer-events:none';
    hero.innerHTML = '<div style="font-size:11px;letter-spacing:2px;opacity:0.55;margin-bottom:10px">HIREPROS / EMBEDDED WALLET</div>'
      + '<div style="font-size:26px;font-weight:800;letter-spacing:-0.5px">Agent payments, self-custodied.</div>'
      + '<div style="font-size:13px;opacity:0.7;margin-top:8px">Hedera testnet keys encrypted in your browser — never in the cloud.</div>';
    document.body.prepend(hero);
  })()`);
  await sleep(400);
  await shot(popup, '4-popup-wallet');

  browser.kill();
  console.log('done');
  process.exit(0);
} catch (e) {
  console.error('FAILED:', e.message);
  browser.kill();
  process.exit(1);
}
