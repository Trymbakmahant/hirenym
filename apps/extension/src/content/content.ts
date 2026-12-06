import { classify, isSkill, type Candidate, type ExtensionRun, type Skill } from '../../../../packages/contracts/tasks.js';
import { validateFills } from '../../../../packages/contracts/page.js';
import { parseImageArtifact, type ImageBrief } from '../../../../packages/contracts/image.js';
import { maxDocumentBytes, type DocumentInfo } from '../../../../packages/contracts/document.js';
import { notesExcerpt, type PageSnapshot } from './page-fields.js';
import type { ThumbnailTarget } from './tools/thumbnail.js';
import { browserTools } from './tools.js';
import { companionCss, companionMarkup, installCompanion } from './companion.js';

const defaults: Record<Skill, string> = {
  form: 'Draft suitable entries for the fields on this page. Leave fields blank if they require information you do not have.',
  email: 'Draft a concise, professional email subject and body using the available page context. Do not invent recipients or personal details.',
  research: 'Identify the main claims and supporting details on this page. Flag any open questions.',
  notes: 'Summarize the key points of this page in short notes.',
  video: 'Draft a video title and description using the available page context.',
  thumbnail: 'Create a bold abstract editorial thumbnail with a wide composition and no lettering.'
};

// The isolated world owns DOM references. Makers receive metadata and opaque IDs only.
(() => {
  const scope = globalThis as typeof globalThis & { hnInstalled?: boolean };
  if (scope.hnInstalled) return;
  const host = document.createElement('div');
  host.id = 'hirepros-host';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host{all:initial}[hidden]{display:none!important}
      .wrap{position:fixed;bottom:16px;right:16px;width:360px;max-width:calc(100vw - 32px);max-height:80vh;overflow:auto;
        background:#fbfaf3;color:#1c352c;border:1px solid #9db3a4;border-radius:14px;box-shadow:0 12px 40px #0003;
        font:14px/1.45 Georgia,serif;z-index:2147483647}
      .hd{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #d8dfd2;font-weight:bold}
      .hd button{border:0;background:none;font-size:16px;cursor:pointer;color:inherit}
      .bd{padding:12px 14px}.bd textarea,.bd select,.bd input[type=password]{width:100%;box-sizing:border-box;font:inherit;padding:8px;border:1px solid #b9c8bd;border-radius:8px;background:#fff}
      .bd textarea{min-height:64px}.bd button{font:inherit;font-weight:bold;padding:8px 12px;border-radius:8px;border:1px solid #1c352c;cursor:pointer;background:#d9f26b;color:#1c352c}
      .bd button.alt{background:transparent}.bd button:disabled{opacity:.5;cursor:default}
      .meta{font:11px/1.5 monospace;color:#4c6659;margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}
      fieldset{margin:10px 0 0;border:1px solid #9db3a4;border-radius:8px;padding:6px}
      fieldset label{display:block;cursor:pointer;padding:6px;overflow-wrap:anywhere}fieldset label:has(:checked){background:#eef5dc}
      fieldset small{display:block;margin-left:24px}
      .err{margin-top:8px;padding:8px 10px;border-radius:8px;border:1px solid #9db3a4;background:#eef5dc;color:#1c352c;font:12px/1.45 Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
      .err[data-tone="error"]{background:#f8e4d8;border-color:#c27863;color:#7b321a}
      .res{white-space:pre-wrap;background:#fff;border:1px solid #d8dfd2;border-radius:8px;padding:10px;max-height:240px;overflow:auto;font-size:13px}
      .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
      .tool{border-top:1px solid #d8dfd2;margin-top:12px;padding-top:10px}.tool summary{cursor:pointer;font-weight:bold}
      .tool h3{font:inherit;font-weight:bold;margin:8px 0}.tool input[type=file]{width:100%;margin:8px 0}
      .tool canvas{display:block;max-width:100%;height:auto;margin:8px 0}.tool pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow:auto}
      ${companionCss}
    </style>
    ${companionMarkup}
    <div class="wrap" id="hp-panel" role="region" aria-label="HirePros assistant" hidden>
      <div class="hd">
        <span class="brand">HIREPROS / FIELD BOT</span>
        <button type="button" data-help aria-label="Privacy and sharing info" aria-expanded="false" title="Privacy &amp; how data is shared">?</button>
        <button type="button" data-size aria-label="Expanded workspace" aria-pressed="false" title="Expand view"></button>
        <button type="button" data-x aria-label="Close HirePros" title="Close">×</button>
      </div>
      <div class="bd">
        <div class="pane-side">
        <div class="help-box" data-help-box hidden>
          <p>All enabled makers see the brief and task settings. Only your chosen maker receives page details or attachment contents on Run.</p>
          <p>Documents accept Markdown or text-based PDF up to 2 MiB (12,000 chars); bidders see only format and size. Existing field values stay on this page.</p>
        </div>
        <div class="step"><span data-step-text role="status"></span></div>
        <button type="button" class="alt" data-search-back hidden>Go back</button>
        <div class="meta" data-context></div>
        <div data-compose>
        <select data-skill aria-label="Agent capability"><option value="auto">Detect from prompt</option><option value="form">Form filling</option><option value="email">Draft email</option><option value="research">Research this page</option><option value="notes">Page notes</option><option value="video">Draft video copy</option><option value="thumbnail">Generate thumbnail</option></select>
        <textarea data-task maxlength="4000" aria-label="Optional instructions" placeholder="Choose an action above, or type a task to detect one."></textarea>
        <fieldset data-form-doc hidden><legend>Source document (optional)</legend>
          <input type="file" data-document aria-label="Form source document" accept=".md,.markdown,.pdf">
          <button type="button" class="alt" data-remove-doc>Remove file</button>
        </fieldset>
        <fieldset data-image-brief hidden><legend>Image brief</legend>
          <label>Reference (optional)<input data-reference type="file" accept="image/png,image/jpeg,image/webp"></label>
          <label>Aspect ratio<select data-ratio><option>16:9</option><option>1:1</option><option>9:16</option></select></label>
          <label>Requested changes<textarea data-changes maxlength="800" placeholder="e.g. crop to portrait and brighten the reference"></textarea></label>
        </fieldset>
        <div class="row"><button data-route>Request agent quotes</button><button class="alt full-only" data-scan>Scan page</button></div>
        </div>
        <fieldset data-offers hidden><legend>Ranked agents · price per request</legend><div data-list></div></fieldset>
        <fieldset data-payment hidden><legend>Approve testnet payment</legend>
          <div class="meta" data-pay-info></div>
          <div class="err" data-pay-err role="status"></div>
        </fieldset>
        <div class="meta" data-meta></div>
        <details class="tool full-only" data-tool="preview_description">
          <summary>Preview description</summary>
          <p>Read and copy the agent’s description without changing the page.</p>
          <div data-description>Run a task to preview its description here.</div>
        </details>
        <details class="tool" data-tool="upload_thumbnail">
          <summary>Upload thumbnail</summary>
          <p>Choose an image to preview, then add it to this page’s upload field.</p>
          <input type="file" data-thumbnail-file accept="image/png,image/jpeg,image/webp" aria-label="Choose thumbnail image">
          <canvas data-thumbnail-preview hidden aria-label="Thumbnail preview"></canvas>
          <div class="meta" data-thumbnail-info></div>
          <div class="meta" data-thumbnail-destination></div>
          <select data-thumbnail-target aria-label="Thumbnail destination" hidden></select>
          <div class="row"><button data-thumbnail-apply disabled>Upload thumbnail</button><button data-thumbnail-download class="alt" disabled>Save image</button><button class="alt" data-thumbnail-scan>Scan uploads</button></div>
          <div data-thumbnail-status role="status"></div>
        </details>
        </div>
        <div class="pane-main">
          <div class="resp-head"><span>AGENT RESPONSE</span></div>
          <section data-tool="fill_form" aria-label="Fill form"><h3 data-fill-heading hidden>Fill form</h3><div class="res" data-res hidden></div><div class="pane-empty">Run an agent to inspect its response here.</div></section>
          <div class="err" data-err role="status"></div>
          <div class="meta" data-review-receipt></div>
          <div class="meta" data-paid></div>
          <button type="button" data-refresh-page hidden>Refresh page</button>
          <div class="row" data-actions hidden>
            <button data-run disabled>Run task</button><button data-apply disabled>Apply to page</button>
            <button data-accept class="alt" disabled>Accept</button><button data-reject class="alt" disabled>Reject</button>
            <button data-copy class="alt" disabled>Copy</button>
            <button data-back class="alt">Edit task</button>
          </div>
        </div>
      </div>
    </div>`;
  document.documentElement.appendChild(host);
  const q = <T extends HTMLElement = HTMLElement>(s: string) => shadow.querySelector(s) as T;
  const taskEl = q<HTMLTextAreaElement>('[data-task]'), skillEl = q<HTMLSelectElement>('[data-skill]');
  const metaEl = q('[data-meta]'), resEl = q('[data-res]'), wrapEl = q('.wrap');
  const paintStep = installCompanion(shadow, wrapEl);
  const helpBtn = q<HTMLButtonElement>('[data-help]'), helpBox = q('[data-help-box]');
  helpBtn.onclick = () => {
    const open = helpBox.hidden;
    helpBox.hidden = !open;
    helpBtn.setAttribute('aria-expanded', String(open));
  };
  const launcher = q<HTMLButtonElement>('[data-bot]');
  // The corner bot is opt-in: by default the assistant opens only via the shortcut or toolbar action.
  const pinLauncher = (pinned: boolean) => { launcher.hidden = !pinned; };
  void chrome.storage.sync.get({ pinLauncher: false }).then(settings => pinLauncher(!!settings.pinLauncher));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.pinLauncher) pinLauncher(!!changes.pinLauncher.newValue);
  });
  let snapshot: PageSnapshot | undefined, route: Candidate | undefined, run: ExtensionRun | undefined;
  let reviewedTask = '';
  let reviewedImage: ImageBrief | undefined;
  const docBox = q<HTMLFieldSetElement>('[data-form-doc]'), picker = q<HTMLInputElement>('[data-document]');
  let reviewedDocument: { info: DocumentInfo; file: File } | undefined;
  async function inspectDocument(file: File) {
    const ext = file.name.split('.').pop()?.toLowerCase();
    const format = ext === 'pdf' ? 'pdf' : ext === 'md' || ext === 'markdown' ? 'md' : undefined;
    if (!format || !file.size || file.size > maxDocumentBytes) throw Error('Choose a non-empty .md or .pdf file up to 2 MiB.');
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const info: DocumentInfo = { format, bytes: file.size, sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') };
    return { info, file };
  }
  async function encodeDocument(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += 16384) parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
    return btoa(parts.join(''));
  }
  const imageInputs = q<HTMLFieldSetElement>('[data-image-brief]');
  const imageMode = () => skillEl.value === 'thumbnail' || (skillEl.value === 'auto' && classify(taskEl.value) === 'thumbnail');
  async function readImageBrief(): Promise<ImageBrief> {
    const brief: ImageBrief = { ratio: q<HTMLSelectElement>('[data-ratio]').value as ImageBrief['ratio'],
      changes: q<HTMLTextAreaElement>('[data-changes]').value.trim() };
    const file = q<HTMLInputElement>('[data-reference]').files?.[0];
    if (!file) return brief;
    const bitmap = await browserTools.uploadThumbnail.prepare(file);
    try {
      const canvas = document.createElement('canvas'), scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const base64 = canvas.toDataURL('image/jpeg', 0.75).split(',')[1];
      if (base64.length > 400000) throw Error('Choose a smaller reference image.');
      brief.reference = { mimeType: 'image/jpeg', fileName: 'reference.jpg', base64 };
      return brief;
    } finally { bitmap.close(); }
  }
  let busy = false, applied = false, rated = false, websiteRequest: string | undefined;
  let searchVersion = 0;
  let cancelSearch: (() => void) | undefined;
  let uploadTargets: ThumbnailTarget[] = [], uploadTarget: ThumbnailTarget | undefined;
  let thumbnailFile: File | undefined, preparingThumbnail = false, thumbnailApplied = false, thumbnailVersion = 0;
  const refreshPage = q<HTMLButtonElement>('[data-refresh-page]');
  refreshPage.onclick = () => location.reload();
  const setErr = (message: string, tone: 'info' | 'error' = 'info') => {
    const el = q('[data-err]');
    if (tone === 'error' && (/extension context invalidated/i.test(message) || !globalThis.chrome?.runtime?.id)) {
      message = 'Refresh this page, then reopen HirePros to reconnect.';
      if (busy && route?.paymentRequirements && !run) message += ' If you approved a payment, check your wallet activity before trying again.';
      tone = 'info';
      refreshPage.hidden = false;
    } else {
      refreshPage.hidden = true;
    }
    el.textContent = message;
    el.dataset.tone = tone;
  };
  const thumbnailStatus = (message: string) => { q('[data-thumbnail-status]').textContent = message; };
  function updateThumbnail() {
    q<HTMLButtonElement>('[data-thumbnail-apply]').disabled = preparingThumbnail || !thumbnailFile || !uploadTarget || thumbnailApplied;
    q<HTMLButtonElement>('[data-thumbnail-download]').disabled = preparingThumbnail || !thumbnailFile;
    q('[data-thumbnail-destination]').textContent = uploadTarget
      ? `Destination: ${uploadTarget.label}. This website may begin uploading as soon as you click Upload thumbnail.`
      : uploadTargets.length ? 'More than one image field found. Choose the intended destination.'
      : 'No image upload field found. Open the website’s upload editor, then Scan uploads.';
  }
  function scanUploads() {
    uploadTargets = browserTools.uploadThumbnail.inspect();
    uploadTarget = browserTools.uploadThumbnail.preferred(uploadTargets);
    const select = q<HTMLSelectElement>('[data-thumbnail-target]');
    select.replaceChildren(new Option('Choose image field…', ''));
    uploadTargets.forEach((target, index) => select.add(new Option(target.label, String(index))));
    select.hidden = !!uploadTarget || uploadTargets.length < 2;
    select.value = uploadTarget ? String(uploadTargets.indexOf(uploadTarget)) : '';
    thumbnailApplied = false;
    updateThumbnail();
  }
  q<HTMLSelectElement>('[data-thumbnail-target]').onchange = () => {
    const value = q<HTMLSelectElement>('[data-thumbnail-target]').value;
    uploadTarget = value === '' ? undefined : uploadTargets[Number(value)];
    thumbnailApplied = false; updateThumbnail();
  };
  q('[data-thumbnail-scan]').onclick = () => { scanUploads(); thumbnailStatus(''); };
  q<HTMLDetailsElement>('[data-tool="upload_thumbnail"]').ontoggle = () => {
    if (q<HTMLDetailsElement>('[data-tool="upload_thumbnail"]').open) scanUploads();
  };
  async function loadThumbnail(file?: File) {
    const version = ++thumbnailVersion;
    thumbnailFile = undefined; thumbnailApplied = false;
    q('[data-thumbnail-preview]').hidden = true; q('[data-thumbnail-info]').textContent = '';
    thumbnailStatus(''); preparingThumbnail = !!file; updateThumbnail();
    if (!file) return;
    try {
      const bitmap = await browserTools.uploadThumbnail.prepare(file);
      try {
        if (version !== thumbnailVersion) return;
        const canvas = q<HTMLCanvasElement>('[data-thumbnail-preview]');
        const scale = Math.min(1, 300 / bitmap.width, 200 / bitmap.height);
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        canvas.hidden = false;
        q('[data-thumbnail-info]').textContent = `${file.name} · ${bitmap.width}×${bitmap.height} · ${Math.ceil(file.size / 1024)} KB`;
        thumbnailFile = file; scanUploads();
        thumbnailStatus('Preview ready. Click Upload thumbnail to fill the website’s upload field.');
      } finally { bitmap.close(); }
    } catch (error) {
      if (version === thumbnailVersion) thumbnailStatus(error instanceof Error ? error.message : 'Could not read this image.');
    } finally {
      if (version === thumbnailVersion) { preparingThumbnail = false; updateThumbnail(); }
    }
  }
  q<HTMLInputElement>('[data-thumbnail-file]').onchange = () => {
    void loadThumbnail(q<HTMLInputElement>('[data-thumbnail-file]').files?.[0]);
  };
  q('[data-thumbnail-download]').onclick = () => {
    if (!thumbnailFile || preparingThumbnail) return;
    const url = URL.createObjectURL(thumbnailFile), link = document.createElement('a');
    link.href = url; link.download = thumbnailFile.name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  q('[data-thumbnail-apply]').onclick = () => {
    if (!uploadTarget || !thumbnailFile || preparingThumbnail || thumbnailApplied) return;
    try {
      const label = browserTools.uploadThumbnail.execute(uploadTarget, thumbnailFile);
      thumbnailApplied = true; updateThumbnail();
      thumbnailStatus(`Added ${thumbnailFile.name} to ${label}. Check the website for upload progress.`);
    } catch (error) { thumbnailStatus(error instanceof Error ? error.message : 'Could not add the image to this page.'); }
  };
  function showDescriptions() {
    const container = q('[data-description]');
    container.replaceChildren();
    if (!run || !snapshot) { container.textContent = 'Run a task to preview its description here.'; return; }
    for (const preview of browserTools.previewDescription.execute(run, snapshot.page)) {
      const title = document.createElement('h3'), text = document.createElement('pre'), copy = document.createElement('button');
      title.textContent = preview.label; text.textContent = preview.text; copy.textContent = 'Copy description';
      copy.className = 'alt';
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(preview.text); copy.textContent = 'Copied'; }
        catch { copy.textContent = 'Select the text above to copy'; }
      };
      container.append(title, text, copy);
    }
  }
  function updateActions() {
    paintStep(run ? 'result' : busy ? (route ? 'working' : 'finding') : route ? 'choose' : 'ask');
    wrapEl.dataset.imageResult = String(!!run?.image);
    q('[data-back]').hidden = busy;
    q('[data-back]').textContent = run ? 'New task' : 'Edit task';
    q('[data-actions]').hidden = !route;
    q<HTMLFieldSetElement>('[data-offers]').disabled = busy || !!run;
    for (const action of ['route', 'scan']) q<HTMLButtonElement>(`[data-${action}]`).disabled = busy;
    q<HTMLButtonElement>('[data-run]').disabled = busy || !route || !!run;
    q<HTMLButtonElement>('[data-apply]').disabled = busy || !run?.fills?.length || applied;
    q<HTMLButtonElement>('[data-copy]').disabled = busy || !run;
    for (const action of ['accept', 'reject']) q<HTMLButtonElement>(`[data-${action}]`).disabled = busy || !run || rated;
    taskEl.disabled = busy; skillEl.disabled = busy;
    imageInputs.disabled = busy; imageInputs.hidden = !imageMode();
    docBox.disabled = busy; docBox.hidden = skillEl.value !== 'form';
    q<HTMLButtonElement>('[data-remove-doc]').disabled = busy || !picker.files?.length;
  }
  function reset() {
    delete q('[data-context]').dataset.notes;
    reviewedDocument = undefined;
    route = undefined; run = undefined; applied = false; rated = false;
    q('[data-accept]').textContent = 'Accept'; q('[data-reject]').textContent = 'Reject';
    hidePayment(); q('[data-paid]').replaceChildren(); q('[data-review-receipt]').replaceChildren();
    q('[data-offers]').hidden = true; q('[data-list]').replaceChildren();
    q('[data-accept]').textContent = 'Accept';
    q('[data-reject]').textContent = 'Reject';
    resEl.hidden = true; q('[data-fill-heading]').hidden = true; metaEl.textContent = ''; setErr(''); updateActions(); showDescriptions();
  }
  function scan() {
    reset();
    snapshot = browserTools.fillForm.inspect();
    scanUploads();
    const fields = snapshot.page.fields;
    q('[data-context]').textContent = `${snapshot.page.title}\n${fields.length ? `Detected: ${fields.map(field => field.label).join(', ')}` : 'No supported editable fields found.'}`;
  }
  async function post<T>(path: string, body: unknown): Promise<T> {
    const response = await chrome.runtime.sendMessage({ kind: 'agent-api', path, body });
    if (!response || response.error) throw Error(response?.error || 'Reload this page and reopen HirePros.');
    return response.data as T;
  }
  const hbarAmount = (tinybars: string) => {
    const n = BigInt(tinybars || '0'), fraction = String(n % 100000000n).padStart(8, '0').replace(/0+$/, '');
    return `${n / 100000000n}${fraction ? '.' + fraction : ''}`;
  };
  const paymentBox = q<HTMLFieldSetElement>('[data-payment]');
  function hidePayment() { paymentBox.hidden = true; }
  async function signPayment(requirements: Candidate['paymentRequirements'], agentName: string): Promise<unknown> {
    const first = await chrome.runtime.sendMessage({ kind: 'wallet', op: 'sign', requirements, agent: agentName });
    if (first?.data) return first.data;
    if (!first?.pending) throw Error(first?.error || 'Payment signing failed.');
    paymentBox.hidden = false;
    q('[data-pay-info]').textContent = 'Review this payment in the HirePros wallet. If it didn’t open, click HirePros in your Chrome toolbar. Never enter your passcode on this page.';
    try {
      while (true) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const result = await chrome.runtime.sendMessage({kind:'wallet',op:'collect',id:first.pending});
        if (result?.data) return result.data;
        if (!result?.waiting) throw Error(result?.error || 'Payment request expired.');
      }
    } finally { hidePayment(); }
  }
  function paintReceipt(payment: { payer: string; transaction: string; network: string; amount?: string }) {
    const box = q('[data-paid]');
    box.replaceChildren();
    const link = document.createElement('a');
    link.href = `https://hashscan.io/testnet/transaction/${encodeURIComponent(payment.transaction)}`;
    link.target = '_blank'; link.rel = 'noreferrer';
    link.textContent = 'View payment on HashScan ↗'; link.title = payment.transaction;
    box.append(document.createTextNode(`Paid${payment.amount ? ` ${hbarAmount(payment.amount)} HBAR` : ''} · `), link);
  }
  function toggle(show: boolean) {
    wrapEl.hidden = !show;
    launcher.setAttribute('aria-expanded', String(show));
    launcher.setAttribute('aria-label', show ? 'Minimize HirePros assistant' : 'Open HirePros assistant');
    if (show) {
      if (!busy && !route && !run) scan();
      (busy ? q('[data-size]') : run ? q('[data-copy]') : route ? q('[data-run]') : taskEl).focus();
    } else launcher.focus();
  }
  function finishWebsite(payload?: unknown, error?: string) {
    if (!websiteRequest) return;
    window.postMessage({ type: 'hn:result', id: websiteRequest, payload, error }, location.origin);
    websiteRequest = undefined;
  }
  taskEl.oninput = reset;
  imageInputs.oninput = reset; imageInputs.onchange = reset;
  picker.onchange = reset;
  q('[data-remove-doc]').onclick = () => { picker.value = ''; reset(); };
  skillEl.onchange = () => {
    if (skillEl.value !== 'form') picker.value = '';
    reset();
    taskEl.placeholder = isSkill(skillEl.value) ? `Optional instructions. Default: ${defaults[skillEl.value]}`
      : 'Choose an action above, or type a task to detect one.';
  };
  q('[data-scan]').onclick = scan;
  launcher.onclick = () => toggle(wrapEl.hidden);
  shadow.addEventListener('keydown', event => {
    if (event instanceof KeyboardEvent && event.key === 'Escape' && !wrapEl.hidden) {
      event.stopPropagation(); toggle(false);
    }
  });
  q('[data-back]').onclick = () => {
    if (busy) return;
    if (run) {
      finishWebsite(undefined, 'Started another task.');
      taskEl.value = ''; picker.value = ''; q<HTMLInputElement>('[data-reference]').value = ''; q<HTMLTextAreaElement>('[data-changes]').value = '';
    }
    scan(); taskEl.focus();
  };
  q('[data-search-back]').onclick = () => cancelSearch?.();
  q('[data-x]').onclick = () => { cancelSearch?.(); toggle(false); finishWebsite(undefined, 'Request cancelled.'); };
  q('[data-route]').onclick = async () => {
    if (busy) return;
    scan(); busy = true; updateActions();
    const version = ++searchVersion;
    const back = q('[data-search-back]');
    back.hidden = true;
    const backTimer = window.setTimeout(() => { back.hidden = false; }, 5000);
    const timeoutTimer = window.setTimeout(() => stopSearch('Agent search took longer than 10 seconds. Please try again.'), 10000);
    const clearSearch = () => {
      window.clearTimeout(backTimer);
      window.clearTimeout(timeoutTimer);
      back.hidden = true;
      cancelSearch = undefined;
    };
    function stopSearch(message = '') {
      if (version !== searchVersion) return;
      searchVersion++;
      clearSearch();
      busy = false;
      reset();
      if (message) setErr(message);
      if (!wrapEl.hidden) taskEl.focus();
    }
    cancelSearch = () => stopSearch();
    try {
      reviewedTask = taskEl.value.trim() || (isSkill(skillEl.value) ? defaults[skillEl.value] : '');
      if (!reviewedTask) throw Error('Choose an action, or type a task to detect one.');
      const image = imageMode() ? await readImageBrief() : undefined;
      if (version !== searchVersion) return;
      const file = skillEl.value === 'form' && picker.files?.[0];
      const sourceDocument = file ? await inspectDocument(file) : undefined;
      if (version !== searchVersion) return;
      reviewedImage = image;
      reviewedDocument = sourceDocument;
      if (reviewedDocument && !taskEl.value.trim()) reviewedTask = 'Use the attached document to fill matching fields. Copy factual values exactly and omit missing information.';
      if (reviewedImage?.reference && !taskEl.value.trim()) reviewedTask = 'Edit the reference image using the requested changes and aspect ratio.';
      const { candidates, invited } = await post<{ candidates: Candidate[]; invited: number }>('route', {
        task: reviewedTask, skill: skillEl.value, page: snapshot!.page, image: reviewedImage, document: reviewedDocument?.info });
      if (version !== searchVersion) return;
      route = candidates[0];
      if (!route) throw Error('No matching agents.');
      const destination = (candidate: Candidate) => {
        q('[data-run]').textContent = candidate.paymentRequirements ? `Pay ${hbarAmount(candidate.paymentRequirements.amount)} HBAR…` : 'Run task';
        metaEl.textContent = `${candidate.name} · ${candidate.skill}\n${candidates.length} bids from ${invited} invited makers\nDestination: ${candidate.endpoint}`;
      };
      destination(route);
      if (route.skill === 'notes') {
        if (location.href !== snapshot!.url) throw Error('The page changed. Find the best agent again.');
        const content = notesExcerpt(snapshot!.page);
        q('[data-context]').dataset.notes = 'true';
        q('[data-context]').textContent = `Page notes: ${content.length} visible characters will be sent when you click Run.`;
        if (!content) throw Error('No readable page text found. Wait for the content to load, then click Find best agent again. Text inside an editor, frame, or canvas may not be readable.');
        snapshot!.page.content = content;
      }
      if (route.name === 'thumbnail.local.demo') setErr(reviewedImage?.reference
        ? 'This maker edits references locally: crop, color, brightness, soften, sharpen or mirror.'
        : 'Thumbnail prompts and changes go to Pollinations and may be publicly cached.');
      candidates.forEach((candidate, i) => {
        const label = document.createElement('label'), radio = document.createElement('input'), detail = document.createElement('small');
        radio.type = 'radio'; radio.name = 'agent-offer'; radio.checked = i === 0;
        const votes = candidate.accepted + candidate.rejected;
        detail.textContent = `${candidate.ratingSource === 'unavailable' ? 'Onchain rating unavailable' : votes ? `${candidate.accepted}/${votes} positive (${candidate.ratingSource ?? 'registry'})` : 'Not rated yet'} · ${candidate.quote}`;
        radio.onchange = () => { route = candidate; destination(candidate); };
        label.append(radio, ` ${i + 1}. ${candidate.name}`, detail);
        q('[data-list]').append(label);
      });
      q('[data-offers]').hidden = false;
    } catch (error) {
      if (version !== searchVersion) return;
      route = undefined; setErr(error instanceof Error ? error.message : 'Route failed.', 'error');
    } finally {
      if (version === searchVersion) {
        clearSearch();
        busy = false;
        updateActions();
      }
    }
  };
  q('[data-run]').onclick = async () => {
    if (busy || !route || !snapshot) return;
    busy = true; setErr(''); updateActions();
    try {
      // A paid bid settles only through the embedded wallet. Signing happens in the
      // worker; this script only ever handles the opaque payload.
      let payment: unknown;
      if (route.paymentRequirements) {
        setErr('Preparing payment…');
        payment = await signPayment(route.paymentRequirements, route.name);
      }
      setErr(route.paymentRequirements ? 'Paying and running… settlement on Hedera testnet can take a few seconds.' : 'Generating… local models and free image requests may take a minute.');
      const output = await post<ExtensionRun>('run', {
        task: reviewedTask, skill: skillEl.value, name: route.name, endpoint: route.endpoint, page: snapshot.page,
        ticket: route.ticket, quote: route.quote, image: reviewedImage, document: reviewedDocument?.info,
        documentData: reviewedDocument && await encodeDocument(reviewedDocument.file),
        ...(payment ? { payment } : {})
      });
      output.fills = validateFills(output.fills ?? [], snapshot.page);
      output.image = parseImageArtifact(output.image);
      run = output;
      if (run.reviewMode!=='sandbox') {
        q('[data-accept]').textContent='Accept · publish on HCS';
        q('[data-reject]').textContent='Reject · publish on HCS';
      }
      if (output.payment?.transaction) paintReceipt(output.payment);
      showDescriptions();
      resEl.textContent = output.fills.length ? output.fills.map(fill => {
        const field = snapshot!.page.fields.find(field => field.id === fill.fieldId)!;
        const value = field.options?.find(option => option.value === fill.value)?.label ?? fill.value;
        return `${field.label}\n${value}`;
      }).join('\n\n') : output.result;
      resEl.hidden = false;
      q('[data-fill-heading]').hidden = false;
      q('[data-fill-heading]').textContent = output.skill === 'research' ? 'Research result' : output.skill === 'notes' ? 'Page notes' : output.skill === 'thumbnail' ? 'Generated thumbnail' : 'Fill form';
      if (output.image) {
        const bytes = Uint8Array.from(atob(output.image.base64), character => character.charCodeAt(0));
        q<HTMLDetailsElement>('[data-tool="upload_thumbnail"]').open = true;
        await loadThumbnail(new File([bytes], output.image.fileName, { type: output.image.mimeType }));
      }
      setErr(output.fills.length ? `${output.fills.length} field changes ready. Review above, then Apply to page.`
        : output.skill === 'notes' ? 'Notes ready. Read or copy them here; the page has not changed.'
        : output.image ? 'Image ready in Upload thumbnail. Preview it, then upload or save it.'
        : 'The agent proposed no field changes. You can copy its result or try another task.');
    } catch (error) { setErr(error instanceof Error ? error.message : 'Run failed.', 'error'); }
    finally { busy = false; updateActions(); }
  };
  q('[data-apply]').onclick = () => {
    if (!run?.fills?.length || !snapshot || applied) return;
    try {
      const filled = browserTools.fillForm.execute(snapshot, run.fills);
      applied = true; updateActions(); setErr(`Filled: ${filled.join(', ')}`);
      finishWebsite({ result: run.result, fields: run.fields, fills: run.fills, filled, agent: run.name });
    } catch (error) { setErr(error instanceof Error ? error.message : 'Could not apply these changes.'); }
  };
  q('[data-copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(resEl.textContent || ''); setErr('Copied.'); }
    catch { setErr('Copy was blocked by the browser. Select the result to copy it.'); }
  };
  for (const verdict of ['accept', 'reject'] as const) {
    q(`[data-${verdict}]`).onclick = async () => {
      if (!run || rated || busy) return;
      // Older runs lack reviewMode. Only the HCS-specific endpoint is safe to
      // try: old registries accept /rate but store a local verdict instead.
      const live = run.reviewMode!=='sandbox';
      busy = true; updateActions(); setErr(live?'Publishing public review on Hedera testnet…':'Saving sandbox feedback…');
      try {
        const receipt = await post<{txId?:string;sequence?:string}>(live?'hcs-review':'rate', { id: run.id, verdict, rateToken: run.rateToken, ...(live && {publish:'hcs'}) });
        if (live && (!receipt.txId || !receipt.sequence)) throw Error('No HCS receipt. Rating not confirmed.');
        rated = true;
        const label = verdict === 'accept' ? 'Accepted' : 'Rejected';
        q(`[data-${verdict}]`).textContent = label;
        setErr(live?`${label} — HCS message #${receipt.sequence} confirmed. `:`${label} — sandbox feedback only.`);
        if (live) {
          const link=document.createElement('a');
          link.href=`https://hashscan.io/testnet/transaction/${encodeURIComponent(receipt.txId!)}`;
          link.textContent=`View review on HashScan ↗`; link.title=receipt.txId!; link.target='_blank'; link.rel='noopener noreferrer';
          q('[data-review-receipt]').replaceChildren(link);
        }
      } catch (error) { setErr(error instanceof Error ? error.message : 'Rating failed.', 'error'); }
      finally { busy = false; updateActions(); }
    };
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'hn:request' || typeof event.data.id !== 'string') return;
    const { id, task } = event.data;
    if (busy || websiteRequest || typeof task !== 'string' || !task.trim() || task.length > 4000) {
      window.postMessage({ type: 'hn:result', id, error: 'Finish the current request, or enter a brief of 1–4000 characters.' }, location.origin);
      return;
    }
    websiteRequest = id; picker.value = ''; reset(); taskEl.value = task; toggle(true);
    setErr('Find an agent, review the destination, then run and apply the result here.');
  });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.kind === 'open-panel') { toggle(true); respond({ ok: true }); }
  });
  scope.hnInstalled = true;
  updateActions();
})();
