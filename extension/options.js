const J = self.Jobarr;
const $ = s => document.querySelector(s);
let data;
let timer;

function el(tag, props, kids) {
  const n = Object.assign(document.createElement(tag), props || {});
  (kids || []).forEach(k => n.appendChild(typeof k === 'string' ? document.createTextNode(k) : k));
  return n;
}

function save() {
  clearTimeout(timer);
  $('#saved').textContent = 'Saving…';
  timer = setTimeout(async () => {
    await J.save(data);
    $('#saved').textContent = 'Saved';
  }, 300);
}

function renderDetails() {
  const root = $('#details');
  root.textContent = '';
  for (const g of J.GROUPS) {
    const grid = el('div', { className: 'grid' });
    for (const f of J.FIELDS.filter(f => f.group === g.id)) {
      const id = 'f_' + f.key;
      let input;
      if (f.options) {
        input = el('select', { id }, f.options.map(o => el('option', { value: o, textContent: o || '(skip)' })));
      } else {
        input = el('input', { id, type: f.type || 'text' });
      }
      input.value = data.profile[f.key] || '';
      input.addEventListener('input', () => { data.profile[f.key] = input.value; save(); });
      grid.appendChild(el('div', {}, [el('label', { htmlFor: id, textContent: f.label }), input]));
    }
    const card = el('section', { className: 'card' }, [el('h2', { textContent: g.title })]);
    if (g.note) card.appendChild(el('p', { className: 'muted', textContent: g.note }));
    card.appendChild(grid);
    root.appendChild(card);
  }
}

function bindText(sel, get, set) {
  const n = $(sel);
  n.value = get();
  n.addEventListener('input', () => { set(n.value); save(); });
}

// Repeating entries: jobs and references.
function renderList(sel, rows, fields, name, min, needs) {
  while (rows.length < (min || 0)) rows.push({});
  const root = $(sel);
  root.textContent = '';
  rows.forEach((row, i) => {
    const grid = el('div', { className: 'grid' });
    fields.forEach(f => {
      const id = name + i + '_' + f.key;
      const input = f.options ? el('select', { id }, f.options.map(o => el('option', { value: o, textContent: o || '(skip)' })))
        : f.type === 'long' ? el('textarea', { id, rows: 3 }) : el('input', { id, type: f.type || 'text' });
      input.value = row[f.key] || '';
      input.addEventListener('input', () => { row[f.key] = input.value; save(); });
      const cell = el('div', {}, [el('label', { htmlFor: id, textContent: f.label }), input]);
      if (f.type === 'long') cell.style.gridColumn = '1 / -1';
      grid.appendChild(cell);
    });
    const again = () => { save(); renderList(sel, rows, fields, name, min, needs); };
    const up = el('button', { textContent: '↑', title: 'Move up', disabled: i === 0 });
    up.addEventListener('click', () => { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; again(); });
    const del = el('button', { className: 'danger', textContent: 'Delete' });
    del.addEventListener('click', () => { rows.splice(i, 1); again(); });
    const todo = el('div', { className: 'small needs' });
    const check = () => { todo.textContent = needs ? needs(row) : ''; };
    grid.addEventListener('input', check);
    check();
    root.appendChild(el('div', { className: 'answer' }, [el('strong', { textContent: name + ' ' + (i + 1) }), todo, grid, el('div', { className: 'row' }, [up, del])]));
  });
}

// What a job entry is still missing, in words.
function jobNeeds(j) {
  if (!Object.values(j).some(Boolean)) return '';
  const now = j.current === 'Yes';
  const left = J.JOB_FIELDS.filter(f => !(j[f.key] || '').trim() && !(now && ['end', 'reason'].includes(f.key)) && !['current', 'state', 'country'].includes(f.key)).map(f => f.label.replace(/ \(.*/, '').toLowerCase());
  return left.length ? 'Forms may also ask for: ' + left.join(', ') + '.' : '';
}

function renderAnswers() {
  const root = $('#answerList');
  root.textContent = '';
  if (!data.answers.length) root.appendChild(el('p', { className: 'muted small', textContent: 'Nothing saved yet. Good ones to add: "Why are you leaving your current job?", "What are your salary expectations?", "Tell us about yourself."' }));
  data.answers.forEach((a, i) => {
    const q = el('input', { type: 'text', value: a.q || '', placeholder: 'The question' });
    const t = el('textarea', { value: a.a || '', rows: 3, placeholder: 'Your answer' });
    q.addEventListener('input', () => { a.q = q.value; save(); });
    t.addEventListener('input', () => { a.a = t.value; save(); });
    const del = el('button', { className: 'danger', textContent: 'Delete' });
    del.addEventListener('click', () => { data.answers.splice(i, 1); save(); renderAnswers(); });
    root.appendChild(el('div', { className: 'answer' }, [q, el('div', { style: 'height:6px' }), t, el('div', { className: 'row' }, [del])]));
  });
}

function renderTaught() {
  const root = $('#taughtList');
  root.textContent = '';
  if (!data.taught.length) root.appendChild(el('p', { className: 'muted small', textContent: 'Nothing taught yet.' }));
  data.taught.forEach(t => {
    const from = t.use.agree ? 'Ticks this agreement while its wording stays exactly the same' : t.use.day ? J.dayLabel(t.use.day) : t.use.ai ? 'The AI writes it for each job' : t.use.key ? 'From your details: ' + (({ fullName: 'Full name', location: 'City and state' })[t.use.key] || (J.BY_KEY[t.use.key] || {}).label || t.use.key) : '';
    const bits = [el('strong', { textContent: t.label || 'A field with no name' }), el('div', { className: 'muted small', textContent: (from ? from + '. ' : '') + 'Taught on ' + t.host + '.' })];
    if (t.use.text !== undefined) {
      const v = el('textarea', { value: t.use.text, rows: 2 });
      v.setAttribute('aria-label', 'Answer: ' + (t.label || 'field'));
      v.addEventListener('input', () => { t.use.text = v.value; save(); });
      bits.push(v);
    }
    const del = el('button', { className: 'danger', textContent: 'Forget' });
    del.addEventListener('click', () => { data.taught = data.taught.filter(x => x.id !== t.id); save(); renderTaught(); });
    root.appendChild(el('div', { className: 'answer' }, bits.concat(el('div', { className: 'row', style: 'margin-top:6px' }, [del]))));
  });
}

function renderProviders() {
  const root = $('#providers');
  root.textContent = '';
  data.ai.order.forEach((p, i) => {
    const name = J.PROVIDER_NAMES[p];
    const key = el('input', { type: 'password', value: data.ai.keys[p] || '', placeholder: name + ' API key', autocomplete: 'off' });
    const model = el('input', { type: 'text', value: data.ai.models[p] || '', placeholder: 'Model' });
    key.addEventListener('input', () => { data.ai.keys[p] = key.value.trim(); save(); });
    model.addEventListener('input', () => { data.ai.models[p] = model.value.trim(); save(); });
    const result = el('div', { className: 'result' });
    const up = el('button', { textContent: '↑', title: 'Try earlier', disabled: i === 0 });
    const down = el('button', { textContent: '↓', title: 'Try later', disabled: i === data.ai.order.length - 1 });
    const move = d => { const o = data.ai.order; [o[i], o[i + d]] = [o[i + d], o[i]]; save(); renderProviders(); };
    up.addEventListener('click', () => move(-1));
    down.addEventListener('click', () => move(1));
    const test = el('button', { textContent: 'Test' });
    test.addEventListener('click', async () => {
      if (p === 'claude' && !confirm('This sends a one-word test to Claude and spends a little Claude API credit. Go ahead?')) return;
      clearTimeout(timer);
      await J.save(data);
      result.className = 'result muted';
      result.textContent = 'Testing…';
      const r = await chrome.runtime.sendMessage({ type: 'jobarr-test', provider: p });
      result.className = 'result ' + (r.ok ? 'ok' : 'bad');
      result.textContent = r.ok ? name + ' works.' : name + ' did not work: ' + r.error;
    });
    root.appendChild(el('div', { className: 'provider' }, [
      el('div', { className: 'name', textContent: (i + 1) + '. ' + name }),
      el('div', {}, [el('label', { textContent: 'Key' }), key]),
      el('div', {}, [el('label', { textContent: 'Model' }), model]),
      el('div', { className: 'row' }, [up, down]),
      test,
      result
    ]));
  });
}

// One stored file (resume, cover letter or headshot): pick, show, remove.
function fileSlot(prefix, storeKey) {
  const readable = f => /\.(pdf|docx|txt|md)$/i.test(f.name) || f.type === 'application/pdf' || (f.type || '').startsWith('text/');
  const render = async () => {
    const r = (await chrome.storage.local.get(storeKey))[storeKey];
    $('#' + prefix + 'Name').textContent = !r ? 'No file saved.'
      : 'Saved: ' + r.name + (prefix === 'photo' || readable(r) ? '' : '. It will be attached to forms, but the AI can only read PDF, Word (.docx) or text files. Save it as one of those for better answers.');
    $('#' + prefix + 'Clear').hidden = !r;
  };
  $('#' + prefix + 'File').addEventListener('change', e => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { $('#' + prefix + 'Name').textContent = 'That file is over 8 MB. Pick a smaller one.'; return; }
    const fr = new FileReader();
    fr.onload = async () => {
      await chrome.storage.local.set({ [storeKey]: { name: f.name, type: f.type, dataUrl: fr.result } });
      e.target.value = '';
      render();
    };
    fr.readAsDataURL(f);
  });
  $('#' + prefix + 'Clear').addEventListener('click', async () => { await chrome.storage.local.remove(storeKey); render(); });
  render();
}

// Google Drive backup. The work happens in the background worker. This only shows it.
function driveCard() {
  const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const show = s => {
    $('#driveSetup').hidden = !!s.on;
    $('#driveOn').hidden = !s.on;
    $('#driveSignin').hidden = !s.needsSignIn;
    $('#driveConflict').hidden = !s.conflict;
    if (s.conflict) $('#driveConflictText').textContent = 'Google Drive has a Jobarr backup from ' + when(s.conflict) + ' that this browser did not make. Backup is paused until you choose. Keeping what is here adds a new copy and does not delete that one.';
    $('#driveFolder').hidden = !s.on || !!s.placed || !!s.conflict;
    const project = /^(\d+)-/.exec(s.clientId || '');
    $('#drivePickerApi').href = 'https://console.cloud.google.com/apis/library/picker.googleapis.com' + (project ? '?project=' + project[1] : '');
    const copies = s.copies || [], chosen = $('#driveCopies').value;
    $('#driveCopies').replaceChildren(...copies.map(c => el('option', { value: c.id, textContent: when(c.made) })));
    if (copies.some(c => c.id === chosen)) $('#driveCopies').value = chosen;
    $('#driveCopies').hidden = $('#driveRestore').hidden = !copies.length;
    $('#driveRedirect').value = s.redirect || '';
    if (document.activeElement !== $('#driveClient')) $('#driveClient').value = s.clientId || $('#driveClient').value;
    const st = $('#driveStatus');
    st.className = s.error ? 'result bad' : 'result' + (s.on && s.last ? ' ok' : ' muted');
    st.textContent = s.error ? s.error : !s.on ? 'Off.' : s.conflict ? 'Paused.' : s.last ? 'On' + (s.email ? ' for ' + s.email : '') + (s.placed === 'picked' ? ', in App Backups/Jobarr' : '') + '. Newest copy: ' + when(s.last) + (s.checked ? '. Last checked: ' + when(s.checked) : '') + '. Copies kept: ' + (s.copies || []).length + ' of 11.' : 'On. Nothing to back up yet.';
  };
  const run = async (action, extra) => {
    $('#driveStatus').className = 'result muted';
    $('#driveStatus').textContent = 'Working…';
    const buttons = document.querySelectorAll('#backup button');
    buttons.forEach(b => { b.disabled = true; });
    // Anything typed in the last moment is saved before it is backed up.
    if (action !== 'restore') { clearTimeout(timer); await J.save(data); }
    const s = await chrome.runtime.sendMessage(Object.assign({ type: 'jobarr-drive', action }, extra));
    buttons.forEach(b => { b.disabled = false; });
    show(s && s.ok ? s : { error: (s && s.error) || 'No reply from Jobarr.' });
    return s;
  };
  const restore = async id => {
    if (!confirm('Replace what is saved here, including your resume, letter and headshot, with the copy in Google Drive? Your AI keys are kept.')) return;
    clearTimeout(timer);
    const s = await run('restore', { id });
    if (s && s.ok && !s.error) location.reload();
  };
  $('#driveConnect').addEventListener('click', () => run('connect', { clientId: $('#driveClient').value }));
  $('#driveSignin').addEventListener('click', () => run('signin'));
  $('#driveNow').addEventListener('click', () => run('backup'));
  $('#driveUse').addEventListener('click', () => restore(''));
  $('#driveRestore').addEventListener('click', () => restore($('#driveCopies').value));
  $('#driveChoose').addEventListener('click', () => run('choose'));
  $('#driveDragged').addEventListener('click', () => { if (confirm('Jobarr cannot read the name of that folder. Is it named exactly "App Backups", with no number after it?')) run('dragged'); });
  $('#driveReplace').addEventListener('click', () => run('replace'));
  $('#driveOff').addEventListener('click', () => { if (confirm('Turn off backup? The copy already in Google Drive stays there.')) run('disconnect'); });
  $('#driveCopy').addEventListener('click', async () => { await navigator.clipboard.writeText($('#driveRedirect').value); $('#driveCopy').textContent = 'Copied'; });
  const refresh = async () => { const s = await chrome.runtime.sendMessage({ type: 'jobarr-drive', action: 'state' }); if (s && s.ok) show(s); };
  refresh();
  return refresh;
}

async function init() {
  data = await J.load();
  renderDetails();
  bindText('#coverText', () => data.coverText, v => { data.coverText = v; });
  bindText('#about', () => data.voice.about, v => { data.voice.about = v; });
  bindText('#facts', () => data.voice.facts, v => { data.voice.facts = v; });
  bindText('#notes', () => data.voice.notes, v => { data.voice.notes = v; });
  bindText('#length', () => data.voice.length, v => { data.voice.length = v; });
  const jobs = () => renderList('#jobList', data.jobs, J.JOB_FIELDS, 'Job', 0, jobNeeds);
  const refs = () => renderList('#referenceList', data.references, J.REFERENCE_FIELDS, 'Reference', 3);
  jobs();
  refs();
  $('#addJob').addEventListener('click', () => {
    // The first one starts from the current job you already entered above.
    data.jobs.push(data.jobs.length ? {} : { title: data.profile.currentTitle || '', employer: data.profile.currentCompany || '' });
    save();
    jobs();
  });
  $('#historyFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    const found = JobarrHistory.parse(await f.text());
    e.target.value = '';
    const out = $('#historyResult');
    if (!found.jobs.length && !found.school.school) {
      out.textContent = 'No jobs found in that file. Each one needs its title, employer and location on their own lines, then a line like "07/2012 - 08/2024".';
      return;
    }
    const r = JobarrHistory.merge(data, found);
    clearTimeout(timer);
    await J.save(data);
    renderDetails();
    jobs();
    const lines = [(r.added ? 'Added ' + r.added + (r.added === 1 ? ' job. ' : ' jobs. ') : '') + (r.updated ? 'Filled in blanks on ' + r.updated + (r.updated === 1 ? ' job. ' : ' jobs. ') : '') + (r.school ? 'Filled in ' + found.school.school + ' under Education.' : '')];
    if (!lines[0].trim()) lines[0] = 'Everything in that file is already here.';
    if (r.kept.length) lines.push('Kept what you had typed where the file differs: ' + r.kept.join('; ') + '.');
    const edu = ['degree', 'major', 'gradYear'].filter(k => !(data.profile[k] || '').trim()).map(k => J.BY_KEY[k].label.toLowerCase());
    if (edu.length) lines.push('Education still needs: ' + edu.join(', ') + '.');
    lines.push('Check each job below. Anything the file did not say is listed under its name.');
    out.textContent = lines.join('\n');
    if (r.kept.some(k => !/: end date$/.test(k))) {
      const b = el('button', { textContent: 'Use the file\'s wording instead' });
      b.addEventListener('click', async () => {
        const n = JobarrHistory.merge(data, found, true).replaced || 0;
        clearTimeout(timer);
        await J.save(data);
        jobs();
        out.textContent = 'Replaced ' + n + (n === 1 ? ' entry' : ' entries') + ' with the wording from your file.';
      });
      out.append(el('div', { className: 'row' }, [b]));
    }
  });
  for (const [key, parse, one, many] of [['skills', J.parseSkills, 'skill', 'skills'], ['sites', J.parseSites, 'website', 'websites']]) {
    const box = $('#' + key + 'Text'), out = $('#' + key + 'Result');
    box.value = data[key].join('\n');
    box.addEventListener('input', () => { data[key] = parse(box.value); save(); });
    $('#' + key + 'File').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f) return;
      const found = parse(await f.text()), was = data[key].length;
      e.target.value = '';
      data[key] = parse(found.concat(data[key]).join('\n')); // the newest file leads
      if (key === 'sites') found.forEach(u => { const k = /linkedin\.com\/in\//i.test(u) ? 'linkedin' : /github\.com\/[^/]+\/?$/i.test(u) ? 'github' : ''; if (k && !(data.profile[k] || '').trim()) data.profile[k] = u; });
      box.value = data[key].join('\n');
      clearTimeout(timer);
      await J.save(data);
      if (key === 'sites') renderDetails();
      const n = data[key].length - was;
      out.textContent = !found.length ? 'No ' + many + ' found in that file.' : n ? 'Added ' + n + ' ' + (n === 1 ? one : many) + '. You have ' + data[key].length + '.' : 'Everything in that file was already here. It now comes first.';
    });
  }
  $('#addReference').addEventListener('click', () => { data.references.push({}); save(); refs(); });
  renderAnswers();
  renderTaught();
  renderProviders();
  fileSlot('resume', 'jobarrResume');
  fileSlot('cover', 'jobarrCover');
  fileSlot('photo', 'jobarrPhoto');
  const driveRefresh = driveCard();
  // Answers Jobarr learns on a form while this page is open must show up here, not be overwritten by it.
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.jobarrDrive) driveRefresh();
    if (c.jobarr && JSON.stringify(c.jobarr.newValue) !== JSON.stringify(data) && document.hidden) location.reload();
  });

  $('#addAnswer').addEventListener('click', () => { data.answers.push({ id: Date.now().toString(36), q: '', a: '' }); renderAnswers(); });

  $('#autoDraft').checked = data.ai.autoDraft;
  $('#autoDraft').addEventListener('change', e => { data.ai.autoDraft = e.target.checked; save(); });

  $('#showPanel').checked = data.showPanel;
  $('#showPanel').addEventListener('change', e => { data.showPanel = e.target.checked; save(); });
  $('#autoFill').checked = data.autoFill !== false;
  $('#autoFill').addEventListener('change', e => { data.autoFill = e.target.checked; save(); });
  $('#tickAll').checked = !!data.tickAll;
  $('#tickAll').addEventListener('change', e => { data.tickAll = e.target.checked; save(); });
  $('#autoNext').checked = !!data.autoNext;
  $('#autoNext').addEventListener('change', e => { data.autoNext = e.target.checked; save(); });
  $('#autoSubmit').checked = !!data.autoSubmit;
  $('#autoSubmit').addEventListener('change', e => { if (e.target.checked && !confirm('Jobarr will press Submit by itself when a page is completely filled. A submitted application cannot be taken back. Turn this on?')) { e.target.checked = false; return; } data.autoSubmit = e.target.checked; save(); });
  const all = { origins: ['<all_urls>'] };
  $('#frames').checked = await chrome.permissions.contains(all);
  $('#frames').addEventListener('change', async e => {
    if (e.target.checked) e.target.checked = await chrome.permissions.request(all);
    else await chrome.permissions.remove(all);
  });
  // The sections above are built after the page loads, so jump to the linked one now.
  if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }

  $('#export').addEventListener('click', () => {
    const copy = JSON.parse(JSON.stringify(data));
    copy.ai.keys = { gemini: '', openai: '', claude: '' };
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' })), download: 'jobarr-backup.json' });
    a.click();
  });
  $('#import').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const inc = J.withDefaults(JSON.parse(await f.text()));
      if (!confirm('Replace what is saved here with this backup? Your AI keys are kept.')) return;
      inc.ai.keys = data.ai.keys;
      await J.save(inc);
      location.reload();
    } catch (err) {
      alert('That file is not a Jobarr backup.');
    }
  });
}

init();
