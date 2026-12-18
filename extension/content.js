// Runs inside the job application page when you ask Jobarr to fill it.
// It never clicks Submit, never ticks consent boxes, and never touches password fields.
(() => {
  if (window.__jobarr) return;
  const J = self.Jobarr;
  // Buttons and notes left by an older copy of Jobarr no longer work after a reload.
  document.querySelectorAll('.jobarr-bar, .jobarr-toast, jobarr-stop').forEach(n => n.remove());

  const STOP = new Set('a an the to of you your are do does did is in for and or please we our this that with have has will be at on it us if any as can would'.split(' '));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---------- stopping ----------

  // Everything Jobarr does by itself on a page is tracked here, so one Stop ends all of it. Each step looks at halt.on before it goes on.
  const busy = new Set();
  let halt;
  const fresh = () => { halt = { on: false }; halt.wait = new Promise(ok => { halt.go = ok; }); };
  fresh();
  const STOPPED = 'Stopped before this one.';
  function track(p) {
    const q = Promise.resolve(p).catch(() => {}).then(() => { busy.delete(q); if (!busy.size) fresh(); stopButton(); });
    busy.add(q);
    stopButton();
    return p;
  }
  let follow = false; // see lookAgain
  function stop() {
    follow = false;
    if (!busy.size || halt.on) return false;
    halt.on = true;
    halt.go();
    stopButton();
    return true;
  }
  // Waits for a stop to finish before anything new starts.
  const ready = async () => { while (halt.on) await Promise.all([...busy]); };
  const askAI = msg => Promise.race([send(msg), halt.wait.then(() => ({ ok: false, stopped: true, error: 'Stopped.' }))]);

  // The button sits at the top of the page. A form inside another page asks the outer page to show it, where it can always be seen.
  let stopHost = null, stopTimer = 0, told = false, outer = false;
  const inner = new Set();
  function stopButton() {
    const on = busy.size > 0;
    if (window !== window.top && told !== on) {
      told = on;
      send({ type: 'jobarr-busy', on }).then(r => { outer = !!(r && r.shown); if (outer && stopHost) { stopHost.remove(); stopHost = null; } });
    }
    const any = on || inner.size > 0;
    if (window.__jobarrBusy) window.__jobarrBusy(any, halt.on);
    if (!any) { clearTimeout(stopTimer); stopTimer = 0; if (stopHost) { stopHost.remove(); stopHost = null; } return; }
    if (stopHost) { if (halt.on) { const b = stopHost.button; b.textContent = 'Stopping\u2026'; b.disabled = true; } return; }
    if (!stopTimer) stopTimer = setTimeout(() => { stopTimer = 0; if ((busy.size || inner.size) && !outer) showStop(); }, 250);
  }
  function showStop() {
    const host = document.createElement('jobarr-stop'), root = host.attachShadow({ mode: 'closed' }), sheet = new CSSStyleSheet();
    sheet.replaceSync(`button { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 2147483647; min-height: 44px; padding: 8px 22px; border: 2px solid #fff; border-radius: 22px; background: #a3261b; color: #fff; font: 600 15px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; cursor: pointer; box-shadow: 0 6px 22px rgba(0,0,0,.35); }
      button:hover { background: #8a1d14; } button:focus-visible { outline: 3px solid #e08a00; outline-offset: 2px; } button:disabled { opacity: .75; cursor: default; }`);
    root.adoptedStyleSheets = [sheet];
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Stop Jobarr';
    b.title = 'Stops filling and writing. What is already filled stays.';
    b.addEventListener('click', e => { if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation(); stop(); inner.clear(); send({ type: 'jobarr-stop' }); stopButton(); });
    root.appendChild(b);
    host.button = b;
    stopHost = host;
    const inside = popup();
    if (inside) { host.popover = 'manual'; host.style.cssText = 'position:fixed;inset:0 0 auto 0;margin:0;padding:0;border:0;width:100%;height:0;overflow:visible;background:transparent;'; }
    (inside || document.documentElement).appendChild(host);
    if (inside) host.showPopover();
  }
  addEventListener('keydown', e => { if (e.isTrusted && e.key === 'Escape' && (stop() || inner.size)) { inner.clear(); send({ type: 'jobarr-stop' }); stopButton(); } }, true);
  if (window !== window.top) addEventListener('pagehide', () => { if (told) send({ type: 'jobarr-busy', on: false }); });
  try { chrome.runtime.onMessage.addListener((m, from, reply) => {
    if (m && m.type === 'jobarr-halt') stop();
    if (m && m.type === 'jobarr-busy' && window === window.top) { if (m.on) inner.add(m.frameId); else inner.delete(m.frameId); stopButton(); reply({ shown: true }); }
  }); } catch (e) { /* Jobarr was reloaded */ }
  const norm = s => (s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-\[\]\.\/]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const clean = s => (s || '').replace(/\(\s*(required|optional)\s*\)/ig, '').replace(/[*✱]/g, '').replace(/\s+/g, ' ').trim();
  // Crude stemming so "leaving" and "leave" count as the same word.
  const stem = t => t.length > 4 ? t.replace(/(ing|ed|es|s|e)$/, '') : t;
  const tokens = s => norm(s).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(t => t && !STOP.has(t)).map(stem);
  const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function similarity(a, b) {
    const A = new Set(tokens(a)), B = new Set(tokens(b));
    if (!A.size || !B.size) return 0;
    let both = 0;
    A.forEach(t => { if (B.has(t)) both++; });
    return both / (A.size + B.size - both);
  }

  function findSaved(data, label) {
    let best = null, score = 0;
    for (const a of data.answers) {
      if (!a.q || !a.a) continue;
      const s = similarity(label, a.q);
      if (s > score) { score = s; best = a; }
    }
    if (!best) return '';
    const short = Math.min(tokens(label).length, tokens(best.q).length) <= 2;
    // A long answer has to fit the question closely. A short fact can match more loosely.
    return score >= (short ? 1 : best.a.length > 80 ? 0.75 : 0.6) ? best.a : '';
  }

  // Says why two written answers are too alike, or '' when they are different enough.
  function tooAlike(a, b, ignore) {
    const words = t => norm(t).replace(/[^a-z0-9' ]/g, ' ').split(' ').filter(Boolean);
    const A = words(a), B = words(b);
    if (A.length < 8 || B.length < 8) return '';
    if (A.slice(0, 4).join(' ') === B.slice(0, 4).join(' ')) return 'it opens the same way as another answer';
    const runs = (w, n) => new Set(w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(' ')));
    const b7 = runs(B, 7);
    if ([...runs(A, 7)].some(x => b7.has(x))) return 'it repeats a sentence from another answer';
    const skip = new Set(tokens(ignore || ''));
    const own = t => tokens(t).filter(x => x.length > 3 && !skip.has(x));
    const ta = own(a), tb = own(b), sa = new Set(ta), sb = new Set(tb);
    const both = [...sa].filter(x => sb.has(x)).length;
    if (both >= 6 && both / Math.min(sa.size, sb.size) >= 0.4) return 'it says nearly the same thing as another answer';
    const b2 = runs(tb, 2);
    if ([...runs(ta, 2)].filter(x => b2.has(x)).length >= 2) return 'it retells the same example as another answer';
    return '';
  }

  function upsertAnswer(data, q, a) {
    const hit = data.answers.find(x => norm(x.q) === norm(q) || similarity(x.q, q) >= 0.9);
    if (hit) { hit.a = a; return; }
    data.answers.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), q, a });
  }

  // ---------- finding the question a field is asking ----------

  const CONTROLS = 'input, select, textarea, button, script, style, .jobarr-bar';

  function textWithout(node, extraSelector) {
    const c = node.cloneNode(true);
    c.querySelectorAll(CONTROLS + (extraSelector ? ', ' + extraSelector : '')).forEach(n => n.remove());
    return c.textContent || '';
  }

  // A true pop-up window, such as LinkedIn's Easy Apply. While one is open the browser blocks everything outside it,
  // so only its own fields count, and anything Jobarr shows has to sit inside it.
  const popup = () => [...document.querySelectorAll('dialog[open]')].filter(d => d.matches(':modal')).pop() || null;
  const reachable = el => { const d = popup(); return !d || d.contains(el); };

  function isVisible(el) {
    if (!reachable(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  function nearbyText(el) {
    let p = el.parentElement;
    for (let i = 0; p && i < 4; i++, p = p.parentElement) {
      const others = [...p.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(o => !o.closest('.jobarr-bar')).filter(o => o !== el);
      if (others.length) break;
      const t = clean(textWithout(p));
      if (t.length >= 2 && t.length <= 300) return t;
    }
    return '';
  }

  // "Month" and "Year" boxes say nothing alone. The caption around them does: "From", "To", "Start date".
  const DATE_BIT = /^(month|day|year|m{1,2}|d{1,2}|y{2,4})$/i;
  // The words a person can see. Workday hides "current value is MM/YYYY, use right and left arrows…" beside every date,
  // and reading that instead of the caption made "From" and "To" look the same.
  function shownText(node) {
    const out = [], walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const p = walk.currentNode.parentElement;
      if (!p || p.closest('[hidden], [aria-hidden=true], script, style, select, textarea, button, .jobarr-bar')) continue;
      const r = p.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) out.push(walk.currentNode.data);
    }
    return out.join(' ');
  }
  // Failing a caption, the box's own id often says which date it is: "workExperience-4--startDate-dateSectionMonth-input".
  function dateFromId(el) {
    const id = el.id + ' ' + (el.name || '');
    return /start_?-?date|from_?-?date|firstYear|date_?-?from/i.test(id) ? 'From' : /end_?-?date|to_?-?date|lastYear|date_?-?to\b/i.test(id) ? 'To' : '';
  }
  function dateCaption(el) {
    for (let p = el.parentElement, i = 0; p && i < 8; i++, p = p.parentElement) {
      if ([...p.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(o => !o.closest('.jobarr-bar')).length > 3) return '';
      const t = clean(shownText(p).replace(/\b(MM|DD|YYYY|\d+)\b|[\/]/g, ' '));
      if (/[a-z]/i.test(t) && !DATE_BIT.test(t)) return t.length <= 60 ? t : '';
    }
    return '';
  }
  // "Type" and "Number" say nothing alone. The heading of their own block does: "Phones (1)", "Addresses (1)".
  function boxGroup(el) {
    for (let p = el.parentElement, i = 0; p && i < 8; i++, p = p.parentElement) {
      if (p.querySelectorAll('input:not([type=hidden]), select, textarea').length > 24) return '';
      const m = /^\W*(phone|telephone|address)(e?s| numbers?)?\b/i.exec(shownText(p).trim());
      if (m) return /^a/i.test(m[1]) ? 'Address' : 'Phone';
    }
    return '';
  }
  function labelOf(el) {
    const t = plainLabel(el);
    if (/^(type|number)$/i.test(t)) { const of = boxGroup(el); return of ? of + ' ' + t.toLowerCase() : t; }
    if (!/^(input|select)$/i.test(el.tagName) || !DATE_BIT.test(t)) return t;
    const about = dateCaption(el) || dateFromId(el);
    return about ? about + ' ' + t : t;
  }
  // Workday names every dropdown after what it shows, "Select One Required", and puts the real question above it.
  const noTail = t => clean(t).replace(/\s*\b(please )?(select one|select an option|make a selection)\W*(required)?\W*$/i, '').trim();
  function questionAbove(el) {
    const fs = el.closest('fieldset'), lg = fs && fs.querySelector('legend');
    const inside = p => [...p.querySelectorAll('input:not([type=hidden]), select, textarea, [aria-haspopup=listbox]')].filter(o => o !== el && !o.closest('.jobarr-bar') && isVisible(o));
    if (lg && !inside(fs).length && clean(shownText(lg))) return clean(shownText(lg)).slice(0, 500);
    for (let p = el.parentElement, i = 0; p && p !== document.body && i < 9; i++, p = p.parentElement) {
      if (inside(p).length) break;
      const t = clean(shownText(p));
      if (t.length >= 2) return t.slice(0, 500);
    }
    return '';
  }
  function plainLabel(el) {
    const t = rawLabel(el);
    if (/^(input|select|textarea)$/i.test(el.tagName)) return t;
    const own = noTail(t);
    return (own && !/^required$/i.test(own) && !PLACEHOLDER.test(own) && own.replace(/\W*\brequired\W*$/i, '') !== clean(el.textContent) ? own : questionAbove(el)) || own;
  }
  function rawLabel(el) {
    const doc = el.ownerDocument;
    let t = '';
    const lb = el.getAttribute('aria-labelledby');
    if (lb) t = lb.split(/\s+/).map(id => (doc.getElementById(id) || {}).textContent || '').join(' ');
    if (!clean(t) && el.id) {
      const l = doc.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) t = textWithout(l);
    }
    if (!clean(t)) { const l = el.closest('label'); if (l) t = textWithout(l); }
    if (!clean(t)) t = el.getAttribute('aria-label') || '';
    if (!clean(t)) t = nearbyText(el);
    if (!clean(t)) t = el.getAttribute('title') || el.getAttribute('placeholder') || '';
    return clean(t);
  }

  function optionLabel(r) {
    const doc = r.ownerDocument;
    let t = '';
    if (r.id) { const l = doc.querySelector('label[for="' + CSS.escape(r.id) + '"]'); if (l) t = textWithout(l); }
    if (!clean(t)) { const l = r.closest('label'); if (l) t = textWithout(l); }
    if (!clean(t)) t = r.getAttribute('aria-label') || r.value || '';
    return clean(t);
  }

  function groupQuestion(radios) {
    const first = radios[0], doc = first.ownerDocument;
    const fs = first.closest('fieldset');
    if (fs) { const lg = fs.querySelector('legend'); if (lg && clean(lg.textContent)) return clean(lg.textContent); }
    // No legend: use the group's own heading, not the long explanation under it, which can mention other questions.
    if (fs && ![...fs.querySelectorAll('input:not([type=hidden]), select, textarea')].some(o => !radios.includes(o) && !o.closest('.jobarr-bar'))) {
      const own = [...fs.querySelectorAll('label')].find(l => !radios.some(r => l.contains(r) || (r.id && l.htmlFor === r.id)) && (l.compareDocumentPosition(first) & 4) && clean(textWithout(l)));
      if (own) return clean(textWithout(own)).slice(0, 300);
    }
    const rg = first.closest('[role=radiogroup], [role=group]');
    if (rg) {
      const lb = rg.getAttribute('aria-labelledby');
      const t = lb ? lb.split(/\s+/).map(id => (doc.getElementById(id) || {}).textContent || '').join(' ') : rg.getAttribute('aria-label');
      if (clean(t)) return clean(t);
    }
    let p = first.parentElement;
    while (p && !radios.every(r => p.contains(r))) p = p.parentElement;
    const optionLabels = radios.map(r => r.id ? 'label[for="' + CSS.escape(r.id) + '"]' : '').filter(Boolean).join(', ');
    for (let i = 0; p && i < 7; i++, p = p.parentElement) {
      const others = [...p.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(o => !o.closest('.jobarr-bar')).filter(o => !radios.includes(o));
      if (others.length) break;
      const c = p.cloneNode(true);
      c.querySelectorAll(CONTROLS).forEach(n => { const l = n.closest('label'); (l || n).remove(); });
      if (optionLabels) c.querySelectorAll(optionLabels).forEach(n => n.remove());
      const t = clean(c.textContent);
      if (t.length >= 2) return t.slice(0, 300);
    }
    return '';
  }

  // Radio buttons that belong together. Many sites leave out the shared name, so fall back to
  // the nearest wrapper that holds more than one.
  function radioGroup(el, all) {
    if (el.name) return all.filter(r => r.type === 'radio' && r.name === el.name && r.form === el.form);
    let p = el.parentElement;
    for (let i = 0; p && i < 6; i++, p = p.parentElement) {
      const inside = [...p.querySelectorAll('input[type=radio]')].filter(r => !r.name);
      if (inside.length > 1) return inside;
    }
    return [el];
  }

  // Everything written around an upload box, so "Resume" is found even when it is not a real label.
  // The heading a control sits under, such as "Add Resume". It may be a real heading, a label, or bold text in the block before.
  const REAL_HEAD = 'h1, h2, h3, h4, h5, h6, legend, [role=heading]';
  const HEADS_NEAR = 'h1, h2, h3, h4, h5, h6, legend, [role=heading], label, strong, b, [class*=heading], [class*=title], [class*=header], [class*=label]';
  function headingOf(el) {
    const holds = n => n.matches('input:not([type=hidden]), select, textarea') || n.querySelector('input:not([type=hidden]), select, textarea');
    for (let q = el, i = 0; q && q !== document.body && i < 8; i++, q = q.parentElement) {
      for (let b = q.previousElementSibling, k = 0; b && k < 4; k++, b = b.previousElementSibling) {
        if (b.closest('.jobarr-bar') || /^(script|style|br|hr)$/i.test(b.tagName)) { k--; continue; }
        if (holds(b)) return ''; // that block is another question
        const real = b.matches(REAL_HEAD) ? b : b.querySelector(REAL_HEAD);
        if (real) { const t = clean(real.textContent); return t.length <= 80 ? t : ''; }
        // a label or bold line only counts when it names the file
        const t = clean((b.matches(HEADS_NEAR) ? b : b.querySelector(HEADS_NEAR) || b).textContent);
        if (t && t.length <= 80 && /resume|résumé|\bcv\b|cover\s*letter/i.test(t)) return t;
      }
      // the words of the block itself, before the control ("Add Resume*  [Select]")
      const p = q.parentElement;
      if (p && p !== document.body && !holds(p)) { const own = clean(textWithout(p)).slice(0, 80); if (/resume|résumé|\bcv\b|cover\s*letter/i.test(own)) return own; }
    }
    return '';
  }
  // Some forms keep the upload behind a "Select" or "Add Cover Letter" button. These are those buttons, and what each is for.
  const uploadFor = new WeakMap();
  const FOR_COVER = /cover\s*letter/i, FOR_RESUME = /\b(resume|résumé|cv)\b/i;
  function uploadMenus() {
    const found = [...document.querySelectorAll('button, [role=button], [role=combobox], [aria-haspopup], a[class*=button], a[class*=btn], a[class*=dropdown], [class*=dropdown-toggle]')];
    return found.filter(b => !found.some(o => o !== b && b.contains(o))).map(b => {
      if (/^(input|select|textarea)$/i.test(b.tagName) || b.closest('.jobarr-bar') || !reachable(b) || !isVisible(b) || b.disabled) return null;
      const t = clean(b.textContent).replace(/[^\w ]/g, '').trim();
      if (!t || t.length > 40 || /remove|delete|preview|view|edit|download|linkedin|dropbox|indeed|google|drive/i.test(t)) return null;
      if (/^(add|attach|upload|select|choose)\b/i.test(t) && (FOR_COVER.test(t) || FOR_RESUME.test(t))) return { b, what: FOR_COVER.test(t) ? 'cover letter' : 'resume' };
      if (!/^(select|choose|add|attach|upload|browse)( a| your)?( file| one| option)?$/i.test(t)) return null;
      const h = headingOf(b) + ' ' + (labelOf(b) || '');
      return FOR_COVER.test(h) ? { b, what: 'cover letter' } : FOR_RESUME.test(h) ? { b, what: 'resume' } : null;
    }).filter(Boolean);
  }
  // Opens each one, so the upload box inside can be found. Returns the ones it opened.
  async function openUploads() {
    const opened = [];
    for (const { b, what } of uploadMenus()) {
      if (halt.on) break;
      let near = null;
      for (let p = b.parentElement, i = 0; p && i < 4 && !near; i++, p = p.parentElement) {
        if (p.querySelector('input:not([type=hidden]):not([type=file]), select, textarea')) break;
        near = p.querySelector('input[type=file]');
      }
      if (near) { if (!uploadFor.has(near)) uploadFor.set(near, what); continue; }
      const had = new Set(document.querySelectorAll('input[type=file]'));
      b.click();
      let fresh = [];
      for (let i = 0; i < 8 && !fresh.length; i++) { await sleep(150); fresh = [...document.querySelectorAll('input[type=file]')].filter(x => !had.has(x)); }
      fresh.forEach(x => uploadFor.set(x, what));
      opened.push(b);
    }
    return opened;
  }

  function fileContext(el) {
    const parts = [uploadFor.get(el), labelOf(el), el.title, el.name, el.id];
    let p = el.parentElement;
    for (let i = 0; p && i < 5; i++, p = p.parentElement) {
      if ([...p.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(o => !o.closest('.jobarr-bar')).some(o => o !== el)) break;
      const t = clean(textWithout(p));
      if (t.length <= 300) parts.push(t);
    }
    // A bare "Upload" button often sits under a heading such as "Add Resume".
    if (!/resume|\bcv\b|curriculum|cover\s*letter/i.test(parts.filter(Boolean).join(' '))) parts.push(headingOf(el));
    return norm(parts.filter(Boolean).join(' '));
  }

  // ---------- matching a field to your saved details ----------

  // A phone extension is never yours to have filled in: your own number has none. Only a box you taught gets one.
  function isExt(el, label) {
    if (/\btel-extension\b/i.test(el.getAttribute('autocomplete') || '')) return true;
    const l = norm(label).replace(/\b(optional|if (any|applicable))\b/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (l) return /^((country|primary|secondary|alternate|main|your|day ?time|evening|phone|telephone|tele|mobile|cell|cellular|home|work|business|office|contact|device|number|no) )*(extension|extn|ext)( (number|no))?$/.test(l);
    return /(phone|tel|mobile|cell).*(extension|extn|[-_.]ext|Ext)$/.test(el.id || el.name || '');
  }

  function matchRule(el, label, hint) {
    if (isExt(el, label || '')) return null;
    const ac = ((el.getAttribute && el.getAttribute('autocomplete')) || '').toLowerCase().split(/\s+/);
    let f = J.MATCH.find(f => f.ac && f.ac.some(a => ac.includes(a)));
    if (f) return f;
    if (el.type === 'email') return J.BY_KEY.email;
    if (el.type === 'tel') return J.BY_KEY.phone;
    const l = norm(label);
    if (l) { f = J.MATCH.find(f => f.rx.test(l)); if (f) return f; }
    if (hint && !looksLikeQuestion(label)) f = J.MATCH.find(f => f.rx.test(hint));
    return f || null;
  }

  function looksLikeQuestion(label) {
    return /\?\s*$/.test(label) || label.length > 60 || /^(why|what|how|describe|tell|explain|share|please (describe|tell|explain|share)|anything)\b/i.test(label);
  }

  const US = ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'america'];
  const STATES = { alabama: 'al', alaska: 'ak', arizona: 'az', arkansas: 'ar', california: 'ca', colorado: 'co', connecticut: 'ct', delaware: 'de', florida: 'fl', georgia: 'ga', hawaii: 'hi', idaho: 'id', illinois: 'il', indiana: 'in', iowa: 'ia', kansas: 'ks', kentucky: 'ky', louisiana: 'la', maine: 'me', maryland: 'md', massachusetts: 'ma', michigan: 'mi', minnesota: 'mn', mississippi: 'ms', missouri: 'mo', montana: 'mt', nebraska: 'ne', nevada: 'nv', 'new hampshire': 'nh', 'new jersey': 'nj', 'new mexico': 'nm', 'new york': 'ny', 'north carolina': 'nc', 'north dakota': 'nd', ohio: 'oh', oklahoma: 'ok', oregon: 'or', pennsylvania: 'pa', 'rhode island': 'ri', 'south carolina': 'sc', 'south dakota': 'sd', tennessee: 'tn', texas: 'tx', utah: 'ut', vermont: 'vt', virginia: 'va', washington: 'wa', 'west virginia': 'wv', wisconsin: 'wi', wyoming: 'wy', 'district of columbia': 'dc' };

  function synonyms(w, key) {
    if (key === 'country' && US.includes(w)) return US;
    if (key === 'state') {
      if (STATES[w]) return [STATES[w]];
      const full = Object.keys(STATES).find(k => STATES[k] === w);
      if (full) return [full];
    }
    return [];
  }

  const DECLINE = /decline|prefer not|not wish|don.?t wish|choose not|not to (say|answer|disclose|identify|specify|self)|do not want|don.?t want/;

  // Questions that list kinds of work status instead of Yes / No. Never guesses between them.
  let workStatus = '';
  function chooseStatus(options) {
    const T = o => norm(o.text);
    const needs = t => /seeking|\bneed|requir|^no\b|\bnot\b|^none\b/.test(t) && !/not (need|requir)|without/.test(t);
    const find = re => options.find(o => re.test(T(o)) && !needs(T(o)) && !/\bnon\b/.test(T(o))) || null;
    const free = () => find(/any employer|without (visa )?sponsor|not (need|require) .*sponsor/);
    if (/citizen/.test(workStatus)) return find(/citizen/) || free();
    if (/^Permanent/.test(workStatus)) return find(/permanent resident|green card/) || free();
    if (/visa holder/.test(workStatus)) return find(/visa|h ?1 ?b/);
    if (/EAD/.test(workStatus)) return find(/\bead\b|work permit|employment authori/);
    if (/^Need/.test(workStatus)) return options.find(o => needs(T(o))) || null;
    return null;
  }

  // options: [{text, value, ...}]. Returns the option that means `want`, or null.
  function choose(options, want, key) {
    const w = norm(want);
    if (!w || !options.length) return null;
    const T = o => norm(o.text), V = o => norm(o.value);
    const exact = options.find(o => T(o) === w);
    if (exact) return exact;
    const words = t => t.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(x => x && !/^(of|and|the|in|at|for)$/.test(x));
    if (key === 'school') {
      // Another school with a similar name is never close enough.
      const own = words(w).filter(x => !/^(university|college|institute|school|inc)$/.test(x));
      options = options.filter(o => own.every(x => words(T(o)).includes(x)));
      if (!own.length || !options.length) return null;
    }
    if (key === 'major' || key === 'degree') {
      // "Computer Info. Sys." is Computer Information Systems.
      const mine = words(w);
      const short = options.find(o => { const t = words(T(o)); return t.length === mine.length && t.every((x, i) => x === mine[i] || (x.length >= 3 && mine[i].startsWith(x)) || (mine[i].length >= 3 && x.startsWith(mine[i]))); });
      if (short) return short;
    }
    if (['workStatus', 'workAuth', 'sponsorship'].includes(key) && !options.some(o => /^(yes|true)\b/.test(T(o)))) return chooseStatus(options);
    let o = options.find(o => T(o) === w || V(o) === w);
    if (o) return o;
    const alts = synonyms(w, key);
    o = options.find(o => alts.includes(T(o)) || alts.includes(V(o)));
    if (o) return o;
    if (/^(decline|prefer not)/.test(w)) return options.find(o => DECLINE.test(T(o))) || null;
    if (key === 'veteran' && (w === 'yes' || w === 'no')) {
      o = w === 'no'
        ? options.find(o => /\bnot\b.*veteran|^no\b/.test(T(o)) && !DECLINE.test(T(o)))
        : options.find(o => /veteran|^yes\b/.test(T(o)) && !/\bnot\b|^no\b/.test(T(o)) && !DECLINE.test(T(o)));
      return o || null;
    }
    if (w === 'yes' || w === 'no') {
      o = options.find(o => new RegExp('^' + w + '\\b').test(T(o)));
      if (o) return o;
      const tf = w === 'yes' ? ['true', '1'] : ['false', '0'];
      return options.find(o => tf.includes(V(o))) || null;
    }
    if (key === 'degree') {
      // Lists name the same degree many ways: "Bachelors Degree", "BS", "Bachelor of Science (B.S.)".
      const LEVELS = [/high school|\bged\b|diploma/, /associate|\ba\.? ?[as]\b/, /bachelor|\bb\.? ?[as]\b/, /master|\bm\.? ?[as]\b|\bmba\b/, /doctor|ph\.? ?d/];
      const at = LEVELS.findIndex(r => r.test(w)), same = at < 0 ? [] : options.filter(o => LEVELS.findIndex(r => r.test(T(o))) === at);
      const sci = /science|\bb\.? ?s\b/.test(w), arts = /\barts\b|\bb\.? ?a\b/.test(w);
      if (same.length) return (sci && same.find(o => /science|\bb\.? ?s\b/.test(T(o)))) || (arts && same.find(o => /\barts\b|\bb\.? ?a\b/.test(T(o)))) || same.find(o => /^\W*(bachelor|associate|master|doctor)\S*( degree)?\W*$/.test(T(o))) || (same.length === 1 ? same[0] : null);
    }
    const re = new RegExp('\\b' + escapeRe(w) + '\\b');
    o = options.find(o => T(o).startsWith(w + ' ')) || options.find(o => re.test(T(o)));
    if (o) return o;
    let best = null, score = 0;
    for (const c of options) { const s = similarity(c.text, want); if (s > score) { score = s; best = c; } }
    return score >= 0.5 ? best : null;
  }

  // ---------- sections about someone or something else: references, past jobs ----------

  const HEADINGS = 'h1, h2, h3, h4, h5, h6, legend, [role=heading], dt[class*=itle], dt[class*=ection], dt[class*=ead], [class*=SectionTitle], [class*=section-title], [class*=sectionTitle]';
  const NOT_PEOPLE = /reference\s*(number|no\b|id\b|code|#)/;
  const KIND = t => /\breferences?\b/.test(t) && !NOT_PEOPLE.test(t) ? 'reference'
    : /emergency contact|next of kin|spouse|guardian/.test(t) ? 'other'
    : /(employment|work|job|professional|career)\s*(history|experience|background)|(previous|past|current|most recent|last|present)\s*(employer|employment|job|position)|^experience\b/.test(t) ? 'job'
    : /^(your |my )?(education|academic)\b|education(al)? (history|background|details)|^schools?( attended)?$/.test(t) && !/continuing education/.test(t) ? 'school' : '';

  const REF_KEYS = [['relationship', /relation/], ['known', /known|how long/], ['email', /e-?\s*mail/], ['phone', /phone|mobile|\bcell\b/],
    ['company', /company|employer|organi[sz]ation/], ['title', /title|position|occupation|\brole\b/],
    ['firstName', /first|given/], ['lastName', /last|surname|family/], ['name', /\bname\b|^reference( \d)?$/]];
  const JOB_KEYS = [['reason', /reason.*leav|why.*(leave|left)/], ['managerPhone', /phone|contact number/], ['manager', /supervisor|manager('?s)?( name)?$/],
    ['start', /\bstart|^from\b|date from|\bbegan|\bbegin/], ['end', /\bend\b|^to\b|date to\b|\buntil\b/],
    ['duties', /dut(y|ies)|responsibilit|descri(be|ption)|summary|accomplish/], ['state', /\bstate\b|province/], ['country', /\bcountry\b/], ['location', /location|\bcity\b/],
    ['employer', /employer|company|organi[sz]ation/], ['title', /title|position|\brole\b/]];
  const SCHOOL_KEYS = [['gpa', /\bgpa\b|grade point/], ['gradYear', /graduat.*(year|date)|year.*graduat/], ['schoolStart', /\bstart|^from\b|date from|\bbegan|\bbegin/], ['schoolEnd', /\bend\b|^to\b|date to\b|\buntil\b/],
    ['schoolLocation', /location|\bcity\b/], ['major', /\bmajor\b|field of study|discipline|area of study|course of study/], ['degree', /degree|qualification/], ['school', /school|university|college|institution/]];
  const CURRENT = /(current|present)(ly)?\b.*(employ|work|job|position|role|here)|still work|i work here/;

  function keyInSection(kind, el, label) {
    const l = norm(label).replace(/\breferences?\b\s*#?\d?(?=.)/, '').trim() || norm(label);
    if (kind === 'reference') {
      if (el.tagName === 'TEXTAREA' && /\breferences?\b/.test(norm(label))) return 'all';
      if (looksLikeQuestion(label) && !/relation|known/.test(l)) return '';
      return (REF_KEYS.find(k => k[1].test(l)) || [''])[0];
    }
    if (kind === 'school') {
      if (/\bother\b|not listed/.test(l)) return ''; // "Other School" is for when yours is not in the list
      if (/^(checkbox|radio)$/.test(el.type) || looksLikeQuestion(label) || /available|earliest|notice|high school/.test(l)) return '';
      return (SCHOOL_KEYS.find(k => k[1].test(l)) || [''])[0];
    }
    if (kind === 'job') {
      if (/^(checkbox|radio|select-one)$/.test(el.type) && CURRENT.test(l)) return 'current';
      if (el.type === 'checkbox') return '';
      if (/\baddress\b|\bzip\b|postal/.test(l)) return '';
      if (/e-?mail|when (can|could)|available|earliest|notice/.test(l)) return '';
      if (looksLikeQuestion(label) && !JOB_KEYS[0][1].test(l) && el.tagName !== 'TEXTAREA') return '';
      return (JOB_KEYS.find(k => k[1].test(l)) || [''])[0];
    }
    return '';
  }

  // Works out, for each field in page order, which reference or past job it belongs to.
  // Titles that number their entries, such as "Professional Experience (2)", say exactly which job or school a field is for.
  const NUMBERED = /^(.{3,60}?)\s*(?:\(\s*(\d{1,2})\s*\)|(?:#|no\.?)?\s*(\d{1,2}))\s*:?$/i;
  function numberOf(h) {
    const m = NUMBERED.exec(clean(h.textContent));
    const n = m ? +(m[2] || m[3]) : 0;
    return n >= 1 && n <= 20 && KIND(norm(m[1])) ? n : 0;
  }
  function numberedTitles() {
    const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      if (!/\d/.test(walk.currentNode.data)) continue;
      let p = walk.currentNode.parentElement;
      if (!p || p.closest('script, style, option, select, textarea, button, .jobarr-bar')) continue;
      // The number, or the star for "required", can sit in its own tag.
      for (let i = 0; i < 2 && !numberOf(p) && p.parentElement && clean(p.parentElement.textContent).length <= 70; i++) p = p.parentElement;
      if (numberOf(p) && isVisible(p) && !p.querySelector('input, select, textarea') && !out.includes(p)) out.push(p);
    }
    return out;
  }

  function planSections(els) {
    const heads = [...document.querySelectorAll(HEADINGS)].filter(h => isVisible(h) && clean(textWithout(h)) && clean(textWithout(h)).length <= 120);
    numberedTitles().forEach(n => { if (!heads.includes(n)) heads.push(n); });
    heads.sort((a, b) => a === b ? 0 : (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    const plan = new Map(), groups = new Map(), count = { reference: 0, job: 0, school: 0 };
    const doneRadio = new Set();
    // "From", "To" and "I currently work here" are captions inside an entry, not the start of another section.
    const caption = h => {
      const fs = h.closest('legend') && h.closest('fieldset'), t = norm(textWithout(h));
      return !!fs && t.length <= 60 && (CURRENT.test(t) || /^(from|to|start|end|since|until)\b|\bdates?\b/.test(t)) && !KIND(t) && fs.querySelectorAll('input:not([type=hidden]), select, textarea').length <= 6;
    };
    for (let i = heads.length - 1; i >= 0; i--) if (caption(heads[i])) heads.splice(i, 1);
    const headFor = el => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const before = heads.filter(h => p.contains(h) && !h.contains(el) && (h.compareDocumentPosition(el) & 4));
        if (before.length) return before[before.length - 1];
      }
      return null;
    };
    els.sort((a, b) => a === b ? 0 : (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    for (const el of els) {
      const type = (el.type || '').toLowerCase();
      const box = type === 'checkbox' || type === 'radio';
      if (type === 'hidden' || type === 'file' || type === 'password' || (!box && !isVisible(el))) continue;
      let label;
      if (type === 'radio') {
        if (doneRadio.has(el)) continue;
        const rs = radioGroup(el, els);
        rs.forEach(r => doneRadio.add(r));
        label = groupQuestion(rs);
      } else label = type === 'checkbox' ? optionLabel(el) : labelOf(el);
      const own = norm(label + ' ' + (el.name || ''));
      const head = headFor(el);
      const named = !looksLikeQuestion(label) && /\breferences?\b/.test(own) && !NOT_PEOPLE.test(own);
      const kind = named ? 'reference' : head ? KIND(norm(textWithout(head))) : '';
      if (!kind) continue;
      const key = keyInSection(kind, el, label);
      const told = head && !named ? numberOf(head) : 0;
      if (told) count[kind] = Math.max(count[kind] || 0, told);
      if (!key || key === 'all') {
        const g = head && groups.get(head);
        plan.set(el, { kind, key, index: told ? told - 1 : g && kind === 'school' ? g.index : 0, told });
        continue;
      }
      const part = partOf(el, label);
      const numbered = own.match(/reference\s*#?\s*(\d)\b/);
      let index;
      if (told) index = told - 1;
      else if (kind === 'reference' && numbered) index = Math.max(0, numbered[1] - 1);
      else {
        const id = head && !(named && KIND(norm(textWithout(head))) !== 'reference') ? head : kind;
        let g = groups.get(id);
        // The same question again under one heading means the next person or job has started.
        if (!g || g.seen.has(key + part)) { g = { index: count[kind]++, seen: new Set() }; groups.set(id, g); }
        g.seen.add(key + part);
        index = g.index;
      }
      plan.set(el, { kind, key, index, part, told });
    }
    return plan;
  }

  // Which piece of a split date a box holds. One label often covers all three: "Start Date (Month / Day / Year)".
  function partOf(el, label) {
    const find = t => { const hit = ['month', 'day', 'year'].filter(p => new RegExp('\\b' + p + '\\b').test(norm(t))); return hit.length === 1 ? hit[0] : ''; };
    const own = find(label) || find(el.getAttribute('aria-label')) || find(el.getAttribute('title')) || find(el.getAttribute('placeholder')) || find(el.name) || find(el.id);
    if (own || el.tagName !== 'SELECT') return own;
    const o = [...el.options].map(x => norm(x.text)).filter(t => /^[a-z0-9]+$/.test(t));
    if (o.filter(t => /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/.test(t)).length === 12) return 'month';
    const n = o.map(Number).filter(x => x > 0);
    return n.length >= 28 && Math.max(...n) === 31 ? 'day' : n.length && Math.min(...n) > 1900 ? 'year' : '';
  }

  // Every dropdown made from a button or link, filled or not, so no entry is miscounted once it has an answer.
  function allMenus() {
    const m = menuButtons();
    document.querySelectorAll('[role=combobox], [aria-haspopup=listbox]').forEach(b => {
      if (!/^(input|select|textarea)$/i.test(b.tagName) && !b.closest('.jobarr-bar') && !isTagBox(b) && isVisible(b) && !/resume|résumé|\bcv\b|cover\s*letter/i.test(headingOf(b) + ' ' + (labelOf(b) || '')) && !m.some(x => x === b || x.contains(b) || b.contains(x))) m.push(b);
    });
    return m;
  }

  // True when a field belongs to a section Jobarr fills from your lists. Other questions near "Education" are ordinary ones.
  function taken(plan, el) {
    const c = plan.get(el);
    return !!c && c.kind !== 'school';
  }

  function dateText(el, iso, part) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    const [, y, mo, d] = m;
    if (part === 'year') return y;
    if (part === 'day') { const o = el.tagName === 'SELECT' && [...el.options].find(x => +clean(x.text) === +d); return o ? clean(o.text) : d; }
    if (part === 'month') {
      if (el.tagName !== 'SELECT') return mo;
      const long = new Date(+y, mo - 1, 1).toLocaleString('en-US', { month: 'long' });
      const o = [...el.options].find(x => norm(x.text).slice(0, 3) === long.slice(0, 3).toLowerCase() || +clean(x.text) === +mo);
      return o ? clean(o.text) : long;
    }
    if (el.type === 'date') return iso;
    if (el.type === 'month') return y + '-' + mo;
    const ph = (el.placeholder || '').toLowerCase();
    if (/^y{4}$/.test(ph)) return y;
    if (/^y{4}-m/.test(ph)) return iso;
    if (/^m{1,2}\s*\/\s*y/.test(ph) || el.maxLength === 7) return mo + '/' + y;
    return mo + '/' + d + '/' + y;
  }

  function jobsOf(data) {
    if (data.jobs.length) return data.jobs;
    const p = data.profile;
    return p.currentTitle || p.currentCompany ? [{ title: p.currentTitle, employer: p.currentCompany }] : [];
  }

  // Places people write without their state. Only ones that mean a single place.
  const AREAS = { chicagoland: 'illinois', chicago: 'illinois', naperville: 'illinois', 'bay area': 'california', 'silicon valley': 'california', 'san francisco': 'california', 'san jose': 'california', 'palo alto': 'california', 'los angeles': 'california', 'san diego': 'california', sacramento: 'california',
    'new york city': 'new york', nyc: 'new york', manhattan: 'new york', brooklyn: 'new york', 'long island': 'new york', seattle: 'washington', 'puget sound': 'washington', boston: 'massachusetts', philadelphia: 'pennsylvania', pittsburgh: 'pennsylvania', atlanta: 'georgia', miami: 'florida', orlando: 'florida', tampa: 'florida', jacksonville: 'florida',
    dallas: 'texas', dfw: 'texas', houston: 'texas', austin: 'texas', 'san antonio': 'texas', denver: 'colorado', boulder: 'colorado', phoenix: 'arizona', tucson: 'arizona', 'las vegas': 'nevada', 'salt lake city': 'utah', minneapolis: 'minnesota', 'twin cities': 'minnesota', milwaukee: 'wisconsin', detroit: 'michigan', 'ann arbor': 'michigan',
    cleveland: 'ohio', cincinnati: 'ohio', indianapolis: 'indiana', nashville: 'tennessee', memphis: 'tennessee', 'new orleans': 'louisiana', charlotte: 'north carolina', raleigh: 'north carolina', 'research triangle': 'north carolina', baltimore: 'maryland', 'st louis': 'missouri', omaha: 'nebraska', 'oklahoma city': 'oklahoma', tulsa: 'oklahoma', albuquerque: 'new mexico', honolulu: 'hawaii' };
  const ABROAD = ['canada', 'united kingdom', 'uk', 'england', 'scotland', 'ireland', 'india', 'australia', 'new zealand', 'germany', 'france', 'spain', 'italy', 'netherlands', 'israel', 'mexico', 'brazil', 'singapore', 'japan', 'china', 'philippines', 'poland', 'sweden', 'switzerland'];

  // The state and country a job was in: what you saved for it, then what its location says. A remote job was done from home.
  function placeOf(data, j) {
    const title = s => s.replace(/\b(?!of\b)[a-z]/g, x => x.toUpperCase());
    const p = data.profile, raw = (j.location || '').trim(), l = ' ' + norm(raw).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    const has = w => l.includes(' ' + w + ' ');
    const fullState = s => { const x = norm(s); return STATES[x] ? x : Object.keys(STATES).find(k => STATES[k] === x) || ''; };
    const out = { state: '', country: '' };
    const bits = raw.split(/\s*,\s*/).slice(1).map(b => fullState(b.replace(/\s+\d{5}(-\d{4})?$/, ''))).filter(Boolean);
    const abroad = ABROAD.find(c => has(c) && !(c === 'mexico' && has('new mexico')));
    const short = (raw.match(/\b[A-Z]{2}\b/g) || []).map(fullState).filter(Boolean);
    let s = bits[0] || '';
    if (!s && abroad) out.country = abroad === 'uk' ? 'United Kingdom' : title(abroad);
    else {
      s = s || short[short.length - 1] || Object.keys(STATES).filter(x => has(x) && !(has(x + ' city') && x === 'kansas')).sort((a, b) => b.length - a.length)[0] || AREAS[Object.keys(AREAS).find(has)] || '';
      if (s) { out.state = title(s); out.country = 'United States'; }
      else if (/\b(remote|telecommut\w*|work(ing)? from home|wfh|home office|home based|virtual)\b/.test(l) || (p.city && has(norm(p.city)))) {
        const home = fullState(p.state || '');
        out.state = home ? title(home) : (p.state || '').trim();
        out.country = (p.country || '').trim() || (home ? 'United States' : '');
      }
      else if (has('usa') || has('us') || has('united states') || / u s (a )?$/.test(l)) out.country = 'United States';
    }
    if ((j.state || '').trim()) { const f = fullState(j.state); out.state = f ? title(f) : j.state.trim(); if (f) out.country = 'United States'; }
    if ((j.country || '').trim()) out.country = j.country.trim();
    return out;
  }

  function sectionValue(data, el, c) {
    if (c.kind === 'reference') {
      const full = r => [r.firstName, r.lastName].filter(Boolean).join(' ');
      if (c.key === 'all') return data.references.map(r => [full(r), r.title, r.company, r.relationship, r.email, r.phone].filter(Boolean).join(', ')).filter(Boolean).join('\n');
      const r = data.references[c.index];
      return !r ? '' : (c.key === 'name' ? full(r) : r[c.key] || '').trim();
    }
    if (c.kind === 'school') {
      if (c.index) return '';
      const p = data.profile;
      if (c.key === 'gradYear' && !p.gradYear) return '';
      return c.key === 'schoolStart' || c.key === 'schoolEnd' ? dateText(el, p[c.key], c.part) : (p[c.key] || '').trim();
    }
    const j = jobsOf(data)[c.index];
    if (!j) return '';
    if (c.key === 'current') return stillThere(jobsOf(data), c.index) ? 'Yes' : j.current || '';
    if (['location', 'state', 'country'].includes(c.key)) {
      const loc = (j.location || '').trim(), bits = loc.split(/\s*,\s*/).map(b => b.replace(/\s+\d{5}(-\d{4})?$/, ''));
      const last = bits.map(norm).find((b, i) => i && (STATES[b] || Object.values(STATES).includes(b)));
      const full = last ? (STATES[last] ? last : Object.keys(STATES).find(k => STATES[k] === last)) : '';
      if (c.key !== 'location') return placeOf(data, j)[c.key];
      return full && /^\W*(city|town)\b/i.test(labelOf(el)) ? bits[0] : loc;
    }
    if (c.key === 'start' || c.key === 'end') return dateText(el, j[c.key], c.part);
    return (j[c.key] || '').trim();
  }

  const ABOUT_ME = ['currentTitle', 'currentCompany', 'fullName', 'location'];

  const LIVES_IN_US = /^([Aa]re|[Dd]o) you\b.*\b([Ll]iv(e|ing)|[Rr]esid(e|ing)|[Ll]ocated|[Bb]ased)\b.*\b(USA?|U\.S\.|[Uu]nited [Ss]tates)/;

  // Your job now: marked so, or the newest one when it has a start and no end.
  function stillThere(list, i) {
    const j = list[i] || {};
    return j.current === 'Yes' || (!!j.start && !j.end && !list.some(x => x !== j && (x.start || '') > j.start));
  }

  // The one place that decides what goes in a field: { want, key, rule, miss }.
  function lookup(data, plan, el, label, hint) {
    // The number and address you saved are your own, so they are a mobile phone and a home address unless you said otherwise.
    const sort = /^(phone|telephone|address)( device| number)? type$/i.exec(clean(label));
    if (sort) {
      const addr = /^a/i.test(sort[1]), names = el.tagName === 'SELECT' ? [...el.options].map(o => clean(o.text)) : [];
      return { want: findSaved(data, label) || names.find(n => (addr ? /^(home|permanent|primary)\b/i : /mobile|\bcell/i).test(n)) || (addr ? 'Home' : 'Mobile'), key: '', rule: null };
    }
    const c = plan.get(el);
    if (c && (c.skip || (c.kind === 'school' && c.index))) return { want: '', key: c.key, rule: null, miss: 'skip' };
    if (c && c.kind === 'job' && ['state', 'country', 'location'].includes(c.key) && jobsOf(data)[c.index]) return { want: sectionValue(data, el, c), key: c.key === 'location' ? '' : c.key, rule: null, miss: 'Job ' + (c.index + 1) + ' ' + label.toLowerCase() };
    if (c && c.key && c.kind === 'school') return { want: sectionValue(data, el, c), key: c.key, rule: null, miss: c.index ? 'skip' : J.BY_KEY[c.key].label };
    if (c && c.kind === 'job' && ['end', 'reason'].includes(c.key) && stillThere(jobsOf(data), c.index)) return { want: '', key: c.key, rule: null, miss: 'skip' };
    if (c && c.key) {
      const list = c.kind === 'reference' ? data.references : jobsOf(data);
      const who = (c.kind === 'reference' ? 'Reference ' : 'Job ') + (c.index + 1);
      return { want: sectionValue(data, el, c), key: c.key, rule: null, miss: c.key === 'all' ? 'References' : Object.values(list[c.index] || {}).some(Boolean) ? who + ' ' + label.toLowerCase() : who };
    }
    // "Are you living in the USA?" is settled by the address you saved.
    if (!c && LIVES_IN_US.test(label) && !/authori|eligib|sponsor|visa|relocat|willing/i.test(label)) {
      const country = norm(data.profile.country), state = norm(data.profile.state);
      const inUS = country ? US.includes(country) : !!(STATES[state] || Object.values(STATES).includes(state));
      if (country || inUS) return { want: inUS ? 'Yes' : 'No', key: '', rule: null };
    }
    const rule = matchRule(el, label, hint);
    // "Confirm email" has to say the same as the email already on the form.
    if (!c && rule && rule.key === 'email' && /\b(confirm|verify|repeat|re-?(enter|type))\b/i.test(label)) {
      const first = fields().find(f => f !== el && !plan.get(f) && /^(text|email)$/.test(f.type) && f.value.includes('@') && (matchRule(f, labelOf(f), '') || {}).key === 'email');
      if (first) return { want: first.value.trim(), key: 'email', rule };
    }
    // Never put your own details in a section about somebody else.
    if (c && rule && (c.kind === 'school' ? ['school', 'city', 'state', 'country', 'location', 'currentTitle', 'currentCompany'].includes(rule.key) : rule.group === 'you' || ABOUT_ME.includes(rule.key))) return { want: '', key: '', rule: null };
    if (rule && rule.key === 'workStatus' && /^are you\b/i.test(label) && data.profile.workStatus) {
      const s = data.profile.workStatus, l = norm(label);
      const yes = (/citizen/.test(s) && /citizen/.test(l)) || (/^Permanent/.test(s) && /permanent resident|green card/.test(l));
      return { want: yes ? 'Yes' : 'No', key: rule.key, rule };
    }
    if (rule) return { want: J.valueFor(data, rule.key) || (['workAuth', 'sponsorship'].includes(rule.key) && !/^(text|textarea)$/.test(el.type) ? data.profile.workStatus || '' : '') || (rule.group === 'elig' ? findSaved(data, label) : ''), key: rule.key, rule };
    return { want: label && !isConsent(label) ? findSaved(data, label) : '', key: '', rule: null };
  }

  // Agreements and signatures are yours to give. Jobarr neither fills nor drafts them.
  function isConsent(label) {
    return /\bconsent|\bi agree\b|do you agree|acknowledg|\bcertify\b|\battest|signature|\bhereby\b|background check|drug (test|screen)|\bread (and|&) (understand|understood|agree|accept)|\b(have|has) read\b.{0,60}\b(agreement|terms|policy|notice|statement|disclosure)|\bi (accept|understand and)\b|terms (and|&|of) (conditions|use|service)/i.test(label);
  }

  // Your own details sitting in a reference's boxes. Remember skips those, so they are not saved as a reference.
  function ownDetails(data, plan) {
    const p = data.profile;
    const digits = s => (s || '').replace(/\D/g, '').slice(-10);
    const same = { firstName: p.firstName, lastName: p.lastName, name: J.valueFor(data, 'fullName'), email: p.email, company: p.currentCompany, title: p.currentTitle };
    const entries = [...plan].filter(([el, c]) => c.kind === 'reference' && c.key && c.key !== 'all' && 'value' in el && el.value);
    const isMine = ([el, c]) => c.key === 'phone' ? digits(el.value).length === 10 && digits(el.value) === digits(p.phone) : !!same[c.key] && norm(el.value) === norm(same[c.key]);
    const bad = new Set(entries.filter(e => ['email', 'phone'].includes(e[1].key) && isMine(e)).map(e => e[1].index));
    return new Set(entries.filter(e => bad.has(e[1].index) && isMine(e)).map(e => e[0]));
  }

  // ---------- writing values so the page's own code notices ----------

  const wrote = new Map(); // what this fill put where, to check it is still there at the end
  function setNative(el, v) {
    if (v) wrote.set(el, v); else wrote.delete(el);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Some sites only keep what is typed once you leave the box.
  // The parts of one date, when it is split into boxes.
  function dateMates(el) {
    for (let p = el.parentElement, i = 0; p && i < 7; i++, p = p.parentElement) {
      const all = [...p.querySelectorAll('[role=spinbutton]')];
      // Two "Year" boxes side by side are two dates, not one.
      if (all.length > 1) return all.length <= 3 && new Set(all.map(x => x.getAttribute('aria-label') || x.id)).size === all.length ? all : [el];
    }
    return [el];
  }
  function leave(el) {
    // A date with only its month in is thrown away as invalid, so the date is left once all of it is there.
    if (el.getAttribute('role') === 'spinbutton') { const m = dateMates(el).map(x => !!x.value.trim()); if (m.some(x => x !== m[0])) return; }
    el.dispatchEvent(new FocusEvent('blur'));
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }

  // Some dropdowns keep a tiny text box deep inside. This is the whole dropdown as you see it.
  function whole(el) {
    if (!isCombo(el) || el.tagName !== 'INPUT') return el;
    let at = el;
    for (let i = 0; i < 7; i++) {
      const p = at.parentElement;
      if (!p || p === document.body || p.matches('form, fieldset, dialog, label') || p.querySelector('label')) break;
      const cs = getComputedStyle(p);
      if (!(/grid/.test(cs.display) || (/flex/.test(cs.display) && !/column/.test(cs.flexDirection)) || at.getBoundingClientRect().width < 160)) break;
      if ([...p.querySelectorAll('input:not([type=hidden]), select, textarea')].some(o => o !== el && !o.closest('.jobarr-bar') && !isMenuPart(o) && isVisible(o))) break;
      at = p;
    }
    return at;
  }

  function mark(el, cls) {
    if (el.closest) el = el.closest('.ant-select') || el;
    el = whole(el);
    el.classList.remove('jobarr-hit', 'jobarr-miss');
    el.classList.add(cls);
    if (cls === 'jobarr-miss') el.addEventListener('input', () => el.classList.remove('jobarr-miss'), { once: true });
  }

  function formatFor(el, value) {
    if (el.getAttribute('role') === 'spinbutton') return /^\d+$/.test(value) ? value : ''; // words turn a date box into 01/0001
    if (el.type === 'number') {
      const m = value.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k\b)?/i);
      return m ? String(m[2] ? m[1] * 1000 : m[1]) : '';
    }
    if (el.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
    if (el.type === 'month') return /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : '';
    if (el.maxLength > 0 && value.length > el.maxLength) {
      // Long job descriptions end on a whole sentence, or at least a whole word.
      const cut = value.slice(0, el.maxLength);
      if (el.tagName !== 'TEXTAREA') return cut;
      const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
      return stop > el.maxLength * 0.5 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, '');
    }
    return value;
  }

  // "-- No answer --" and "Please select" are not answers, even on sites that give them a value.
  function isBlankOption(o) {
    return !o || o.value === '' || /^\W*$|^--|^\W*make a selection\b|^\W*(no answer|no selection|none selected|(please )?(select|choose|pick))\b.{0,30}$/i.test(clean(o.text));
  }

  function isCombo(el) {
    return el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list' || el.getAttribute('aria-haspopup') === 'listbox';
  }

  // "Ant" dropdowns (Dayforce): a search box, sometimes locked, with the chosen answer shown beside it. The list only holds the rows in view.
  const antBox = el => el.closest('.ant-select');
  const antShown = el => { const b = antBox(el), i = b && b.querySelector('.ant-select-selection-item'); return i ? clean(i.getAttribute('title') || i.textContent) : ''; };
  const locked = el => el.disabled || (el.readOnly && !(isCombo(el) && antBox(el)));
  const antList = el => { const l = document.getElementById(el.getAttribute('aria-controls') || ''); return l && l.closest('.ant-select-dropdown'); };
  const antRows = el => { const l = antList(el); return l ? [...l.querySelectorAll('.ant-select-item-option')].filter(o => !o.classList.contains('ant-select-item-option-disabled')).map(o => ({ text: clean(o.getAttribute('title') || o.textContent), value: '', el: o })) : []; };
  async function antOpen(el) {
    if (el.getAttribute('aria-expanded') !== 'true') { el.focus(); antBox(el).querySelector('.ant-select-selector').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })); }
    // Some lists are fetched when they open.
    for (let i = 0; i < 15 && !antRows(el).length && !halt.on; i++) await sleep(i ? 200 : 120);
  }
  async function antClose(el) {
    if (!el.readOnly && el.value) setNative(el, '');
    if (el.getAttribute('aria-expanded') === 'true') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
    el.blur();
    await sleep(120);
  }
  // Goes down the whole list, stopping at the first row that fits.
  async function antWalk(el, fits) {
    const seen = new Map(), l = antList(el), box = l && l.querySelector('.rc-virtual-list-holder');
    if (box) { box.scrollTop = 0; await sleep(60); }
    for (let i = 0; i < 60 && !halt.on; i++) {
      const rows = antRows(el);
      rows.forEach(r => seen.set(r.text, r));
      const hit = fits && fits(rows);
      if (hit) return { hit, texts: [...seen.keys()] };
      if (!box || box.scrollTop + box.clientHeight >= box.scrollHeight - 2) break;
      box.scrollTop += box.clientHeight * 0.8;
      await sleep(60);
    }
    return { hit: null, texts: [...seen.keys()] };
  }
  async function fillAnt(el, want, key) {
    await antOpen(el);
    // An exact answer wins over one that is only close, so the whole list is looked at first.
    let { texts } = await antWalk(el);
    const o = !halt.on && choose(texts.map(t => ({ text: t, value: '' })), want, key);
    if (!o) { await antClose(el); return false; }
    if (!el.readOnly) { setNative(el, o.text); await sleep(250); }
    let { hit } = await antWalk(el, rows => rows.find(r => r.text === o.text));
    if (!hit && !el.readOnly) { setNative(el, ''); await sleep(250); hit = (await antWalk(el, rows => rows.find(r => r.text === o.text))).hit; }
    if (!hit || halt.on) { await antClose(el); return false; }
    hit.el.click();
    for (let i = 0; i < 10 && !antShown(el); i++) await sleep(100);
    const ok = !!antShown(el);
    await antClose(el);
    return ok;
  }

  // The list that belongs to this dropdown. Never another field's, such as the country list beside a phone number.
  function comboOptions(el) {
    const id = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
    let box = id && document.getElementById(id);
    if (!box) {
      if (ctlOf(el) && el.getAttribute('aria-expanded') === 'false') return [];
      box = [...document.querySelectorAll('[role=listbox]')].find(b => isVisible(b) && !b.closest('.iti') && !b.matches('[data-automation-id=selectedItemList]'));
    }
    return box ? [...box.querySelectorAll('[role=option]')].map(o => ({ text: clean(o.textContent), value: '', el: o })) : [];
  }

  // "React Select" dropdowns (Greenhouse and many others): a search box inside a control that shows the chosen answer beside it.
  // What is typed there is only a search. It is thrown away when you leave, unless a choice was really picked.
  const CHOSEN = '[class*=ingle-value], [class*=ingleValue], [class*=multi-value], [class*=multiValue]';
  const ctlOf = el => { const c = el.closest('[class*=control]'); return c && c !== el && el.getAttribute('role') === 'combobox' && c.querySelector('[class*=alue-container], [class*=alueContainer], ' + CHOSEN) ? c : null; };
  const comboText = el => {
    if (antBox(el)) return antShown(el);
    const c = ctlOf(el);
    if (!c) return (el.value || '').trim();
    const all = [...c.querySelectorAll(CHOSEN)], tops = all.filter(x => !all.some(y => y !== x && y.contains(x)));
    return tops.map(x => clean(x.textContent)).filter(Boolean).join(', ');
  };
  const comboHeld = el => { if (antBox(el) || ctlOf(el)) return !!comboText(el); const s = el.closest('[class*=control]'); return !!s && !!s.querySelector(CHOSEN); };
  // Some lists open on the way down and some only after a full press, which would shut the first kind again. So it looks after each try.
  async function openCombo(el) {
    const c = ctlOf(el), isOpen = () => el.getAttribute('aria-expanded') === 'true';
    if (!c) { el.focus(); el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return; }
    const until = async () => { for (let i = 0; i < 8 && !isOpen(); i++) await sleep(50); return isOpen(); };
    if (isOpen()) return;
    const arrow = () => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, which: 40, bubbles: true, cancelable: true }));
    for (const go of [() => el.focus(), () => press(el), () => press(c), arrow]) { if (halt.on) return; go(); if (await until()) return; }
  }
  async function closeCombo(el) {
    if (el.value && ctlOf(el)) setNative(el, '');
    if (el.getAttribute('aria-expanded') === 'true') { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true })); await sleep(60); }
    leave(el);
    el.blur();
  }

  // Type-to-search dropdowns: look through the list, search when it is not there, then click the matching choice.
  async function fillCombo(el, want, key) {
    if (antBox(el)) return fillAnt(el, want, key);
    const ctl = ctlOf(el);
    for (let again = 0; again < (ctl ? 2 : 1); again++) {
      await openCombo(el);
      // "Springfield, NJ" is often listed as "Springfield, New Jersey, United States".
      const abbr = key === 'location' && /^(.*),\s*([a-z]{2})$/i.exec(want);
      const state = abbr && Object.keys(STATES).find(k => STATES[k] === abbr[2].toLowerCase());
      const wants = state ? [abbr[1] + ', ' + state, want] : [want];
      let opts = [], o = null;
      // A list that is already there is picked from without typing.
      if (ctl && key !== 'location') { for (let i = 0; i < 4 && !opts.length && !halt.on; i++) { if (i) await sleep(150); opts = comboOptions(el); } o = choose(opts, want, key); }
      if (!o) for (const w of wants) {
        setNative(el, w);
        // Lists that search online can take a couple of seconds.
        for (let i = 0; i < 8 && !o && !halt.on; i++) {
          await sleep(i ? 300 : 450);
          opts = comboOptions(el);
          o = choose(opts, w, key);
        }
        if (!o && opts.length === 1 && !/^(no (options|results)|loading|searching)/i.test(opts[0].text)) o = opts[0];
        if (o || halt.on) break;
      }
      if (!o && !halt.on) {
        setNative(el, '');
        await sleep(300);
        opts = comboOptions(el);
        o = choose(opts, want, key);
      }
      if (!o || halt.on) { setNative(el, ''); await closeCombo(el); return false; }
      if (!ctl) { ['mousedown', 'mouseup', 'click'].forEach(t => o.el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); return true; }
      press(o.el);
      for (let i = 0; i < 12 && !comboHeld(el); i++) await sleep(100);
      // It only counts when the answer is still there after leaving the field.
      await closeCombo(el);
      await sleep(80);
      if (comboHeld(el)) return true;
    }
    return false;
  }

  function press(el) {
    const o = { bubbles: true, cancelable: true, view: window, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ pointerType: 'mouse' }, o)));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', Object.assign({ pointerType: 'mouse' }, o)));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.dispatchEvent(new MouseEvent('click', o));
  }

  // Dropdowns built from a button that opens a menu ("Please select").
  const PLACEHOLDER = /^([-–—]+\s*)?(please\s+)?(select|choose|make a selection)\b.{0,30}$/i;
  // What a dropdown says, without any note Jobarr put inside it.
  const ownText = b => { if (!b.querySelector('.jobarr-bar')) return clean(b.textContent); const c = b.cloneNode(true); c.querySelectorAll('.jobarr-bar').forEach(n => n.remove()); return clean(c.textContent); };
  // "Select2" boxes that hold several answers as tags. They are searched and picked from one at a time.
  const isTagBox = b => !!b.closest('.select2-selection--multiple');
  function menuButtons() {
    const found = [...document.querySelectorAll('button, [role=button], [role=combobox], [aria-haspopup=listbox]')].filter(b =>
      !/^(input|select|textarea)$/i.test(b.tagName) && !b.closest('.jobarr-bar') && !b.disabled && isVisible(b) &&
      PLACEHOLDER.test(ownText(b)) && !isTagBox(b) && !/file|upload|resume|\bcv\b|date|\ball\b/i.test(b.textContent) && !/resume|résumé|\bcv\b|cover\s*letter/i.test(headingOf(b) + ' ' + (labelOf(b) || '')));
    return found.filter(b => !found.some(o => o !== b && b.contains(o)));
  }

  const ITEMS = '[role=option], [role=menuitem], [role=menuitemradio], li';
  function menuItems(btn, added) {
    const id = btn.getAttribute('aria-controls') || btn.getAttribute('aria-owns');
    const roots = added.filter(n => n.isConnected);
    if (id && document.getElementById(id)) roots.unshift(document.getElementById(id));
    const panel = menuPanel(btn);
    if (panel) { roots.length = 0; roots.push(panel); } // never another dropdown's list
    let els = roots.flatMap(r => (r.matches(ITEMS) ? [r] : []).concat([...r.querySelectorAll(ITEMS)]));
    if (!els.length) els = [...document.querySelectorAll('[role=listbox] [role=option], [role=menu] [role=menuitem], menu [role=menuitem]')];
    return [...new Set(els)].filter(isVisible).map(e => ({ text: clean(e.textContent), value: e.getAttribute('data-value') || '', el: e }));
  }

  // Whether a push button is the chosen one. Some sites only show it through a class the other button lacks.
  function isOn(b, other) {
    if (['aria-pressed', 'aria-checked', 'aria-selected'].some(a => b.getAttribute(a) === 'true')) return true;
    const marked = x => [...x.classList].some(c => /(^|[^a-z])(is)?-?(active|selected|checked|chosen)([^a-z]|$)/i.test(c) && !/(un|in|not-?)(active|selected|checked)/i.test(c));
    return marked(b) && !(other && marked(other));
  }

  // Yes / No push buttons that stand in for radio buttons. Buttons that could send the form are ignored.
  function yesNoPairs() {
    const text = b => clean(b.textContent).toLowerCase();
    return [...document.querySelectorAll('button, [role=button]')].filter(b => text(b) === 'yes' && isVisible(b) && !b.closest('.jobarr-bar')).map(yes => {
      const no = [...yes.parentElement.children].find(b => b !== yes && b.matches('button, [role=button]') && text(b) === 'no');
      if (!no || [yes, no].some(b => b.type === 'submit' && b.form)) return null;
      let label = '';
      for (let p = yes.parentElement, i = 0; p && i < 5 && !label; i++, p = p.parentElement) {
        if ([...p.querySelectorAll('button, [role=button]')].filter(b => text(b) === 'yes').length > 1) break;
        const t = clean(textWithout(p, '[role=button]'));
        if (t.length >= 2 && t.length <= 400) label = t;
      }
      return { yes, no, label };
    }).filter(Boolean);
  }

  // The panel belonging to a dropdown: its list, and its search box when it has one.
  function menuPanel(btn) {
    const next = btn.nextElementSibling;
    return (btn.id && document.getElementById(btn.id + '_ctnr')) || (next && next.querySelector('[role=listbox]') ? next : null);
  }
  function searchBox(btn) {
    const p = menuPanel(btn), i = p && p.querySelector('input');
    return i && isVisible(i) ? i : null;
  }
  // Opens a dropdown and waits for its choices, which some sites fetch first. One that is open already stays open.
  async function openMenu(btn, added) {
    if (btn.getAttribute('aria-expanded') !== 'true') press(btn);
    await sleep(350);
    let items = menuItems(btn, added);
    for (let i = 0; i < 10 && !halt.on && !items.some(x => x.text && !PLACEHOLDER.test(x.text)); i++) { await sleep(300); items = menuItems(btn, added); }
    return items;
  }
  async function closeMenu(btn, added) {
    const open = () => btn.getAttribute('aria-expanded') === 'true' || menuItems(btn, added).length > 0;
    const esc = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true };
    btn.dispatchEvent(new KeyboardEvent('keydown', esc));
    await sleep(150);
    if (!open()) return;
    // Some lists only listen for Escape themselves, and must be shut before the next one is opened.
    const list = document.getElementById(btn.getAttribute('aria-controls') || '') || document.querySelector('[role=listbox]:not([data-automation-id=selectedItemList])');
    if (list) list.dispatchEvent(new KeyboardEvent('keydown', esc));
    await sleep(250);
    if (open()) press(btn);
    for (let i = 0; i < 8 && open(); i++) await sleep(100);
  }
  async function pickFromMenu(btn, want, key) {
    const added = [];
    const mo = new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) added.push(n); })));
    mo.observe(document.body, { childList: true, subtree: true });
    const items = await openMenu(btn, added);
    mo.disconnect();
    const hasSearch = !!searchBox(btn);
    let o = hasSearch && key === 'school' ? items.find(i => norm(i.text) === norm(want)) || null : choose(items, want, key);
    // Long lists (schools, majors) only show a first page until you type in their search box.
    const box = searchBox(btn);
    if (!o && box && want) {
      for (const q of [...new Set([want, want.split(/[\s,(&]+/)[0]])]) {
        const seen = () => menuItems(btn, added).map(i => i.text).join('|');
        const before = seen();
        let last = before, still = 0;
        setNative(box, q);
        ['keydown', 'keyup'].forEach(t => box.dispatchEvent(new KeyboardEvent(t, { key: q.slice(-1), bubbles: true })));
        for (let i = 0; i < 12 && !o && still < 2 && !halt.on; i++) {
          await sleep(300);
          o = choose(menuItems(btn, added), want, key);
          const now = seen();
          still = now && now !== before && now === last ? still + 1 : 0; // the results are in and none fit
          last = now;
        }
        if (o || halt.on) break;
      }
      if (!o && !halt.on) { // search found nothing: go back to the whole list
        setNative(box, '');
        box.dispatchEvent(new KeyboardEvent('keyup', { key: 'Backspace', bubbles: true }));
        await sleep(key === 'school' ? 0 : 700);
        o = choose(menuItems(btn, added), want, key);
      }
    }
    if (!o) {
      if (box && box.value) { setNative(box, ''); box.dispatchEvent(new KeyboardEvent('keyup', { key: 'Backspace', bubbles: true })); }
      await closeMenu(btn, added);
      return false;
    }
    press(o.el);
    await sleep(250);
    return !menuPanel(btn) || !PLACEHOLDER.test(ownText(btn));
  }

  function accepts(el, name, type) {
    // Some sites leave out the dots: "doc,docx,pdf".
    const list = (el.accept || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean).map(x => /^[a-z0-9]+$/.test(x) ? '.' + x : x);
    return !list.length || list.some(a => a === '*/*' || a === type || (a.endsWith('/*') && type.startsWith(a.slice(0, -1))) || (a.startsWith('.') && (name.toLowerCase().endsWith(a) || (type === 'image/jpeg' && /^\.jpe?g$/.test(a)))));
  }
  const imagesOnly = el => { const l = (el.accept || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean); return l.length > 0 && l.every(a => /^image\/|^\.(jpe?g|png|gif|webp|heic|bmp)$/.test(a)); };
  const PHOTO = /\b(photo|photos|photograph|head ?shot|picture|avatar|profile (image|pic))\b/;
  function wantsPhoto(el) {
    const label = norm(labelOf(el));
    const own = norm([label, el.title, el.name, el.id].filter(Boolean).join(' '));
    return PHOTO.test(own) && !/resume|\bcv\b|cover letter|portfolio|passport|licen[sc]e|photo id|\bid (photo|card)|government|sample/.test(own);
  }

  // A photo saved as JPG for a site that only takes PNG, or the other way round.
  async function convertPhoto(el, blob) {
    const to = [['image/jpeg', 'headshot.jpg'], ['image/png', 'headshot.png']].find(([t, n]) => accepts(el, n, t));
    if (!to) return null;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0);
    const out = await new Promise(res => c.toBlob(res, to[0], 0.92));
    return out && new File([out], to[1], { type: to[0] });
  }

  // Returns true when attached, false when nothing is stored, null when the form does not take that kind of file.
  async function attachFile(el, storeKey) {
    const r = (await chrome.storage.local.get(storeKey))[storeKey];
    if (!r || !r.dataUrl) return false;
    const blob = await (await fetch(r.dataUrl)).blob();
    let file = new File([blob], r.name, { type: r.type || blob.type });
    if (!accepts(el, file.name, file.type)) {
      file = storeKey === 'jobarrPhoto' ? await convertPhoto(el, blob).catch(() => null) : null;
      if (!file) { noteFor(el, 'This form does not take your file (' + r.name + '). It accepts: ' + el.accept); return null; }
    }
    // Some sites keep the upload folded away behind an "Attach resume" link. Open it so you can see the file.
    const fold = !isVisible(el) && el.parentElement && !isVisible(el.parentElement);
    if (fold) {
      for (let p = el.parentElement, i = 0; p && i < 5; i++, p = p.parentElement) {
        const a = [...p.querySelectorAll('a[href^="#"]')].find(a => isVisible(a) && /^(attach|upload)\b/i.test(clean(a.textContent)));
        if (a) { a.click(); await sleep(200); break; }
      }
    }
    const dt = new DataTransfer();
    dt.items.add(file);
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const ok = el.files.length > 0;
    if (ok && fold && !isVisible(el)) noteFor(el, 'Jobarr attached ' + file.name + '.');
    return ok;
  }

  // ---------- multiple choice ----------

  // A small line under a question. One per question, replaced each time.
  const notes = new WeakMap();
  // box: the element holding a whole group of options, so the note goes below all of them.
  // chips: [{ text, use }] become buttons, one for each suggestion.
  function noteFor(el, text, box, chips) {
    let n = notes.get(el);
    if (!n || !n.isConnected) {
      n = document.createElement('div');
      n.className = 'jobarr-bar';
      const s = document.createElement('span');
      s.className = 'jobarr-status';
      n.appendChild(s);
      let at = el;
      if (box) box.appendChild(n);
      else {
        // A date box is too narrow for a note, so it goes under the whole date.
        if (el.getAttribute('role') === 'spinbutton') at = el.closest('fieldset') || el.closest('[role=group]') || el;
        at = whole(at);
        while (at.parentElement && at.parentElement !== document.body && (!isVisible(at) || at.matches('label'))) at = at.parentElement;
      }
      if (!box) at.insertAdjacentElement('afterend', n);
      notes.set(el, n);
    }
    n.firstChild.textContent = text;
    while (n.children.length > 1) n.lastChild.remove();
    (chips || []).forEach(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.text.length > 90 ? c.text.slice(0, 90) + '…' : c.text;
      b.title = c.text;
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); c.use(); });
      n.appendChild(b);
    });
  }

  // Opens a button menu or a search-style dropdown just long enough to read its choices.
  async function peek(el) {
    const added = [];
    const mo = new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) added.push(n); })));
    mo.observe(document.body, { childList: true, subtree: true });
    const read = () => isCombo(el) && el.tagName === 'INPUT' ? comboOptions(el) : menuItems(el, added);
    if (el.tagName !== 'INPUT') {
      const found = (await openMenu(el, added)).map(i => clean(i.text)).filter(Boolean);
      mo.disconnect();
      await closeMenu(el, added);
      return found;
    }
    if (antBox(el)) { await antOpen(el); const { texts } = await antWalk(el); await antClose(el); mo.disconnect(); return texts.length > 40 ? [] : texts; }
    if (ctlOf(el)) {
      await openCombo(el);
      let l = [];
      for (let i = 0; i < 5 && !l.length; i++) { l = comboOptions(el); if (!l.length) await sleep(200); }
      mo.disconnect();
      await closeCombo(el);
      await sleep(80);
      return l.map(x => x.text).filter(t => t && !/^(no options|loading|type to)/i.test(t));
    }
    el.focus();
    press(el);
    await sleep(350);
    let items = read();
    for (let i = 0; i < 4 && !items.length; i++) { await sleep(300); items = read(); }
    mo.disconnect();
    const texts = items.map(i => clean(i.text)).filter(Boolean);
    const esc = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true };
    el.dispatchEvent(new KeyboardEvent('keydown', esc));
    await sleep(150);
    el.blur();
    return texts;
  }

  // Every choice of a dropdown or a search-and-pick box, for teaching. Long lists only draw the rows in view, so it goes all the way down.
  async function choicesOf(el) {
    if (el.tagName === 'INPUT' && !isPicker(el) && antBox(el)) { await antOpen(el); const { texts } = await antWalk(el); await antClose(el); return texts; }
    const picker = isPicker(el), combo = !picker && el.tagName === 'INPUT', added = [];
    const mo = new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) added.push(n); })));
    mo.observe(document.body, { childList: true, subtree: true });
    const read = () => (picker ? pickerItems(el) : combo ? comboOptions(el) : menuItems(el, added)).map(i => ({ el: i.el, text: clean(i.text) })).filter(i => i.text && i.text !== '…' && !PLACEHOLDER.test(i.text) && !/^(searching|loading|no (items|results|matches))/i.test(i.text));
    if (combo && ctlOf(el)) await openCombo(el); else if (picker || combo) { el.focus(); press(el); } else await openMenu(el, added);
    for (let i = 0; i < 10 && !read().length && !halt.on; i++) {
      await sleep(200);
      if (picker && i === 4 && !isTags(el)) enter(el); // some only show their list after Enter
    }
    const seen = new Set();
    let box = (read()[0] || {}).el;
    while (box && box !== document.body && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (box === document.body) box = null;
    if (box) { box.scrollTop = 0; await sleep(80); }
    for (let i = 0; i < 150 && !halt.on; i++) {
      read().forEach(x => seen.add(x.text));
      if (!box || !box.isConnected) break;
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) {
        const h = box.scrollHeight;
        await sleep(350); // more may be on its way
        if (box.scrollHeight <= h + 4) { read().forEach(x => seen.add(x.text)); break; }
      }
      box.scrollTop += box.clientHeight * 0.8;
      await sleep(80);
    }
    mo.disconnect();
    if (picker || combo) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      if (picker) ['mousedown', 'mouseup'].forEach(t => document.body.dispatchEvent(new MouseEvent(t, { bubbles: true })));
      el.blur();
      await sleep(120);
    } else await closeMenu(el, added);
    return [...seen];
  }
  // Searches a search-and-pick box for one word or phrase, and gives back what it lists.
  async function searchPicker(el, q) {
    const was = pills(el), before = pickerItems(el).map(i => i.text).join('|'), found = new Set();
    const none = () => [...document.querySelectorAll('[data-automation-id=activeListContainer], [data-automation-id=promptMessage]')].some(x => isVisible(x) && /^no (items|results|matches)/i.test(clean(x.textContent)));
    el.focus();
    setNative(el, q);
    await sleep(60);
    if (!isTags(el)) enter(el);
    let last = '', still = 0;
    for (let i = 0; i < 25 && !halt.on; i++) {
      await sleep(200);
      if (pills(el).length > was.length) break;
      const now = pickerItems(el).map(x => x.text).join('|');
      still = now && now === last && (now !== before || i > 8) && !/^(…|loading|searching)/i.test(now) ? still + 1 : 0;
      last = now;
      if (still >= 2 || (i > 3 && none())) break;
    }
    // A search with one result is chosen by the site on the spot. That is only a find here, so it is taken back out.
    for (const p of [...pickerBox(el).querySelectorAll('[data-automation-id=selectedItem]')]) {
      const t = clean(p.textContent);
      if (was.includes(t)) continue;
      found.add(t);
      const x = (p.closest('[data-automation-id=menuItem]') || p.parentElement).querySelector('[data-automation-id=DELETE_charm]');
      if (x) { press(x); await sleep(300); }
    }
    let box = (pickerItems(el)[0] || {}).el;
    while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 4) box = box.parentElement;
    for (let i = 0; i < 25 && !halt.on && !none(); i++) {
      pickerItems(el).forEach(x => { if (x.text !== '…') found.add(x.text); });
      if (!box || box === document.body || box.scrollTop + box.clientHeight >= box.scrollHeight - 4) break;
      box.scrollTop += box.clientHeight * 0.8;
      await sleep(80);
    }
    return [...found];
  }
  function closePicker(el) {
    if (el.value) setNative(el, '');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    ['mousedown', 'mouseup'].forEach(t => document.body.dispatchEvent(new MouseEvent(t, { bubbles: true })));
    el.blur();
  }
  // Your answer is worded differently in this site's list. These boxes only find what you type, so each word is searched on its own
  // and the closest entries are gathered. Gives back a question for the AI to settle, or null when it is done.
  async function closestPick(el, want, key, label) {
    const box = pickerBox(el), w = [...new Set(norm(want).replace(/[^a-z0-9+# ]/g, ' ').split(/\s+/).filter(x => x.length > 2 && !/^(and|the|for|university|college|institute|school|degree|studies|general)$/.test(x)))];
    noteFor(box, 'Looking for "' + want + '" in the list…');
    const all = new Set();
    for (const q of w.slice(0, 5)) { if (halt.on) break; (await searchPicker(el, q)).forEach(t => all.add(t)); }
    closePicker(el);
    await sleep(200);
    if (halt.on) { noteFor(box, STOPPED); return null; }
    const take = async t => { const x = await track(usePicker(el, [t], '')); if (x.added) mark(box, 'jobarr-hit'); return !!x.added; };
    const like = (x, y) => x === y || (x.length > 4 && y.length > 4 && x.slice(0, 5) === y.slice(0, 5));
    const near = [...all].map(t => { const k = [...new Set(words(t))], n = k.filter(x => w.some(y => like(x, y))).length; return { t, n: n / (w.length + k.length - n || 1) }; })
      .filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 11).map(x => x.t);
    const sure = choose(near.map(t => ({ text: t, value: '' })), want, key);
    if (sure && await take(sure.text)) { noteFor(box, 'This list does not have "' + want + '", so Jobarr picked the closest one. Check it.'); return null; }
    if (!near.length) { noteFor(box, 'Nothing like "' + want + '" is in this list. Pick one yourself, or use Teach so Jobarr remembers it.'); return null; }
    return { el: box, label: label || 'Field of study', options: near, rule: null, saved: want, yours: key === 'school', near: true, watch: [], observe: box,
      pick: async (i, o) => take(o[i[0]]), current: () => pills(el).join(', '), remember: t => X.learnPick ? X.learnPick(el, t) : false };
  }
  const words = t => norm(t).replace(/[^a-z0-9+# ]/g, ' ').split(/\s+/).filter(x => x && !/^(of|and|the|in|at|for|general|studies)$/.test(x));

  // Questions only you can answer. These are never sent to the AI to pick.
  const PERSONAL = /convict|felony|criminal|arrest|sponsor|\bvisa\b|citizen|salary|compensation|disab|veteran|gender|\bsex\b|\brace\b|ethnic|hispanic|pronoun|orientation|transgender|religio|non-?\s?compete|\brelated to\b|relatives?\b|terminated|date of birth|\bage\b|medical|vaccin/i;

  function holder(g) {
    let p = g[0].parentElement;
    while (p && !g.every(x => p.contains(x))) p = p.parentElement;
    return p;
  }

  // Never sent to the AI and never remembered.
  const SECRET = /social security|\bssn\b|passport|licen[sc]e (number|no)|driver.?s licen|bank|routing|account number|card number|\bcvv\b|password|maiden|date of birth|birth ?date|\bdob\b|national id|tax id/i;

  // Questions are asked again on the next form, so keep what you chose where it belongs.
  function keep(d, c, v) {
    if (SECRET.test(c.label) || c.consent) return false;
    if (c.job !== undefined) { if (!d.jobs[c.job]) return false; d.jobs[c.job].reason = v; return true; }
    if (c.rule && c.rule.group === 'school') {
      // "City" or "Start date" means nothing outside the education section, so it is only ever saved as a school detail.
      const k = c.rule.key;
      if ((d.profile[k] || '').trim()) return false;
      if (k === 'schoolStart' || k === 'schoolEnd') {
        const m = /^(\d{1,2})\/(?:(\d{1,2})\/)?(\d{4})$/.exec(v);
        v = m ? m[3] + '-' + m[1].padStart(2, '0') + '-' + (m[2] || '1').padStart(2, '0') : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
        if (!v) return false;
      }
      d.profile[k] = v;
      return true;
    }
    if (c.rule && c.rule.group !== 'elig' && !c.rule.virtual && !(d.profile[c.rule.key] || '').trim()) { d.profile[c.rule.key] = v; return true; }
    upsertAnswer(d, c.label, v);
    return true;
  }

  // An ordinary text box nothing saved could fill.
  function blankItem(data, plan, el, label, rule) {
    if (isPicker(el)) return null;
    const c = plan.get(el);
    if (c && (c.skip || (c.kind === 'school' && c.index))) return null;
    let question = label, job;
    if (c && c.kind === 'job' && c.key === 'reason' && data.jobs[c.index]) {
      job = c.index;
      const j = data.jobs[job];
      question += ' (this is about my job as ' + [j.title, j.employer].filter(Boolean).join(' at ') + ')';
    } else if (c && c.kind === 'school' && c.key) {
      if (c.index || c.part) return null;
      rule = J.BY_KEY[c.key];
      question += ' (this is about my school' + (data.profile.school ? ', ' + data.profile.school : '') + ')';
    }
    else if (taken(plan, el)) return null;
    if (!label || isConsent(label) || (rule && (rule.optional || rule.virtual || !['work', 'school'].includes(rule.group)))) return null;
    return {
      el, label, question, rule, job, yours: PERSONAL.test(label) || SECRET.test(label) || /^(email|tel|url)$/.test(el.type),
      format: el.type === 'number' ? 'a number only' : el.type === 'date' ? 'YYYY-MM-DD' : el.type === 'month' ? 'YYYY-MM' : el.placeholder ? 'example on the form: ' + el.placeholder.slice(0, 60) : '',
      maxLength: el.maxLength > 0 ? el.maxLength : 0, watch: [el],
      current: () => el.value.trim(),
      put: async v => { const x = formatFor(el, v); if (!x) return false; setNative(el, x); return el.value.trim() !== ''; }
    };
  }

  // Every multiple-choice question that is still unanswered: { el, label, options, multi, yours, pick(indexes), current() }.
  const busyEls = new WeakSet();
  async function openChoices(data) {
    const all = fields(), plan = planSections(all.concat(allMenus())), out = [], done = new Set();
    const add = (el, label, options, o) => {
      if (!label || busyEls.has(el) || taken(plan, el) || isExt(el, label)) return;
      // Agreeing is yours to do. A dropdown still gets a note, so it does not look forgotten.
      if (isConsent(label)) { if (o.observe) out.push(Object.assign({ el, label, options, rule: null, saved: '', yours: true, consent: true }, o)); return; }
      const place = plan.get(el);
      if (place && (place.index || place.skip)) return; // a second school you did not list
      const rule = place && place.key ? J.BY_KEY[place.key] : matchRule(el, label, norm([el.name, el.id].filter(Boolean).join(' ')));
      if (rule && (rule.group === 'eeo' || rule.optional)) return;
      // A saved answer that matched none of the choices ("12 years" against "10 or more") is worked out from there.
      const saved = rule && rule.group !== 'elig' ? J.valueFor(data, rule.key) || '' : '';
      if (options && (options.length < 2 || options.length > 40)) return;
      out.push(Object.assign({ el, label, options, rule, saved, yours: (!!rule && rule.group === 'elig') || SECRET.test(label) || (!saved && PERSONAL.test(label)) }, o));
    };
    for (const el of all) {
      if (locked(el) || done.has(el)) continue;
      if (el.tagName === 'SELECT') {
        if (!isVisible(el) || !isBlankOption(el.options[el.selectedIndex])) continue;
        const opts = [...el.options].filter(o => !o.disabled && !isBlankOption(o));
        add(el, labelOf(el), opts.map(o => clean(o.text)), {
          pick: async i => { setNative(el, opts[i[0]].value); return true; },
          current: () => isBlankOption(el.options[el.selectedIndex]) ? '' : clean(el.options[el.selectedIndex].text), watch: [el]
        });
      } else if (el.type === 'radio') {
        const g = radioGroup(el, all);
        g.forEach(r => done.add(r));
        if (g.some(r => r.checked) || !g.some(r => isVisible(r) || (r.parentElement && isVisible(r.parentElement)))) continue;
        add(el, groupQuestion(g), g.map(optionLabel), {
          pick: async i => { g[i[0]].click(); return g[i[0]].checked; },
          current: () => { const on = g.find(r => r.checked); return on ? optionLabel(on) : ''; }, watch: g, box: holder(g)
        });
      } else if (el.type === 'checkbox') {
        // "Pick all that apply" lists. A checkbox on its own is always left to you.
        let g = [el];
        for (let p = el.parentElement, i = 0; p && i < 6; i++, p = p.parentElement) {
          const inside = [...p.querySelectorAll('input, select, textarea')].filter(x => x.type !== 'hidden' && !x.closest('.jobarr-bar'));
          if (inside.some(x => x.type !== 'checkbox')) break;
          if (inside.length > g.length) { g = inside; if (groupQuestion(g)) break; }
        }
        g.forEach(c => done.add(c));
        const q = groupQuestion(g), names = g.map(optionLabel);
        if (g.length < 2 || g.some(c => c.checked || c.disabled) || names.some(isConsent)) continue;
        if (!looksLikeQuestion(q) && !/appl(y|ies)|select|choose|check|pick/i.test(q)) continue;
        add(el, q, names, {
          multi: true,
          pick: async i => { i.forEach(n => { if (!g[n].checked) g[n].click(); }); return true; },
          current: () => g.filter(c => c.checked).map(optionLabel).join(' | '), watch: g, box: holder(g)
        });
      } else if (el.tagName === 'INPUT' && isCombo(el) && !isPicker(el) && isVisible(el) && !el.value) {
        const label = labelOf(el);
        // Sites that show the chosen value beside an empty search box already have an answer.
        if (comboHeld(el)) continue;
        if (label) add(el, label, null, { pick: async (i, o) => fillCombo(el, o[i[0]], null), current: () => antBox(el) || ctlOf(el) ? comboText(el) : '', watch: [], observe: antBox(el) || ctlOf(el) || undefined });
      }
    }
    for (const b of menuButtons()) add(b, labelOf(b), null, { pick: async (i, o) => pickFromMenu(b, o[i[0]], null), current: () => PLACEHOLDER.test(ownText(b)) ? '' : ownText(b), watch: [], observe: b });
    for (const { yes, no, label } of yesNoPairs()) {
      const on = b => isOn(b, b === yes ? no : yes);
      if (on(yes) || on(no)) continue;
      add(yes, label, ['Yes', 'No'], { pick: async i => { (i[0] ? no : yes).click(); return true; }, current: () => on(yes) ? 'Yes' : on(no) ? 'No' : '', watch: [yes, no], event: 'click', box: yes.parentElement.parentElement });
    }
    for (const c of out) {
      if (halt.on) return [];
      if (c.options || (c.yours && (!c.observe || SECRET.test(c.label)))) continue;
      c.options = (await peek(c.el)).filter(t => !PLACEHOLDER.test(t));
      if (c.observe && c.options.length < 2 && !c.yours) c.yours = true; // could not be read: say so instead of skipping it
    }
    return out.filter(c => c.yours || (c.options.length > 1 && c.options.length <= 40));
  }

  // When you pick or correct an answer yourself, Jobarr keeps it for the next form.
  const watched = new WeakSet();
  function learn(c) {
    if (watched.has(c.el)) return;
    watched.add(c.el);
    const changed = async () => {
      await sleep(150);
      const v = c.current();
      if (!v || c.busy || v === c.last) return;
      c.last = v;
      const d = await J.load();
      const n = notes.get(c.el);
      if (c.remember) { if (await c.remember(v)) noteFor(c.el, 'Saved for next time.'); mark(c.el, 'jobarr-hit'); return; }
      if (!keep(d, c, v)) { if (n) n.remove(); if (c.el.classList) c.el.classList.remove('jobarr-miss'); return; }
      if (c.rule && ['workStatus', 'workAuth'].includes(c.rule.key) && !d.profile.workStatus) {
        const t = norm(v);
        const s = /citizen/.test(t) && !/resident|non|not/.test(t) ? 'U.S. citizen' : /permanent resident|green card/.test(t) && !/citizen|not/.test(t) ? 'Permanent resident (green card)' : /\bead\b/.test(t) ? 'Work permit (EAD)' : '';
        if (s) d.profile.workStatus = s;
      }
      await J.save(d);
      noteFor(c.el, 'Saved. Jobarr will pick this next time.', c.box);
    };
    c.watch.forEach(x => x.addEventListener(c.event || 'change', changed));
    if (c.observe) new MutationObserver(changed).observe(c.observe, { childList: true, characterData: true, subtree: true });
  }

  // Picks from the choices on the page. What the AI cannot know from your details is left for you, with a note.
  async function answerChoices(list) {
    const data = await J.load();
    const left = [];
    const pick = async (c, idx, note) => {
      c.busy = true;
      const ok = await c.pick(idx, c.options);
      await sleep(80);
      c.last = c.current();
      c.busy = false;
      if (!ok) return false;
      mark(c.box || c.el, 'jobarr-hit');
      noteFor(c.el, note, c.box);
      return true;
    };
    const yours = (c, why, guesses) => {
      const own = c.consent || (!c.watch.length && !c.observe) ? 'Pick this one yourself.' : (c.options ? 'Pick' : 'Type') + ' this one' + (SECRET.test(c.label) ? ' yourself.' : ' and Jobarr will remember it.');
      mark(c.box || c.el, 'jobarr-miss');
      const chips = (guesses || []).map(g => ({
        text: c.options ? g.map(i => c.options[i]).join(', ') : g,
        use: async () => {
          const v = c.options ? g.map(i => c.options[i]).join(' | ') : g;
          c.busy = true;
          const ok = c.options ? await c.pick(g, c.options) : await c.put(g);
          await sleep(80);
          c.last = c.current();
          c.busy = false;
          if (!ok) { noteFor(c.el, 'That one did not fit this field. ' + own, c.box); return; }
          mark(c.box || c.el, 'jobarr-hit');
          const d = await J.load();
          const kept = c.remember ? await c.remember(v) : keep(d, c, v);
          if (kept && !c.remember) await J.save(d);
          noteFor(c.el, kept ? 'Filled and saved for next time.' : 'Filled.', c.box);
        }
      }));
      if (c.all) noteFor(c.el, (why || 'Only you can answer this.') + (c.consent ? ' Choose one.' : ' Choose one and Jobarr will remember it.'), c.box, chips);
      else noteFor(c.el, (why ? why + ' ' : '') + (chips.length ? (chips.length > 1 ? 'Is it one of these?' : 'Is this right?') + ' If not, ' + own.charAt(0).toLowerCase() + own.slice(1) : own), c.box, chips);
      left.push(c);
    };
    const ask = [];
    for (const c of list) {
      if (halt.on) break;
      if (c.multi) {
        const parts = findSaved(data, c.label).split(' | ').map(norm);
        const idx = c.options.map((o, i) => parts.includes(norm(o)) ? i : -1).filter(i => i >= 0);
        if (idx.length) { await pick(c, idx, 'Filled from your saved answer.'); learn(c); continue; }
      }
      if (c.yours) {
        c.all = !!c.observe && !!c.options && c.options.length > 1 && c.options.length <= 5;
        yours(c, c.consent ? 'This asks you to agree, so it is your call.' : c.observe && c.options && c.options.length < 2 ? 'Jobarr could not settle this one from its choices.' : '', c.all ? c.options.map((o, i) => [i]) : c.near ? c.options.slice(0, 5).map((o, i) => [i]) : []);
        learn(c);
      } else { noteFor(c.el, 'Working it out…', c.box); busyEls.add(c.el); ask.push(c); }
    }
    const waiting = new Set(ask);
    if (ask.length) try {
      const r = await Promise.race([sleep(180000).then(() => ({ ok: false, error: 'The AI took too long.' })), askAI({ type: 'jobarr-ai', page: pageInfo(), choices: ask.map(c => ({ question: c.question || c.label, help: helpText(c.el), options: c.options || null, multi: !!c.multi, saved: c.saved || '', format: c.format || '', maxLength: c.maxLength || 0 })) })]);
      const why = r.ok ? '' : clean(r.error || 'The AI did not answer.').slice(0, 220);
      for (let i = 0; i < ask.length; i++) {
        const c = ask[i], x = (r.ok && r.results[i]) || {};
        if (halt.on && !c.current()) { noteFor(c.el, STOPPED, c.box); mark(c.box || c.el, 'jobarr-miss'); }
        else if (c.current()) noteFor(c.el, 'You answered this, so Jobarr left it alone.', c.box);
else {
          const note = (c.options ? 'Picked' : 'Filled') + ' with ' + r.provider + '. Check it. If you change it, Jobarr will remember.';
          let ok = false;
          if (c.options) ok = !!x.pick && await pick(c, x.pick, note);
          else if (x.text) {
            c.busy = true;
            ok = await c.put(x.text);
            await sleep(80);
            c.busy = false;
            if (ok) { mark(c.el, 'jobarr-hit'); noteFor(c.el, note, c.box); }
          }
          if (!ok) yours(c, c.near ? '"' + c.saved + '" is not in this list.' : x.need || why, x.guesses && x.guesses.length ? x.guesses : c.near ? c.options.slice(0, 5).map((o, n) => [n]) : x.guesses);
        }
        waiting.delete(c);
        learn(c);
      }
    } catch (e) {
      // Never leave a field saying "Working it out…" forever.
      waiting.forEach(c => { yours(c, 'Something went wrong here.'); learn(c); });
    } finally { ask.forEach(c => busyEls.delete(c.el)); }
    if (left.length && !halt.on) {
      say([left.length + (left.length === 1 ? ' field needs' : ' fields need') + ' a quick answer from you.', 'Click here to go to the first one.'], () => left[0].el.scrollIntoView({ block: 'center' }));
    }
  }

  // ---------- open questions and the little toolbar under them ----------

  const bars = new WeakMap();
  const send = msg => new Promise(resolve => {
    try { chrome.runtime.sendMessage(msg, r => resolve(r || { ok: false, error: (chrome.runtime.lastError || {}).message || 'No reply from Jobarr.' })); }
    catch (e) { resolve({ ok: false, error: 'Jobarr was reloaded. Refresh this page and try again.' }); }
  });

  function pageInfo() {
    const og = document.querySelector('meta[property="og:site_name"]');
    return {
      title: document.title,
      url: location.origin + location.pathname,
      company: og ? og.content : '',
      text: (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 6000)
    };
  }

  function addBar(item) {
    if (bars.has(item.el)) return bars.get(item.el);
    const bar = document.createElement('div');
    bar.className = 'jobarr-bar';
    const status = document.createElement('span');
    status.className = 'jobarr-status';
    const btn = (text, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      if (cls) b.className = cls;
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
      bar.appendChild(b);
      return b;
    };
    const api = { bar, status, item };
    btn('Write it for me', 'jobarr-primary', () => write(api, null));
    // One "Write all" per page, on the first question.
    if (!document.querySelector('.jobarr-all')) btn('Write all', 'jobarr-all', () => writeAll());
    btn('Shorter', '', () => write(api, 'shorter'));
    btn('Save answer', '', async () => {
      const v = item.el.value.trim();
      if (!v) { status.textContent = 'Nothing to save yet.'; return; }
      const data = await J.load();
      upsertAnswer(data, item.label, v);
      await J.save(data);
      status.textContent = 'Saved. Jobarr will reuse it for questions like this.';
    });
    bar.appendChild(status);
    item.el.insertAdjacentElement('afterend', bar);
    bars.set(item.el, api);
    return api;
  }

  // The written answers on this page, apart from the one being worked on.
  function written(except) {
    return fields().filter(e => bars.has(e) && e !== except).map(e => ({ el: e, q: bars.get(e).item.label, a: e.value.trim() }));
  }

  // "Role Description" means nothing to the AI unless it knows which job the box is for.
  const asks = item => item.label + (item.about ? ' (this is only about my job as ' + item.about + '; leave my other jobs out of it)' : '');

  function helpText(el) {
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    return clean(ids.map(id => (document.getElementById(id) || {}).textContent || '').join(' ')).slice(0, 400);
  }

  // Asks you something right under the box. Rough notes are fine, the AI tidies the words.
  function ask(api, question, onAnswer, onSkip, options) {
    closeAsk(api);
    const box = document.createElement('div');
    box.className = 'jobarr-ask';
    const q = document.createElement('div');
    q.textContent = question;
    const input = document.createElement('textarea');
    input.rows = 5;
    input.placeholder = 'Type what you remember. Rough notes are fine, the AI tidies the wording.';
    input.setAttribute('aria-label', question);
    input.spellcheck = true;
    // Grows as you write, up to a point, so nothing you typed scrolls out of sight.
    const grow = () => { input.style.setProperty('height', 'auto', 'important'); input.style.setProperty('height', Math.min(360, input.scrollHeight + 2) + 'px', 'important'); };
    input.addEventListener('input', grow);
    const row = document.createElement('div');
    const add = (text, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.className = cls;
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
      row.appendChild(b);
    };
    add('Use this', 'jobarr-primary', () => { const v = input.value.trim(); if (!v) { input.focus(); return; } closeAsk(api); onAnswer(v); });
    if (onSkip) add('Write it without this', '', () => { closeAsk(api); onSkip(); });
    ['keydown', 'keyup', 'keypress', 'input', 'change'].forEach(t => box.addEventListener(t, e => e.stopPropagation()));
    const chips = document.createElement('div');
    (options || []).forEach(o => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = o;
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); input.value = (input.value.trim() ? input.value.trim() + '\n' : '') + o; grow(); input.focus(); input.setSelectionRange(input.value.length, input.value.length); });
      chips.appendChild(b);
    });
    box.append(q);
    if (chips.children.length) box.append(chips);
    box.append(input, row);
    api.bar.appendChild(box);
    api.ask = box;
    api.status.textContent = 'Needs a quick answer from you.';
    mark(api.item.el, 'jobarr-miss');
  }
  function closeAsk(api) { if (api.ask) { api.ask.remove(); api.ask = null; } }

  // One answer at a time, so each one can see the others and stay different.
  let line = Promise.resolve();
  function write(api, tweak, extra) {
    api.status.textContent = 'Waiting for the answer before it…';
    const job = line.then(() => writeNow(api, tweak, extra || {}));
    line = job.catch(() => {});
    track(line);
    return job;
  }

  // Keeps your answer to a question Jobarr asked, so it is never asked twice, then writes with it.
  function askNeed(api, need, tweak, extra, options) {
    ask(api, need, async v => {
      const d = await J.load();
      d.voice.facts = (d.voice.facts ? d.voice.facts + '\n' : '') + need + ' ' + v;
      await J.save(d);
      write(api, tweak, { notes: [extra.notes, need + ' ' + v].filter(Boolean).join('\n'), noAsk: (extra.asked || 0) >= 1, asked: (extra.asked || 0) + 1 });
    }, () => write(api, tweak, { notes: extra.notes, noAsk: true }), options);
  }

  // Words that are bound to come up in more than one answer: the questions, job titles and employers.
  function expected(data) {
    const p = data.profile;
    const questions = fields().filter(e => bars.has(e)).map(e => bars.get(e).item.label);
    return questions.concat(p.currentTitle, p.currentCompany, pageInfo().company, document.title, data.jobs.flatMap(j => [j.title, j.employer])).join(' ');
  }

  // Finds every essay question on the page, even before "Fill this page" was used.
  function findEssays(data) {
    const plan = planSections(fields());
    for (const el of fields()) {
      if (bars.has(el) || el.disabled || el.readOnly || !isVisible(el) || isExt(el, labelOf(el))) continue;
      const long = el.tagName === 'TEXTAREA';
      if (!long && !(el.tagName === 'INPUT' && el.type === 'text' && !isCombo(el))) continue;
      const label = labelOf(el);
      if ((label && isConsent(label)) || taken(plan, el) || (!long && (!looksLikeQuestion(label) || matchRule(el, label, '')))) continue;
      if (long && /^(additional\s*)?(comments?|notes?)\b.{0,12}$/i.test(label)) continue;
      addBar({ el, label, kind: long ? 'long' : 'short' });
    }
  }

  // Writes every empty essay box in one go. A box that has an answer is left alone.
  async function writeAll() {
    await ready();
    const data = await J.load();
    findEssays(data);
    const apis = fields().filter(e => bars.has(e) && isVisible(e)).map(e => bars.get(e));
    const todo = apis.filter(a => {
      const v = a.item.el.value.trim();
      if (a.ask && a.ask.querySelector('textarea').value.trim()) return false; // you are part way through answering
      return !v && !/^(additional\s*)?(comments?|notes?)\b.{0,12}$/i.test(a.item.label);
    });
    const kept = apis.filter(a => !todo.includes(a) && a.item.el.value.trim()).length;
    if (todo.length) {
      todo.forEach(a => { a.status.textContent = 'Writing all ' + todo.length + ' together…'; });
      const job = line.then(() => writeTogether(todo));
      line = job.catch(() => {});
      track(line);
    }
    const choices = await openChoices(data);
    if (choices.length) track(answerChoices(choices)).catch(() => {});
    if (todo.length || kept) {
      say([todo.length ? 'Jobarr is writing ' + todo.length + (todo.length === 1 ? ' answer.' : ' answers together.') : 'Every essay box already has an answer.',
        kept ? kept + ' already had an answer and ' + (kept === 1 ? 'was' : 'were') + ' left alone. Clear a box to have it written again.' : ''].filter(Boolean));
    }
    return { writing: todo.length, kept, choices: choices.length };
  }

  async function writeTogether(apis) {
    if (halt.on) { apis.forEach(a => { a.status.textContent = 'Stopped.'; }); return; }
    const named = apis.filter(a => a.item.label);
    const redo = [];
    if (named.length > 1) {
      const set = new Set(named);
      const others = written(null).filter(o => !set.has(bars.get(o.el)));
      const r = await askAI({
        type: 'jobarr-ai', page: pageInfo(), others: others.map(o => ({ q: o.q, a: o.a })),
        items: named.map(a => ({ question: asks(a.item), help: helpText(a.item.el), kind: a.item.kind, maxLength: a.item.el.maxLength > 0 ? a.item.el.maxLength : 0 }))
      });
      if (!r.ok) { apis.forEach(a => { a.status.textContent = r.error || 'Could not write the answers.'; }); return; }
      const ignore = expected(await J.load());
      const placed = others.map(o => o.a);
      named.forEach((a, i) => {
        const el = a.item.el, x = r.results[i] || {};
        if (halt.on) { a.status.textContent = 'Stopped.'; return; }
        if (el.value.trim()) { a.status.textContent = 'You typed here, so Jobarr left it alone.'; placed.push(el.value); return; }
        closeAsk(a);
        if (x.need) { setNative(el, ''); a.last = ''; askNeed(a, x.need, null, {}, x.options); return; }
        if (!x.text || placed.some(p => tooAlike(x.text, p, ignore))) { setNative(el, ''); a.last = ''; a.status.textContent = 'Making this one more different…'; redo.push(a); return; }
        setNative(el, x.text);
        a.last = el.value.trim();
        placed.push(a.last);
        mark(el, 'jobarr-hit');
        a.status.textContent = 'Written with ' + r.provider + '. Read it over and make it yours.';
      });
    } else redo.push(...named);
    // Any that came out too close, or went missing, are written again with the finished ones in view.
    for (const a of redo.concat(apis.filter(a => !a.item.label))) { 
      if (halt.on) { a.status.textContent = 'Stopped.'; continue; }
      if (a.item.el.value.trim()) { a.status.textContent = 'You typed here, so Jobarr left it alone.'; continue; }
      await writeNow(a, null, {});
    }
    const waiting = apis.filter(a => a.ask);
    if (waiting.length) {
      say(['Jobarr needs a quick answer from you on ' + waiting.length + (waiting.length === 1 ? ' question.' : ' questions.'), 'Click here to go to the first one.'], () => {
        const box = waiting[0].ask;
        if (box) { box.scrollIntoView({ block: 'center' }); box.querySelector('textarea').focus(); }
      });
    }
  }

  async function writeNow(api, tweak, extra) {
    const el = api.item.el;
    if (halt.on) { api.status.textContent = 'Stopped.'; return false; }
    const typed = el.value.trim();
    if (tweak && !typed) { api.status.textContent = 'Nothing to shorten yet.'; return false; }
    if (!api.item.label) {
      ask(api, 'Jobarr could not read the question for this box. What is it asking?', v => { api.item.label = v; write(api, tweak, extra); });
      return false;
    }
    closeAsk(api);
    api.status.textContent = 'Writing…';
    const data = await J.load();
    const others = written(el);
    const questions = fields().filter(e => bars.has(e)).map(e => bars.get(e).item.label).filter(Boolean);
    const ignore = expected(data);
    // Your own words in the box are notes to polish. An earlier draft by Jobarr is simply replaced.
    const mine = !tweak && typed && typed !== api.last ? typed : '';
    const req = {
      type: 'jobarr-ai', question: asks(api.item), help: helpText(el), kind: api.item.kind,
      maxLength: el.maxLength > 0 ? el.maxLength : 0, tweak, current: tweak ? el.value : '', page: pageInfo(),
      others: others.map(o => ({ q: o.q, a: o.a })), questions,
      notes: [mine, extra.notes].filter(Boolean).join('\n'), noAsk: !!tweak || !!extra.noAsk
    };
    let r, why = '';
    for (let i = 0; i < 3; i++) {
      r = await askAI(req);
      if (!r.ok || r.need) break;
      why = tweak ? '' : others.map(o => tooAlike(r.text, o.a, ignore)).find(Boolean) || '';
      if (!why) break;
      req.avoid = { text: r.text, why };
    }
    if (!r.ok) { api.status.textContent = r.error || 'Could not write an answer.'; return false; }
    if (r.need) {
      askNeed(api, r.need, tweak, extra, r.options);
      return false;
    }
    if (el.value.trim() !== typed) { api.status.textContent = 'You typed here, so Jobarr left it alone.'; return false; }
    setNative(el, r.text);
    api.last = el.value.trim();
    mark(el, why ? 'jobarr-miss' : 'jobarr-hit');
    api.status.textContent = why ? 'Still close to another answer on this page. Add a few notes of your own in the box and press "Write it for me".'
      : 'Written with ' + r.provider + '. Read it over and make it yours.';
    return true;
  }

  // ---------- the main pass over the page ----------

  // The search box and the hidden list behind a dropdown Jobarr works through its button.
  function isMenuPart(el) {
    if (el.tagName === 'SELECT' && el.multiple && el.matches('.select2-hidden-accessible')) return true;
    if (el.tagName === 'SELECT') return !!(el.id && document.getElementById(el.id + '_icimsDropdown'));
    const p = el.parentElement;
    return el.tagName === 'INPUT' && !!p && /_ctnr$/.test(p.id) && !!document.getElementById(p.id.replace(/_ctnr$/, ''));
  }
  function fields() {
    return [...document.querySelectorAll('input, textarea, select')].filter(el => !el.closest('.jobarr-bar') && (el.type === 'file' || !isMenuPart(el)) && reachable(el)); // an upload box can sit inside a menu
  }
  // A known field you left blank in your details. Blank voluntary questions are skipped on purpose.
  function noValue(res, rule, label, miss) {
    if (miss === 'skip') return; // a second school you did not list, or the end date of the job you have now
    if (miss) { if (!res.missing.includes(miss)) res.missing.push(miss); return; }
    if (!rule && label && isConsent(label)) { res.yours.push(label); return; }
    if (rule) { if (rule.group !== 'eeo' && !rule.virtual && !rule.optional) res.missing.push(rule.label); }
    else if (label) res.unknown.push(label);
  }
  const SKIP_TYPES = ['hidden', 'password', 'submit', 'button', 'reset', 'image', 'search', 'checkbox', 'range', 'color'];

  // ---------- lining up entries that already have something in them ----------

  const sameName = (a, b) => { const x = norm(a).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(), y = norm(b).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && ((' ' + x + ' ').includes(' ' + y + ' ') || (' ' + y + ' ').includes(' ' + x + ' '))) || similarity(x, y) >= 0.5); };
  const isMenu = el => !/^(input|select|textarea)$/i.test(el.tagName);
  const held = el => isCombo(el) && el.tagName === 'INPUT' ? comboText(el) : isMenu(el) ? (PLACEHOLDER.test(clean(el.textContent)) ? '' : clean(el.textContent)) : el.tagName === 'SELECT' ? (isBlankOption(el.options[el.selectedIndex]) ? '' : clean(el.options[el.selectedIndex].text)) : (el.value || '').trim();
  const okField = el => !/^(checkbox|radio|file|password)$/.test(el.type) && !locked(el);

  // Choosing a country makes some sites rebuild the state list. Places such new fields in the entry they belong to.
  function placeNew(plan) {
    const now = planSections(fields().concat(allMenus()));
    for (const [el, c] of now) {
      if (plan.has(el)) continue;
      if (c.kind === 'job' && plan.jobOf && plan.jobOf.has(c.index)) { const j = plan.jobOf.get(c.index); if (j === undefined) c.skip = true; else c.index = j; }
      if (c.kind === 'school' && plan.schoolRow !== undefined) { if (c.index === plan.schoolRow) c.index = 0; else c.skip = true; }
      plan.set(el, c);
    }
  }

  // ---------- search-and-pick boxes (Workday): skills, school, field of study ----------

  const isTags = el => !!el.closest('.select2-selection--multiple');
  const isPicker = el => el.tagName === 'INPUT' && !!(el.matches('[data-automation-id=searchBox]') || el.closest('[data-automation-id=multiSelectContainer]') || isTags(el));
  const pickerBox = el => el.closest('[data-automation-id=multiSelectContainer]') || el.closest('.select2-container') || el.parentElement.parentElement || el.parentElement;
  const pills = el => [...pickerBox(el).querySelectorAll('[data-automation-id=selectedItem], .select2-selection__choice')].map(p => clean(p.matches('.select2-selection__choice') ? p.title || p.textContent.replace(/^\s*×/, '') : p.textContent)).filter(Boolean);
  const plainWord = s => (s || '').toLowerCase().replace(/[^a-z0-9+#]/g, '');
  // The list of a tag box, once it has stopped searching.
  const tagList = el => [...((document.getElementById(el.getAttribute('aria-controls') || '') || document.querySelector('.select2-container--open .select2-results__options') || { children: [] }).children)].filter(isVisible);
  // A long list ends in "Loading more results…", which is not a search still running.
  const tagsReady = list => list.length > 0 && !list.some(o => !o.matches('.select2-results__option--load-more') && (o.matches('.loading-results') || /^(searching|loading)/i.test(clean(o.textContent))));
  const pickerItems = el => isTags(el) ? tagList(el).filter(o => !o.matches('.select2-results__message, .loading-results') && !/^(searching|loading)/i.test(clean(o.textContent))).map(o => ({ text: clean(o.textContent), value: '', el: o })).filter(o => o.text) : [...document.querySelectorAll('[data-automation-id=promptLeafNode], [data-automation-id=activeListContainer] [data-automation-id=promptOption], [role=option]')]
    .filter(o => !o.closest('[data-automation-id=selectedItemList], [data-automation-id=selectedItem]') && !pickerBox(el).querySelector('[data-automation-id=selectedItemList]')?.contains(o) && isVisible(o))
    .map(o => ({ text: clean(o.textContent), value: '', el: o })).filter(o => o.text)
    .sort((a, b) => b.el.matches('[data-automation-id=promptLeafNode]') - a.el.matches('[data-automation-id=promptLeafNode]')); // the row itself ignores clicks on some lists
  // This kind of box only searches when Enter goes down and up again.
  function enter(el) {
    const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
  }
  const skillNames = t => [t, t.replace(/\s*\(.*?\)\s*/g, ' ')].concat([...t.matchAll(/\(([^)]* [^)]*)\)/g)].map(m => m[1])).map(plainWord);
  function choosePick(items, want, key) {
    const w = plainWord(want), same = items.find(i => plainWord(i.text) === w);
    if (same) return same;
    if (key !== 'skill') return choose(items, want, key);
    // "Salesforce" may be listed as "Salesforce (CRM)", and "Amazon EC2" as "Amazon Elastic Compute Cloud (Amazon EC2)". Anything looser is another skill.
    return items.find(i => skillNames(i.text).includes(w)) || null;
  }
  async function usePicker(el, wants, key) {
    const out = { added: 0, missed: [] };
    const isIt = (t, want) => skillNames(t).includes(plainWord(want));
    const have = () => pills(el).flatMap(skillNames);
    const tags = isTags(el);
    for (const want of wants) {
      if (halt.on) break;
      if (have().some(h => h === plainWord(want))) continue;
      if (key === 'skill' && wants.length > 7) noteFor(pickerBox(el), 'Picking your skills: ' + (wants.indexOf(want) + 1) + ' of ' + wants.length + '…');
      const kept = pills(el), n = kept.length, before = pickerItems(el).map(i => i.text).join('|');
      el.focus();
      const shown = tags ? tagList(el).map(x => x.textContent).join('|') : '';
      setNative(el, want);
      await sleep(60);
      let hit = null, still = 0, last = '';
      if (tags) {
        // This list searches as you type. Enter would take whatever is highlighted, so it is never pressed.
        let fresh = false; // until the search starts, the list still shows the one before
        for (let i = 0; i < 80 && !halt.on; i++) {
          await sleep(60);
          const list = tagList(el), now = list.map(x => x.textContent).join('|');
          if (now !== shown) fresh = true;
          if (!fresh || !tagsReady(list)) continue;
          hit = choosePick(pickerItems(el), want, key);
          still = now === last ? still + 1 : 0;
          last = now;
          if (hit || still >= 3) break;
        }
      } else enter(el);
      for (let i = 0; i < 20 && !tags && !halt.on; i++) {
        await sleep(200);
        if (pills(el).length > n) break;
        const items = pickerItems(el), now = items.map(x => x.text).join('|');
        hit = now !== before || i > 5 ? choosePick(items, want, key) : null;
        if (hit) break;
        still = now && now !== before && now === last ? still + 1 : 0;
        last = now;
        if (still >= 3) {
          // A long list only holds the rows in view, so look further down before giving up.
          let box = (pickerItems(el)[0] || {}).el;
          while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 4) box = box.parentElement;
          if (box && box !== document.body && box.scrollTop + box.clientHeight < box.scrollHeight - 4 && i < 18) { box.scrollTop += box.clientHeight * 0.8; box.dispatchEvent(new Event('scroll', { bubbles: true })); continue; }
          break;
        }
        if ((i > 4 && [...document.querySelectorAll('[data-automation-id=activeListContainer], [data-automation-id=promptMessage]')].some(x => /^no (items|results|matches)/i.test(clean(x.textContent))))) break;
      }
      if (hit && pills(el).length <= n) { press(hit.el); for (let i = 0; i < 8 && pills(el).length <= n; i++) await sleep(120); }
      // One at a time: a skill only counts once it shows as chosen, and anything else the site chose is taken back out.
      if (key === 'skill') {
        for (const p of [...pickerBox(el).querySelectorAll('[data-automation-id=selectedItem]')]) {
          const t = clean(p.textContent);
          if (kept.includes(t) || isIt(t, want)) continue;
          const x = (p.closest('[data-automation-id=menuItem]') || p.parentElement).querySelector('[data-automation-id=DELETE_charm]');
          if (x) { press(x); await sleep(250); }
        }
        if (have().includes(plainWord(want))) out.added++;
        else if (!halt.on) out.missed.push(want);
      } else if (pills(el).length > n) out.added++;
      else if (!halt.on) out.missed.push(want);
    }
    if (el.value) setNative(el, '');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.blur();
    await sleep(120);
    return out;
  }
  // Skills come from your list. Without one, the AI suggests some, and they are still picked one at a time.
  // A box that already holds skills is left alone, unless Jobarr was stopped part way through it or you ask for more.
  const unfinished = new WeakSet();
  async function fillSkills(el, data, more) {
    const label = labelOf(el) || 'Skills', had = pills(el).length;
    if (had && !more && !unfinished.has(el)) {
      const there = pills(el).flatMap(skillNames), rest = data.skills.filter(x => !there.includes(plainWord(x)));
      noteFor(pickerBox(el), 'This already has skills, so Jobarr left it alone.', null, rest.length ? [{ text: 'Add mine too', use: async () => { await ready(); await track(fillSkills(el, data, true)); } }] : null);
      return { added: 0, missed: [], there: true };
    }
    let list = data.skills, by = '';
    if (!list.length && had) return { added: 0, missed: [] };
    if (!list.length) {
      noteFor(pickerBox(el), 'Choosing skills with AI…');
      const r = await askAI({ type: 'jobarr-ai', page: pageInfo(), others: [], items: [{ question: 'List 11 of my real skills that fit this job, best first. Answer with short skill names only, separated by commas.', help: '', kind: 'short', maxLength: 0 }] });
      const text = r && r.ok && r.results && r.results[0] && r.results[0].text;
      if (halt.on) { noteFor(pickerBox(el), STOPPED); return { added: 0, missed: [] }; }
      if (!text) { noteFor(pickerBox(el), 'No skills saved yet. Add them in Jobarr\u2019s settings, under "Skills and websites".'); return { added: 0, missed: [], none: true }; }
      list = J.parseSkills(text).slice(0, 11);
      by = ' Suggested by ' + r.provider + ', so check them.';
    }
    const r = await usePicker(el, list, 'skill');
    if (halt.on) {
      unfinished.add(el);
      noteFor(pickerBox(el), 'Stopped after ' + r.added + '. Press "Fill this page" to pick the rest.');
      return r;
    }
    unfinished.delete(el);
    if (r.added || had) mark(pickerBox(el), 'jobarr-hit');
    noteFor(pickerBox(el), (r.added ? 'Picked ' + r.added + (had ? ' more' : '') + '.' : had ? 'Your skills are already in.' : 'No skills picked.') + (r.missed.length ? ' Not in this form\u2019s list: ' + r.missed.join(', ') + '.' : '') + by);
    return r;
  }
  const isSkills = el => { const l = norm(labelOf(el)); return isPicker(el) && (l ? SKILLS.test(l) : SKILLS.test(norm((planHead(el) || {}).textContent || ''))); };
  const SKILLS = /^(type to )?((add|enter|list|select|your|key|core|top|relevant|technical|professional) )*skills?\b/;

  // ---------- websites ----------

  const SITE_HEAD = /^(my |your )?(web ?sites?|links)\b( \d+)?/;
  function siteBoxes() {
    const heads = [...document.querySelectorAll(HEADINGS)].filter(isVisible);
    return fields().filter(el => el.tagName === 'INPUT' && /^(text|url)$/.test(el.type) && isVisible(el) && !el.disabled && /^(url|link|web ?site|website url|web address)\W*(url)?$/i.test(norm(labelOf(el)))).filter(el => {
      const before = heads.filter(h => h.compareDocumentPosition(el) & 4);
      return before.length && SITE_HEAD.test(norm(textWithout(before[before.length - 1])));
    });
  }
  async function fillSites(data) {
    const out = { filled: 0, empty: new Set() };
    let urls = J.allSites(data);
    if (!urls.length) return out;
    const own = fields().filter(el => isVisible(el) && el.tagName === 'INPUT').map(el => norm(labelOf(el)));
    if (!siteBoxes().length && !addButton('site')) return out;
    // A site with its own box elsewhere on the form is not repeated here.
    if (own.some(l => /linked ?in/.test(l))) urls = urls.filter(u => !/linkedin\.com/i.test(u));
    if (own.some(l => /git ?hub/.test(l))) urls = urls.filter(u => !/github\.com/i.test(u));
    const there = () => new Set(fields().filter(el => el.tagName === 'INPUT' && /^(text|url)$/.test(el.type)).map(el => J.siteKey(el.value)).filter(Boolean));
    for (const u of urls) {
      if (halt.on) break;
      if (there().has(J.siteKey(u))) continue;
      let el = siteBoxes().find(b => !b.value.trim());
      if (!el) {
        const b = addButton('site'), n = siteBoxes().length;
        if (!b) break;
        b.click();
        for (let i = 0; i < 25 && siteBoxes().length <= n; i++) await sleep(200);
        el = siteBoxes().find(x => !x.value.trim());
        if (!el) break;
        await sleep(150);
      }
      setNative(el, u);
      leave(el);
      mark(el, 'jobarr-hit');
      await sleep(120);
      out.filled++;
    }
    out.empty = new Set(siteBoxes().filter(b => !b.value.trim()));
    return out;
  }

  // ---------- files that are already attached ----------

  // The files the form already shows next to an upload box: [{ name, node }].
  function attachedTo(el) {
    const ant = el.closest('.ant-upload-wrapper'), up = ant && ant.querySelector('.ant-upload-list-item');
    if (up) { const n = up.querySelector('.ant-upload-list-item-name') || up; return [{ name: clean(n.getAttribute('title') || n.textContent), node: n, ant: true }]; }
    const FILE = /([^\\/:*?"<>|\n]{1,120}\.(pdf|docx?|rtf|odt|txt|pages))\b/i;
    const uploads = [...document.querySelectorAll('input[type=file]')];
    let found = [];
    for (let p = el.parentElement, i = 0; p && p !== document.body && i < 9; i++, p = p.parentElement) {
      if (uploads.some(u => u !== el && p.contains(u)) || p.querySelector('input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select')) break; // a file named elsewhere on the form belongs to another upload
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      found = [];
      while (walk.nextNode()) {
        const at = walk.currentNode.parentElement, m = FILE.exec(walk.currentNode.data);
        if (m && at && !at.closest('.jobarr-bar, script, style') && isVisible(at)) found.push({ name: m[1].trim(), node: at });
      }
      if (found.length) break;
    }
    return found;
  }
  const fileMark = r => r.name + '|' + r.dataUrl.length + '|' + r.dataUrl.slice(-60) + r.dataUrl.slice(r.dataUrl.length >> 1, (r.dataUrl.length >> 1) + 40);
  // Attaches a file, or leaves the form alone when that same file is already there. A changed file replaces the old one.
  async function attachOnce(el, storeKey) {
    const r = (await chrome.storage.local.get(storeKey))[storeKey];
    if (!r || !r.dataUrl) return false;
    const where = location.host + location.pathname + '|' + storeKey;
    const sent = (await chrome.storage.local.get('jobarrSent')).jobarrSent || {};
    const there = attachedTo(el), same = there.find(f => norm(f.name) === norm(r.name));
    const put = async () => {
      let ok = await attachFile(el, storeKey);
      // Some sites take the file and empty the box at once. Then the file's name on the page is the proof.
      for (let i = 0; i < 15 && ok === false; i++) { await sleep(200); if (attachedTo(el).some(f => f.ant || norm(f.name) === norm(r.name))) ok = true; }
      if (ok) {
        const all = (await chrome.storage.local.get('jobarrSent')).jobarrSent || {};
        delete all[where];
        all[where] = { mark: fileMark(r), name: r.name };
        await chrome.storage.local.set({ jobarrSent: Object.fromEntries(Object.entries(all).slice(-53)) });
      }
      return ok;
    };
    const replace = async old => {
      let gone = null;
      for (let p = old.node, i = 0; p && i < 6 && !gone; i++, p = p.parentElement) gone = [...p.querySelectorAll('[data-automation-id=delete-file], button, [role=button]')].find(b => !b.closest('.jobarr-bar') && /delete|remove|^\W*[x×]\W*$/i.test((b.getAttribute('aria-label') || '') + ' ' + b.textContent + ' ' + (b.getAttribute('data-automation-id') || '')));
      if (gone) {
        gone.click();
        for (let i = 0; i < 15 && old.node.isConnected; i++) await sleep(200);
        if (old.node.isConnected) { noteFor(el, 'An older file is attached. Remove it, then press "Fill this page" again.'); return null; }
        await sleep(200);
        if (!el.isConnected) { const next = [...document.querySelectorAll('input[type=file]')].find(u => !u.files.length && /resume|\bcv\b|cover/.test(fileContext(u))); if (!next) return null; el = next; }
      } else if (el.multiple) { noteFor(el, 'An older file is attached. Remove it, then press "Fill this page" again.'); return null; }
      return put();
    };
    if (same && (!sent[where] || sent[where].mark === fileMark(r))) return 'there';
    if (there.length) {
      const old = same || there[0];
      noteFor(el, same ? 'An earlier copy of "' + old.name + '" is attached, so Jobarr left it.' : '"' + old.name + '" is already attached, so Jobarr left it.', null, [{ text: 'Replace it with ' + r.name, use: async () => { const ok = await replace(old); if (ok) noteFor(el, 'Replaced with ' + r.name + '.'); } }]);
      return 'there';
    }
    return put();
  }

  // ---------- adding entries when the form shows fewer than you have ----------

  const rowsOfJobs = () => {
    const rows = new Map();
    for (const [el, c] of planSections(fields().concat(allMenus()))) {
      if (c.kind !== 'job' || !['employer', 'title'].includes(c.key) || !okField(el)) continue;
      if (!rows.has(c.index)) rows.set(c.index, { el });
      if (held(el)) rows.get(c.index)[c.key] = held(el);
    }
    return rows;
  };
  // The form's own "Add more" for past jobs. Never one for schools, files or alerts, and never a button that sends the form.
  const ADDS = { job: /experience|employ|work|\bjobs?\b|position/, school: /educat|school|degree/, site: /web ?site|\burl\b/ };
  const addJobButton = () => addButton('job');
  function addButton(kind) {
    const sites = kind === 'site' ? siteBoxes() : [];
    const kinds = [...planSections(fields().concat(allMenus()))];
    const heads = [...document.querySelectorAll(HEADINGS)].filter(isVisible);
    const found = [...document.querySelectorAll('a, button, [role=button], input[type=button]')].filter(b => {
      const t = norm((b.textContent || '') + ' ' + (b.value || '')) || norm(b.getAttribute('aria-label'));
      if (!/^\W*add\b/.test(t) || t.length > 70 || b.closest('.jobarr-bar') || !isVisible(b) || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      if ((b.tagName === 'BUTTON' || b.tagName === 'INPUT') && b.type === 'submit' && b.form) return false;
      if (/reference|skill|language|certif|licen[sc]e|file|resume|upload|attach|document|alert|favou?rite|saved|cart|linked|phone|address|email|photo/.test(t) || Object.keys(ADDS).some(k => k !== kind && ADDS[k].test(t) && !ADDS[kind].test(t))) return false;
      const href = b.tagName === 'A' && b.getAttribute('href');
      if (href && !/^(#|javascript:)/i.test(href) && b.href.split('#')[0] !== location.href.split('#')[0]) return false;
      if (ADDS[kind].test(t)) return true;
      if (!/^\W*add( (another|more|new|an?|entry|item|one|other))*\W*$/.test(t)) return false;
      // A bare "Add another" counts only when the closest fields around it are about past jobs.
      for (let p = b.parentElement; p; p = p.parentElement) {
        const near = kinds.filter(([el]) => p.contains(el)).map(x => x[1].kind).concat(sites.filter(el => p.contains(el)).map(() => 'site'));
        if (near.length) return near.every(k => k === kind);
        const hs = heads.filter(h => p.contains(h));
        if (hs.length) { const h = norm(textWithout(hs[0])); return hs.length === 1 && (kind === 'site' ? SITE_HEAD.test(h) : KIND(h) === kind); }
      }
      return false;
    });
    return found.find(b => !found.some(o => o !== b && b.contains(o))) || null;
  }
  // Dayforce folds an entry you saved into a card with an Edit button, and its boxes disappear. Those still count as filled in.
  const cards = kind => [...document.querySelectorAll('button[test-id$="-edit-button" i]')].filter(b => (kind === 'job' ? /^work/i : /^edu/i).test(b.getAttribute('test-id'))).map(b => norm((b.closest('form') || b.parentElement.parentElement).textContent));
  // Which of your jobs are on those cards, and how many cards hold a job you never saved in Jobarr.
  function savedJobs(jobs) {
    const on = new Set();
    let other = 0;
    for (const t of cards('job')) {
      const has = x => !!norm(x) && t.includes(norm(x));
      const free = jobs.map((j, i) => i).filter(i => !on.has(i));
      const i = [free.find(i => has(jobs[i].employer) && has(jobs[i].title)), free.find(i => has(jobs[i].employer)), free.find(i => has(jobs[i].title))].find(x => x !== undefined);
      if (i === undefined) other++; else on.add(i);
    }
    return { on, other };
  }
  // One entry for your school when the form shows none yet.
  async function addSchoolRow(data) {
    const any = () => [...planSections(fields().concat(allMenus())).values()].some(c => c.kind === 'school' && ['school', 'degree'].includes(c.key));
    if (!(data.profile.school || data.profile.degree) || any() || cards('school').length) return;
    const b = addButton('school');
    if (!b) return;
    b.click();
    for (let i = 0; i < 25 && !any(); i++) await sleep(200);
    await sleep(400);
  }
  async function addJobRows(data) {
    const out = { added: 0, short: 0 };
    for (let i = 0; i < 20 && !halt.on; i++) {
      const rows = rowsOfJobs();
      const unknown = [...rows.values()].filter(r => (r.employer || r.title) && !data.jobs.some(j => (r.employer && sameName(r.employer, j.employer)) || (r.title && sameName(r.title, j.title)))).length;
      out.short = Math.max(0, data.jobs.length - savedJobs(data.jobs).on.size + unknown - rows.size);
      const b = out.short && addJobButton();
      if (!b) break;
      // The browser blocks "javascript:" links pressed from an extension, so those are pressed from the page itself.
      if (b.tagName === 'A' && /^javascript:(?!\s*(void|;|$))/i.test(b.getAttribute('href') || '')) {
        b.setAttribute('data-jobarr-press', '1');
        await send({ type: 'jobarr-press' }).catch(() => {});
        b.removeAttribute('data-jobarr-press');
      } else b.click();
      let now = rows;
      for (let w = 0; w < 25 && now.size <= rows.size; w++) { await sleep(200); now = rowsOfJobs(); }
      if (now.size <= rows.size) break;
      out.added += now.size - rows.size;
      out.short = Math.max(0, out.short - (now.size - rows.size));
      await sleep(400); // the new entry's dropdowns arrive a moment after its boxes
      if ([...now].some(([k, r]) => !rows.has(k) && r.el.closest('[role=dialog], dialog'))) break;
    }
    if (!rowsOfJobs().size) out.short = 0; // a page that does not ask about jobs is not out of room
    return out;
  }

  const jobName = (data, c) => { const j = c && c.kind === 'job' && !c.skip && jobsOf(data)[c.index]; return j ? [j.title, j.employer].filter(Boolean).join(' at ') : ''; };
  function reconcile(data, plan) {
    const rowsOf = kind => {
      const rows = new Map();
      [...plan].filter(([el, c]) => c.kind === kind && okField(el)).forEach(([el, c]) => { if (!rows.has(c.index)) rows.set(c.index, []); rows.get(c.index).push({ el, c }); });
      return [...rows].sort((a, b) => a[0] - b[0]).map(([index, list]) => ({ index, list, val: (k, part) => { const f = list.find(x => x.c.key === k && (part === undefined || x.c.part === part) && held(x.el)); return f ? held(f.el) : ''; } }));
    };
    // Jobs. A row belongs to the one of your jobs that everything in it agrees with, or else the one with the same employer or title.
    const jobs = data.jobs, rows = jobs.length ? rowsOf('job').filter(r => r.list.some(x => x.c.key === 'employer' || x.c.key === 'title')) : [];
    const yearIn = r => (r.list.filter(x => x.c.key === 'start').map(x => held(x.el)).join(' ').match(/\b(19|20)\d{2}\b/) || [''])[0];
    const test = (r, j) => [[r.val('employer'), j.employer, sameName], [r.val('title'), j.title, sameName], [yearIn(r), (j.start || '').slice(0, 4), (a, b) => a === b]]
      .filter(x => x[0] && x[1]).map(([a, b, same]) => same(a, b));
    const used = savedJobs(jobs).on, unsure = []; // jobs already saved on a card are taken
    for (const r of rows) {
      const t = jobs.map(j => test(r, j));
      r.empty = !r.val('employer') && !r.val('title') && !yearIn(r);
      if (r.empty) continue;
      const exact = t.map((x, i) => (x.length && x.every(Boolean) ? { i, n: x.length } : null)).filter(Boolean).sort((a, b) => b.n - a.n);
      const free = exact.find(x => !used.has(x.i));
      if (free) { r.job = free.i; used.add(free.i); }
      else if (exact.length || jobs.some(j => sameName(r.val('employer'), j.employer) || sameName(r.val('title'), j.title))) unsure.push(r);
    }
    for (const r of unsure) {
      const free = jobs.map((j, i) => i).filter(i => !used.has(i));
      const i = [free.find(i => sameName(r.val('employer'), jobs[i].employer)), free.find(i => sameName(r.val('title'), jobs[i].title))].find(x => x !== undefined);
      if (i === undefined) continue;
      used.add(i);
      // The employer of one job with the title or dates of another. Filling in the rest would only add to the mix-up.
      const other = !sameName(r.val('title'), jobs[i].title) && r.val('title') && jobs.some(j => sameName(r.val('title'), j.title));
      if (other) { const f = r.list.find(x => ['employer', 'title'].includes(x.c.key) && held(x.el)); if (f) noteFor(f.el, 'This entry mixes two of your jobs, so Jobarr left it alone.'); } else r.job = i;
    }
    const left = jobs.map((j, i) => i).filter(i => !used.has(i));
    rows.filter(r => r.empty).forEach(r => { r.job = left.shift(); });
    plan.jobOf = new Map(rows.map(r => [r.index, r.job]));
    // "I currently work here" belongs to the same job as the boxes around it.
    const working = new Set();
    for (const [el, c] of plan) {
      if (c.kind !== 'job' || okField(el) || !plan.jobOf.has(c.index)) continue;
      const j = plan.jobOf.get(c.index);
      if (j === undefined) c.skip = true; else c.index = j;
      if (j !== undefined && c.key === 'current' && el.checked) working.add(j);
      if (j !== undefined && c.key === 'current' && rows.some(r => r.job === j && !r.empty && r.val('end'))) c.skip = true; // it already says when the job ended
    }
    for (const r of rows) {
      for (const { c } of r.list) { if (r.job === undefined) c.skip = true; else c.index = r.job; }
      if (r.job === undefined) continue;
      // Dates are only finished when the part that is there agrees with yours, and never given an end while "I work here now" is ticked.
      const dates = r.list.filter(x => ['start', 'end'].includes(x.c.key));
      if (dates.some(x => { const now = held(x.el); if (!now) return false; const v = sectionValue(data, x.el, x.c); return !(norm(v) === norm(now) || norm(formatFor(x.el, v || '') || '') === norm(now) || (v && +v === +now)); })) dates.forEach(x => { x.c.skip = true; });
      if (working.has(r.job)) dates.forEach(x => { if (x.c.key === 'end') x.c.skip = true; });
    }

    // Schools. You have one saved, so it belongs in one entry.
    const mine = (data.profile.school || '').trim();
    const schools = rowsOf('school');
    if (mine && schools.length > 1) {
      const p = data.profile;
      const isMine = r => r.val('school') ? sameName(r.val('school'), mine) : !!((r.val('degree') && sameName(r.val('degree'), p.degree)) || (r.val('major') && sameName(r.val('major'), p.major)));
      const blank = r => !r.list.some(x => x.c.key && held(x.el));
      const keep = schools.find(isMine) || schools.find(blank);
      plan.schoolRow = keep ? keep.index : -1;
      for (const r of schools) r.list.forEach(x => { if (r === keep) x.c.index = 0; else x.c.skip = true; });
    }
  }

  // Pages that redraw themselves can drop what was just put in. Looks again, and fills in what went missing from your jobs.
  async function settle(data, plan) {
    for (let i = 0; i < 3 && !halt.on; i++) {
      await sleep(300);
      placeNew(plan);
      let again = 0;
      for (const [el, c] of plan) {
        if (!el.isConnected || c.skip || !c.key || c.kind !== 'job' || isMenu(el) || el.tagName === 'SELECT' || isCombo(el) || !okField(el) || !isVisible(el) || held(el)) continue;
        const { want } = lookup(data, plan, el, labelOf(el), '');
        const v = want && formatFor(el, want);
        if (!v) continue;
        setNative(el, v);
        if (el.getAttribute('role') === 'spinbutton') await sleep(60);
        leave(el);
        mark(el, 'jobarr-hit');
        again++;
      }
      if (!again) break;
    }
  }

  const planHead = el => { const h = [...document.querySelectorAll(HEADINGS)].filter(h => isVisible(h) && (h.compareDocumentPosition(el) & 4)); return h[h.length - 1]; };

  // Dayforce reads a resume the moment it is attached and rewrites the whole form with what it finds.
  // So the resume goes in before anything else, and never once there are answers it would wipe out.
  const RESUME_BOX = 'input[type=file][id$=files_resume]';
  async function resumeFirst(res) {
    const boxes = () => [...document.querySelectorAll(RESUME_BOX)].filter(b => b.closest('.ant-upload-wrapper'));
    const there = () => boxes().some(b => attachedTo(b).length);
    if (!boxes().length) return false;
    if (there()) { res.already++; return true; }
    const r = (await chrome.storage.local.get('jobarrResume')).jobarrResume;
    if (!r || !r.dataUrl) { res.missing.push('Resume file'); return true; }
    const el = boxes().pop(), spot = el.closest('.ant-upload-wrapper'); // the box itself is swapped out once it has a file
    const put = async () => {
      noteFor(spot, 'Attaching your resume. This site reads it first, so the rest waits a moment…');
      const ok = await attachFile(el, 'jobarrResume');
      if (ok === null) return false; // the note already says why
      for (let i = 0; i < 25 && !there() && !halt.on; i++) await sleep(200);
      const working = () => !!document.querySelector('.ant-upload-list-item-uploading');
      for (let i = 0; i < 225 && working() && !halt.on; i++) await sleep(200);
      await sleep(1500); // the answers it read arrive a moment after
      const good = there() && !document.querySelector('.ant-upload-list-item-error');
      noteFor(spot, good ? 'Your resume is attached. The site may have filled in some answers from it, so check those.' : halt.on ? STOPPED : 'The site did not take the resume. Attach it yourself.');
      return good;
    };
    const typed = !!document.querySelector('button[test-id$="-edit-button" i]') || fields().some(f => /^(text|email|tel|date|textarea)$/.test(f.type) && !isCombo(f) && isVisible(f) && f.value.trim());
    if (typed) {
      noteFor(spot, 'Not attached yet. This site rewrites the form with what it reads in a resume, so attaching it now could change answers you already have.', null, [{ text: 'Attach it anyway', use: async () => { await ready(); await track(put()); } }]);
      res.missing.push('Resume file');
      return true;
    }
    if (await put()) res.filled++; else if (!halt.on) res.missing.push('Resume file');
    return true;
  }

  // Once you have pressed Fill, a job entry that appears later ("Add Another") is filled on its own, without another press.
  // Only blank new entries are touched, only while you still have jobs that are not on the form, and never after a stop.
  let owed = false, followTimer = null;
  const tried = new WeakSet();
  const blankJobs = () => {
    const rows = new Map();
    for (const [el, c] of planSections(fields().concat(allMenus()))) {
      if (c.kind !== 'job' || !okField(el)) continue;
      const r = rows.get(c.index) || { key: null, full: false, els: [] };
      if (['employer', 'title'].includes(c.key) && !r.key) r.key = el;
      if (['employer', 'title', 'start'].includes(c.key) && held(el)) r.full = true;
      r.els.push(el);
      rows.set(c.index, r);
    }
    return [...rows.values()].filter(r => r.key && !r.full && !tried.has(r.key));
  };
  async function lookAgain() {
    followTimer = null;
    if (!follow) return;
    if (busy.size) return soonAgain();
    const fresh = blankJobs();
    if (!fresh.length) return;
    await sleep(500); // the rest of the entry arrives a moment after its first box
    if (!follow || busy.size) return soonAgain();
    const now = blankJobs();
    now.forEach(r => tried.add(r.key));
    if (!now.length) return;
    const more = owed;
    owed = false;
    const res = await fill({ auto: new Set(now.flatMap(r => r.els)) });
    if (res && res.stopped) { follow = false; return; }
    // The form stopped taking entries part way. Now that this one is filled, carry on with the others.
    if (more && follow) { const data = await J.load(); const a = await track(addJobRows(data)); owed = !!a.short && !!a.added; soonAgain(); }
  }
  const soonAgain = () => { if (follow && !followTimer) followTimer = setTimeout(() => lookAgain().catch(() => {}), 500); };
  const watcher = new MutationObserver(soonAgain);
  function startFollowing(res, short) {
    follow = !res.stopped && (rowsOfJobs().size > 0 || !!addJobButton());
    owed = follow && short > 0;
    watcher.disconnect();
    if (follow) { watcher.observe(document.documentElement, { childList: true, subtree: true }); soonAgain(); }
  }

  // Two fills at once would open each other's dropdowns, so a second press waits for the first.
  let filling = null;
  async function fill(opts) {
    if (opts && opts.added) return fillNow(opts);
    await ready();
    if (!filling) filling = track(fillNow(opts).then(r => { if (!(opts && opts.auto)) startFollowing(r, r.short || 0); return r; }).finally(() => { filling = null; }));
    return filling;
  }
  async function fillNow(opts) {
    opts = opts || {};
    const data = await J.load();
    wrote.clear();
    workStatus = data.profile.workStatus || '';
    const res = { filled: 0, already: 0, unknown: [], missing: [], questions: 0, frame: window === window.top ? 'top' : 'frame' };
    const doneRadio = new Set();
    const open = [];
    const justFilled = new Set();
    const blanks = [], later = [];
    const tryLater = (el, label, rule) => { const b = blankItem(data, plan, el, label, rule); if (b) blanks.push(b); return !!b; };
    if (!opts.auto) document.querySelectorAll('.jobarr-miss').forEach(n => n.classList.remove('jobarr-miss'));
    const soFar = opts.added || 0;
    const resumeDone = soFar ? !!document.querySelector(RESUME_BOX) : opts.auto ? false : await resumeFirst(res);
    if (!soFar && !opts.auto) await addSchoolRow(data);
    const sites = opts.auto ? { filled: 0, empty: new Set() } : await fillSites(data);
    res.filled += sites.filled;
    const more = opts.auto ? { added: 0, short: 0 } : soFar ? { added: soFar, short: 1 } : await addJobRows(data);
    const menusOpened = opts.auto ? [] : await openUploads(); // uploads kept behind a "Select" button
    const all = fields();
    // Some sites also have an "autofill from resume" upload that overwrites the form. Use the real one when both exist.
    const namedResume = all.filter(f => f.type === 'file' && /^(resume|cv)\b/.test(norm(f.title || labelOf(f))));
    const oneUpload = all.filter(f => f.type === 'file').length === 1;
    const plan = planSections(all.concat(allMenus()));
    res.yours = [];

    // Entries that already have something in them are matched to your own history. Only their empty boxes are filled.
    reconcile(data, plan);
    // An entry that just appeared: everything else on the page is left out of it.
    if (opts.auto) for (const [el, c] of plan) if (!opts.auto.has(el)) c.skip = true;
    res.tidied = [];
    if (more.added) res.tidied.push('Added ' + more.added + (more.added === 1 ? ' entry' : ' entries') + ' for your other jobs.');

    // What you taught Jobarr comes first.
    const taught = X.applyTaught && !opts.auto ? await X.applyTaught(data) : { filled: 0, els: new Set(), ai: [] };
    res.filled += taught.filled;
    res.agreed = taught.agreed || 0;
    (taught.changed || []).forEach(l => { if (!res.yours.includes(l)) res.yours.push(l); });
    taught.ai.forEach(item => { addBar(item); res.questions++; open.push(item); });

    for (const el of opts.auto ? all.filter(e => opts.auto.has(e)) : all) {
      if (halt.on) break;
      if (!el.isConnected || locked(el) || taught.els.has(el) || (plan.get(el) || {}).skip || isExt(el, labelOf(el))) continue;
      const tag = el.tagName.toLowerCase();
      const type = (el.type || '').toLowerCase();
      if (type === 'checkbox') {
        // Only "I work here now" for a past-jobs section. Every other checkbox is left to you.
        const c = plan.get(el);
        if (c && c.key === 'current' && !el.checked && sectionValue(data, el, c) === 'Yes') { el.click(); res.filled++; await sleep(150); }
        continue;
      }
      if (sites.empty.has(el)) continue;
      if (isPicker(el) && isVisible(el)) {
        const label = labelOf(el), n = pills(el).length;
        if (isSkills(el)) {
          const r = await fillSkills(el, data);
          res.filled += r.added;
          if (r.there) res.already++;
          if (r.none) res.missing.push('Skills');
          continue;
        }
        if (n) { res.already++; continue; }
        const { want, key, rule, miss } = lookup(data, plan, el, label, '');
        if (!want) { noValue(res, rule, label, miss); continue; }
        const r = await usePicker(el, [want], key);
        if (r.added) { res.filled++; mark(pickerBox(el), 'jobarr-hit'); } else { res.unknown.push(label); mark(pickerBox(el), 'jobarr-miss'); if (!halt.on) { const c = await closestPick(el, want, key, label); if (c) later.push(c); else if (pills(el).length) { res.filled++; res.unknown.pop(); mark(pickerBox(el), 'jobarr-hit'); } } }
        continue;
      }
      if (tag === 'input' && SKIP_TYPES.includes(type) && !(type === 'search' && isCombo(el) && antBox(el))) continue;

      if (type === 'file') {
        const what = fileContext(el);
        if (el.files.length) { res.already++; continue; }
        if (resumeDone && el.matches(RESUME_BOX)) continue;
        if (wantsPhoto(el)) {
          const ok = await attachFile(el, 'jobarrPhoto');
          if (ok) res.filled++; else if (ok === false) res.missing.push('Headshot');
          continue;
        }
        if (imagesOnly(el)) continue; // a picture of something else: never your resume
        if (namedResume.length && !namedResume.includes(el) && !/cover\s*letter/.test(what)) continue;
        if (/cover\s*letter/.test(what)) {
          const ok = await attachOnce(el, 'jobarrCover');
          if (ok === 'there') res.already++; else if (ok) res.filled++; else if (ok === false) res.missing.push('Cover letter file');
        } else if (/resume|\bcv\b|curriculum/.test(what) || (oneUpload && !/transcript|portfolio|photo|picture|headshot|certificat|licen[sc]e|sample|\bid\b/.test(what))) {
          const ok = await attachOnce(el, 'jobarrResume');
          if (ok === 'there') res.already++; else if (ok) res.filled++; else if (ok === false) res.missing.push('Resume file');
        }
        continue;
      }

      if (type === 'radio') {
        if (doneRadio.has(el)) continue;
        const radios = radioGroup(el, all);
        radios.forEach(r => doneRadio.add(r));
        if (!radios.some(r => r.offsetParent !== null || (r.parentElement && r.parentElement.offsetParent !== null))) continue;
        if (radios.some(r => r.checked)) { res.already++; continue; }
        const q = groupQuestion(radios);
        const { want, key, rule, miss } = lookup(data, plan, el, q, '');
        if (!want) { noValue(res, rule, q, miss); continue; }
        const o = choose(radios.map(r => ({ text: optionLabel(r), value: r.value, el: r })), want, key) || (rule ? choose(radios.map(r => ({ text: optionLabel(r), value: r.value, el: r })), findSaved(data, q), '') : null);
        if (!o) { if (q) res.unknown.push(q); continue; }
        o.el.click();
        if (!o.el.checked) { o.el.checked = true; o.el.dispatchEvent(new Event('change', { bubbles: true })); }
        res.filled++;
        continue;
      }

      if (!isVisible(el)) continue;
      const label = labelOf(el);
      if (data.skills.length && !el.value && tag !== 'select' && !isCombo(el) && SKILLS.test(norm(label)) && !/\?/.test(label)) {
        let t = '';
        for (const s of data.skills) { const x = t ? t + ', ' + s : s; if (el.maxLength > 0 && x.length > el.maxLength) break; t = x; }
        if (t) { setNative(el, t); leave(el); mark(el, 'jobarr-hit'); res.filled++; continue; }
      }
      if (/^fax\b/i.test(label)) continue; // often a hidden trap for bots
      const hint = norm([el.name, el.id, el.getAttribute('placeholder')].filter(Boolean).join(' '));

      if (tag === 'select') {
        // The list of states only arrives after the country is chosen.
        if (res.country && isVisible(el) && (matchRule(el, label, '') || {}).key === 'state') for (let i = 0; i < 15 && [...el.options].filter(o => !isBlankOption(o)).length < 2; i++) await sleep(200);
        const options = [...el.options].filter(o => !isBlankOption(o) && !o.disabled).map(o => ({ text: o.text, value: o.value }));
        const chosen = el.options[el.selectedIndex];
        if (!isBlankOption(chosen) && el.selectedIndex > 0) { res.already++; continue; }
        const { want, key, rule, miss } = lookup(data, plan, el, label, hint);
        // A list that starts on a real choice (like "Yearly") already has an answer. It stays, with yours offered when that is different.
        if (!isBlankOption(chosen)) {
          const mine = want && !isConsent(label) && choose(options, want, key);
          if (mine && mine.value !== chosen.value) noteFor(el, 'Left as it was. Your details say ' + clean(mine.text) + '.', null, [{ text: 'Use ' + clean(mine.text), use: async () => { setNative(el, mine.value); mark(el, 'jobarr-hit'); noteFor(el, 'Changed to ' + clean(mine.text) + '.'); } }]);
          res.already++;
          continue;
        }
        // A required list with one real choice (a consent page asking where you live, with only "All Locations") has one answer.
        const lone = options.length === 1 && (el.required || el.getAttribute('aria-required') === 'true') && label && !isConsent(label) && !SECRET.test(label) && !PERSONAL.test(label) ? options[0] : null;
        const onlyOne = () => { setNative(el, lone.value); if (el.value !== lone.value) return false; res.filled++; mark(el, 'jobarr-hit'); noteFor(el, 'This list has one choice, so Jobarr picked it. Check it.'); return true; };
        if (!want && lone && onlyOne()) continue;
        if (!want) { noValue(res, rule, label, miss); if (!rule && miss !== 'skip') mark(el, 'jobarr-miss'); continue; }
        const o = choose(options, want, key) || (rule ? choose(options, findSaved(data, label), '') : null);
        if (!o && lone && onlyOne()) continue;
        if (!o) { res.unknown.push(label || hint); mark(el, 'jobarr-miss'); continue; }
        setNative(el, o.value);
        mark(el, 'jobarr-hit');
        res.filled++;
        if (key === 'country') res.country = true;
        continue;
      }

      if (isCombo(el) && comboHeld(el)) { res.already++; continue; }
      if (el.value && el.value.trim()) { res.already++; if (tag === 'textarea') addBar({ el, label, kind: 'long', about: jobName(data, plan.get(el)) }); continue; }

      // A box labelled just "Name" can still be a signature.
      if ((label && isConsent(label)) || /signature/.test(hint)) { res.yours.push(label || hint); mark(el, 'jobarr-miss'); continue; }

      if (tag === 'textarea') {
        const inSection = plan.get(el);
        // You have not left the job you have now.
        if (inSection && inSection.kind === 'job' && inSection.key === 'reason' && stillThere(jobsOf(data), inSection.index)) continue;
        const letter = /cover\s*letter/i.test(label) ? data.coverText.trim() : '';
        // A letter that is too long for the box is not cut off. It becomes an open question instead.
        const fits = letter && !(el.maxLength > 0 && letter.length > el.maxLength);
        const saved = fits ? letter : inSection && inSection.key ? sectionValue(data, el, inSection) : label ? findSaved(data, label) : '';
        if (!saved && inSection && inSection.kind === 'reference') { noValue(res, null, label, 'References'); continue; }
        // Some forms give a plain yes / no or a number a big box.
        const quick = !saved && !inSection && !/\b(why|describe|explain|tell us|elaborate)\b/i.test(label) ? lookup(data, plan, el, label, '') : null;
        if (quick && quick.want && quick.rule && (quick.rule.group === 'elig' || ['salary', 'startDate', 'yearsExperience', 'howHeard'].includes(quick.key))) {
          setNative(el, formatFor(el, quick.want));
          mark(el, 'jobarr-hit');
          res.filled++;
          continue;
        }
        const item = { el, label, kind: 'long', about: jobName(data, inSection) };
        addBar(item);
        if (saved) { setNative(el, formatFor(el, saved)); leave(el); if (!item.about) justFilled.add(el); mark(el, 'jobarr-hit'); res.filled++; }
        else if (!/^(additional\s*)?(comments?|notes?)\b.{0,12}$/i.test(label)) { res.questions++; open.push(item); }
        continue;
      }

      if (/^(street )?address( line)? ?[3-9]$/i.test(norm(label))) continue; // a spare line almost nobody needs
      const { want: raw, key, rule, miss } = lookup(data, plan, el, label, hint);
      if (rule || miss || (plan.get(el) && !raw && matchRule(el, label, hint))) {
        const want = formatFor(el, raw);
        if (!want) {
          noValue(res, rule, label, miss);
          if (miss !== 'skip' && !isCombo(el)) tryLater(el, label, rule);
          if (!rule && miss !== 'skip') mark(el, 'jobarr-miss');
          continue;
        }
        if (isCombo(el)) {
          if (await fillCombo(el, want, key)) { mark(el, 'jobarr-hit'); res.filled++; }
          else { res.unknown.push(label || hint); mark(el, 'jobarr-miss'); }
          continue;
        }
        setNative(el, want);
        if (el.getAttribute('role') === 'spinbutton') await sleep(60); // let the page take one part before the next
        leave(el);
        mark(el, 'jobarr-hit');
        res.filled++;
        continue;
      }

      const saved = raw;
      if (saved) {
        if (isCombo(el)) { if (await fillCombo(el, saved, null)) { mark(el, 'jobarr-hit'); res.filled++; } continue; }
        setNative(el, formatFor(el, saved));
        leave(el);
        mark(el, 'jobarr-hit');
        res.filled++;
        continue;
      }
      // Short factual boxes are answered from your details. Ones that want a story stay with the essay questions.
      if (!(looksLikeQuestion(label) && /^(why|describe|tell|explain|please (describe|tell|explain)|how (have|do|did|would|will) you)\b/i.test(label)) && !isCombo(el) && tryLater(el, label, null)) { mark(el, 'jobarr-miss'); continue; }
      if (label && looksLikeQuestion(label) && !isCombo(el) && (type === 'text' || type === '')) {
        const item = { el, label, kind: 'short' };
        addBar(item);
        res.questions++;
        open.push(item);
        continue;
      }
      if (label || hint) { res.unknown.push(label || hint); mark(el, 'jobarr-miss'); }
    }

    await settle(data, plan);
    // Some sites throw away what was put in once the field is left. Those get it typed the way you would.
    await sleep(250);
    for (const [el, v] of wrote) {
      if (halt.on) break;
      if (!el.isConnected || el.tagName === 'SELECT' || isCombo(el) || isPicker(el) || (plan.get(el) || {}).skip || !isVisible(el) || locked(el) || el.value.trim() || !/^(text|email|tel|url|number|textarea|)$/.test(el.type || '') || el.getAttribute('role') === 'spinbutton') continue;
      el.focus();
      el.select && el.select();
      document.execCommand('insertText', false, v);
      el.blur();
      await sleep(200);
      if (!el.value.trim()) { mark(el, 'jobarr-miss'); noteFor(el, 'This site cleared what Jobarr put here. Type it yourself.'); res.filled = Math.max(0, res.filled - 1); }
    }
    wrote.clear();

    const tried = new Set();
    for (;;) {
      if (halt.on) break;
      const b = menuButtons().find(x => !tried.has(x));
      if (!b || tried.size > 150) break;
      tried.add(b);
      if (!plan.has(b)) placeNew(plan);
      if (taught.els.has(b) || (plan.get(b) || {}).skip || (opts.auto && (plan.get(b) || {}).kind !== 'job')) continue;
      const label = labelOf(b);
      const { want, key, rule, miss } = lookup(data, plan, b, label, '');
      if (!want) { noValue(res, rule, label, miss); if (!rule && label && miss !== 'skip') mark(b, 'jobarr-miss'); continue; }
      if (await pickFromMenu(b, want, key)) {
        mark(b, 'jobarr-hit');
        res.filled++;
        // The list of states only arrives after the country is chosen.
        if (key === 'country') for (let i = 0; i < 15; i++) { await sleep(200); if (!menuButtons().some(x => /select a country/i.test(x.textContent) && x.compareDocumentPosition(b) & 2 && (plan.get(x) || {}).index === (plan.get(b) || {}).index)) break; }
      }
      else { res.unknown.push(label || 'A dropdown'); mark(b, 'jobarr-miss'); }
    }

    for (const { yes, no, label } of opts.auto ? [] : yesNoPairs()) {
      if (halt.on) break;
      const on = b => isOn(b, b === yes ? no : yes);
      if (taught.els.has(yes)) continue;
      if (on(yes) || on(no)) { res.already++; continue; }
      if (!label) continue;
      const { want, rule, miss } = lookup(data, plan, yes, label, '');
      const b = /^yes\b/i.test(want) ? yes : /^no\b/i.test(want) ? no : null;
      if (!b) { if (want) res.unknown.push(label); else noValue(res, rule, label, miss); continue; }
      b.click();
      res.filled++;
    }

    // Some forms only add an entry once the ones before it are filled in.
    if (more.short && soFar < 20 && !halt.on) {
      const late = await addJobRows(data);
      if (late.added) {
        const r = await fill(Object.assign({}, opts, { added: more.added + late.added }));
        r.filled += res.filled;
        return r;
      }
      res.short = late.short;
      if (late.short) res.missing.push(late.short + (late.short === 1 ? ' job' : ' jobs') + ' (this form has no more room)');
    }

    // The same saved answer must not land in two boxes.
    const seen = [];
    for (const el of fields().filter(e => bars.has(e) && e.value.trim() && !bars.get(e).item.about)) {
      const api = bars.get(el), v = el.value.trim();
      if (seen.some(o => tooAlike(v, o, ''))) {
        if (justFilled.has(el)) { setNative(el, ''); res.filled--; res.questions++; open.push(api.item); continue; }
        api.status.textContent = 'Close to another answer on this page. Press "Write it for me" for a different one.';
        mark(el, 'jobarr-miss');
      }
      seen.push(v);
    }
    open.sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
    if (resumeDone && [...document.querySelectorAll('button[type=submit]')].some(b => isVisible(b) && /^update$/i.test(clean(b.textContent)))) res.tidied.push('When a section looks right, press its Update button to save it.');

    const stopped = () => {
      res.stopped = true;
      res.questions = res.choices = 0;
      res.unknown = []; res.missing = [];
      if (res.frame === 'top' || res.filled) say(['Jobarr stopped.', 'It filled ' + res.filled + (res.filled === 1 ? ' field' : ' fields') + ' and left the rest alone. Press "Fill this page" to carry on.']);
      return res;
    };
    if (halt.on) return stopped();
    if (menusOpened.some(b => b.isConnected && isVisible(b))) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.body.click(); }
    if (opts.auto) { if (res.filled) say(['Jobarr filled in the new entry.', 'Check it before you submit.']); return res; }

    const toWrite = opts.autoDraft ? open : open.filter(i => taught.ai.includes(i));
    if (toWrite.length) {
      const apis = toWrite.map(i => bars.get(i.el));
      apis.forEach(a => { a.status.textContent = 'Writing all ' + apis.length + ' together…'; });
      const job = line.then(() => writeTogether(apis));
      line = job.catch(() => {});
      track(line);
    }
    const asked = await openChoices(data); // opens each unknown dropdown to read its choices, which takes a while
    if (halt.on) return stopped();
    const choices = asked.concat(later, blanks.slice(0, 40)).sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
    res.choices = choices.length;
    const handled = new Set(choices.map(c => c.label));
    res.unknown = res.unknown.filter(l => !handled.has(l));
    // Only when you turned it on in Settings: agreement boxes are ticked, wherever they are on the page.
    if (data.tickAll) tickBoxes(res);
    if (res.frame === 'top' || res.filled) toast(res, opts);
    if (choices.length) track(answerChoices(choices)).catch(() => {});
    const go = X.taughtGo ? X.taughtGo(data) : null; // a button you taught it to press on this site
    if (go || data.autoSubmit || data.autoNext) { const b = submitButton(res, choices.length, go, { submit: data.autoSubmit, next: data.autoNext }); if (b) { res.submitting = true; track(pressSubmit(b)).catch(() => {}); } }
    return res;
  }

  // Saves whatever you typed into fields Jobarr did not know, so next time it does.
  async function remember() {
    const data = await J.load();
    let n = 0;
    const doneRadio = new Set();
    const all = fields();
    const plan = planSections(all.concat(allMenus()));
    const mineHere = ownDetails(data, plan);
    const rows = new Map();
    for (const [el, c] of plan) {
      if (!c.key || c.key === 'all' || c.part || mineHere.has(el)) continue;
      const v = c.kind === 'job' && ['state', 'country'].includes(c.key) ? held(el) : el.type === 'checkbox' ? (el.checked ? 'Yes' : '') : el.type === 'radio' || el.tagName === 'BUTTON' ? '' : (el.value || '').trim();
      if (!v) continue;
      if (c.kind === 'school') {
        const d = /^(\d{1,2})\/(?:(\d{1,2})\/)?(\d{4})$/.exec(v);
        const x = /^school(Start|End)$/.test(c.key) ? (d ? d[3] + '-' + d[1].padStart(2, '0') + '-' + (d[2] || '1').padStart(2, '0') : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '')
          : el.tagName === 'SELECT' ? (isBlankOption(el.options[el.selectedIndex]) ? '' : clean(el.options[el.selectedIndex].text)) : v;
        if (!c.index && x && !data.profile[c.key]) { data.profile[c.key] = x; n++; }
        continue;
      }
      const list = c.kind === 'reference' ? data.references : data.jobs;
      const slot = c.kind + c.index;
      if (c.kind === 'job' && !rows.has(slot) && data.jobs.length) {
        // The form's order is not always yours, so a row is matched by its employer and title.
        const of = k => { const hit = [...plan].find(([e, x]) => x.kind === 'job' && x.index === c.index && x.key === k); return hit ? held(hit[0]) : ''; };
        const em = of('employer'), ti = of('title'), fits = j => (em || ti) && (!em || !j.employer || sameName(em, j.employer)) && (!ti || !j.title || sameName(ti, j.title));
        const mine = data.jobs.find(fits);
        if (mine) rows.set(slot, mine);
        else if ((!em && !ti) || data.jobs.some(j => sameName(em, j.employer) || sameName(ti, j.title))) rows.set(slot, null); // unclear: save nothing
        else { const j = {}; data.jobs.push(j); rows.set(slot, j); }
      }
      if (!rows.has(slot)) { if (!list[c.index]) list.push({}); rows.set(slot, list[c.index] || list[list.length - 1]); }
      const row = rows.get(slot);
      if (!row) continue;
      const put = (k, x) => { if (x && row[k] !== x) { row[k] = x; n++; } };
      if (c.kind === 'job' && ['state', 'country'].includes(c.key)) { if (norm(placeOf(data, row)[c.key]) !== norm(v)) put(c.key, v); }
      else if (c.key === 'name') { const w = v.split(/\s+/); put('firstName', w[0]); put('lastName', w.slice(1).join(' ')); }
      else if (c.key === 'start' || c.key === 'end') {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
        const iso = m ? m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : v;
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) put(c.key, iso);
      } else put(c.key, v);
    }
    for (const el of all) {
      if (taken(plan, el) || isExt(el, labelOf(el))) continue;
      const tag = el.tagName.toLowerCase(), type = (el.type || '').toLowerCase();
      if (tag === 'input' && ((SKIP_TYPES.includes(type) && !(type === 'search' && isCombo(el) && antBox(el))) || type === 'file')) continue;
      let label, value;
      if (type === 'radio') {
        if (doneRadio.has(el)) continue;
        const radios = radioGroup(el, all);
        radios.forEach(r => doneRadio.add(r));
        const on = radios.find(r => r.checked);
        if (!on) continue;
        label = groupQuestion(radios);
        value = optionLabel(on);
        if (matchRule(el, label, '')) continue;
      } else {
        if (!isVisible(el)) continue;
        label = labelOf(el);
        const hint = norm([el.name, el.id].filter(Boolean).join(' '));
        if (tag === 'textarea') continue; // long answers are saved with their own "Save answer" button
        if (matchRule(el, label, hint)) continue;
        if (tag === 'select') { const o = el.options[el.selectedIndex]; value = isBlankOption(o) ? '' : o.text; }
        else value = isCombo(el) && tag === 'input' ? comboText(el) : el.value;
      }
      value = (value || '').trim();
      if (!label || !value || isConsent(label) || findSaved(data, label) === value) continue;
      upsertAnswer(data, label, value);
      n++;
    }
    if (n) await J.save(data);
    return { remembered: n };
  }

  // Right-click > "Write this answer with Jobarr".
  async function writeFocused() {
    const el = document.activeElement;
    if (!el || !/^(textarea|input)$/i.test(el.tagName)) return { ok: false };
    const item = { el, label: labelOf(el), kind: el.tagName === 'TEXTAREA' ? 'long' : 'short' };
    const api = addBar(item);
    await write(api, null);
    return { ok: true };
  }

  function say(lines, onClick) {
    document.querySelectorAll('.jobarr-toast').forEach(n => n.remove());
    const t = document.createElement('div');
    t.className = 'jobarr-toast';
    lines.forEach(l => { const d = document.createElement('div'); d.textContent = l; t.appendChild(d); });
    t.addEventListener('click', () => { t.remove(); if (onClick) onClick(); });
    (popup() || document.body).appendChild(t);
    if (!onClick) setTimeout(() => t.remove(), 9000);
  }

  function toast(res, opts) {
    const lines = ['Jobarr filled ' + res.filled + (res.filled === 1 ? ' field.' : ' fields.')];
    if (res.questions) lines.push(res.questions + ' open ' + (res.questions === 1 ? 'question' : 'questions') + (opts.autoDraft ? ': writing now.' : ': press "Write all" on the first one, or "Write it for me" under each.'));
    if (res.choices) lines.push('Working out ' + res.choices + ' more ' + (res.choices === 1 ? 'field.' : 'fields.'));
    (res.tidied || []).forEach(t => lines.push(t));
    if (res.agreed) lines.push('Ticked ' + res.agreed + (res.agreed === 1 ? ' agreement' : ' agreements') + ' you taught. The wording has not changed.');
    if (res.ticked) lines.push('Ticked ' + res.ticked + (res.ticked === 1 ? ' agreement box' : ' agreement boxes') + ', because you turned that on in Settings. Read what you agreed to.');
    if (res.yours.length) lines.push(res.yours.length + ' consent or signature ' + (res.yours.length === 1 ? 'field is' : 'fields are') + ' left for you, outlined on the page. Jobarr never signs for you unless you Teach it that exact box.');
    if (res.unknown.length) lines.push(res.unknown.length + ' it did not know (dashed outline).');
    lines.push('Check everything before you submit.');
    say(lines);
  }

  // ---------- ticking agreements and submitting: both are off unless you turn them on ----------

  const NOT_NEEDED = /newsletter|marketing|promotion|\bsms\b|text messages?|job alerts?|talent (community|network|pool)|subscribe|whats ?app|future (opportunit|opening|role)|other (jobs|roles|positions)|keep me (informed|updated|posted)|receive (emails?|updates|news|communications)/i;
  const AGREES = /agree|accept|acknowledg|certif|confirm|consent|attest|\bterms\b|privacy|i have read|understand|authori[sz]e|declar|true and (correct|complete|accurate)/i;
  function tickBoxes(res) {
    let n = 0;
    const done = [];
    for (const el of [...document.querySelectorAll('input[type=checkbox], [role=checkbox]')]) {
      if (el.closest('.jobarr-bar') || !reachable(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const input = el.tagName === 'INPUT', on = () => input ? el.checked : el.getAttribute('aria-checked') === 'true';
      if (on() || !(isVisible(el) || (el.parentElement && isVisible(el.parentElement)))) continue;
      const label = input ? (labelOf(el) || optionLabel(el)) : clean(el.getAttribute('aria-label') || el.textContent || labelOf(el));
      const must = el.required || el.getAttribute('aria-required') === 'true';
      if (!label || (!must && (NOT_NEEDED.test(label) || !AGREES.test(label)))) continue;
      el.click();
      if (!on() && input && el.labels && el.labels[0]) el.labels[0].click();
      if (!on()) continue;
      n++; done.push(label); mark(el, 'jobarr-hit');
    }
    res.ticked = n;
    if (n) res.yours = res.yours.filter(l => !done.some(d => d === l || d.includes(l) || l.includes(d)));
  }

  const SUBMIT = /^(submit|send)( (my|your|the|this))?( job)?( application)?$|^submit (and|&) (apply|finish)$|^apply( now)?$|^(finish|complete)( (my|your|the))? application$/i;
  const NEXT = /^(next|continue|save (and|&) (continue|next)|next step|proceed)$/i;
  // The form's own Submit button, but only when nothing is left open on the page.
  function submitButton(res, pending, taught, want) {
    if (pending || res.questions || res.missing.length || res.unknown.length || res.yours.length) return null;
    const empty = [...document.querySelectorAll('input, select, textarea')].filter(e => !e.closest('.jobarr-bar') && e.type !== 'hidden' && (e.required || e.getAttribute('aria-required') === 'true') && (isVisible(e) || e.type === 'checkbox' || e.type === 'radio'))
      .some(e => e.type === 'checkbox' ? !e.checked : e.type === 'radio' ? ![...document.querySelectorAll('input[type=radio]')].some(r => r.name === e.name && r.checked) : e.type === 'file' ? false : !String(e.value || '').trim());
    if (empty || document.querySelector('.jobarr-miss')) return null;
    if (taught) return taught;
    const all = [...document.querySelectorAll('button, input[type=submit], [role=button], a[class*=button], a[class*=btn]')].filter(b => !b.closest('.jobarr-bar') && reachable(b) && isVisible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && (t => (want.submit && SUBMIT.test(t)) || (want.next && NEXT.test(t)))(clean(b.value || b.textContent).replace(/[^\w& ]/g, '').trim()));
    return all.pop() || null;
  }
  async function pressSubmit(b) {
    const name = clean(b.value || b.textContent);
    for (let left = 8; left > 0; left--) {
      say(['Everything is filled. Jobarr presses "' + name + '" in ' + left + (left === 1 ? ' second.' : ' seconds.'), 'Press Stop, or Esc, to cancel. Click here to cancel too.'], () => stop());
      await sleep(1000);
      if (halt.on || !b.isConnected || !isVisible(b)) { say(['Jobarr did not submit. The page is as you left it.']); return; }
    }
    b.click();
  }

  // What Jobarr would put in a field today, for the teaching panel.
  const wantFor = (data, el, label) => { workStatus = data.profile.workStatus || ''; return lookup(data, new Map(), el, label, '').want || ''; };

  const X = window.__jobarr = { stop, busyNow: () => busy.size > 0, fill, writeAll, remember, writeFocused, _test: { isExt, answerChoices, isBlankOption, openChoices, wantsPhoto, tooAlike, choose, labelOf, similarity, matchRule, placeOf, addJobButton },
    _lib: { openUploads, uploadMenus, fileContext, halted: () => halt.on, track, ready, popup, clean, norm, tokens, similarity, sleep, noTail, isConsent, SECRET, choose, isVisible, fields, menuButtons, planSections, matchRule, yesNoPairs, isOn, labelOf, radioGroup, groupQuestion, optionLabel,
      attachFile, attachOnce, isPicker, isSkills, pills, usePicker, fillSkills, isBlankOption, setNative, isCombo, fillCombo, locked, comboText, antBox, formatFor, pickFromMenu, choicesOf, allMenus, PLACEHOLDER, mark, holder, addBar, write, send, wantFor, ownText, dateCaption, dateFromId, dateMates, leave } };
})();
