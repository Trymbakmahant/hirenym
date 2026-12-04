import { classify, type ExtensionRun } from '../../../../packages/contracts/tasks.js';
import { validateFills } from '../../../../packages/contracts/page.js';
import { parseImageArtifact } from '../../../../packages/contracts/image.js';
import type { PageSnapshot } from './page-fields.js';
import type { ThumbnailTarget } from './tools/thumbnail.js';
import { browserTools } from './tools.js';

// The isolated world owns DOM references. Makers receive metadata and opaque IDs only.
(() => {
  const scope = globalThis as typeof globalThis & { hnInstalled?: boolean };
  if (scope.hnInstalled) return;
  type Route = { name: string; endpoint: string; skill: string; accepted: number; rejected: number; score: number };
  const host = document.createElement('div');
  host.id = 'hirenym-host';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host{all:initial}[hidden]{display:none!important}
      .wrap{position:fixed;bottom:16px;right:16px;width:360px;max-width:calc(100vw - 32px);max-height:80vh;overflow:auto;
        background:#fbfaf3;color:#1c352c;border:1px solid #9db3a4;border-radius:14px;box-shadow:0 12px 40px #0003;
        font:14px/1.45 Georgia,serif;z-index:2147483647}
      .hd{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #d8dfd2;font-weight:bold}
      .hd button{border:0;background:none;font-size:16px;cursor:pointer;color:inherit}
      .bd{padding:12px 14px}.bd textarea,.bd select{width:100%;box-sizing:border-box;font:inherit;padding:8px;border:1px solid #b9c8bd;border-radius:8px;background:#fff}
      .bd textarea{min-height:64px}.bd button{font:inherit;font-weight:bold;padding:8px 12px;border-radius:8px;border:1px solid #1c352c;cursor:pointer;background:#d9f26b;color:#1c352c}
      .bd button.alt{background:transparent}.bd button:disabled{opacity:.5;cursor:default}
      .meta{font:11px/1.5 monospace;color:#4c6659;margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}
      .err{white-space:pre-wrap}.res{white-space:pre-wrap;background:#fff;border:1px solid #d8dfd2;border-radius:8px;padding:10px;max-height:240px;overflow:auto;font-size:13px}
      .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
      .tool{border-top:1px solid #d8dfd2;margin-top:12px;padding-top:10px}.tool summary{cursor:pointer;font-weight:bold}
      .tool h3{font:inherit;font-weight:bold;margin:8px 0}.tool input[type=file]{width:100%;margin:8px 0}
      .tool canvas{display:block;max-width:100%;height:auto;margin:8px 0}.tool pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow:auto}
    </style>
    <div class="wrap" hidden>
      <div class="hd">HireNym <button data-x aria-label="Close HireNym">×</button></div>
      <div class="bd">
        <div class="meta" data-context></div>
        <textarea data-task maxlength="4000" aria-label="Task" placeholder="What should the agent write on this page?"></textarea>
        <select data-skill aria-label="Agent capability"><option value="auto">Detect capability</option><option value="form">Form filling</option><option value="notes">Page notes</option><option value="thumbnail">Generate thumbnail</option><option>email</option><option>video</option><option>research</option></select>
        <div class="row"><button data-route>Find best agent</button><button class="alt" data-scan>Scan page</button></div>
        <div class="meta" data-meta></div>
        <section data-tool="fill_form" aria-label="Fill form"><h3 data-fill-heading hidden>Fill form</h3><div class="res" data-res hidden></div></section>
        <div class="err" data-err role="status"></div>
        <div class="row" data-actions hidden>
          <button data-run disabled>Run task</button><button data-apply disabled>Apply to page</button>
          <button data-accept class="alt" disabled>Accept</button><button data-reject class="alt" disabled>Reject</button>
          <button data-copy class="alt" disabled>Copy</button>
        </div>
        <details class="tool" data-tool="preview_description">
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
    </div>`;
  document.documentElement.appendChild(host);
  const q = <T extends HTMLElement = HTMLElement>(s: string) => shadow.querySelector(s) as T;
  const taskEl = q<HTMLTextAreaElement>('[data-task]'), skillEl = q<HTMLSelectElement>('[data-skill]');
  const metaEl = q('[data-meta]'), resEl = q('[data-res]'), wrapEl = q('.wrap');
  let snapshot: PageSnapshot | undefined, route: Route | undefined, run: ExtensionRun | undefined;
  let busy = false, applied = false, rated = false, websiteRequest: string | undefined;
  let uploadTargets: ThumbnailTarget[] = [], uploadTarget: ThumbnailTarget | undefined;
  let thumbnailFile: File | undefined, preparingThumbnail = false, thumbnailApplied = false, thumbnailVersion = 0;
  const setErr = (message: string) => { q('[data-err]').textContent = message; };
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
    q('[data-actions]').hidden = !route;
    for (const action of ['route', 'scan']) q<HTMLButtonElement>(`[data-${action}]`).disabled = busy;
    q<HTMLButtonElement>('[data-run]').disabled = busy || !route || !!run;
    q<HTMLButtonElement>('[data-apply]').disabled = busy || !run?.fills?.length || applied;
    q<HTMLButtonElement>('[data-copy]').disabled = busy || !run;
    for (const action of ['accept', 'reject']) q<HTMLButtonElement>(`[data-${action}]`).disabled = busy || !run || rated;
    taskEl.disabled = busy; skillEl.disabled = busy;
  }
  function reset() {
    route = undefined; run = undefined; applied = false; rated = false;
    resEl.hidden = true; q('[data-fill-heading]').hidden = true; metaEl.textContent = ''; setErr(''); updateActions(); showDescriptions();
  }
  function scan() {
    reset();
    const notes = skillEl.value === 'notes' || (skillEl.value === 'auto' && classify(taskEl.value) === 'notes');
    snapshot = browserTools.fillForm.inspect(notes);
    scanUploads();
    const fields = snapshot.page.fields;
    q('[data-context]').textContent = `${snapshot.page.title}\n${notes
      ? `Page notes: ${snapshot.page.content?.length ?? 0} visible characters will be sent with this task.`
      : fields.length ? `Detected: ${fields.map(field => field.label).join(', ')}` : 'No supported editable fields found. You can still generate notes or an image.'}\nPage labels and format are shared for this task. Existing field values stay here.`;
  }
  async function post<T>(path: string, body: unknown): Promise<T> {
    const response = await chrome.runtime.sendMessage({ kind: 'agent-api', path, body });
    if (!response || response.error) throw Error(response?.error || 'Reload this page and reopen HireNym.');
    return response.data as T;
  }
  function toggle(show: boolean) {
    wrapEl.hidden = !show;
    if (show) {
      if (!route && !run) scan();
      taskEl.focus();
    }
  }
  function finishWebsite(payload?: unknown, error?: string) {
    if (!websiteRequest) return;
    window.postMessage({ type: 'hn:result', id: websiteRequest, payload, error }, location.origin);
    websiteRequest = undefined;
  }
  taskEl.oninput = reset; skillEl.onchange = reset;
  q('[data-scan]').onclick = scan;
  q('[data-x]').onclick = () => { toggle(false); finishWebsite(undefined, 'Request cancelled.'); };
  q('[data-route]').onclick = async () => {
    if (busy) return;
    scan(); busy = true; updateActions();
    try {
      route = await post<Route>('route', { task: taskEl.value, skill: skillEl.value, page: snapshot!.page });
      metaEl.textContent = `${route.name} · ${route.skill} · score ${(route.score * 100).toFixed(0)}% (${route.accepted}✓/${route.rejected}✗)\n${route.endpoint}`;
      if (route.skill === 'thumbnail') setErr('Thumbnail prompts go to the free Pollinations service and may be publicly cached. Only your prompt is sent; page text is not used.');
    } catch (error) { setErr(error instanceof Error ? error.message : 'Route failed.'); }
    finally { busy = false; updateActions(); }
  };
  q('[data-run]').onclick = async () => {
    if (busy || !route || !snapshot) return;
    busy = true; setErr('Generating… local models and free image requests may take a minute.'); updateActions();
    try {
      const output = await post<ExtensionRun>('run', {
        task: taskEl.value, skill: skillEl.value, name: route.name, endpoint: route.endpoint, page: snapshot.page
      });
      output.fills = validateFills(output.fills ?? [], snapshot.page);
      output.image = parseImageArtifact(output.image);
      run = output;
      showDescriptions();
      resEl.textContent = output.fills.length ? output.fills.map(fill => {
        const field = snapshot!.page.fields.find(field => field.id === fill.fieldId)!;
        const value = field.options?.find(option => option.value === fill.value)?.label ?? fill.value;
        return `${field.label}\n${value}`;
      }).join('\n\n') : output.result;
      resEl.hidden = false;
      q('[data-fill-heading]').hidden = false;
      q('[data-fill-heading]').textContent = output.skill === 'notes' ? 'Page notes' : output.skill === 'thumbnail' ? 'Generated thumbnail' : 'Fill form';
      if (output.image) {
        const bytes = Uint8Array.from(atob(output.image.base64), character => character.charCodeAt(0));
        q<HTMLDetailsElement>('[data-tool="upload_thumbnail"]').open = true;
        await loadThumbnail(new File([bytes], output.image.fileName, { type: output.image.mimeType }));
      }
      setErr(output.fills.length ? `${output.fills.length} field changes ready. Review above, then Apply to page.`
        : output.skill === 'notes' ? 'Notes ready. Read or copy them here; the page has not changed.'
        : output.image ? 'Image ready in Upload thumbnail. Preview it, then upload or save it.'
        : 'The agent proposed no field changes. You can copy its result or try another task.');
    } catch (error) { setErr(error instanceof Error ? error.message : 'Run failed.'); }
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
      busy = true; updateActions();
      try {
        await post('rate', { id: run.id, verdict }); rated = true;
        setErr(verdict === 'accept' ? 'Accepted — thanks!' : 'Rejected — thanks!');
      } catch (error) { setErr(error instanceof Error ? error.message : 'Rating failed.'); }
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
    websiteRequest = id; reset(); taskEl.value = task; toggle(true);
    setErr('Find an agent, review the destination, then run and apply the result here.');
  });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.kind === 'open-panel') { toggle(true); respond({ ok: true }); }
  });
  scope.hnInstalled = true;
})();
