importScripts('lib/store.js', 'lib/ai.js', 'lib/drive.js');

// injectImmediately: otherwise one embedded frame that never finishes loading would hold up the whole page.
async function inject(target) {
  await chrome.scripting.insertCSS({ target, files: ['content.css'] });
  await chrome.scripting.executeScript({ target, files: ['lib/store.js', 'content.js', 'teach.js'], injectImmediately: true });
}
const within = (ms, p) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('This part of the page is not answering.')), ms))]);

// The embedded frames that are ready to use. Each one reports in by itself, so a stuck one is simply left out.
async function readyFrames(tabId) {
  const found = new Set(), key = Math.random().toString(36).slice(2);
  const hear = (msg, sender) => { if (msg && msg.type === 'jobarr-here' && msg.key === key && sender.tab && sender.tab.id === tabId) found.add(sender.frameId || 0); };
  chrome.runtime.onMessage.addListener(hear);
  const asked = chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, injectImmediately: true, args: [key],
    func: k => { if (document.body && (window === window.top || document.readyState !== 'loading')) chrome.runtime.sendMessage({ type: 'jobarr-here', key: k }).catch(() => {}); }
  }).then(() => new Promise(r => setTimeout(r, 60)));
  await within(1500, asked).catch(() => {});
  chrome.runtime.onMessage.removeListener(hear);
  found.delete(0);
  return [...found];
}

// Runs one of the page filler's functions in the tab (and in embedded forms when allowed).
const stops = new Map(); // when you last pressed Stop in each tab
const stoppedSince = (tabId, t) => (stops.get(tabId) || 0) >= t;
async function run(tabId, fn, args, frameId) {
  const began = Date.now();
  const one = async id => {
    const target = { tabId, frameIds: [id] };
    await within(8000, inject(target));
    if (['fill', 'writeAll'].includes(fn) && stoppedSince(tabId, began)) return [{ filled: 0, stopped: true }];
    const out = await chrome.scripting.executeScript({ target, injectImmediately: true, func: (name, a) => window.__jobarr && window.__jobarr[name](a), args: [fn, args || {}] });
    return out.map(o => o.result).filter(Boolean);
  };
  if (frameId) return one(frameId);
  const frames = await readyFrames(tabId);
  // The page itself has to work. A frame that will not take part is skipped.
  const all = await Promise.all([one(0)].concat(frames.map(id => one(id).catch(() => []))));
  return all.flat();
}

function sum(results) {
  const total = { filled: 0, already: 0, questions: 0, choices: 0, agreed: 0, stopped: false, unknown: [], missing: [], yours: [] };
  for (const r of results) {
    total.filled += r.filled || 0;
    total.already += r.already || 0;
    total.questions += r.questions || 0;
    total.choices += r.choices || 0;
    total.agreed += r.agreed || 0;
    total.stopped = total.stopped || !!r.stopped;
    total.unknown.push(...(r.unknown || []));
    total.missing.push(...(r.missing || []));
    total.yours.push(...(r.yours || []));
  }
  total.missing = [...new Set(total.missing)];
  return total;
}

// The floating panel loads by itself on the job sites listed in the manifest, and everywhere else once you allow all sites.
let syncing = Promise.resolve();
const syncPanel = () => (syncing = syncing.then(async () => {
  const want = await chrome.permissions.contains({ origins: ['<all_urls>'] });
  const have = (await chrome.scripting.getRegisteredContentScripts({ ids: ['jobarr-panel'] })).length > 0;
  if (want && !have) await chrome.scripting.registerContentScripts([{ id: 'jobarr-panel', matches: ['<all_urls>'], js: ['panel.js'], allFrames: true, runAt: 'document_idle' }]);
  if (!want && have) await chrome.scripting.unregisterContentScripts({ ids: ['jobarr-panel'] });
}).catch(() => {}));
syncPanel();
chrome.permissions.onAdded.addListener(syncPanel);
chrome.permissions.onRemoved.addListener(syncPanel);

// A button on the floating panel. "here" is a form inside a page Jobarr may not read, so only that form is used.
async function fromPanel(msg, sender) {
  if (!['fill', 'writeAll', 'teach', 'remember'].includes(msg.fn)) return { ok: false };
  const drafting = msg.fn === 'fill' && (await Jobarr.load()).ai.autoDraft;
  const r = await run(sender.tab.id, msg.fn, { autoDraft: drafting }, msg.here ? sender.frameId : 0);
  const add = k => r.reduce((n, x) => n + (x[k] || 0), 0);
  return Object.assign({ ok: r.length > 0, drafting, writing: add('writing'), kept: add('kept'), remembered: add('remembered') }, sum(r));
}

chrome.runtime.onInstalled.addListener(details => {
  chrome.contextMenus.create({ id: 'jobarr-write', title: 'Write this answer with Jobarr', contexts: ['editable'] }, () => void chrome.runtime.lastError);
  chrome.contextMenus.create({ id: 'jobarr-teach', title: 'Teach Jobarr to fill this page', contexts: ['page', 'editable', 'frame', 'selection'] }, () => void chrome.runtime.lastError);
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'jobarr-write' && tab) run(tab.id, 'writeFocused', {}, info.frameId || 0).catch(() => {});
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'jobarr-teach' && tab) run(tab.id, 'teach').catch(() => {});
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'teach-page' && tab) { run(tab.id, 'teach').catch(() => {}); return; }
  if (command !== 'fill-page' || !tab) return;
  const data = await Jobarr.load();
  run(tab.id, 'fill', { autoDraft: data.ai.autoDraft }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const done = p => { p.then(reply, e => reply({ ok: false, error: e.message })); return true; };
  if (msg.type === 'jobarr-run') return done(run(msg.tabId, 'fill', { autoDraft: msg.autoDraft }).then(r => Object.assign({ ok: true }, sum(r))));
  if (msg.type === 'jobarr-panel') return done(fromPanel(msg, sender));
  if (msg.type === 'jobarr-frame') return done(chrome.tabs.sendMessage(sender.tab.id, { type: 'jobarr-frame', yes: msg.yes, frameId: sender.frameId }, { frameId: 0 }).catch(() => ({ shown: false })));
  if (msg.type === 'jobarr-write-all') return done(run(msg.tabId, 'writeAll').then(r => ({ ok: true, writing: r.reduce((n, x) => n + (x.writing || 0), 0), kept: r.reduce((n, x) => n + (x.kept || 0), 0), choices: r.reduce((n, x) => n + (x.choices || 0), 0) })));
  if (msg.type === 'jobarr-remember') return done(run(msg.tabId, 'remember').then(r => ({ ok: true, remembered: r.reduce((n, x) => n + (x.remembered || 0), 0) })));
  if (msg.type === 'jobarr-teach') return done(run(msg.tabId, 'teach').then(r => ({ ok: r.length > 0 })));
  if (msg.type === 'jobarr-teach-stop') return done(run(sender.tab.id, 'teachStop').then(() => ({ ok: true })));
  // Presses the form's own "Add more" link, which only works from inside the page.
  if (msg.type === 'jobarr-press') return done(chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, world: 'MAIN', func: () => { const b = document.querySelector('[data-jobarr-press]'); if (b) b.click(); } }).then(() => ({ ok: true })));
  if (msg.type === 'jobarr-stop') {
    const id = msg.tabId || (sender.tab && sender.tab.id);
    stops.set(id, Date.now());
    return done(chrome.tabs.sendMessage(id, { type: 'jobarr-halt' }).catch(() => {}).then(() => ({ ok: true })));
  }
  if (msg.type === 'jobarr-busy') return done(chrome.tabs.sendMessage(sender.tab.id, { type: 'jobarr-busy', on: msg.on, frameId: sender.frameId }, { frameId: 0 }).catch(() => ({ shown: false })));
  if (msg.type === 'jobarr-ai') {
    const began = Date.now(), id = sender.tab && sender.tab.id;
    return done(JobarrAI.generate(Object.assign({}, msg, { stopped: () => stoppedSince(id, began) })));
  }
  if (msg.type === 'jobarr-drive') return done(JobarrDrive.run(msg));
  if (msg.type === 'jobarr-test') return done(JobarrAI.test(msg.provider));
});

JobarrDrive.hourly().catch(() => {}); // sets the hourly backup again if the browser dropped it
chrome.alarms.onAlarm.addListener(a => { JobarrDrive.alarm(a); });
