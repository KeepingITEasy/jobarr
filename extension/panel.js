// Watches for job application pages and shows a small floating Jobarr panel on them.
// On a page it recognises it fills by itself once (a setting turns that off). It never submits, and the button is always there.
(() => {
  if (window.__jobarrPanel) return;
  window.__jobarrPanel = true;
  const TOP = window === window.top;
  document.querySelectorAll('jobarr-panel').forEach(n => n.remove()); // left by an older copy

  const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
  const send = msg => new Promise(resolve => {
    try { chrome.runtime.sendMessage(msg, r => resolve(chrome.runtime.lastError ? null : r)); } catch (e) { resolve(null); }
  });

  // ---------- is this an application? ----------

  const JOB_HOST = /(^|\.)(myworkdayjobs\.com|myworkdaysite\.com|icims\.com|greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|jobvite\.com|taleo\.net|workable\.com|bamboohr\.com|successfactors\.(com|eu)|oraclecloud\.com|ultipro\.com|paylocity\.com|paycomonline\.net|breezy\.hr|recruitee\.com|applytojob\.com|dayforcehcm\.com|eightfold\.ai|avature\.net|rippling\.com|indeed\.com)$/i;
  const APPLY = /\/(apply|application|applications|applymanually|autofillwithresume|jobapplication|job_app|oneclick-ui)(\/|$|\.|\?)|[?&](mode=apply|apply=|application_id=)/i;
  const CAREERS = /career|\/jobs?\b|\/job-|recruit|hiring|vacanc|position/i;
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const SIGNS = [
    [3, /\b(upload|attach|drop|submit|add|select|your)\b.{0,30}\b(resume|résumé|cv)\b|\b(resume|résumé)\s*(\/|or|and)?\s*(cv|cover letter)?\s*\*?$/im], [2, /cover letter/i],
    [1, /first name|given name|full name|legal name/i], [1, /\bphone\b|mobile number/i], [1, /linked ?in/i], [1, /e-?mail/i],
    [3, /(authori[sz]ed|eligible|eligibility|right) to work|sponsorship|work visa/i],
    [2, /veteran status|protected veteran|disability status|voluntary (disclosure|self)|self.?identif|equal (employment )?opportunity/i],
    [2, /how did you hear about (us|this)|desired salary|salary expectation|notice period|earliest start date|non-?compete|previously (worked|employed) (for|at|by)/i],
    [2, /(work|professional|employment) (experience|history)|my experience/i], [1, /\beducation\b|\bdegree\b|field of study/i],
    [3, /(submit|send|review|complete|start|continue) (my |your |this )?(job )?application\b|apply (for|to) this (job|position|role)|application questions/i]
  ];
  const DONE = /(thank you|thanks) for (applying|your application|submitting your application|your interest)|application (has been |was |is )?(successfully )?(submitted|received|complete\b)|you('ve| have) (successfully )?applied/i;

  const popup = () => [...document.querySelectorAll('dialog[open]')].filter(d => d.matches(':modal')).pop() || null;
  // LinkedIn applies in a pop-up on top of the posting. The page behind it is never an application.
  const LINKEDIN = /(^|\.)linkedin\.com$/.test(location.hostname);
  const easyApply = () => [...document.querySelectorAll('dialog[open], [role=dialog]')].some(d => shown(d) && /^\s*(apply to |easy apply\b)/i.test((d.getAttribute('aria-label') || '') || (d.querySelector('h1, h2, h3') || d).textContent.trim().slice(0, 200)));

  function looksLikeApplication() {
    if (LINKEDIN) return easyApply();
    const all = [...document.querySelectorAll('input, select, textarea, [aria-haspopup=listbox]')];
    // A sign-in page. Some applications also ask for a new password at the end, but those want your resume too.
    if (all.some(e => e.type === 'password' && shown(e)) && (!all.some(e => e.type === 'file') || all.filter(shown).length < 7)) return false;
    const boxes = all.filter(e => e.type === 'file' || (!['hidden', 'submit', 'button', 'reset', 'image', 'search'].includes(e.type) && !/search/i.test(e.getAttribute('role') || '') && shown(e)));
    const host = JOB_HOST.test(location.hostname), apply = APPLY.test(location.pathname + location.search);
    if (!boxes.length) return false;
    const text = (document.body.innerText || '').slice(0, 60000);
    if (DONE.test(text) && boxes.length < 3) return false;
    if (boxes.some(e => /^(cc-|cardnumber)/i.test(e.autocomplete || ''))) return false;
    if (host && apply) return true;
    // A posting, a job search or an article can use the same words. What counts is being asked for them in a form.
    if (boxes.length < 3) return false;
    const asked = boxes.slice(0, 150).map(e => {
      const id = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]');
      const wrap = e.closest('label, fieldset, [role=group]');
      const near = e.parentElement && e.parentElement.parentElement;
      const t = [id && id.textContent, e.getAttribute('aria-label'), e.placeholder, e.name, wrap && wrap.textContent, near && near.textContent.length < 300 ? near.textContent : '', e.type === 'file' ? 'upload ' + (near ? near.textContent.slice(0, 200) : '') : ''];
      return t.filter(Boolean).join(' ').slice(0, 600);
    }).join('\n') + '\n' + [...document.querySelectorAll('h1, h2, h3, h4, legend, button, input[type=submit]')].slice(0, 200).map(e => e.textContent || e.value).join('\n');
    if (/card number|shipping address|order total|add to (cart|bag)/i.test(asked)) return false; // a checkout
    const score = SIGNS.reduce((n, [w, re]) => n + (re.test(asked) ? w : 0), 0) + (host ? 2 : 0) + (apply ? 3 : 0) + (CAREERS.test(location.href) ? 1 : 0);
    // Name, email and phone alone are a contact form. Something about a job has to be asked as well.
    const aboutJob = SIGNS.some(([w, re]) => w > 1 && re.test(asked));
    return aboutJob && score >= 6;
  }

  // Pages of one application share an address up to "apply". A step with nothing to fill, such as Review, still belongs to it.
  const flowOf = () => {
    const m = APPLY.exec(location.pathname);
    const path = m ? location.pathname.slice(0, m.index + m[0].length) : location.pathname.replace(/\/[^/]*$/, '/');
    return location.host + path.replace(/\/+$/, '');
  };
  const memory = {
    get: k => { try { return sessionStorage.getItem('jobarr-' + k) || ''; } catch (e) { return ''; } },
    set: (k, v) => { try { sessionStorage.setItem('jobarr-' + k, v); } catch (e) { /* blocked by the site */ } }
  };
  function belongs() {
    if (looksLikeApplication()) { memory.set('flow', flowOf()); return true; }
    if (LINKEDIN) return false;
    const signIn = [...document.querySelectorAll('input[type=password]')].some(shown);
    return !signIn && APPLY.test(location.pathname) && memory.get('flow') === flowOf() && !DONE.test((document.body.innerText || '').slice(0, 60000));
  }

  // ---------- the panel ----------

  let host = null, ui = null, frames = new Set(), only = 0;

  const CSS_TEXT = `
    :host { all: initial; }
    .p { position: fixed; left: 16px; bottom: 16px; z-index: 2147483646; width: 236px; box-sizing: border-box; padding: 10px 12px 12px; border-radius: 12px; background: #fff; color: #17292a; border: 1px solid #c8dad9; box-shadow: 0 8px 28px rgba(0,0,0,.24); font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
    .p.in { position: absolute; top: 12px; bottom: auto; left: auto; right: 12px; }
    .top { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: move; touch-action: none; user-select: none; }
    .j { flex: none; width: 24px; height: 24px; border-radius: 6px; background: #166e6a; color: #fff; font: 700 15px/24px system-ui, sans-serif; text-align: center; }
    .name { flex: 1; font-weight: 600; }
    button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid #166e6a; background: #fff; color: #166e6a; padding: 6px 8px; }
    button:hover { background: #e9f4f3; }
    button:focus-visible { outline: 3px solid #e08a00; outline-offset: 1px; }
    button:disabled { opacity: .6; cursor: default; }
    .main { width: 100%; padding: 9px 8px; background: #166e6a; color: #fff; font-weight: 600; }
    .main:hover { background: #0f5a57; }
    .main.stop, .main.stop:hover { background: #a3261b; border-color: #a3261b; color: #fff; }
    .row { display: flex; gap: 6px; margin-top: 6px; }
    .row button { flex: 1; font-size: 12px; }
    .x { border: 0; background: transparent; color: #4b6163; padding: 2px 7px; font-size: 16px; line-height: 1.2; }
    .say { margin-top: 8px; font-size: 12px; color: #33484a; max-height: 150px; overflow: auto; }
    .say:empty { display: none; }
    .small .body, .small .name, .small .close { display: none; }
    .p.small { width: auto; padding: 6px; }
    .small .top { margin: 0; gap: 2px; }
    @media (prefers-color-scheme: dark) {
      .p { background: #132322; color: #e6f1f0; border-color: #2f4a48; }
      button { background: #132322; color: #8fd6d0; border-color: #3d807b; }
      button:hover { background: #1d3533; }
      .main { background: #1f8a84; color: #fff; } .main:hover { background: #27a099; }
      .x { color: #b9cfcd; } .say { color: #c9dcda; }
    }`;

  function build() {
    host = document.createElement('jobarr-panel');
    const root = host.attachShadow({ mode: 'closed' });
    const make = (tag, props, kids) => { const n = Object.assign(document.createElement(tag), props || {}); (kids || []).forEach(k => n.appendChild(k)); return n; };
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    root.adoptedStyleSheets = [sheet]; // sites that block inline styles still show it properly
    const say = make('div', { className: 'say' });
    say.setAttribute('role', 'status');
    const btn = (text, cls, title, fn) => {
      const b = make('button', { type: 'button', className: cls, textContent: text, title });
      b.addEventListener('click', e => { if (e.isTrusted) fn(b); });
      return b;
    };
    const job = (fn, wait, tell) => async b => {
      b.disabled = true;
      say.textContent = wait;
      const r = await send({ type: 'jobarr-panel', fn, here: !TOP });
      b.disabled = false;
      say.textContent = !alive() ? 'Jobarr was updated. Refresh this page to keep using it.' : !r || !r.ok ? 'Jobarr could not do that here. Refresh the page, or use the Jobarr button in the toolbar.' : tell(r);
    };
    const n = (c, one, many) => c + ' ' + (c === 1 ? one : many);
    const start = job('fill', 'Filling…', r => r.stopped ? 'Stopped. ' + n(r.filled, 'field', 'fields') + ' filled, the rest left alone.' : [
      'Filled ' + n(r.filled, 'field', 'fields') + '.', r.already ? r.already + ' already had something.' : '',
      r.questions ? n(r.questions, 'open question', 'open questions') + (r.drafting ? ', writing now.' : '. Press "Write".') : '',
      r.choices ? 'Working out ' + r.choices + ' more.' : '',
      r.missing.length ? 'Not in your details: ' + r.missing.slice(0, 5).join(', ') + '.' : '',
      r.agreed ? 'Ticked ' + n(r.agreed, 'agreement', 'agreements') + ' you taught.' : '', r.yours.length ? 'Other agreements are left for you.' : '', 'Check it before you continue.'].filter(Boolean).join(' '));
    // While Jobarr is working, the same button stops it.
    let asking = false, working = false;
    const face = halting => {
      const on = asking || working;
      fill.textContent = !on ? 'Fill this page' : halting ? 'Stopping…' : 'Stop';
      fill.title = on ? 'Stops filling and writing. What is already filled stays.' : 'Fills this page from your saved details. It never submits.';
      fill.classList.toggle('stop', on);
      fill.disabled = on && !!halting;
    };
    const fill = btn('Fill this page', 'main', 'Fills this page from your saved details. It never submits.', () => go(false));
    const go = async auto => {
      if (asking || working) { if (auto) return; stopped.add(stepOf()); face(true); await send({ type: 'jobarr-stop' }); return; }
      asking = true;
      const going = start({}); // the button stays on, so it can stop the fill
      face();
      await going;
      asking = false;
      face();
      if (auto && ui && ui.say === say && say.textContent && !/^Jobarr (was|could)/.test(say.textContent)) say.textContent = 'Filled by itself. ' + say.textContent;
    };
    window.__jobarrBusy = (on, halting) => { working = on; face(halting); };
    const write = btn('Write', '', 'Writes every essay answer on this page', job('writeAll', 'Looking for questions…', r => r.writing ? 'Writing ' + n(r.writing, 'answer', 'answers') + ' now.' : r.choices ? 'Working out ' + r.choices + ' more.' : r.kept ? 'Every essay box already has an answer.' : 'No essay questions on this page.'));
    const teach = btn('Teach', '', 'Select an area and say what goes there', async b => { await job('teach', '', () => '')(b); small(true); });
    const keep = btn('Remember', '', 'Saves what you typed so Jobarr can fill it next time', job('remember', 'Saving…', r => r.remembered ? 'Saved ' + n(r.remembered, 'answer', 'answers') + ' for next time.' : 'Nothing new to save here.'));
    const fold = btn('–', 'x fold', 'Make this smaller', () => small(!box.classList.contains('small')));
    const close = btn('×', 'x close', 'Hide for this application', () => { memory.set('hidden', flowOf()); hide(); });
    close.setAttribute('aria-label', 'Hide for this application');
    const top = make('div', { className: 'top' }, [make('div', { className: 'j', textContent: 'J' }), make('div', { className: 'name', textContent: 'Jobarr' }), fold, close]);
    const box = make('div', { className: 'p' + (TOP ? '' : ' in') }, [top, make('div', { className: 'body' }, [fill, make('div', { className: 'row' }, [write, teach, keep]), say])]);
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Jobarr');
    root.appendChild(box);
    const small = on => {
      box.classList.toggle('small', on);
      fold.textContent = on ? '+' : '–';
      fold.title = on ? 'Open Jobarr' : 'Make this smaller';
      fold.setAttribute('aria-label', fold.title);
      memory.set('small', on ? '1' : '');
      stay();
    };
    // Drag it anywhere. It stays there for the rest of the application.
    const put = (x, y) => { Object.assign(box.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' }); };
    const stay = () => {
      if (!box.style.top || !TOP) return;
      const r = box.getBoundingClientRect();
      put(Math.max(4, Math.min(r.left, innerWidth - r.width - 4)), Math.max(4, Math.min(r.top, innerHeight - r.height - 4)));
    };
    let from = null;
    top.addEventListener('pointerdown', e => { if (!TOP || e.target.closest('button')) return; const r = box.getBoundingClientRect(); from = [e.clientX - r.left, e.clientY - r.top]; top.setPointerCapture(e.pointerId); });
    top.addEventListener('pointermove', e => { if (from) { put(e.clientX - from[0], e.clientY - from[1]); stay(); } });
    top.addEventListener('pointerup', () => { if (from) { from = null; memory.set('at', box.style.left + ' ' + box.style.top); } });
    addEventListener('resize', stay);
    ui = { say, small, box, stay, go };
    const at = /^(-?[\d.]+)px (-?[\d.]+)px$/.exec(memory.get('at'));
    if (TOP && at) put(+at[1], +at[2]);
    small(memory.get('small') === '1');
  }
  function show() {
    if (memory.get('hidden') === flowOf()) { hide(); return; }
    if (!host) build();
    // Page builders sometimes throw away what they did not add themselves.
    // Inside a true pop-up window when one is open, because nothing outside it can be pressed.
    const inside = popup(), home = inside || document.documentElement;
    if (host.parentNode === home) return;
    if (host.isConnected && host.popover) host.hidePopover();
    host.popover = inside ? 'manual' : null;
    home.appendChild(host);
    if (inside) { host.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;width:0;height:0;overflow:visible;background:transparent;'; host.showPopover(); } else host.style.cssText = '';
    ui.stay();
  }
  function hide() { if (host) { host.remove(); host = null; ui = null; } }

  // ---------- keeping up with the page ----------

  let on = true, at = '', last = 0, timer = 0, told = null, auto = true, autoTimer = 0;
  // One step of an application: its address and the first boxes on it. Each step is filled by itself once.
  const stepOf = () => location.pathname + location.hash + '|' + [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(shown).slice(0, 6).map(e => e.name || e.id || e.type).join(',') + '|' + [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(shown).length;
  const filled = new Set(), stopped = new Set();
  function fillSoon() {
    if (!auto || autoTimer || !looksLikeApplication()) return;
    autoTimer = setTimeout(() => {
      autoTimer = 0;
      const step = stepOf();
      if (!auto || !ui || !host || !host.isConnected || filled.has(step) || filled.size >= 7 || stopped.size || !looksLikeApplication()) return;
      if ([...document.querySelectorAll('input[type=password]')].some(shown)) return; // signing in is yours
      if (document.querySelector('jobarr-teach')) return;
      filled.add(step);
      ui.go(true);
    }, 1800); // the form finishes drawing first
  }
  async function check() {
    timer = 0;
    last = Date.now();
    if (!alive()) { stop(); return; }
    if (!document.body) return;
    if (at !== location.href) { if (at && ui) ui.say.textContent = ''; at = location.href; }
    const yes = on && (TOP || (innerWidth >= 260 && innerHeight >= 150)) && belongs(); // small frames are ads and trackers
    if (TOP && frames.size && !document.querySelector('iframe')) frames.clear();
    if (TOP) { if (yes || (on && frames.size)) { show(); if (yes) fillSoon(); } else hide(); return; }
    // A form inside another page asks the outer page to show the panel, and shows its own only when nobody answers.
    if (yes !== told) {
      told = yes;
      const r = await send({ type: 'jobarr-frame', yes });
      only = yes && !(r && r.shown);
    }
    if (yes && only) { show(); fillSoon(); } else hide();
  }
  const soon = () => { if (!timer) timer = setTimeout(check, Math.max(300, 1500 - (Date.now() - last))); };
  const watch = new MutationObserver(soon);
  const tick = setInterval(() => { if (at !== location.href || !alive()) check(); else if (host && !host.isConnected) soon(); }, 700);
  function stop() { watch.disconnect(); clearInterval(tick); clearTimeout(timer); if (ui && alive()) hide(); else if (ui) ui.say.textContent = 'Jobarr was updated. Refresh this page to keep using it.'; }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.type === 'jobarr-frame' && TOP) { if (msg.yes) frames.add(msg.frameId); else frames.delete(msg.frameId); check(); reply({ shown: true }); }
  });
  const setting = async () => { try { const d = (await chrome.storage.local.get('jobarr')).jobarr || {}; on = d.showPanel !== false; auto = d.autoFill !== false; } catch (e) { on = false; auto = false; } };
  chrome.storage.onChanged.addListener(async c => { if (c.jobarr) { const was = on; await setting(); if (was !== on) check(); } });
  setting().then(() => { check(); watch.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] }); });
})();
