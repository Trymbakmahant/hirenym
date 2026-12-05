// MAIN world: page-facing provider. Resolves with the agent payload after the
// in-page panel runs the task and fills fields.
(() => {
  type Provider = { request(task:string):Promise<unknown> };
  const page = window as Window & { hirepros?: Provider; hirenym?: Provider };
  if (page.hirepros) return;
  page.hirepros = { request(task) {
    if (typeof task !== 'string' || !task.trim() || task.length > 4000) return Promise.reject(Error('Enter a brief of 1-4000 characters.'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const stop = () => { clearTimeout(timer); window.removeEventListener('message', receive); };
      const receive = (e: MessageEvent) => {
        if (e.source !== window || e.origin !== location.origin || e.data?.type !== 'hn:result' || e.data.id !== id) return;
        stop();
        if (e.data.payload) resolve(e.data.payload); else reject(Error(e.data.error || 'Request declined.'));
      };
      const timer = setTimeout(() => { stop(); reject(Error('Request expired.')); }, 240000);
      window.addEventListener('message', receive);
      window.postMessage({ type: 'hn:request', id, task }, location.origin);
    });
  } };
  page.hirenym ??= page.hirepros;
  window.dispatchEvent(new Event('hirepros:ready'));
  window.dispatchEvent(new Event('hirenym:ready'));
})();
