// "Teach Jobarr": click a question, or drag a box around several, and say what goes there.
// What you teach is kept with your details and used on every page that asks the same thing.
(() => {
  const X = window.__jobarr;
  if (!X || X.teach) return;
  const J = self.Jobarr, L = X._lib;
  const { clean, norm, tokens, similarity, sleep } = L;
  const HOST = location.hostname;
  const FILES = { 'Resume': 'jobarrResume', 'Cover letter': 'jobarrCover', 'Headshot': 'jobarrPhoto' };
  const TYPED = ['text', 'combo', 'rich', 'menu'];
  // Job boards share one address between companies, so the company's part of it counts too.
  const SITE = HOST + (/(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com)$/.test(HOST) ? '/' + location.pathname.split('/')[1] : '');
  const off = t => t.agree ? '' : t.kind !== 'date' && L.isConsent(t.label) ? 'Agreements and signatures are always left for you.'
    : L.SECRET.test(t.label) ? 'Jobarr never stores this kind of number or date.' : '';

  // ---------- every question on the page, in one shape ----------
  // { el, els, kind, label, options, multi, ctx, nth, sel, read(), put(value) }

  function cssPath(el) {
    const parts = [];
    for (let e = el; e && e !== document.body && e.parentElement; e = e.parentElement) {
      if (e.id && !/\d/.test(e.id) && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); return parts.join(' > '); }
      const same = [...e.parentElement.children].filter(c => c.tagName === e.tagName);
      parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(e) + 1) + ')' : ''));
    }
    return ['body'].concat(parts).join(' > ');
  }

  const pickOne = (texts, want, key) => {
    const i = texts.findIndex(t => norm(t) === norm(want));
    if (i >= 0) return i;
    const o = L.choose(texts.map((t, n) => ({ text: t, value: '', n })), want, key);
    return o ? o.n : -1;
  };
  const shown = e => L.isVisible(e) || (e.parentElement && L.isVisible(e.parentElement));

  // Everything you can read between the field before an agreement box and the field after it, and where its links go.
  // A taught agreement is only ticked while all of this stays exactly the same.
  const NAV = /^(back|next|continue|save|submit|cancel|previous|sign|log ?(in|out)|search|menu|apply)\b/i;
  function agreementText(box) {
    const stops = [...document.querySelectorAll('input:not([type=hidden]), select, textarea, button, [role=button]')].filter(e => e !== box && !e.contains(box) && !e.closest('.jobarr-bar')
      && (!/^(BUTTON|DIV|SPAN|A)$/.test(e.tagName) || e.getAttribute('aria-haspopup') || NAV.test(clean(e.textContent))) && (shown(e) || e.type === 'checkbox' || e.type === 'radio'));
    const before = stops.filter(e => box.compareDocumentPosition(e) & 2).pop(), after = stops.find(e => box.compareDocumentPosition(e) & 4);
    const title = norm(document.title), out = [], links = new Set();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode, p = n.nodeType === 3 ? n.parentElement : n;
      if ((before && (before.contains(n) || !(before.compareDocumentPosition(n) & 4))) || (after && !(after.compareDocumentPosition(n) & 2))) continue;
      if (!p || p.closest('script, style, noscript, select, textarea, button, [role=alert], [aria-hidden=true], .jobarr-bar, .jobarr-toast') || !L.isVisible(p)) continue;
      if (n.nodeType === 1) { if (/^(A|IFRAME)$/.test(n.tagName) && (n.href || n.src)) links.add(n.href || n.src); continue; }
      const t = clean(n.data);
      if (t && !(t.length > 3 && title.includes(norm(t)))) out.push(t); // the job's own title differs from job to job
    }
    return (out.join(' ') + (links.size ? ' [' + [...links].join(' ') + ']' : '')).replace(/\s+/g, ' ').trim();
  }
  const SIGNING = /(checking|ticking|selecting) (the|this) (check ?)?box|(handwritten|electronic|digital) signature/i;

  // ---------- dates ----------

  // A date box says so itself: its type, the pattern it shows, or its name.
  const PATTERN = /\b(m{1,4}|d{1,2}|y{2,4})([\/. -])(m{1,4}|d{1,2}|y{2,4})(?:\2(m{1,4}|d{1,2}|y{2,4}))?\b/i;
  const isDate = (el, label) => el.tagName === 'INPUT' && (/^(date|month)$/.test(el.type) || (/^(text|tel|)$/.test(el.type) && (PATTERN.test(el.placeholder) || PATTERN.test(label) || (/\bdate\b/i.test(label) && !/update/i.test(label)))));
  function putDate(el, v, label) {
    const iso = J.toIso(v);
    if (!iso) return false;
    const [y, m, d] = iso.split('-');
    if (el.type === 'date' || el.type === 'month') L.setNative(el, el.type === 'date' ? iso : y + '-' + m);
    else {
      const p = (PATTERN.exec(el.placeholder) || PATTERN.exec(label) || ['MM/DD/YYYY'])[0];
      const name = new Date(+y, m - 1, 1).toLocaleString('en-US', { month: 'long' });
      L.setNative(el, p.replace(/m+|d+|y+/gi, x => /^y/i.test(x) ? (x.length > 2 ? y : y.slice(2)) : /^d/i.test(x) ? (x.length > 1 ? d : String(+d)) : x.length > 3 ? name : x.length > 2 ? name.slice(0, 3) : x.length > 1 ? m : String(+m)));
    }
    L.leave(el);
    return !!el.value;
  }
  // Month, day and year in boxes of their own, filled together.
  async function putParts(parts, v) {
    const iso = J.toIso(v);
    if (!iso) return false;
    const [y, m, d] = iso.split('-').map(Number);
    for (const x of parts) {
      const n = partName(x);
      L.setNative(x, String(n === 'year' ? y : n === 'month' ? m : d));
      await sleep(60);
    }
    L.leave(parts[parts.length - 1]);
    return parts.every(x => x.value.trim());
  }
  const partName = x => { const s = (x.getAttribute('aria-label') || '') + ' ' + x.id; return /year|\byyyy\b/i.test(s) ? 'year' : /month|\bmm\b/i.test(s) ? 'month' : /day|\bdd\b/i.test(s) ? 'day' : ''; };

  // ---------- "Add" buttons of sections Jobarr does not add to on its own, such as Languages ----------

  const HEADS = 'h1, h2, h3, h4, h5, h6, [role=heading]';
  const noNumber = t => clean(t).replace(/[\s*:]*\d*[\s*:]*$/, '');
  function adders() {
    const heads = [...document.querySelectorAll(HEADS)].filter(L.isVisible), out = [];
    for (const b of document.querySelectorAll('button, [role=button], input[type=button], a[href^="#"]')) {
      const text = clean(b.textContent || b.value) || clean(b.getAttribute('aria-label'));
      if (!/^\W*add\b/i.test(text) || text.length > 60 || b.closest('.jobarr-bar') || !L.isVisible(b) || b.disabled || b.getAttribute('aria-disabled') === 'true' || (b.type === 'submit' && b.form)) continue;
      const group = b.closest('[role=group][aria-labelledby]'), named = group && document.getElementById(group.getAttribute('aria-labelledby'));
      const before = heads.filter(h => h.compareDocumentPosition(b) & 4 && !h.contains(b));
      const name = noNumber((named || before[before.length - 1] || { textContent: '' }).textContent);
      const own = clean(text.replace(/^\W*add\b/i, '').replace(/\b(another|more|new|an?|one|other|entry|item)\b/gi, ''));
      const section = name && name.length <= 60 ? name : own;
      // Jobs, schools and websites are added without teaching. Files, alerts and the like are not entries.
      if (!section || /experience|employ|work|\bjobs?\b|position|educat|school|degree|web ?site|\burl\b|file|resume|\bcv\b|upload|attach|document|alert|favou?rite|saved|cart|phone|address|email|photo|skill/i.test(section + ' ' + own)) continue;
      const first = before.find(h => norm(noNumber(h.textContent)) === norm(section)) || named || null;
      const has = el => group ? group.contains(el) : !!first && !!(first.compareDocumentPosition(el) & 4) && !!(b.compareDocumentPosition(el) & 2);
      if (!out.some(o => o.section === section)) out.push({ b, section, has });
    }
    return out;
  }
  // How many entries the section shows: the question asked most often in it.
  function entriesIn(a) {
    const n = new Map();
    L.fields().filter(e => e.type !== 'radio').concat(L.allMenus()).filter(e => a.has(e) && e !== a.b).forEach(e => { const k = norm(L.labelOf(e)); n.set(k, (n.get(k) || 0) + 1); });
    return Math.max(0, ...n.values());
  }
  async function pressAdd(section, want) {
    const find = () => adders().find(x => x.section === section);
    for (let i = 0; i < want && !L.halted(); i++) {
      const a = find(), was = a ? entriesIn(a) : 0;
      if (!a) return false;
      if (was >= want) return true;
      a.b.click();
      let now = was;
      for (let w = 0; w < 25 && now <= was && !L.halted(); w++) { await sleep(200); const x = find(); now = x ? entriesIn(x) : was; }
      if (now <= was) return false;
      await sleep(400); // the entry's dropdowns arrive a moment after its first box
    }
    const a = find();
    return !!a && entriesIn(a) >= want;
  }
  const COUNTS = ['1 entry', '2 entries', '3 entries', '4 entries', '5 entries'];

  function targets() {
    const places = adders();
    // Answered dropdowns count too, so an answer already there can be taught or corrected.
    const all = L.fields(), menus = L.allMenus(), plan = L.planSections(all.concat(menus));
    const out = [], done = new Set();
    const add = t => {
      const c = plan.get(t.el);
      t.els = t.els || [t.el];
      t.label = clean(t.label || '').slice(0, 300);
      t.ctx = c ? c.kind + ':' + (c.index || 0) : '';
      t.sect = t.kind === 'press' ? '' : (places.find(a => a.has(t.el)) || { section: '' }).section;
      t.key = (L.matchRule(t.el, t.label, '') || {}).key || '';
      t.sel = cssPath(t.el);
      out.push(t);
    };
    for (const { yes, no, label } of L.yesNoPairs()) {
      yes.parentElement.querySelectorAll('input').forEach(i => done.add(i)); // a hidden box that mirrors the two buttons
      add({ el: yes, els: [yes, no], kind: 'choice', label, options: ['Yes', 'No'], read: () => L.isOn(yes, no) ? 'Yes' : L.isOn(no, yes) ? 'No' : '',
        put: async v => { const b = /^yes/i.test(v) ? yes : no; if (!L.isOn(b, b === yes ? no : yes)) b.click(); return true; } });
    }
    for (const el of all) {
      if (done.has(el) || L.locked(el)) continue;
      const type = (el.type || '').toLowerCase();
      if (L.isPicker(el)) {
        if (!L.isVisible(el)) continue;
        // A search box where each answer has to be searched for and chosen. Typed words alone are not kept.
        const many = L.isSkills(el);
        add({ el, kind: many ? 'text' : 'menu', label: L.labelOf(el), read: () => L.pills(el).join(', '), put: async (v, key) => !!(await L.usePicker(el, many ? J.parseSkills(v) : [v], many ? 'skill' : key)).added });
        continue;
      }
      if (type === 'search' && L.isCombo(el) && L.antBox(el)) { if (L.isVisible(el)) add({ el, kind: 'combo', label: L.labelOf(el), read: () => L.comboText(el), put: (v, key) => L.fillCombo(el, v, key) }); continue; }
      if (['hidden', 'password', 'submit', 'button', 'reset', 'image', 'search', 'range', 'color'].includes(type)) continue;
      if (type === 'file') {
        if (shown(el)) add({ el, kind: 'file', label: L.labelOf(el) || 'Upload', options: Object.keys(FILES), read: () => '', put: v => L.attachOnce(el, FILES[v]) });
      } else if (type === 'radio') {
        const g = L.radioGroup(el, all);
        g.forEach(r => done.add(r));
        if (!g.some(shown)) continue;
        const names = g.map(L.optionLabel);
        add({ el, els: g, kind: 'choice', label: L.groupQuestion(g), options: names, read: () => { const i = g.findIndex(r => r.checked); return i < 0 ? '' : names[i]; },
          put: async (v, key) => { const i = pickOne(names, v, key); if (i < 0) return false; if (!g[i].checked) g[i].click(); return g[i].checked; } });
      } else if (type === 'checkbox') {
        let g = [el];
        for (let p = el.parentElement, i = 0; p && i < 6; i++, p = p.parentElement) {
          const inside = [...p.querySelectorAll('input, select, textarea')].filter(x => x.type !== 'hidden' && !x.closest('.jobarr-bar'));
          if (inside.some(x => x.type !== 'checkbox')) break;
          if (inside.length > g.length) { g = inside; if (L.groupQuestion(g)) break; }
        }
        if (g.length > 1 && g.some(c => L.isConsent(L.optionLabel(c)))) g = [el]; // an agreement always stands alone
        g.forEach(c => done.add(c));
        if (!g.some(shown)) continue;
        const names = g.map(L.optionLabel);
        if (g.length === 1) {
          if (/^(on|true|yes|1)?$/i.test(names[0])) names[0] = L.labelOf(el) || names[0];
          const words = agreementText(el);
          if (L.isConsent(names[0]) || SIGNING.test(words.slice(-600))) {
            add({ el, kind: 'choice', agree: words, label: names[0] || 'Agreement', options: ['Yes'], read: () => el.checked ? 'Yes' : '', put: async () => { if (!el.checked) el.click(); return el.checked; } });
            continue;
          }
          add({ el, kind: 'choice', label: names[0], options: ['Yes', 'No'], read: () => el.checked ? 'Yes' : '', put: async v => { if (el.checked !== /^yes/i.test(v)) el.click(); return true; } });
        } else {
          add({ el, els: g, kind: 'choice', multi: true, label: L.groupQuestion(g), options: names, read: () => names.filter((n, i) => g[i].checked).join(' | '),
            put: async v => { const want = v.split(' | ').map(norm); if (!names.some(n => want.includes(norm(n)))) return false; g.forEach((c, i) => { if (c.checked !== want.includes(norm(names[i]))) c.click(); }); return true; } });
        }
      } else if (el.getAttribute('role') === 'spinbutton' && L.dateMates(el).length > 1 && L.dateMates(el).every(partName)) {
        const parts = L.dateMates(el);
        parts.forEach(x => done.add(x));
        if (!parts.some(shown)) continue;
        add({ el, els: parts, kind: 'date', label: L.dateCaption(el) || L.dateFromId(el) || 'Date', read: () => {
          const g = n => (parts.find(x => partName(x) === n) || { value: '' }).value.trim();
          const now = parts.map(x => x.value.trim());
          return now.every(Boolean) ? (g('day') ? g('month') + '/' + g('day') + '/' + g('year') : g('month') + '/' + g('year')) : now.filter(Boolean).join('/');
        }, put: v => putParts(parts, v) });
      } else if (!L.isVisible(el)) continue;
      else if (isDate(el, L.labelOf(el))) { const l = L.labelOf(el); add({ el, kind: 'date', label: l, read: () => el.value.trim(), put: async v => putDate(el, v, l) || (!J.toIso(v) && /^(text|tel|)$/.test(el.type) && !!v && (L.setNative(el, v), true)) }); }
      else if (el.tagName === 'SELECT') {
        const opts = [...el.options].filter(o => !o.disabled && !L.isBlankOption(o)), names = opts.map(o => clean(o.text));
        add({ el, kind: 'choice', label: L.labelOf(el), options: names, read: () => { const o = el.options[el.selectedIndex]; return L.isBlankOption(o) ? '' : clean(o.text); },
          put: async (v, key) => { const i = pickOne(names, v, key); if (i < 0) return false; L.setNative(el, opts[i].value); return true; } });
      } else if (L.isCombo(el)) add({ el, kind: 'combo', label: L.labelOf(el), read: () => L.comboText(el), put: (v, key) => L.fillCombo(el, v, key) });
      else add({ el, kind: 'text', label: L.labelOf(el), read: () => el.value.trim(), put: async v => { const x = L.formatFor(el, v); if (!x) return false; L.setNative(el, x); return !!el.value.trim(); } });
    }
    // Buttons you can teach Jobarr to press once the page is filled: Submit, Next, Continue and the like.
    const adds = new Set(places.map(a => a.b));
    for (const b of document.querySelectorAll('button, input[type=submit], input[type=button], [role=button], a[class*=button], a[class*=btn]')) {
      const text = clean(b.value || b.textContent || b.getAttribute('aria-label'));
      if (!text || text.length > 40 || adds.has(b) || b.closest('.jobarr-bar, jobarr-panel') || !L.isVisible(b) || /^\W*(add|remove|delete|upload|attach|browse|choose|cancel|back|previous|close|sign (in|out)|log ?(in|out))\b/i.test(text) || b.getAttribute('aria-haspopup')) continue;
      add({ el: b, kind: 'go', label: 'Button: ' + text, read: () => '', put: async () => true });
    }
    for (const a of places) add({ el: a.b, kind: 'press', label: a.section + ': the Add button', options: COUNTS, read: () => '', put: v => pressAdd(a.section, parseInt(v) || 0) });
    for (const b of menus) add({ el: b, kind: 'menu', label: L.labelOf(b), read: () => { const v = L.ownText(b); return L.PLACEHOLDER.test(v) ? '' : v; }, put: (v, key) => L.pickFromMenu(b, v, key) });
    for (const el of document.querySelectorAll('[contenteditable=""], [contenteditable=true], [contenteditable=plaintext-only]')) {
      if (!L.isVisible(el) || el.closest('.jobarr-bar') || el.parentElement.closest('[contenteditable=true]')) continue;
      add({ el, kind: 'rich', label: L.labelOf(el), read: () => clean(el.innerText), put: async v => {
        el.focus();
        getSelection().selectAllChildren(el);
        document.execCommand('insertText', false, v);
        return !!clean(el.innerText);
      } });
    }
    // Choices drawn without real radio buttons.
    for (const g of document.querySelectorAll('[role=radiogroup]')) {
      const els = [...g.querySelectorAll('[role=radio]')].filter(e => e.tagName !== 'INPUT' && !e.querySelector('input') && L.isVisible(e));
      if (els.length < 2) continue;
      const names = els.map(e => clean(e.getAttribute('aria-label') || e.textContent));
      add({ el: els[0], els, kind: 'choice', label: L.groupQuestion(els), options: names, read: () => names.filter((n, i) => els[i].getAttribute('aria-checked') === 'true')[0] || '',
        put: async (v, key) => { const i = pickOne(names, v, key); if (i < 0) return false; if (els[i].getAttribute('aria-checked') !== 'true') els[i].click(); return true; } });
    }
    out.sort((a, b) => a.el === b.el ? 0 : (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
    const count = new Map();
    out.forEach(t => { const k = t.ctx + '|' + t.sect + '|' + norm(t.label); t.nth = count.get(k) || 0; count.set(k, t.nth + 1); });
    return out;
  }

  // ---------- areas with no real form field: a row of things to click ----------

  const NOT_A_CHOICE = /^(submit|apply|next|continue|save|back|cancel|close|upload|sign|log ?(in|out)|delete|remove|autofill)\b/i;
  function clickables(root) {
    return [...root.querySelectorAll('*')].filter(e => {
      if (e.closest('.jobarr-bar, svg, nav, header') || (e.tagName === 'A' && !/^(#|$)/.test(e.getAttribute('href') || '')) || (e.type === 'submit' && e.form)) return false;
      const t = clean(e.textContent);
      if (!t || t.length > 80 || NOT_A_CHOICE.test(t) || !L.isVisible(e)) return false;
      return e.matches('button, [role=button], [role=option], [role=checkbox], [role=radio]') || (getComputedStyle(e).cursor === 'pointer' && getComputedStyle(e.parentElement).cursor !== 'pointer');
    }).filter((e, i, a) => !a.some(o => o !== e && o.contains(e)));
  }

  const pressed = new WeakSet();
  function customFrom(box) {
    const els = clickables(box);
    if (els.length < 2 || els.length > 40) return null;
    const names = els.map(e => clean(e.textContent));
    let label = '';
    for (let p = box, i = 0; p && i < 4 && !label; i++, p = p.parentElement) {
      const c = p.cloneNode(true);
      c.querySelectorAll('script, style, .jobarr-bar').forEach(n => n.remove());
      let t = clean(c.textContent);
      names.forEach(n => { t = t.replace(n, ' '); });
      t = clean(t);
      if (t.length > 1 && t.length <= 400) label = t.slice(0, 300);
    }
    return { el: box, els, kind: 'custom', label, options: names, ctx: '', nth: 0, key: '', sel: cssPath(box), read: () => names.find((n, i) => L.isOn(els[i], els[i ? 0 : 1])) || '',
      put: async v => { const i = names.findIndex(n => norm(n) === norm(v)); if (i < 0) return false; if (!pressed.has(els[i]) && !L.isOn(els[i], els[i ? 0 : 1])) { pressed.add(els[i]); els[i].click(); } return true; } };
  }

  // ---------- matching what you taught to a question ----------

  function same(r, t) {
    if (t.agree || (r.use && r.use.agree)) return !!t.agree && r.site === SITE && r.use.agree === t.agree;
    if (t.kind === 'go' || r.kind === 'go') return t.kind === r.kind && r.host === HOST && norm(r.label) === norm(t.label);
    if ((r.kind === 'file') !== (t.kind === 'file') || (r.kind === 'custom') !== (t.kind === 'custom') || (r.kind === 'press') !== (t.kind === 'press')) return false;
    if ((r.ctx || '') !== t.ctx || (r.nth || 0) !== t.nth) return false;
    const here = r.host === HOST || (!!t.sect && norm(r.sect || '') === norm(t.sect)); // "Language" under Languages is the same question everywhere
    if (t.kind === 'custom') return r.host === HOST && r.sel === t.sel;
    if (!t.label || !r.label) return r.host === HOST && !t.label && r.path === location.pathname && r.sel === t.sel;
    // One-word labels such as "Other" mean something different on every site.
    // "Date" beside a signature means the day you sign, wherever it is.
    const signing = r.use && r.use.day && !r.use.day.on && t.kind === 'date' && !t.ctx;
    if (!here && !signing && (t.nth || (tokens(t.label).length < 2 && !(r.use && r.use.key)))) return false;
    const mine = L.noTail(r.label) || r.label; // saved before Jobarr dropped "Select One" from the question
    return norm(mine) === norm(t.label) || (tokens(t.label).length >= 4 && similarity(mine, t.label) >= 0.9);
  }
  const ruleFor = (data, t) => data.taught.find(r => same(r, t)) || null;
  const valueOf = (data, r) => r.use.agree ? 'Yes' : r.use.day ? J.dayText(r.use.day) : r.use.key ? J.valueFor(data, r.use.key) : r.use.text || '';

  function withCustom(data, list) {
    data.taught.filter(r => r.kind === 'custom' && r.host === HOST).forEach(r => {
      let box = null;
      try { box = document.querySelector(r.sel); } catch (e) { /* the page changed */ }
      const t = box && customFrom(box);
      if (t && (r.options || []).every(o => t.options.includes(o))) list.push(t);
    });
    return list;
  }

  // Called first when a page is filled. Never replaces something already there.
  // A button you taught Jobarr to press on this site, if it is on the page now.
  X.taughtGo = data => { const t = targets().filter(x => x.kind === 'go' && !x.el.disabled && x.el.getAttribute('aria-disabled') !== 'true').reverse().find(x => ruleFor(data, x)); return t ? t.el : null; };

  X.applyTaught = async data => {
    const res = { filled: 0, els: new Set(), ai: [], agreed: 0, changed: [] };
    // Entries first, so their boxes can be filled below.
    for (const t of targets().filter(x => x.kind === 'press')) {
      const r = !L.halted() && ruleFor(data, t);
      if (r) await Promise.resolve(t.put(r.use.text)).catch(() => false);
    }
    for (const t of withCustom(data, targets())) {
      if (L.halted()) break;
      if (t.kind === 'press' || t.kind === 'go') continue;
      const r = ruleFor(data, t);
      if (t.agree && !r && !t.read()) {
        // Never taught, or it says something else now. Point it out, so it does not look missed.
        res.changed.push(t.label);
        L.mark(spot(t), 'jobarr-miss');
      }
      if (!r || off(t) || t.read() || !t.el.isConnected) continue;
      if (t.kind === 'file' && t.el.files.length) continue;
      if (L.isPicker(t.el) && (r.use.ai || (L.isSkills(t.el) && data.skills.length))) continue; // picked later from your skills, one at a time
      if (r.use.ai) { if (t.kind === 'text') { res.ai.push({ el: t.el, label: t.label, kind: t.el.tagName === 'TEXTAREA' ? 'long' : 'short' }); res.els.add(t.el); } continue; }
      const v = valueOf(data, r);
      if (!v || !(await Promise.resolve(t.put(v, t.key)).catch(() => false))) continue;
      t.els.forEach(e => res.els.add(e));
      L.mark(spot(t), 'jobarr-hit');
      res.filled++;
      if (t.agree) res.agreed++;
    }
    return res;
  };

  // ---------- the overlay ----------

  const spot = t => t.els.length > 1 ? L.holder(t.els) : L.isVisible(t.el) ? t.el : t.el.parentElement;
  const rectOf = t => {
    const rs = t.els.map(e => (L.isVisible(e) ? e : e.parentElement || e).getBoundingClientRect());
    return { l: Math.min(...rs.map(r => r.left)), t: Math.min(...rs.map(r => r.top)), r: Math.max(...rs.map(r => r.right)), b: Math.max(...rs.map(r => r.bottom)) };
  };
  // The whole question around a field: its text and its choices, but nobody else's field.
  function boxOf(t, list) {
    let best = spot(t);
    for (let p = best, i = 0; p && p !== document.body && i < 7; i++, p = p.parentElement) {
      if (list.some(o => o !== t && o.els.some(e => p.contains(e)))) break;
      best = p;
    }
    return best;
  }

  const CSS_TEXT = `
    :host { all: initial; }
    * { box-sizing: border-box; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
    .layer { position: fixed; inset: 0; cursor: crosshair; background: rgba(21, 48, 47, 0.06); }
    .box { position: fixed; pointer-events: none; border-radius: 6px; }
    .hover { border: 2px solid #166e6a; background: rgba(22, 110, 106, 0.10); }
    .drag { border: 2px dashed #166e6a; background: rgba(22, 110, 106, 0.14); }
    .known { border: 2px solid rgba(46, 158, 107, 0.8); }
    .known::after { content: "Taught"; position: absolute; top: -10px; right: 6px; padding: 0 6px; border-radius: 8px; background: #2e9e6b; color: #fff; font-size: 11px; line-height: 16px; }
    .chosen { border: 3px solid #e08a00; }
    .panel { position: fixed; top: 16px; right: 16px; width: 360px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); overflow: auto; padding: 14px; border-radius: 12px; background: #fff; color: #17292a; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35); }
    .panel.left { right: auto; left: 16px; }
    h2 { margin: 0 0 4px; font-size: 15px; font-weight: 700; }
    p { margin: 0 0 8px; color: #4c6163; }
    .row { padding: 10px 0; border-top: 1px solid #dde6e6; }
    .q { display: block; font-weight: 600; margin-bottom: 6px; overflow-wrap: anywhere; }
    select, textarea, input[type=text], input[type=number], input[type=date] { width: 100%; padding: 6px 8px; border: 1px solid #9fb3b3; border-radius: 6px; background: #fff; color: #17292a; }
    input[type=number], input[type=date], .says { margin-top: 6px; }
    textarea { min-height: 54px; margin-top: 6px; resize: vertical; }
    label.opt { display: flex; gap: 6px; padding: 2px 0; }
    .btns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    button { padding: 6px 12px; border: 1px solid #166e6a; border-radius: 6px; background: #fff; color: #166e6a; cursor: pointer; }
    button.main { background: #166e6a; color: #fff; }
    button.link { border: 0; padding: 4px 0; text-decoration: underline; }
    :focus-visible { outline: 2px solid #e08a00; outline-offset: 1px; }
  `;

  let ui = null;
  const stop = () => {
    if (!ui) return;
    ui.live = false;
    window.removeEventListener('keydown', ui.onKey, true);
    ui.host.remove();
    ui = null;
  };
  X.teachStop = () => { stop(); return { ok: true }; };
  const finish = () => { stop(); L.send({ type: 'jobarr-teach-stop' }); };

  const make = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); kids.filter(Boolean).forEach(k => n.append(k)); return n; };

  X.teach = async () => {
    stop();
    const me = ui = { live: true, host: make('div'), chosen: [], list: [], data: await J.load() };
    me.host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
    const root = me.host.attachShadow({ mode: 'open' });
    const layer = make('div', { className: 'layer' }), marks = make('div'), panel = make('div', { className: 'panel' });
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Teach Jobarr');
    root.append(make('style', { textContent: CSS_TEXT }), layer, marks, panel);
    const inside = L.popup();
    (inside || document.documentElement).append(me.host);
    if (inside) { // above the pop-up, whatever its own shape
      me.host.popover = 'manual';
      me.host.style.cssText += 'width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;display:block;';
      me.host.showPopover();
    }
    // Typing in the panel must not reach the page's own shortcuts.
    ['keydown', 'keyup', 'keypress', 'input', 'change', 'pointerdown', 'mousedown', 'click', 'focusin'].forEach(t => panel.addEventListener(t, e => e.stopPropagation()));
    me.onKey = e => { if (e.key === 'Escape' && e.isTrusted) { e.preventDefault(); e.stopPropagation(); finish(); } };
    window.addEventListener('keydown', me.onKey, true);

    const refresh = () => {
      me.list = withCustom(me.data, targets());
      me.list.forEach(t => { t.box = t.kind === 'custom' || t.kind === 'press' || t.kind === 'go' ? t.el : boxOf(t, me.list); });
    };
    refresh();

    let start = null, at = null;
    const regionAt = (x, y) => {
      const hits = me.list.filter(t => { const r = t.box.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
      const area = t => { const r = t.box.getBoundingClientRect(); return r.width * r.height; };
      return hits.sort((a, b) => area(a) - area(b))[0] || null;
    };
    const dragRect = () => start && at && (Math.abs(at.x - start.x) > 6 || Math.abs(at.y - start.y) > 6)
      ? { l: Math.min(start.x, at.x), t: Math.min(start.y, at.y), r: Math.max(start.x, at.x), b: Math.max(start.y, at.y) } : null;

    const draw = () => {
      if (!me.live) return;
      const boxes = [];
      const put = (r, cls) => boxes.push([r.l !== undefined ? r : { l: r.left, t: r.top, r: r.right, b: r.bottom }, cls]);
      me.list.forEach(t => { if (ruleFor(me.data, t)) put(t.box.getBoundingClientRect(), 'known'); });
      me.chosen.forEach(t => put(t.box.getBoundingClientRect(), 'chosen'));
      const d = dragRect();
      if (d) put(d, 'drag');
      else if (at && !start) { const t = regionAt(at.x, at.y); if (t) put(t.box.getBoundingClientRect(), 'hover'); }
      while (marks.children.length > boxes.length) marks.lastChild.remove();
      boxes.forEach(([r, cls], i) => {
        const b = marks.children[i] || marks.appendChild(make('div'));
        b.className = 'box ' + cls;
        b.style.cssText = 'left:' + (r.l - 4) + 'px;top:' + (r.t - 4) + 'px;width:' + (r.r - r.l + 8) + 'px;height:' + (r.b - r.t + 8) + 'px';
      });
      requestAnimationFrame(draw);
    };
    draw();

    layer.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); refresh(); start = at = { x: e.clientX, y: e.clientY }; layer.setPointerCapture(e.pointerId); });
    layer.addEventListener('pointermove', e => { at = { x: e.clientX, y: e.clientY }; });
    layer.addEventListener('pointerleave', () => { if (!start) at = null; });
    layer.addEventListener('pointercancel', () => { start = null; });
    layer.addEventListener('wheel', e => {
      e.preventDefault();
      const under = document.elementsFromPoint(e.clientX, e.clientY).find(n => n !== me.host) || document.body;
      let s = under;
      while (s && s !== document.body && s !== document.documentElement && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
      if (!s || s === document.body || s === document.documentElement) s = document.scrollingElement;
      const was = s.scrollTop;
      s.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      if (start) start.y -= s.scrollTop - was; // the corner you started from moves with the page
    }, { passive: false });
    layer.addEventListener('pointerup', e => {
      if (!start) return;
      at = { x: e.clientX, y: e.clientY };
      const d = dragRect(), x = at.x, y = at.y;
      start = null;
      if (!d) { const t = regionAt(x, y); choose(t ? [t] : [], t ? '' : 'There is no question right there. Drag a box around the whole area instead.', x); return; }
      const hit = me.list.filter(t => { const r = rectOf(t); return r.l < d.r && r.r > d.l && r.t < d.b && r.b > d.t; });
      const inside = clickables(document.body).filter(n => !me.list.some(t => t.kind !== 'custom' && t.box.contains(n))).filter(n => { const r = n.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return cx > d.l && cx < d.r && cy > d.t && cy < d.b; });
      const c = inside.length > 1 && !hit.some(t => t.kind === 'custom') ? customFrom(L.holder(inside)) : null;
      if (c && !me.list.some(t => t.kind !== 'custom' && c.el.contains(t.el))) { c.box = c.el; hit.push(c); }
      choose(hit, hit.length ? '' : 'Jobarr found nothing to fill in that area. Try a slightly bigger box.', d.r);
    });

    function choose(list, note, x) {
      me.chosen = list;
      const wide = Math.min(360, innerWidth - 32);
      panel.classList.toggle('left', x > innerWidth - wide - 40 && x > innerWidth / 2);
      render(note);
    }

    // Dropdowns are opened one after another to read their choices.
    let reading = Promise.resolve();
    const lists = new WeakMap();
    // What to fill, chosen for one question. Returns { node, get() } where get() is null when left empty.
    function editor(t) {
      const rule = ruleFor(me.data, t), now = t.read(), row = make('div', { className: 'row' });
      const title = make('span', { className: 'q', textContent: t.label ? (t.label.length > 160 ? t.label.slice(0, 160) + '…' : t.label) : 'A field with no name' });
      row.append(title);
      const why = off(t);
      if (why) { row.append(make('p', { textContent: why })); return { node: row, get: () => null }; }
      const name = (n, what) => { n.setAttribute('aria-label', what + (t.label ? ': ' + t.label : '')); return n; };
      let get;
      const hint = t.kind === 'press' ? COUNTS[0] : !rule && t.label ? L.wantFor(me.data, t.el, t.label) : '';
      const known = rule && !rule.use.ai ? valueOf(me.data, rule) : '';
      if (t.kind === 'press') row.append(make('p', { textContent: 'How many entries should this section have? Jobarr presses Add until it does. Then select the new boxes to teach what goes in them.' }));
      if (t.kind === 'go') {
        const c = make('input', { type: 'checkbox', checked: !!rule });
        row.append(make('p', { textContent: 'Jobarr presses this button by itself on this site, once the page is filled and nothing is left open. It counts down 8 seconds first, and Stop or Esc cancels. If this button sends your application, that cannot be taken back.' }),
          make('label', { className: 'opt' }, c, 'Press this button for me when the page is filled.'));
        get = () => c.checked ? { go: true } : null;
      } else if (t.agree) {
        const c = make('input', { type: 'checkbox', checked: !!rule });
        row.append(make('p', { textContent: 'This can count as your signature, so read it first. Jobarr will tick it only on this site, and only while every word stays the same. If anything changes, it is left for you.' }),
          make('label', { className: 'opt' }, c, 'I have read this. Tick it for me next time too.'));
        get = () => c.checked ? { agree: t.agree } : null;
      } else if (t.kind === 'date') {
        const day = (rule && rule.use.day) || null, was = J.toIso(now) || (rule && !day ? J.toIso(known) : '');
        const s = name(make('select'), 'Which date'), add = name(make('input', { type: 'number', min: '-3650', max: '3650', value: day && day.add ? String(day.add) : '14' }), 'Days from today'), on = name(make('input', { type: 'date', value: (day && day.on) || was || '' }), 'Date');
        [['', 'Choose which date…'], ['today', "Today's date"], ['add', 'A number of days from today'], ['on', 'Another date']].forEach(([value, textContent]) => s.append(make('option', { value, textContent })));
        s.value = day ? (day.on ? 'on' : day.add ? 'add' : 'today') : was ? (was === J.dayText({ add: 0 }) ? 'today' : 'on') : /^(today.?s date|(signature |signing |signed )?date( signed| of signature)?)$/i.test(t.label.trim()) ? 'today' : '';
        const says = make('p', { className: 'says' });
        const pick = () => s.value === 'on' ? (on.value ? { on: on.value } : null) : s.value === 'today' ? { add: 0 } : s.value === 'add' && /^-?\d{1,4}$/.test(add.value.trim()) ? { add: +add.value } : null;
        const sync = () => {
          add.style.display = s.value === 'add' ? '' : 'none';
          on.style.display = s.value === 'on' ? '' : 'none';
          const p = pick();
          says.textContent = !p ? (s.value ? 'Choose a date.' : '') : p.on ? 'Always ' + J.dayShow(p) + '.' : 'Worked out each time you fill. Right now: ' + J.dayShow(p) + '.';
        };
        [s, add, on].forEach(x => { x.addEventListener('change', sync); x.addEventListener('input', sync); });
        sync();
        row.append(s, add, on, says);
        get = () => { const p = pick(); return p ? { day: p } : null; };
      } else if (!TYPED.includes(t.kind)) {
        const want = now || known || hint;
        if (t.multi) {
          const on = want.split(' | ').map(norm);
          const cbs = t.options.map(o => { const c = make('input', { type: 'checkbox', checked: on.includes(norm(o)) }); row.append(make('label', { className: 'opt' }, c, o)); return c; });
          get = () => { const v = t.options.filter((o, i) => cbs[i].checked).join(' | '); return v ? { text: v } : null; };
        } else {
          const s = name(make('select'), 'Answer');
          s.append(make('option', { value: '', textContent: 'Choose what to pick…' }));
          t.options.forEach((o, i) => s.append(make('option', { value: String(i), textContent: o })));
          const i = want ? pickOne(t.options, want, t.key) : -1;
          s.value = i >= 0 ? String(i) : '';
          row.append(s);
          get = () => s.value === '' ? null : { text: t.options[+s.value] };
        }
      } else {
        const s = name(make('select'), 'What to fill'), box = name(make('textarea'), 'Text to type');
        // A dropdown is taught by picking from its own list, not by typing.
        const picks = t.kind === 'menu' || t.kind === 'combo';
        const find = name(make('input', { type: 'text', placeholder: 'Find in the list' }), 'Find a choice'), list = name(make('select', { size: 7 }), 'Choices'), tell = make('p', { className: 'says', textContent: 'Reading the choices…' });
        let names = [], chosen = '';
        if (picks) {
          s.append(make('option', { value: 'pick', textContent: 'Pick from its list' }));
          const show = () => {
            const q = norm(find.value), fit = names.filter(n => !q || norm(n).includes(q)), top = fit.slice(0, 300);
            list.textContent = '';
            top.forEach(n => list.append(make('option', { value: n, textContent: n })));
            list.value = top.includes(chosen) ? chosen : '';
            tell.textContent = !fit.length ? 'Nothing in the list matches.' : chosen ? 'Chosen: ' + chosen : names.length + ' choices. Pick one.';
          };
          find.addEventListener('input', show);
          list.addEventListener('change', () => { chosen = list.value; show(); });
          reading = reading.then(async () => {
            if (!me.live || !row.isConnected) return;
            if (!lists.has(t.el)) lists.set(t.el, await L.choicesOf(t.el).catch(() => []));
            names = lists.get(t.el);
            if (!names.length) { lists.delete(t.el); s.querySelector('[value=pick]').remove(); if (!s.value || s.value === 'pick') s.value = 'text'; sync(); return; }
            const want = now || (rule && rule.use.text) || hint || known, i = want && !chosen ? pickOne(names, want, t.key) : -1;
            if (i >= 0) chosen = names[i];
            show();
            sync();
            if (chosen && list.selectedOptions[0]) list.selectedOptions[0].scrollIntoView({ block: 'nearest' });
            if (me.live && row.parentElement && s.value === 'pick') (names.length > 7 ? find : list).focus();
          }).catch(() => {});
        }
        s.append(make('option', { value: 'text', textContent: 'Type this text' }));
        if (t.kind === 'text') s.append(make('option', { value: 'ai', textContent: 'Let the AI write it for each job' }));
        const details = make('optgroup', { label: 'From my details' });
        J.FIELDS.forEach(f => {
          const v = J.valueFor(me.data, f.key);
          if (v && f.key !== 'authNoSponsor') details.append(make('option', { value: 'key:' + f.key, textContent: (f.label || { fullName: 'Full name', location: 'City and state' }[f.key]) + ': ' + (v.length > 40 ? v.slice(0, 40) + '…' : v) }));
        });
        if (details.children.length) s.append(details);
        const fromRule = rule && (rule.use.ai ? 'ai' : rule.use.key ? 'key:' + rule.use.key : 'text');
        const fits = t.key && hint && J.valueFor(me.data, t.key) === hint && (!now || norm(now) === norm(hint)) ? 'key:' + t.key : 'text';
        s.value = picks ? (fromRule && fromRule.startsWith('key:') ? fromRule : 'pick') : fromRule || fits;
        if (!s.value) s.value = 'text';
        box.value = now || (rule && rule.use.text) || hint;
        const sync = () => { box.hidden = s.value !== 'text'; box.style.display = box.hidden ? 'none' : ''; [tell, find, list].forEach(n => { n.style.display = s.value === 'pick' && (n === tell || names.length) && (n !== find || names.length > 11) ? '' : 'none'; }); };
        s.addEventListener('change', sync);
        sync();
        row.append(s, box);
        if (picks) row.append(find, list, tell);
        get = () => s.value === 'pick' ? (chosen ? { text: chosen } : null) : s.value === 'ai' ? { ai: true } : s.value.startsWith('key:') ? { key: s.value.slice(4) } : box.value.trim() ? { text: box.value.trim() } : null;
      }
      if (rule) {
        row.append(make('button', { type: 'button', className: 'link', textContent: 'Forget this one', onclick: async () => {
          const d = await J.load();
          d.taught = d.taught.filter(r => r.id !== rule.id);
          await J.save(d);
          me.data = d;
          render('Forgotten.');
        } }));
      }
      return { node: row, get };
    }

    async function saveAll(rows) {
      await reading;
      const d = await J.load(), todo = [];
      rows.forEach(({ t, ed }) => {
        const use = ed.get();
        if (!use) return;
        d.taught = d.taught.filter(r => !same(r, t) && !(t.agree && r.use.agree && r.site === SITE && norm(r.label) === norm(t.label)));
        d.taught.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), host: HOST, path: location.pathname, label: t.label, kind: t.kind, ctx: t.ctx, nth: t.nth, sect: t.sect || undefined, sel: t.sel, options: t.kind === 'custom' ? t.options : undefined, site: t.agree ? SITE : undefined, use });
        todo.push({ t, use });
      });
      if (!todo.length) { render('Nothing chosen yet. Pick or type an answer first.', true); return; }
      await J.save(d);
      me.data = d;
      let ok = 0, ai = 0;
      const failed = [];
      for (const { t, use } of todo) {
        if (t.kind === 'go') { ok++; continue; }
        if (use.ai && L.isSkills(t.el)) { const r = await L.track(L.fillSkills(t.el, d, true)); if (r.added || L.pills(t.el).length) ok++; else failed.push(t.label); continue; }
        if (use.ai) { ai++; const api = L.addBar({ el: t.el, label: t.label, kind: t.el.tagName === 'TEXTAREA' ? 'long' : 'short' }); if (!t.read()) L.write(api, null); continue; }
        if (t.kind === 'file' && t.el.files.length) { ok++; continue; }
        const v = valueOf(d, { use });
        if (use.day && t.read() && J.toIso(t.read()) === v) { ok++; continue; }
        if (t.read() && norm(t.read()) === norm(v)) { ok++; continue; } // it says that already
        if (await Promise.resolve(t.put(v, t.key)).catch(() => false)) { ok++; L.mark(spot(t), 'jobarr-hit'); } else failed.push(t.label || 'a field');
      }
      await sleep(100);
      if (!me.live) return;
      refresh();
      me.chosen = [];
      if (todo.every(x => x.t.kind === 'press')) { render(ok ? 'Saved, and the entry is open. Now select its boxes to teach what goes in them.' : 'Saved, but the button did not open a new entry.'); return; }
      render('Saved ' + todo.length + (todo.length === 1 ? ' answer' : ' answers') + (ok ? ' and filled ' + ok : '') + '.' + (ai ? ' The AI is writing ' + ai + '.' : '') + (failed.length ? ' Could not fill: ' + failed.join(', ') + '.' : '') + ' Select the next area, or press Done.');
    }

    let rows = [];
    function render(note, keep) {
      if (keep) { panel.querySelector('.note').textContent = note; return; }
      panel.textContent = '';
      const status = make('p', { className: 'note', textContent: note || (me.chosen.length ? 'Say what goes here. Jobarr fills it now, and again whenever a form asks the same thing.' : (matchMedia('(pointer: coarse)').matches ? 'Tap a question. Scroll as usual.' : 'Click a question, or drag a box around several. Scroll as usual. Press Esc to stop.')) });
      status.setAttribute('role', 'status');
      panel.append(make('h2', { textContent: 'Teach Jobarr' }), status);
      rows = me.chosen.map(t => ({ t, ed: editor(t) }));
      rows.forEach(r => panel.append(r.ed.node));
      const btns = make('div', { className: 'btns' });
      if (rows.length) btns.append(make('button', { type: 'button', className: 'main', textContent: 'Save and fill', onclick: e => { e.target.disabled = true; saveAll(rows).finally(() => { e.target.disabled = false; }); } }),
        make('button', { type: 'button', textContent: 'Pick another area', onclick: () => { me.chosen = []; render(); } }));
      btns.append(make('button', { type: 'button', textContent: 'Done', onclick: finish }));
      panel.append(btns);
      const first = panel.querySelector('.row select, .row textarea, .row input');
      if (first) first.focus();
    }
    render();
    // Inside an embedded form the page around it has its own panel, so a frame with no fields stays out of the way.
    if (window !== window.top && !me.list.length) stop();
    return { ok: true, fields: me.list.length };
  };

  // Remembers what you picked for one box, as if you had taught it.
  X.learnPick = async (el, text) => {
    const t = targets().find(x => x.el === el);
    if (!t || !t.label || off(t)) return false;
    const d = await J.load();
    d.taught = d.taught.filter(r => !same(r, t));
    d.taught.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), host: HOST, path: location.pathname, label: t.label, kind: t.kind, ctx: t.ctx, nth: t.nth, sect: t.sect || undefined, sel: t.sel, use: { text } });
    await J.save(d);
    return true;
  };

  X._teach = { targets, same, ruleFor, customFrom };
})();
