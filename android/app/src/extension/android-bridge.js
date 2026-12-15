// Takes the app's own buttons (Fill, Teach and so on) to the page you are looking at.
// It lives in a page the app always keeps open, because the engine puts the background part to sleep.
(() => {
  const port = chrome.runtime.connectNative('jobarr');

  // Many job sites use sign-ins that end when the browser closes, and Android closes apps whenever it likes.
  // These are put aside when you leave the app and put back when it starts, for a week at most. They never leave the phone.
  const KEY = 'jobarrSignIns', WEEK = 7 * 24 * 3600 * 1000;
  const here = { partitionKey: {} }; // also cookies a site keeps for a form inside another page
  async function keep() {
    const list = (await chrome.cookies.getAll(here)).filter(c => c.session);
    await chrome.storage.local.set({ [KEY]: { at: Date.now(), list } });
  }
  async function putBack() {
    const was = (await chrome.storage.local.get(KEY))[KEY];
    if (!was) return;
    await chrome.storage.local.remove(KEY);
    if (Date.now() - was.at > WEEK) return;
    const now = new Set((await chrome.cookies.getAll(here)).map(c => [c.domain, c.path, c.name].join(' ')));
    await Promise.all(was.list.filter(c => !now.has([c.domain, c.path, c.name].join(' '))).map(c => {
      const one = { url: (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + c.path, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly };
      if (!c.hostOnly) one.domain = c.domain;
      if (['lax', 'strict', 'no_restriction'].includes(c.sameSite)) one.sameSite = c.sameSite;
      if (c.partitionKey) one.partitionKey = c.partitionKey;
      return chrome.cookies.set(one).catch(() => {});
    }));
  }
  putBack().catch(() => {}).then(() => port.postMessage({ ready: true }));
  port.onMessage.addListener(async msg => {
    if (msg.run === 'keep') { keep().catch(() => {}); return; }
    if (msg.run === 'forget') { chrome.storage.local.remove(KEY); return; }
    if (!['fill', 'teach', 'writeAll', 'remember'].includes(msg.run)) return;
    let reply;
    try {
      const tabs = (await chrome.tabs.query({ active: true })).filter(t => /^https?:/.test(t.url || ''));
      if (!tabs.length) throw new Error('Open a job application first.');
      const type = { fill: 'jobarr-run', teach: 'jobarr-teach', writeAll: 'jobarr-write-all', remember: 'jobarr-remember' }[msg.run];
      const r = await chrome.runtime.sendMessage({ type, tabId: tabs[0].id, autoDraft: msg.run === 'fill' && (await Jobarr.load()).ai.autoDraft });
      if (!r || !r.ok) throw new Error('Jobarr cannot run on this page.');
      reply = { ok: true, run: msg.run, filled: r.filled || 0, writing: r.writing || 0, remembered: r.remembered || 0 };
    } catch (e) { reply = { ok: false, run: msg.run, error: e.message }; }
    port.postMessage(reply);
  });
})();
