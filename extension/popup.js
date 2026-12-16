const J = self.Jobarr;
const $ = s => document.querySelector(s);

function show(lines, list) {
  const root = $('#result');
  root.textContent = '';
  lines.forEach(l => root.appendChild(Object.assign(document.createElement('div'), { textContent: l })));
  if (list && list.length) {
    const ul = document.createElement('ul');
    list.slice(0, 7).forEach(t => ul.appendChild(Object.assign(document.createElement('li'), { textContent: t.length > 70 ? t.slice(0, 70) + '…' : t })));
    root.appendChild(ul);
  }
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function init() {
  const data = await J.load();
  const empty = !data.profile.firstName && !data.profile.email;
  $('#setup').hidden = !empty;
  $('#autoDraft').checked = data.ai.autoDraft;
  $('#autoDraft').addEventListener('change', async e => {
    const d = await J.load();
    d.ai.autoDraft = e.target.checked;
    await J.save(d);
  });

  const job = (await chrome.storage.local.get('jobarrJob')).jobarrJob || {};
  $('#job').value = job.text || '';
  $('#jobBox').open = !!job.text;
  $('#job').addEventListener('input', () => chrome.storage.local.set({ jobarrJob: { text: $('#job').value } }));
  $('#clearJob').addEventListener('click', () => { $('#job').value = ''; chrome.storage.local.remove('jobarrJob'); });

  const dr = (await chrome.storage.local.get('jobarrDrive')).jobarrDrive || {};
  if (dr.on && (dr.needsSignIn || dr.conflict || dr.error)) {
    $('#drive').hidden = false;
    $('#drive').textContent = 'Google Drive backup needs you. ';
    const a = Object.assign(document.createElement('a'), { href: '#', textContent: 'Open backup settings' });
    a.addEventListener('click', e => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('options.html#backup') }); });
    $('#drive').appendChild(a);
  }

  const all = { origins: ['<all_urls>'] };
  $('#everywhere').hidden = !data.showPanel || await chrome.permissions.contains(all);
  $('#everywhere').addEventListener('click', async () => {
    if (!await chrome.permissions.request(all)) return;
    $('#everywhere').hidden = true;
    show(['Done. Jobarr now shows up by itself on application pages. Refresh any that are already open.']);
  });

  $('#open').addEventListener('click', () => chrome.runtime.openOptionsPage());

  let filling = false;
  const face = () => { $('#fill').textContent = filling ? 'Stop' : 'Fill this page'; $('#fill').classList.toggle('stop', filling); };
  $('#fill').addEventListener('click', async () => {
    const tab = await activeTab();
    if (filling) { show(['Stopping…']); chrome.runtime.sendMessage({ type: 'jobarr-stop', tabId: tab.id }); return; }
    filling = true;
    face();
    show(['Filling…']);
    const r = await chrome.runtime.sendMessage({ type: 'jobarr-run', tabId: tab.id, autoDraft: $('#autoDraft').checked });
    filling = false;
    face();
    if (!r || !r.ok) { show(['Jobarr cannot run on this page.']); return; }
    if (r.stopped) { show(['Stopped. Filled ' + r.filled + (r.filled === 1 ? ' field' : ' fields') + ' and left the rest alone.']); return; }
    const lines = ['Filled ' + r.filled + (r.filled === 1 ? ' field.' : ' fields.') + (r.already ? ' ' + r.already + ' already had something.' : '')];
    if (r.questions) lines.push(r.questions + ' open ' + (r.questions === 1 ? 'question' : 'questions') + ($('#autoDraft').checked ? ': writing now on the page.' : ': press "Write all essay answers", or "Write it for me" under each one.'));
    if (r.choices) lines.push('Working out ' + r.choices + ' more ' + (r.choices === 1 ? 'field' : 'fields') + ' on the page now. Where it is unsure, pick one of its suggestions.');
    if (r.missing.length) lines.push('Not in your details yet: ' + r.missing.join(', ') + '.');
    if (r.unknown.length) lines.push('Did not know these. Fill them in, then press "Remember what I typed":');
    if (r.agreed) lines.splice(1, 0, 'Ticked ' + r.agreed + (r.agreed === 1 ? ' agreement' : ' agreements') + ' you taught.');
    if (r.yours.length) lines.splice(lines.length - (r.unknown.length ? 1 : 0), 0, 'Consent and signature fields are left for you (' + r.yours.length + ').');
    if (!r.unknown.length && !r.filled && !r.questions && !r.choices && !r.already) lines.push('No form fields found here. If the form is inside a frame, turn on embedded forms in My details > More.');
    show(lines, r.unknown);
    // Turns the page's new questions into blank entries you answer once on the settings page.
    $('#addFields').hidden = !r.unknown.length;
    $('#addFields').onclick = async () => {
      const d = await J.load();
      const have = new Set(d.answers.map(a => (a.q || '').toLowerCase()));
      r.unknown.forEach((q, i) => { if (!have.has(q.toLowerCase())) { have.add(q.toLowerCase()); d.answers.push({ id: Date.now().toString(36) + i, q, a: '' }); } });
      await J.save(d);
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html#answers') });
    };
  });

  $('#teach').addEventListener('click', async () => {
    const tab = await activeTab();
    const r = await chrome.runtime.sendMessage({ type: 'jobarr-teach', tabId: tab.id });
    if (!r || !r.ok) { show(['Jobarr cannot run on this page.']); return; }
    window.close();
  });

  $('#writeAll').addEventListener('click', async () => {
    const tab = await activeTab();
    const r = await chrome.runtime.sendMessage({ type: 'jobarr-write-all', tabId: tab.id });
    $('#addFields').hidden = true;
    if (!r || !r.ok) { show(['Jobarr cannot run on this page.']); return; }
    show([r.writing ? 'Writing ' + r.writing + (r.writing === 1 ? ' answer' : ' answers together') + ' on the page now.' : r.kept ? 'Every essay box already has an answer.' : 'No essay questions found on this page.',
      r.choices ? 'Also working on ' + r.choices + ' multiple-choice ' + (r.choices === 1 ? 'question.' : 'questions.') : '',
      r.kept ? r.kept + ' with your own text left alone. Clear a box to have it written.' : ''].filter(Boolean));
  });

  $('#remember').addEventListener('click', async () => {
    const tab = await activeTab();
    const r = await chrome.runtime.sendMessage({ type: 'jobarr-remember', tabId: tab.id });
    if (!r || !r.ok) { show(['Jobarr cannot run on this page.']); return; }
    show([r.remembered ? 'Saved ' + r.remembered + (r.remembered === 1 ? ' answer.' : ' answers.') + ' Next time they fill in on their own.' : 'Nothing new to save on this page.']);
  });
}

init();
