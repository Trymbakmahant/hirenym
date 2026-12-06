// Run with `node scripts/check-extension.mjs` after building and starting demo + maker.
// Uses a temporary Chrome profile; never opens or changes the user's browser profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const profile = await mkdtemp(join(tmpdir(), 'hirepros-browser-'));
const browser = spawn(process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--enable-unsafe-extension-debugging', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
try {
  await run();
} finally {
  socket?.close();
  browser.kill();
  await new Promise(resolve => browser.exitCode !== null ? resolve() : browser.once('exit', resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function run() {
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
  async function wait(session, expression, timeout = 10000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(session, `Boolean(${expression})`)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const status = await evaluate(session, `document.querySelector('#hirepros-host')?.shadowRoot?.querySelector('[data-err]')?.textContent`);
    throw Error(`Timed out waiting for ${expression}. Panel status: ${status || '(none)'}`);
  }
  const { id } = await call('Extensions.loadUnpacked', { path: resolve('apps/extension/dist') });
  if (process.argv.includes('--search-only')) {
    const tab = await page('data:text/html,<title>Search test</title><p>Test article</p>');
    await evaluate(tab, `(() => {
      window.searchRequests = [];
      window.searchTimers = new Map();
      let timerId = 1000000;
      const originalSet = window.setTimeout.bind(window), originalClear = window.clearTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) => {
        if (delay !== 5000 && delay !== 10000) return originalSet(callback, delay, ...args);
        const id = ++timerId; searchTimers.set(id, { callback, delay }); return id;
      };
      window.clearTimeout = id => { searchTimers.delete(id); originalClear(id); };
      window.fireSearchTimer = delay => {
        const entry = [...searchTimers].find(([,timer]) => timer.delay === delay);
        if (!entry) throw Error('Missing timer: ' + delay);
        searchTimers.delete(entry[0]); entry[1].callback();
      };
      window.chrome = {
        storage: { sync: { get: async () => ({pinLauncher:true}) }, onChanged: {addListener(){}} },
        runtime: { id: 'search-test', onMessage: {addListener(){}},
          sendMessage: () => new Promise(resolve => searchRequests.push(resolve)) }
      };
    })()`);
    await evaluate(tab, await readFile(resolve('apps/extension/dist/content.js'), 'utf8'));
    const panel = `document.querySelector('#hirepros-host').shadowRoot`;
    const field = selector => `${panel}.querySelector('${selector}')`;
    const state = () => evaluate(tab, `({
      step: ${field('.wrap')}.dataset.step,
      back: !${field('[data-search-back]')}.hidden,
      enabled: !${field('[data-route]')}.disabled,
      task: ${field('[data-task]')}.value,
      error: ${field('[data-err]')}.textContent,
      timers: searchTimers.size
    })`);
    await evaluate(tab, `${field('[data-bot]')}.click(); ${field('[data-task]')}.value = 'Summarize this article'; ${field('[data-route]')}.click()`);
    assert.equal((await state()).step, 'finding');
    assert.equal((await state()).back, false, 'back starts hidden');
    await evaluate(tab, 'fireSearchTimer(5000)');
    assert.equal((await state()).back, true, 'back appears at five seconds');
    assert.ok(await evaluate(tab, `${field('[data-search-back]')}.getBoundingClientRect().height > 0`));
    await evaluate(tab, `${field('[data-search-back]')}.click()`);
    assert.equal((await state()).step, 'ask');
    assert.equal((await state()).task, 'Summarize this article');
    assert.equal((await state()).timers, 0);
    await evaluate(tab, `${field('[data-route]')}.click(); searchRequests[0]({error:'Late failure'})`);
    assert.equal((await state()).step, 'finding', 'old failure does not interrupt a new search');
    assert.equal((await state()).error, '');
    await evaluate(tab, 'fireSearchTimer(5000); fireSearchTimer(10000)');
    assert.equal((await state()).step, 'ask');
    assert.equal((await state()).enabled, true);
    assert.match((await state()).error, /10 seconds/);
    assert.equal((await state()).timers, 0);
    await evaluate(tab, `window.quote = {data:{candidates:[{
      name:'test.demo',skill:'research',endpoint:'https://agent.example/task',
      accepted:0,rejected:0,quote:'Free / request'
    }],invited:1}}; searchRequests[1](quote)`);
    assert.equal((await state()).step, 'ask', 'late success does not reopen bids');
    await evaluate(tab, `${field('[data-route]')}.click(); searchRequests[2](quote)`);
    assert.equal((await state()).step, 'choose');
    assert.equal((await state()).back, false);
    assert.equal((await state()).timers, 0, 'success clears both timers');
    console.log('Search: 5-second back button, 10-second timeout, retry, stale replies and successful cleanup passed.');
    return;
  }
  if (process.argv.includes('--payment-only')) {
    const walletPage = await page(`chrome-extension://${id}/index.html`);
    await wait(walletPage, `document.body.innerText.includes('Create new wallet')`);
    const op = (op, fields = {}) => evaluate(walletPage, `chrome.runtime.sendMessage(${JSON.stringify({kind:'wallet',op,...fields})})`);
    const {data:credential} = await op('generate-phrase');
    const fields = {credential,phrase:true,passcode:'temporary-test-vault'};
    const identity = await op('preview-import', fields);
    assert.ok(identity.data?.walletAlias, identity.error);
    assert.equal((await op('status')).data.configured,false);
    const created = await op('setup', fields);
    assert.equal(created.data.unlocked, true);
    await op('forget');
    assert.equal((await op('setup', fields)).data.alias,identity.data.walletAlias);
    await evaluate(walletPage, `chrome.storage.local.set({walletAccount:'0.0.123456'})`);
    await call('ServiceWorker.enable', {}, walletPage);
    await call('ServiceWorker.stopAllWorkers', {}, walletPage);
    assert.equal((await op('status')).data.unlocked, true, 'unlock survives worker suspension');
    const requirements = {scheme:'exact',network:'hedera:testnet',asset:'0.0.0',amount:'50000000',
      payTo:'0.0.123457',maxTimeoutSeconds:120,extra:{feePayer:'0.0.123458'}};
    const {pending} = await op('sign', {requirements,agent:'test maker'});
    assert.ok(pending);
    assert.equal((await op('collect',{id:pending})).waiting, true, 'no signature before approval');
    const popupDeadline = Date.now() + 5000;
    while (!await evaluate(walletPage, `chrome.runtime.getContexts({}).then(cs=>cs.filter(c=>c.documentUrl===location.href).length >= 2)`)) {
      assert.ok(Date.now() < popupDeadline, 'wallet review popup opened');
      await new Promise(resolve => setTimeout(resolve,100));
    }
    assert.equal((await op('approve',{id:pending})).data,true);
    assert.ok((await op('collect',{id:pending})).data.payload.transaction);
    const second = await op('sign',{requirements,agent:'test maker'});
    assert.equal((await op('reject',{id:second.pending})).data,true);
    assert.ok((await op('collect',{id:second.pending})).error);
    await evaluate(walletPage, `(async()=>{const {walletUnlock}=await chrome.storage.session.get('walletUnlock');
      if(Math.abs(walletUnlock.expires-Date.now()-900000)>30000) throw Error('Unexpected unlock lifetime');
      await chrome.storage.session.set({walletUnlock:{...walletUnlock,expires:Date.now()-1}});})()`);
    assert.equal((await op('status')).data.unlocked,false);
    console.log('Wallet opens on Pay; approval, decline, worker restart and unlock expiry passed. No transfer submitted.');
    return;
  }
  const maker = await page('http://127.0.0.1:4174/');
  const panel = `(document.querySelector('#hirepros-host')?.shadowRoot)`;
  const field = selector => `${panel}.querySelector('${selector}')`;
  await wait(maker, panel);
  assert.equal(await evaluate(maker, `${field('.wrap')}.hidden`), true);
  // The corner bot is opt-in: hidden until the popup's Pin assistant button setting is enabled.
  assert.equal(await evaluate(maker, `${field('[data-bot]')}.getBoundingClientRect().width`), 0);
  const popup = await page(`chrome-extension://${id}/index.html`);
  const popupClick = text => evaluate(popup, `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
  await wait(popup, `document.body.innerText.includes('Create new wallet')`);
  await popupClick('Create new wallet');
  await wait(popup, `document.querySelector('[data-recovery-phrase]')`);
  const lastWord = await evaluate(popup, `document.querySelector('[data-recovery-phrase]').textContent.trim().split(' ').at(-1)`);
  await popupClick('I wrote down the phrase');
  await wait(popup, `document.body.innerText.includes('Confirm word 12')`);
  await evaluate(popup, `for (const el of document.querySelectorAll('input[type=password]')) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,el.closest('label').textContent.includes('word 12')?${JSON.stringify(lastWord)}:'temporary-test-vault');
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }`);
  await popupClick('Create encrypted wallet');
  await wait(popup, `document.body.innerText.includes('Task activity')`);
  await popupClick('↙ Receive');
  assert.match(await evaluate(popup, `document.querySelector('code').textContent`), /^0x[a-fA-F0-9]{40}$/);
  await popupClick('Back to wallet');
  await popupClick('Lock');
  await wait(popup, `document.body.innerText.includes('Welcome back')`);
  const checks = await evaluate(popup, `(async()=>{
    const op=(op,passcode)=>chrome.runtime.sendMessage({kind:'wallet',op,passcode});
    const bad=await op('export','wrong-passcode'), locked=await op('status');
    const ok=await op('unlock','temporary-test-vault');
    const {data:key}=await op('export','temporary-test-vault');
    const alias=ok.data.alias;
    await op('forget');
    const restored=await chrome.runtime.sendMessage({kind:'wallet',op:'setup',privateKey:key,accountId:'',passcode:'restored-test-vault'});
    return !!bad.error && !locked.data.unlocked && !!alias && restored.data?.alias===alias;
  })()`);
  assert.equal(checks,true,'locked export, recovery and wallet identity');
  if (process.argv.includes('--passkey')) {
    await call('WebAuthn.enable',{},popup);
    await call('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',
      transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,hasPrf:true}},popup);
    await wait(popup, `document.body.innerText.includes('Wallet settings')`);
    await popupClick('Wallet settings');
    await evaluate(popup, `const el=document.querySelector('input[type=password]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'restored-test-vault');el.dispatchEvent(new Event('input',{bubbles:true}));`);
    await popupClick('Enable device passkey');
    await wait(popup, `document.body.innerText.includes('Passkey enabled.')`);
    await popupClick('Back to wallet');await popupClick('Lock');
    await wait(popup, `document.body.innerText.includes('Unlock with passkey')`);
    await popupClick('Unlock with passkey');
    await wait(popup, `document.body.innerText.includes('Task activity')`);
    console.log('Passkey enrollment and vault unlock passed with a virtual authenticator.');
  }
  await evaluate(popup, `chrome.storage.sync.set({ pinLauncher: true, registryOrigin:'http://127.0.0.1:4173' })`);
  console.log('Created, locked and restored a temporary testnet identity; no transfers submitted.');
  await wait(maker, `${field('[data-bot]')}.getBoundingClientRect().width === 52`);
  console.log('Bot hidden by default; pin setting reveals it live.');
  await evaluate(maker, `${field('[data-bot]')}.click()`);
  assert.equal(await evaluate(maker, `${field('.wrap')}.dataset.step`), 'ask');
  assert.equal(await evaluate(maker, `${field('[data-tool="upload_thumbnail"]')}.getClientRects().length`), 0);
  await evaluate(maker, `${field('[data-size]')}.click()`);
  assert.equal(await evaluate(maker, `${field('[data-size]')}.getAttribute('aria-pressed')`), 'true');
  assert.ok(await evaluate(maker, `${field('[data-tool="upload_thumbnail"]')}.getClientRects().length`));
  await evaluate(maker, `${field('[data-size]')}.click(); ${field('[data-bot]')}.click()`);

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

  const requests = [], quotes = [];
  const workerTarget = (await call('Target.getTargets')).targetInfos.find(target => target.url === `chrome-extension://${id}/background.js`);
  const worker = (await call('Target.attachToTarget', { targetId: workerTarget.targetId, flatten: true })).sessionId;
  socket.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.sessionId === worker && data.method === 'Network.requestWillBeSent'
      && data.params.request.url.endsWith('/api/ext/run') && data.params.request.postData) {
      requests.push(JSON.parse(data.params.request.postData));
    }
    if (data.sessionId === worker && data.method === 'Network.requestWillBeSent'
      && data.params.request.url.endsWith('/api/ext/route') && data.params.request.postData) quotes.push(JSON.parse(data.params.request.postData));
  });
  await call('Network.enable', { maxPostDataSize: 65536 }, worker);
  if (process.argv.includes('--local-agents')) {
    if (process.argv.includes('--documents')) {
      const fixture = await page('about:blank');
      await evaluate(fixture, `document.body.textContent = 'Title: Copper Heron'`);
      const pdf = (await call('Page.printToPDF', {}, fixture)).data;
      for (const [ext, value, encoded] of [['md','Silver Finch',Buffer.from('# Profile\\nTitle: Silver Finch'.replace('\\n','\n')).toString('base64')],
        ['pdf','Copper Heron',pdf]]) {
        await evaluate(maker, `(() => {
          const skill = ${field('[data-skill]')}; skill.value = 'form'; skill.dispatchEvent(new Event('change'));
          document.querySelector('#title').value = '';
          ${field('[data-task]')}.value = 'Copy the title from the attached document into the Title field exactly.';
          const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob('${encoded}'), c=>c.charCodeAt(0))], 'private.${ext}'));
          const picker = ${field('[data-document]')}; picker.files = dt.files; picker.dispatchEvent(new Event('change'));
          ${field('[data-route]')}.click();
        })()`);
        await wait(maker, `!${field('[data-run]')}.disabled`);
        assert.equal(quotes.at(-1).document.format, ext);
        assert.ok(!('documentData' in quotes.at(-1)) && !JSON.stringify(quotes.at(-1)).includes('private.'));
        await evaluate(maker, `${field('[data-run]')}.click()`);
        await wait(maker, `!${field('[data-apply]')}.disabled`, 180000);
        assert.equal(await evaluate(maker, `document.querySelector('#title').value`), '');
        await evaluate(maker, `${field('[data-apply]')}.click()`);
        assert.equal(await evaluate(maker, `document.querySelector('#title').value`), value);
        console.log(`${ext}: document fact filled only after Apply.`);
      }
    } else if (!process.argv.includes('--image-only')) {
      await evaluate(maker, `${field('[data-skill]')}.value = 'form'; ${field('[data-task]')}.value = ' '; ${field('[data-route]')}.click()`);
      await wait(maker, `!${field('[data-run]')}.disabled`);
      assert.match(await evaluate(maker, `${field('[data-meta]')}.textContent`), /form.local.demo/);
      assert.equal(await evaluate(maker, `${field('.wrap')}.dataset.step`), 'choose');
      assert.equal(await evaluate(maker, `${field('[data-task]')}.getClientRects().length`), 0);
      assert.equal(await evaluate(maker, `${field('[data-accept]')}.getClientRects().length`), 0);
      await evaluate(maker, `${field('[data-run]')}.click()`);
      await wait(maker, `!${field('[data-apply]')}.disabled`, 180000);
      assert.equal(await evaluate(maker, `${field('.wrap')}.dataset.step`), 'result');
      assert.equal(await evaluate(maker, `${field('[data-run]')}.getClientRects().length`), 0);
      assert.ok(await evaluate(maker, `${field('[data-apply]')}.getClientRects().length`));
      assert.equal(await evaluate(maker, `document.querySelector('#title').value`), '');
      await evaluate(maker, `${field('[data-apply]')}.click()`);
      assert.ok(await evaluate(maker, `document.querySelector('#title').value.length > 0`));
      assert.ok(await evaluate(maker, `document.querySelector('#description').value.length > 0`));
      console.log('Real Ollama form generation → validated preview → page fill passed.');
      await evaluate(maker, `
        window.titleBeforeNotes = document.querySelector('#title').value;
        document.body.insertAdjacentHTML('beforeend', '<article id="notes-source"><h1>ENS guide</h1><p>ENS maps human-readable names to blockchain addresses. Names can also publish text records pointing to an agent endpoint. HirePros uses these records to find makers. Reputation comes from completed-job feedback.</p><textarea aria-label="Private draft">PRIVATE-NOTES-CONTROL</textarea><p hidden>HIDDEN-NOTES-TEXT</p></article>');
        document.body.prepend(document.createElement('main'));
        ${field('[data-skill]')}.value = 'auto'; ${field('[data-task]')}.value = 'Research what this page says about ENS.'; ${field('[data-route]')}.click();
      `);
      await wait(maker, `!${field('[data-run]')}.disabled`);
      await evaluate(maker, `${field('[data-run]')}.click()`);
      await wait(maker, `${field('[data-err]')}.textContent.includes('Notes ready')`, 180000);
      assert.match(await evaluate(maker, `${field('[data-res]')}.textContent`), /ENS/i);
      assert.equal(await evaluate(maker, `document.querySelector('#title').value === window.titleBeforeNotes`), true);
      assert.equal(await evaluate(maker, `${field('[data-apply]')}.disabled`), true);
      const excerpt = requests.at(-1).page.content;
      assert.equal(requests.at(-1).task, 'Research what this page says about ENS.');
      assert.match(excerpt, /human-readable names/);
      assert.ok(!excerpt.includes('PRIVATE-NOTES-CONTROL') && !excerpt.includes('HIDDEN-NOTES-TEXT'));
      console.log('Real Ollama page notes passed; hidden text and editable values were excluded, and no fields changed.');
    }
    if (process.argv.includes('--reference')) {
      await evaluate(maker, `(async () => {
        const skill = ${field('[data-skill]')}; skill.value = 'thumbnail'; skill.dispatchEvent(new Event('change'));
        ${field('[data-task]')}.value = '';
        ${field('[data-ratio]')}.value = '9:16'; ${field('[data-changes]')}.value = 'Make the image grayscale';
        const c = document.createElement('canvas'); c.width = 120; c.height = 120;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#ff4400'; ctx.fillRect(0,0,120,120);
        const file = new File([await new Promise(r => c.toBlob(r))], 'reference.png', {type:'image/png'});
        const dt = new DataTransfer(); dt.items.add(file); ${field('[data-reference]')}.files = dt.files;
        ${field('[data-route]')}.click();
      })()`);
      await wait(maker, `!${field('[data-run]')}.disabled`);
      assert.match(await evaluate(maker, `${field('[data-meta]')}.textContent`), /1 bids? from 3 invited/);
      await evaluate(maker, `${field('[data-run]')}.click()`);
      await wait(maker, `${field('[data-err]')}.textContent.includes('Image ready')`, 180000);
      const canvas = field('[data-thumbnail-preview]');
      assert.equal(await evaluate(maker, `${canvas}.width < ${canvas}.height`), true);
      const pixel = await evaluate(maker, `Array.from(${canvas}.getContext('2d').getImageData(5,5,1,1).data)`);
      assert.ok(Math.abs(pixel[0]-pixel[2]) < 4 && pixel[0] > 20);
      console.log('Reference image → three invitations → portrait grayscale edit passed.');
    } else if (!process.argv.includes('--text-only') && !process.argv.includes('--documents')) {
      await evaluate(maker, `${field('[data-skill]')}.value = 'thumbnail'; ${field('[data-task]')}.value = 'Create a thumbnail of a friendly green robot painting, bold shapes, dark background, wide composition, no lettering.'; ${field('[data-route]')}.click()`);
      await wait(maker, `!${field('[data-run]')}.disabled`);
      assert.match(await evaluate(maker, `${field('[data-err]')}.textContent`), /Pollinations/);
      await evaluate(maker, `${field('[data-run]')}.click()`);
      await wait(maker, `${field('[data-err]')}.textContent.includes('Image ready') && !${field('[data-thumbnail-preview]')}.hidden`, 180000);
      assert.equal(await evaluate(maker, `document.querySelector('#thumbnail').files.length`), 0);
      const preview = await evaluate(maker, `${field('[data-thumbnail-preview]')}.toDataURL('image/png').split(',')[1]`);
      await writeFile('.data/generated-thumbnail-preview.png', Buffer.from(preview, 'base64'));
      await evaluate(maker, `${field('[data-thumbnail-apply]')}.click()`);
      assert.equal(await evaluate(maker, `document.querySelector('#thumbnail').files[0].type`), 'image/jpeg');
      await wait(maker, `document.querySelector('#thumbnail-preview').naturalWidth > 0`);
      console.log('Real free thumbnail generation → extension preview → explicit upload handoff passed.');
    }
  } else {
  assert.equal(await evaluate(maker, `${field('[data-target]')} === null`), true);
  await evaluate(maker, `${field('[data-task]')}.value = 'Write a description about ENS'; ${field('[data-route]')}.click()`);
  await wait(maker, `!${field('[data-run]')}.disabled`);
  assert.match(await evaluate(maker, `${field('[data-meta]')}.textContent`), /video/);
  assert.match(await evaluate(maker, `${field('[data-meta]')}.textContent`), /2 bids from 6 invited/);
  assert.equal(await evaluate(maker, `${field('[data-list]')}.children.length`), 2);
  assert.match(await evaluate(maker, `${field('[data-list]')}.textContent`), /Score \d+%.*Free \/ request/);
  await evaluate(maker, `${field('[data-list]')}.querySelectorAll('input')[1].click()`);
  const selectedName = await evaluate(maker, `${field('[data-meta]')}.textContent.split(' · ')[0]`);
  assert.equal(await evaluate(maker, `getComputedStyle(${field('[data-actions]')}).display === 'none'`), false);
  await evaluate(maker, `${field('[data-run]')}.click()`);
  await wait(maker, `!${field('[data-apply]')}.disabled`);
  assert.equal(requests.at(-1).name, selectedName);
  assert.deepEqual(requests.at(-1).page.fields.map(field => field.label), ['Title', 'Description']);
  assert.equal(requests.at(-1).page.fields[0].maxLength, 100);
  assert.equal(await evaluate(maker, `document.querySelector('#title').value`), '');
  await evaluate(maker, `${field('[data-tool="preview_description"]')}.open = true`);
  assert.match(await evaluate(maker, `${field('[data-description]')}.textContent`), /Description.*In this video/s);
  assert.equal(await evaluate(maker, `document.querySelector('#description').value`), '');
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

  const runCount = requests.length;
  await evaluate(maker, `
    document.body.insertAdjacentHTML('beforeend', '<label>Avatar<input type="file" id="avatar" accept="image/png"></label><label>Video<input type="file" id="video-upload" accept="video/*"></label>');
    window.thumbnailEvents = 0;
    document.querySelector('#thumbnail').addEventListener('change', () => window.thumbnailEvents++);
    window.chooseTestThumbnail = file => {
      const files = new DataTransfer(); files.items.add(file);
      ${field('[data-thumbnail-file]')}.files = files.files;
      ${field('[data-thumbnail-file]')}.dispatchEvent(new Event('change', {bubbles:true}));
    };
    ${field('[data-tool="upload_thumbnail"]')}.open = true;
  `);
  await evaluate(maker, `(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#dcff6d'; ctx.fillRect(0,0,320,180);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    window.testThumbnail = new File([blob], 'ens-thumbnail.png', {type:'image/png'});
    window.chooseTestThumbnail(window.testThumbnail);
  })()`);
  await wait(maker, `!${field('[data-thumbnail-apply]')}.disabled`);
  assert.equal(await evaluate(maker, `${field('[data-thumbnail-target]')}.hidden`), true);
  assert.match(await evaluate(maker, `${field('[data-thumbnail-destination]')}.textContent`), /Video thumbnail/);
  assert.match(await evaluate(maker, `${field('[data-thumbnail-info]')}.textContent`), /320×180/);
  assert.equal(await evaluate(maker, `document.querySelector('#thumbnail').files.length`), 0);
  assert.equal(await evaluate(maker, `window.thumbnailEvents`), 0);
  await evaluate(maker, `${field('[data-thumbnail-apply]')}.click()`);
  assert.equal(await evaluate(maker, `document.querySelector('#thumbnail').files[0].name`), 'ens-thumbnail.png');
  assert.equal(await evaluate(maker, `window.thumbnailEvents`), 1);
  assert.equal(await evaluate(maker, `document.querySelector('#avatar').files.length`), 0);
  assert.equal(await evaluate(maker, `document.querySelector('#video-upload').files.length`), 0);
  await wait(maker, `document.querySelector('#thumbnail-preview').naturalWidth === 320`);
  await evaluate(maker, `window.chooseTestThumbnail(new File(['not an image'], 'wrong.txt', {type:'text/plain'}))`);
  await wait(maker, `${field('[data-thumbnail-status]')}.textContent.includes('Choose a PNG')`);
  assert.equal(await evaluate(maker, `${field('[data-thumbnail-apply]')}.disabled`), true);
  await evaluate(maker, `window.chooseTestThumbnail(new File(['broken image'], 'broken.png', {type:'image/png'}))`);
  await wait(maker, `${field('[data-thumbnail-status]')}.textContent.includes('could not be read')`);
  assert.equal(await evaluate(maker, `window.thumbnailEvents`), 1);
  await evaluate(maker, `document.querySelector('#thumbnail').accept = 'image/jpeg'; window.chooseTestThumbnail(window.testThumbnail)`);
  await wait(maker, `!${field('[data-thumbnail-apply]')}.disabled`);
  await evaluate(maker, `${field('[data-thumbnail-apply]')}.click()`);
  assert.match(await evaluate(maker, `${field('[data-thumbnail-status]')}.textContent`), /does not accept/);
  assert.equal(await evaluate(maker, `window.thumbnailEvents`), 1);
  await evaluate(maker, `document.querySelector('#thumbnail').accept = 'image/png'; window.chooseTestThumbnail(window.testThumbnail)`);
  await wait(maker, `!${field('[data-thumbnail-apply]')}.disabled`);
  await evaluate(maker, `{
    const replacement = document.querySelector('#thumbnail').cloneNode(true); replacement.value = '';
    document.querySelector('#thumbnail').replaceWith(replacement); ${field('[data-thumbnail-apply]')}.click();
  }`);
  assert.match(await evaluate(maker, `${field('[data-thumbnail-status]')}.textContent`), /field changed/);
  assert.equal(await evaluate(maker, `document.querySelector('#thumbnail').files.length`), 0);
  await evaluate(maker, `
    document.body.insertAdjacentHTML('beforeend', '<label>Second thumbnail<input id="second-thumbnail" type="file" accept="image/png"></label>');
    ${field('[data-thumbnail-scan]')}.click();
  `);
  assert.equal(await evaluate(maker, `${field('[data-thumbnail-target]')}.hidden`), false);
  assert.equal(await evaluate(maker, `${field('[data-thumbnail-apply]')}.disabled`), true);
  assert.equal(requests.length, runCount);
  console.log('Description preview leaves fields unchanged. Thumbnail preview, explicit upload, destination matching, format validation and stale-field guards passed without agent requests.');
  }

  // Verify activation also works on the dashboard, which previously returned early.
  const dashboard = await page('http://127.0.0.1:4173/dashboard');
  await wait(dashboard, panel);
  await evaluate(popup, `chrome.runtime.sendMessage({kind:'open-panel'})`);
  await wait(dashboard, `!${field('.wrap')}.hidden`);
  console.log('Dashboard panel activation passed.');
  const walletState = await evaluate(popup, `chrome.runtime.sendMessage({kind:'wallet',op:'status'})`);
  assert.ok(walletState.data.tasks.length > 0, 'recorded local completed-task history');
}
