// Isolated world: forward only the two protocol surfaces, never arbitrary runtime messages.
(() => {
  const scope = globalThis as typeof globalThis & { hnInstalled?: boolean };
  if (scope.hnInstalled) return;
  scope.hnInstalled = true;
  const desk = location.origin === 'http://127.0.0.1:4173' && location.pathname === '/dashboard';
  window.addEventListener('message', async e => {
    if (e.source !== window || e.origin !== location.origin || typeof e.data?.id !== 'string') return;
    const { type, id, task, result } = e.data;
    if (!desk && type === 'hn:request') {
      const response = await chrome.runtime.sendMessage({ kind:'request', id, task }).catch(() => ({error:'Extension disconnected.'}));
      if (response?.error) window.postMessage({type:'hn:result', id, error:response.error}, location.origin);
    } else if (desk && (type === 'hn:load' || type === 'hn:share')) {
      const response = await chrome.runtime.sendMessage({kind:type, id, result});
      window.postMessage({ ...response, type:type === 'hn:load' ? 'hn:brief' : 'hn:shared', id }, location.origin);
    }
  });
  chrome.runtime.onMessage.addListener((m, _sender, respond) => {
    if (!desk && m.kind === 'deliver') {
      window.postMessage({type:'hn:result', id:m.id, result:m.result}, location.origin);
      respond({ok:true});
    }
  });
})();
