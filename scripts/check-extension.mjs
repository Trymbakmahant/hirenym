// Run with `node scripts/check-extension.mjs` after building and starting demo + maker.
// Uses a temporary Chrome profile; never opens or changes the user's browser profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const profile = await mkdtemp(join(tmpdir(), 'hirenym-browser-'));
const browser = spawn(process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--enable-unsafe-extension-debugging', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
try {
  const url = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('Chrome startup timed out')), 15000);
    browser.once('error', reject);
    browser.stderr.on('data', data => {
      output += data;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  socket = new WebSocket(url);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  let next = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data);
    const request = pending.get(result.id);
    if (!request) return;
    pending.delete(result.id);
    result.error ? request.reject(Error(JSON.stringify(result.error))) : request.resolve(result.result);
  });
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`${method} timed out`)); }, 15000);
      pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  const targets = new Map();
  async function page(url) {
    const { targetId } = await call('Target.createTarget', { url });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    targets.set(sessionId, targetId);
    return sessionId;
  }
  async function evaluate(session, expression) {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function wait(session, expression) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(session, `Boolean(${expression})`)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error(`Timed out waiting for ${expression}`);
  }
  const { id } = await call('Extensions.loadUnpacked', { path: resolve('apps/extension/dist') });
  const maker = await page('http://127.0.0.1:4174/');
  const panel = `(document.querySelector('#hirenym-host')?.shadowRoot)`;
  const field = selector => `${panel}.querySelector('${selector}')`;
  await wait(maker, panel);
  assert.equal(await evaluate(maker, `${field('.wrap')}.hidden`), true);

  const popup = await page(`chrome-extension://${id}/index.html`);
  await wait(popup, `document.querySelector('button')`);
  const commands = await evaluate(popup, 'chrome.commands.getAll()');
  assert.ok(commands.some(command => command.name === 'open-hirenym'));
  console.log('Registered shortcut:', commands.find(command => command.name === 'open-hirenym').shortcut || '(unassigned)');
  await call('Target.activateTarget', { targetId: targets.get(maker) });
  // The popup and the keyboard command use the same background openPanel function.
  assert.deepEqual(await evaluate(popup, `chrome.runtime.sendMessage({kind:'open-panel'})`), { ok: true });
  await wait(maker, `!${field('.wrap')}.hidden`);
  await evaluate(maker, `${field('[data-x]')}.click()`);
  assert.equal(await evaluate(maker, `${field('.wrap')}.hidden`), true);
  await evaluate(popup, `chrome.runtime.sendMessage({kind:'open-panel'})`);
  await wait(maker, `!${field('.wrap')}.hidden`);
  console.log('Panel opens, closes, and reopens through the background worker.');

  const requests = [];
  const workerTarget = (await call('Target.getTargets')).targetInfos.find(target => target.url === `chrome-extension://${id}/background.js`);
  const worker = (await call('Target.attachToTarget', { targetId: workerTarget.targetId, flatten: true })).sessionId;
  socket.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.sessionId === worker && data.method === 'Network.requestWillBeSent'
      && data.params.request.url.endsWith('/api/ext/run') && data.params.request.postData) {
      requests.push(JSON.parse(data.params.request.postData));
    }
  });
  await call('Network.enable', { maxPostDataSize: 65536 }, worker);
  assert.equal(await evaluate(maker, `${field('[data-target]')} === null`), true);
  await evaluate(maker, `${field('[data-task]')}.value = 'Write a description about ENS'; ${field('[data-route]')}.click()`);
  await wait(maker, `!${field('[data-run]')}.disabled`);
  assert.match(await evaluate(maker, `${field('[data-meta]')}.textContent`), /video/);
  assert.equal(await evaluate(maker, `getComputedStyle(${field('[data-actions]')}).display === 'none'`), false);
  await evaluate(maker, `${field('[data-run]')}.click()`);
  await wait(maker, `!${field('[data-apply]')}.disabled`);
  assert.deepEqual(requests.at(-1).page.fields.map(field => field.label), ['Title', 'Description']);
  assert.equal(requests.at(-1).page.fields[0].maxLength, 100);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), '');
  await evaluate(maker, `${field('[data-apply]')}.click()`);
  assert.match(await evaluate(maker, `document.querySelector('#description').value`), /ENS/);
  await evaluate(maker, `${field('[data-accept]')}.click()`);
  await wait(maker, `${field('[data-err]')}.textContent.includes('Accepted')`);
  console.log('Route → visible Run button → result → approved field fill → requester rating passed.');

  await evaluate(maker, `document.querySelector('#title').value = ''; document.querySelector('#description').value = ''; document.querySelector('#brief').value = 'Write a YouTube description about names'; document.querySelector('#ask').click()`);
  await wait(maker, `!${field('.wrap')}.hidden && ${field('[data-task]')}.value.includes('about names')`);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), '');
  await evaluate(maker, `${field('[data-route]')}.click()`);
  await wait(maker, `!${field('[data-run]')}.disabled`);
  await evaluate(maker, `${field('[data-run]')}.click()`);
  await wait(maker, `!${field('[data-apply]')}.disabled`);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), '');
  await evaluate(maker, `${field('[data-apply]')}.click()`);
  await wait(maker, `document.querySelector('#answer').textContent.includes('Agent:')`);
  assert.match(await evaluate(maker, `document.querySelector('#title').value`), /names/);
  console.log('Website bridge waits for review and fills only after Apply.');

  // Arbitrary labels, native selects and shadow-root editors need no destination picker.
  await evaluate(maker, `
    document.querySelector('#title').value = 'PRIVATE-title';
    document.querySelector('#description').value = 'PRIVATE-description';
    document.querySelector('#brief').value = 'PRIVATE-brief';
    document.body.insertAdjacentHTML('beforeend', '<div id="extra-editors"><label>Opening hook<input id="custom-hook" maxlength="32" value="PRIVATE-hook"></label><label>Category<select id="category"><option value="">Choose</option><option value="tutorial">Tutorial</option></select></label><div id="notes-editor" contenteditable="true" aria-label="Notes editor">PRIVATE-notes</div><label>Password<input id="password" type="password" value="PRIVATE-password"></label><input type="hidden" value="PRIVATE-hidden"><label>API key<input id="api-key" value="PRIVATE-key"></label><label>Read only<textarea readonly>PRIVATE-readonly</textarea></label><section id="shadow-editor"></section></div>');
    document.querySelector('#shadow-editor').attachShadow({mode:'open'}).innerHTML = '<label>Overview<textarea>PRIVATE-shadow</textarea></label>';
    window.descriptionInputEvents = 0;
    document.querySelector('#description').addEventListener('input', () => window.descriptionInputEvents++);
    ${field('[data-task]')}.value = 'Research ENS tutorial';
    ${field('[data-skill]')}.value = 'auto';
    ${field('[data-route]')}.click();
  `);
  await wait(maker, `!${field('[data-run]')}.disabled`);
  assert.match(await evaluate(maker, `${field('[data-meta]')}.textContent`), /research/);
  await evaluate(maker, `${field('[data-run]')}.click()`);
  await wait(maker, `!${field('[data-apply]')}.disabled`);
  const context = requests.at(-1).page;
  assert.deepEqual(context.fields.map(field => field.label), ['Title', 'Description', 'Opening hook', 'Category', 'Notes editor', 'Overview']);
  assert.ok(!JSON.stringify(context).includes('PRIVATE-'));
  assert.ok(context.fields.every(field => !('value' in field) && !('selector' in field)));
  assert.match(await evaluate(maker, `${field('[data-res]')}.textContent`), /Opening hook/);
  assert.equal(await evaluate(maker, `document.querySelector('#description').value`), 'PRIVATE-description');
  // A field edited after generation invalidates the whole proposed change set.
  await evaluate(maker, `
    document.querySelector('#description').value = 'My newer draft';
    ${field('[data-apply]')}.click();
  `);
  assert.match(await evaluate(maker, `${field('[data-err]')}.textContent`), /changed/);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), 'PRIVATE-title');
  assert.equal(await evaluate(maker, `window.descriptionInputEvents`), 0);
  await evaluate(maker, `${field('[data-route]')}.click()`);
  await wait(maker, `!${field('[data-run]')}.disabled`);
  await evaluate(maker, `${field('[data-run]')}.click()`);
  await wait(maker, `!${field('[data-apply]')}.disabled`);
  // A replacement with the same HTML ID must not receive the stale value.
  await evaluate(maker, `
    document.querySelector('#custom-hook').replaceWith(document.querySelector('#custom-hook').cloneNode(true));
    ${field('[data-apply]')}.click();
  `);
  assert.match(await evaluate(maker, `${field('[data-err]')}.textContent`), /changed/);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), 'PRIVATE-title');
  await evaluate(maker, `${field('[data-route]')}.click()`);
  await wait(maker, `!${field('[data-run]')}.disabled`);
  await evaluate(maker, `${field('[data-run]')}.click()`);
  await wait(maker, `!${field('[data-apply]')}.disabled`);
  await evaluate(maker, `${field('[data-apply]')}.click()`);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), 'Research ENS tutorial');
  assert.match(await evaluate(maker, `document.querySelector('#description').value`), /Research brief: Research ENS tutorial/);
  assert.match(await evaluate(maker, `document.querySelector('#custom-hook').value`), /Opening hook:/);
  assert.ok(await evaluate(maker, `document.querySelector('#custom-hook').value.length <= 32`));
  assert.equal(await evaluate(maker, `document.querySelector('#category').value`), 'tutorial');
  assert.match(await evaluate(maker, `document.querySelector('#notes-editor').textContent`), /Research brief/);
  assert.match(await evaluate(maker, `document.querySelector('#shadow-editor').shadowRoot.querySelector('textarea').value`), /Research brief/);
  assert.equal(await evaluate(maker, `window.descriptionInputEvents`), 1);
  assert.equal(await evaluate(maker, `document.querySelector('#brief').value`), 'PRIVATE-brief');
  assert.equal(await evaluate(maker, `document.querySelector('#password').value`), 'PRIVATE-password');
  assert.equal(await evaluate(maker, `document.querySelector('#api-key').value`), 'PRIVATE-key');
  console.log('Context-aware fill handles arbitrary labels, limits, select options and shadow editors; private values stay local and stale fields block Apply.');

  // Verify activation also works on the dashboard, which previously returned early.
  const dashboard = await page('http://127.0.0.1:4173/dashboard');
  await wait(dashboard, panel);
  await evaluate(popup, `chrome.runtime.sendMessage({kind:'open-panel'})`);
  await wait(dashboard, `!${field('.wrap')}.hidden`);
  console.log('Dashboard panel activation passed.');
} finally {
  socket?.close();
  browser.kill();
  await new Promise(resolve => browser.exitCode !== null ? resolve() : browser.once('exit', resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
