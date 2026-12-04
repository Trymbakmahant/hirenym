// MAIN world: this provider has no direct access to the extension API.
(() => {
  const page = window as Window & { hirenym?: { request(task:string):Promise<string> } };
  if (page.hirenym) return;
  page.hirenym = { request(task) {
    if (typeof task !== 'string' || !task.trim() || task.length > 4000) return Promise.reject(Error('Enter a brief of 1-4000 characters.'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const stop = () => { clearTimeout(timer); window.removeEventListener('message', receive); };
      const receive = (e: MessageEvent) => {
        if (e.source !== window || e.origin !== location.origin || e.data?.type !== 'hn:result' || e.data.id !== id) return;
        stop(); if (typeof e.data.result === 'string') resolve(e.data.result); else reject(Error(e.data.error || 'Request declined.'));
      };
      const timer = setTimeout(() => { stop(); reject(Error('Request expired.')); }, 300000);
      window.addEventListener('message', receive);
      window.postMessage({ type:'hn:request', id, task }, location.origin);
    });
  } };
  window.dispatchEvent(new Event('hirenym:ready'));
})();
