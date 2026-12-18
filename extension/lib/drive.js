// Keeps a copy of your details and files in your own Google Drive. Runs only in the background worker.
(function (g) {
  const J = g.Jobarr;
  const SCOPE = 'https://www.googleapis.com/auth/drive.file'; // only files Jobarr made itself
  const API = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const FOLDER = 'application/vnd.google-apps.folder';
  const FILES = { resume: 'jobarrResume', cover: 'jobarrCover', photo: 'jobarrPhoto' };
  const ALARM = 'jobarr-hourly';
  const KEEP = 11; // copies in Drive
  const PARENT = 'App Backups';

  const getState = async () => Object.assign({ clientId: '', on: false, files: {} }, (await chrome.storage.local.get('jobarrDrive')).jobarrDrive);
  const setState = async patch => { const s = Object.assign(await getState(), patch); await chrome.storage.local.set({ jobarrDrive: s }); return s; };
  const fail = (message, kind) => Object.assign(new Error(message), { kind });

  async function sha(text) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------- sign-in ----------

  // Google's sign-in page. With pick, it also lets you point at a folder, which gives Jobarr access to that one folder.
  async function google(interactive, pick) {
    const s = await getState();
    if (!s.clientId) throw fail('Add your Google client ID first.', 'setup');
    const state = crypto.randomUUID();
    const q = new URLSearchParams({ client_id: s.clientId, redirect_uri: chrome.identity.getRedirectURL(), response_type: 'token', scope: SCOPE, state });
    if (pick) { q.set('prompt', 'consent'); q.set('trigger_onepick', 'true'); q.set('allow_folder_selection', 'true'); q.set('mimetypes', FOLDER); }
    else if (!interactive) q.set('prompt', 'none');
    else if (!s.email) q.set('prompt', 'select_account');
    if (s.email) q.set('login_hint', s.email);
    let back;
    try {
      back = await chrome.identity.launchWebAuthFlow({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q, interactive: !!interactive });
    } catch (e) {
      if (pick) throw fail("Google's folder picker did not finish. " + e.message, 'pick');
      throw fail(interactive ? 'Google sign-in did not finish. ' + e.message : 'Google needs you to sign in again.', 'signin');
    }
    const u = new URL(back || 'x:');
    const p = new URLSearchParams([...new URLSearchParams(u.search), ...new URLSearchParams(u.hash.slice(1))]);
    if (p.get('state') !== state || !p.get('access_token')) {
      if (pick) throw fail('No folder was chosen' + (p.get('error') ? ' (' + p.get('error') + ').' : '.'), 'pick');
      throw fail(interactive ? 'Google did not allow the sign-in' + (p.get('error') ? ' (' + p.get('error') + ').' : '.') : 'Google needs you to sign in again.', 'signin');
    }
    await chrome.storage.session.set({ driveToken: { value: p.get('access_token'), until: Date.now() + (Number(p.get('expires_in')) || 3000) * 1000 } });
    return p;
  }

  async function token(interactive) {
    const t = (await chrome.storage.session.get('driveToken')).driveToken;
    if (t && t.until > Date.now() + 60000) return t.value;
    return (await google(interactive)).get('access_token');
  }

  async function call(url, opts, again) {
    opts = opts || {};
    const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + await token(false) }, opts.headers) }));
    if (r.status === 401 && !again) { await chrome.storage.session.remove('driveToken'); return call(url, opts, true); }
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw fail('Google Drive said: ' + ((j.error && j.error.message) || 'error ' + r.status), r.status === 401 ? 'signin' : 'drive');
    }
    return r;
  }

  // ---------- Drive files ----------

  const patch = (id, body, query) => call(API + '/' + id + '?' + new URLSearchParams(Object.assign({ fields: 'id,parents' }, query)), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const prop = (f, k) => (f.appProperties || {})[k];

  // Everything Jobarr has in Drive: its folder, the copies (newest first) and files from before copies existed.
  async function remote() {
    const q = "appProperties has { key='jobarr' and value='1' } and trashed=false";
    const r = await (await call(API + '?' + new URLSearchParams({ q, orderBy: 'createdTime desc', pageSize: '200', fields: 'files(id,name,parents,md5Checksum,createdTime,appProperties)' }))).json();
    const all = r.files || [];
    return { folder: all.find(f => prop(f, 'kind') === 'folder'), copies: all.filter(f => prop(f, 'kind') === 'copy'), older: all.filter(f => !['folder', 'copy'].includes(prop(f, 'kind'))) };
  }

  // The chosen folder must still exist and still be named exactly "App Backups".
  async function stillParent(id) {
    const r = await fetch(API + '/' + encodeURIComponent(id) + '?fields=name,mimeType,trashed', { headers: { Authorization: 'Bearer ' + await token(false) } });
    if (r.status === 404) return false;
    if (!r.ok) throw fail('Google Drive could not check the ' + PARENT + ' folder (error ' + r.status + ').', r.status === 401 ? 'signin' : 'drive');
    const f = await r.json();
    return f.mimeType === FOLDER && !f.trashed && f.name === PARENT;
  }

  // The Jobarr folder. It is found wherever it is in Drive, so it can be dragged anywhere.
  // Jobarr never makes an "App Backups" folder: it cannot see one made by another app, and would end up making a second.
  async function folder(there) {
    let s = await getState();
    if (s.appBackups && !(await stillParent(s.appBackups))) s = await setState({ appBackups: '', placed: '', vouched: '' });
    let f = there.folder, home = s.home;
    if (!home) home = await call(API + '/root?fields=id').then(r => r.json()).then(j => j.id, () => '');
    if (!f) {
      const make = parents => call(API + '?fields=id,parents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ name: 'Jobarr', mimeType: FOLDER, appProperties: { jobarr: '1', kind: 'folder' } }, parents)) }).then(r => r.json());
      f = await make(s.appBackups ? { parents: [s.appBackups] } : {}); // without a parent it is only an empty folder waiting to be placed
    } else if (f.name === 'Jobarr Backup') await patch(f.id, { name: 'Jobarr' });
    const at = (f.parents || [])[0] || '';
    if (!home) home = at;
    // Already chosen on another computer: use it if it can be seen and has exactly the right name.
    if (!s.appBackups && at && at !== home && await stillParent(at)) s = await setState({ appBackups: at });
    // A folder you dragged it into is one Jobarr cannot see, so it counts only once you have said it is App Backups.
    const placed = s.appBackups && at === s.appBackups ? 'picked' : at && at !== home && at === s.vouched ? 'moved' : '';
    await setState({ home, placed, at });
    return f.id;
  }

  async function put(name, text, parent, props) {
    const start = await call(UPLOAD + '?uploadType=resumable&fields=id,createdTime', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/json', parents: [parent], appProperties: Object.assign({ jobarr: '1', kind: 'copy' }, props) })
    });
    const to = start.headers.get('Location');
    if (!to || !to.startsWith('https://www.googleapis.com/')) throw fail('Google Drive did not accept the upload.', 'drive');
    return (await call(to, { method: 'PUT', body: new Blob([text], { type: 'application/json' }) })).json();
  }

  // One complete copy: your details, files and AI keys, so a new device needs nothing typed in again.
  async function local() {
    const details = await J.load();
    const s = await chrome.storage.local.get(Object.values(FILES));
    const files = {};
    for (const key of Object.values(FILES)) if (s[key] && s[key].dataUrl) files[key] = { name: s[key].name, type: s[key].type, dataUrl: s[key].dataUrl };
    const some = v => Array.isArray(v) ? v.some(some) : v && typeof v === 'object' ? Object.values(v).some(some) : !!v;
    const empty = !some([details.profile, details.answers.map(a => a.a), details.jobs, details.references, details.coverText, details.voice.about, files]);
    const body = { details, files };
    return { body, empty, hash: await sha(JSON.stringify(body)) };
  }

  const list = copies => copies.slice(0, KEEP).map(f => ({ id: f.id, made: f.createdTime }));

  // ---------- backup and restore ----------

  let queue = Promise.resolve();
  const oneAtATime = fn => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

  // keepMine: you chose to carry on from what is here, although the newest copy came from another browser.
  async function backupNow(keepMine) {
    let s = await getState();
    if (!s.on) return s;
    if (!s.device) s = await setState({ device: crypto.randomUUID() });
    const here = await local(), there = await remote();
    const newest = there.copies[0];
    const now = () => new Date().toISOString();
    const fine = { conflict: '', error: '', needsSignIn: false };
    // A backup from before copies existed, made by a browser other than this one.
    const old = there.older.find(f => prop(f, 'kind') === 'details' && f.md5Checksum !== ((s.files || {}).details || {}).md5);
    const same = newest && prop(newest, 'hash') === here.hash;
    // Nothing here yet (a new install): the newest copy is put back by itself.
    if (here.empty && !keepMine && (newest || old)) {
      await restoreNow(newest ? newest.id : '');
      return setState(Object.assign({}, fine, { restored: now(), checked: now() }));
    }
    if (!keepMine && ((newest && !same && prop(newest, 'from') !== s.device && newest.id !== s.seen) || (!newest && old))) {
      return setState({ conflict: (newest || old).createdTime, copies: list(there.copies), error: '', needsSignIn: false });
    }
    if (here.empty) return setState(Object.assign({}, fine, { copies: list(there.copies), checked: now() }));
    const parent = await folder(there);
    // Strict: no copy is ever saved anywhere but App Backups/Jobarr.
    if (!(await getState()).placed) return setState({ conflict: '', needsSignIn: false, copies: list(there.copies), error: 'Nothing is being backed up until you choose your ' + PARENT + ' folder.' });
    if (same) return setState(Object.assign({}, fine, { copies: list(there.copies), last: newest.createdTime, checked: now() }));
    const d = new Date(), two = n => String(n).padStart(2, '0');
    const name = 'Jobarr ' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + '.' + two(d.getMinutes()) + '.json';
    const made = await put(name, JSON.stringify(Object.assign({ jobarrBackup: 2 }, here.body), null, 1), parent, { from: s.device, hash: here.hash });
    const copies = [Object.assign({ createdTime: now() }, made)].concat(there.copies);
    await setState(Object.assign({}, fine, { copies: list(copies), last: copies[0].createdTime, checked: now() }));
    // Only once the new copy is safely there. Trashed files can still be recovered for 30 days.
    for (const f of copies.slice(KEEP).concat(there.older.filter(f => !old || keepMine))) await patch(f.id, { trashed: true });
    return setState({ files: {} });
  }

  async function restoreNow(id) {
    const there = await remote();
    const pick = there.copies.find(f => f.id === id) || (id ? null : there.copies[0]);
    const old = there.older.find(f => prop(f, 'kind') === 'details');
    if (!pick && (id || !old)) throw fail(id ? 'That copy is no longer in Google Drive.' : 'There is no Jobarr backup in this Google Drive.', 'drive');
    // Everything is downloaded and checked before anything here is replaced.
    let inc;
    try { inc = JSON.parse(await (await call(API + '/' + (pick || old).id + '?alt=media')).text()); } catch (e) { if (e.kind) throw e; }
    if (inc && !pick) inc = { details: inc, files: {} };
    if (!inc || !inc.details || !inc.details.profile) throw fail('That copy could not be read. Nothing here was changed.', 'drive');
    const data = J.withDefaults(inc.details);
    const mine = (await J.load()).ai.keys || {}, theirs = ((inc.details.ai || {}).keys) || {};
    data.ai.keys = { gemini: theirs.gemini || mine.gemini || '', openai: theirs.openai || mine.openai || '', claude: theirs.claude || mine.claude || '' };
    const set = { jobarr: data };
    for (const key of Object.values(FILES)) { const f = (inc.files || {})[key]; if (f && /^data:/.test(f.dataUrl || '')) set[key] = f; }
    await chrome.storage.local.set(set);
    // A copy without a resume, letter or photo puts back exactly that. Older backups kept those separately, so they are left alone.
    if (pick) { const gone = Object.values(FILES).filter(k => !set[k]); if (gone.length) await chrome.storage.local.remove(gone); }
    return setState({ conflict: '', error: '', needsSignIn: false, seen: there.copies[0] ? there.copies[0].id : '', files: old ? { details: { md5: old.md5Checksum } } : {}, copies: list(there.copies) });
  }

  // You point at your own App Backups folder, and the Jobarr folder moves into it.
  async function choose() {
    const s = await getState();
    const ids = ((await google(true, true)).get('picked_file_ids') || '').split(',').filter(Boolean);
    if (!ids.length) throw fail('No folder was chosen.', 'pick');
    let to = null, seen = '';
    for (const id of ids) {
      const f = await (await call(API + '/' + encodeURIComponent(id) + '?fields=id,name,mimeType,trashed')).json();
      seen = f.name;
      if (f.mimeType === FOLDER && !f.trashed && f.name === PARENT) { to = f; break; }
    }
    if (!to) throw fail('You chose "' + seen + '". Choose the folder named exactly "' + PARENT + '".', 'pick');
    await setState({ appBackups: to.id });
    const there = await remote();
    const id = await folder(there);
    const at = ((there.folder || {}).parents || [])[0];
    if (there.folder && at !== to.id) await patch(id, {}, Object.assign({ addParents: to.id }, at ? { removeParents: at } : {}));
    await setState({ placed: 'picked', error: '' });
    return s.conflict ? getState() : backupNow(false);
  }

  // You moved the Jobarr folder yourself and say the folder it is now in is App Backups.
  async function dragged() {
    await folder(await remote());
    const s = await getState();
    if (!s.at || s.at === s.home) throw fail('The Jobarr folder is still in My Drive, not inside ' + PARENT + '. Move it, then try again.', 'pick');
    const f = await fetch(API + '/' + encodeURIComponent(s.at) + '?fields=id', { headers: { Authorization: 'Bearer ' + await token(false) } });
    if (f.ok && !(await stillParent(s.at))) throw fail('The Jobarr folder is inside a folder that is not named exactly "' + PARENT + '". Move it, then try again.', 'pick');
    await setState({ vouched: s.at });
    return backupNow(false);
  }

  // Remembers what went wrong so the settings page and popup can say so. The next hourly run tries again.
  async function guarded(fn) {
    try { return await fn(); }
    catch (e) { return setState({ error: e.message, needsSignIn: e.kind === 'signin' }); }
  }

  async function hourly() {
    const s = await getState(), a = await chrome.alarms.get(ALARM);
    if (s.on && !a) await chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 60 });
    if (!s.on && a) await chrome.alarms.clear(ALARM);
  }

  async function connect(clientId) {
    clientId = (clientId || '').trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw fail('That does not look like a Google client ID. It ends in .apps.googleusercontent.com', 'setup');
    const old = await getState();
    if (old.clientId !== clientId) { await chrome.storage.session.remove('driveToken'); await setState({ clientId, files: {}, email: '', appBackups: '', vouched: '', home: '', seen: '' }); }
    await token(true);
    const about = await (await call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).json();
    await setState({ on: true, email: (about.user || {}).emailAddress || '', error: '', needsSignIn: false });
    await hourly();
    return backupNow(false);
  }

  async function disconnect() {
    await chrome.storage.session.remove('driveToken');
    const s = await setState({ on: false, email: '', home: '', appBackups: '', vouched: '', placed: '', seen: '', conflict: '', error: '', needsSignIn: false, last: '', checked: '', copies: [] });
    await hourly();
    return s;
  }

  const ACTIONS = {
    state: getState,
    connect: m => connect(m.clientId),
    signin: async () => { await token(true); return backupNow(false); },
    backup: () => backupNow(false),
    replace: () => backupNow(true),
    restore: m => restoreNow(m.id),
    choose,
    dragged,
    disconnect
  };

  g.JobarrDrive = {
    async run(m) {
      const fn = ACTIONS[m.action];
      const s = m.action === 'state' ? await getState() : await oneAtATime(() => guarded(() => fn(m)));
      return Object.assign({ ok: true }, s, { redirect: chrome.identity.getRedirectURL() });
    },
    hourly,
    alarm: a => a.name === ALARM ? oneAtATime(() => guarded(() => backupNow(false))) : null
  };
})(self);
