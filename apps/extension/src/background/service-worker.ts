const desk = 'http://127.0.0.1:4173/dashboard';
type Entry = { documentId:string; tabId:number; origin:string; expires:number; task?:string; callerId?:string };
const pending = new Set<string>();
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  async function handle() {
    if (msg.kind === 'enable' && sender.url === chrome.runtime.getURL('index.html')) {
      const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url) || tab.url.startsWith(desk)) throw Error('Choose a website tab first.');
      const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id}, files:['content.js']});
      const entry: Entry = { tabId:tab.id, documentId:frame.documentId!, origin:new URL(tab.url).origin, expires:Date.now()+300000 };
      await chrome.storage.session.set({[`arm:${tab.id}`]:entry});
      await chrome.scripting.executeScript({target:{tabId:tab.id, documentIds:[entry.documentId]}, world:'MAIN', files:['inpage.js']});
      return {ok:true};
    }
    if (!sender.tab?.id || !sender.documentId || sender.frameId !== 0 || typeof msg.id !== 'string' || msg.id.length > 64) throw Error('Invalid caller.');
    if (msg.kind === 'request') {
      if (typeof msg.task !== 'string' || !msg.task.trim() || msg.task.length > 4000) throw Error('Invalid brief.');
      const key = `arm:${sender.tab.id}`;
      if (pending.has(key)) throw Error('Request in progress.');
      pending.add(key);
      try {
        const entry = (await chrome.storage.session.get(key))[key] as Entry | undefined;
        if (!entry || entry.expires < Date.now() || entry.documentId !== sender.documentId || entry.origin !== sender.origin) throw Error('Enable this page in HireNym first.');
        await chrome.storage.session.remove(key);
        const id = crypto.randomUUID();
        await chrome.storage.session.set({[`job:${id}`]:{...entry, task:msg.task, callerId:msg.id, expires:Date.now()+300000}});
        await chrome.tabs.create({url:`${desk}#request=${id}`});
        return {ok:true};
      } finally { pending.delete(key); }
    }
    if (sender.url?.split('#')[0] !== desk || !['hn:share','hn:load'].includes(msg.kind)) throw Error('Invalid console.');
    const key = `job:${msg.id}`, entry = (await chrome.storage.session.get(key))[key] as Entry | undefined;
    if (!entry || entry.expires < Date.now()) { await chrome.storage.session.remove(key); throw Error('Request expired.'); }
    if (msg.kind === 'hn:load') return {task:entry.task, origin:entry.origin};
    if (typeof msg.result !== 'string' || msg.result.length > 16000) throw Error('Invalid result.');
    await chrome.storage.session.remove(key);
    return await chrome.tabs.sendMessage(entry.tabId, {kind:'deliver', id:entry.callerId, result:msg.result}, {documentId:entry.documentId});
  }
  void handle().then(respond, e => respond({ error:e instanceof Error ? e.message : 'Extension request failed.' }));
  return true;
});
