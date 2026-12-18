// Shared by the settings page, popup, background worker and the page filler.
(function (g) {
  if (g.Jobarr) return;

  const YN = ['', 'Yes', 'No'];
  const YND = ['', 'Yes', 'No', 'Decline to answer'];

  // Layout order for the settings page. `re` is tested against a field's label.
  const FIELDS = [
    { key: 'firstName', label: 'First name', group: 'you', ac: ['given-name'], re: 'first\\s*name|given\\s*name|\\bfname\\b|forename' },
    { key: 'middleName', label: 'Middle name', group: 'you', ac: ['additional-name'], re: 'middle\\s*(name|initial)' },
    { key: 'lastName', label: 'Last name', group: 'you', ac: ['family-name'], re: 'last\\s*name|surname|family\\s*name|\\blname\\b' },
    { key: 'preferredName', label: 'Preferred name', group: 'you', ac: ['nickname'], re: 'preferred\\s*(first\\s*)?name|nickname|goes by' },
    { key: 'pronouns', label: 'Pronouns', group: 'you', re: 'pronoun' },
    { key: 'email', label: 'Email', group: 'you', ac: ['email'], re: 'e-?\\s*mail' },
    { key: 'phone', label: 'Phone', group: 'you', ac: ['tel', 'tel-national'], re: 'phone|mobile|\\bcell\\b|telephone' },
    { key: 'address1', label: 'Street address', group: 'you', ac: ['address-line1', 'street-address'], re: 'address(\\s*line)?\\s*1|street|\\baddress\\b(?!\\s*(line\\s*)?[2-9])' },
    { key: 'address2', label: 'Apt, suite', group: 'you', ac: ['address-line2'], re: 'address(\\s*line)?\\s*2|\\bapt\\b|apartment|suite|\\bunit\\b' },
    { key: 'city', label: 'City', group: 'you', ac: ['address-level2'], re: '\\bcity\\b|\\btown\\b' },
    { key: 'state', label: 'State / province', group: 'you', ac: ['address-level1'], re: '\\bstate\\b|province|\\bregion\\b' },
    { key: 'zip', label: 'ZIP / postal code', group: 'you', ac: ['postal-code'], re: '\\bzip\\b|postal|post\\s*code' },
    { key: 'country', label: 'Country', group: 'you', ac: ['country', 'country-name'], re: 'country' },

    { key: 'linkedin', label: 'LinkedIn', group: 'links', re: 'linked\\s*in' },
    { key: 'github', label: 'GitHub', group: 'links', re: 'git\\s*hub' },
    { key: 'portfolio', label: 'Portfolio', group: 'links', re: 'portfolio' },
    { key: 'website', label: 'Website', group: 'links', ac: ['url'], re: 'website|personal\\s*site|\\burl\\b|\\bblog\\b' },

    { key: 'currentTitle', label: 'Current job title', group: 'work', ac: ['organization-title'], re: 'current\\s*(job\\s*)?title|job\\s*title|current\\s*(position|role)|^title$' },
    { key: 'currentCompany', label: 'Current company', group: 'work', ac: ['organization'], re: 'current\\s*(company|employer)|company\\s*name|\\bemployer\\b|^company$|^organi[sz]ation$' },
    { key: 'yearsExperience', label: 'Years of experience', group: 'work', re: 'years.*experience|experience.*years' },
    { key: 'salary', label: 'Desired salary', group: 'work', re: 'salary|compensation|pay\\s*(expectation|range|rate|requirement)|desired\\s*pay|^amount$' },
    { key: 'startDate', label: 'When you can start', group: 'work', re: 'start\\s*date|when (can|could) you start|available to start|earliest.*start|notice\\s*period' },
    { key: 'howHeard', label: 'How you heard about the job', group: 'work', re: 'how did you (hear|find|learn)|where did you (hear|find|learn)|how you heard' },

    { key: 'referredBy', label: 'Employee who referred you', group: 'work', optional: true, re: 'refer(red)?\\s*(you|by)|referr(al|er)|employee.*\\brefer' },

    { key: 'school', label: 'School', group: 'school', re: 'school|university|college|institution' },
    { key: 'degree', label: 'Degree', group: 'school', re: 'degree' },
    { key: 'major', label: 'Major / field of study', group: 'school', re: '\\bmajor\\b|field\\s*of\\s*study|discipline|area\\s*of\\s*study' },
    { key: 'gradYear', label: 'Graduation year', group: 'school', re: 'graduat' },
    { key: 'gpa', label: 'GPA', group: 'school', re: '\\bgpa\\b|grade\\s*point' },
    // These three only make sense inside a form's education section, so no label matches them elsewhere.
    { key: 'schoolLocation', label: 'School location', group: 'school', re: '(?!)' },
    { key: 'schoolStart', label: 'School start date', group: 'school', type: 'date', re: '(?!)' },
    { key: 'schoolEnd', label: 'School end date', group: 'school', type: 'date', re: '(?!)' },

    { key: 'workStatus', label: 'Work status (U.S.)', group: 'elig', options: ['', 'U.S. citizen', 'Permanent resident (green card)', 'Work visa holder', 'Work permit (EAD)', 'Need work authorization'], re: '^(what(\'s| is) your\\s*)?(current\\s*)?(u\\.?\\s*s\\.?\\s*)?(visa|immigration|citizenship|residency|work\\s*authori[sz]ation)\\s*status\\b|^citizenship\\W*$|^are you an? .*(citizen|permanent resident)' },
    { key: 'workAuth', label: 'Legally allowed to work here', group: 'elig', options: YN, re: 'authori[sz]ed to work|legally (authori[sz]ed|eligible|permitted|able|entitled)|eligib(le|ility) to work|right to work|work authori[sz]ation' },
    { key: 'sponsorship', label: 'Need visa sponsorship', group: 'elig', options: YN, re: 'sponsor|\\bvisa\\b' },
    { key: 'relocate', label: 'Willing to relocate', group: 'elig', options: YN, re: 'relocat' },
    { key: 'over18', label: '18 or older', group: 'elig', options: YN, re: '18 years|at least 18|over 18|18 or older|legal age' },

    { key: 'gender', label: 'Gender', group: 'eeo', options: ['', 'Male', 'Female', 'Non-binary', 'Decline to answer'], re: 'gender|\\bsex\\b' },
    { key: 'hispanic', label: 'Hispanic or Latino', group: 'eeo', options: YND, re: 'hispanic|latin[oax]' },
    { key: 'race', label: 'Race / ethnicity', group: 'eeo', options: ['', 'American Indian or Alaska Native', 'Asian', 'Black or African American', 'Hispanic or Latino', 'Native Hawaiian or Other Pacific Islander', 'White', 'Two or More Races', 'Decline to answer'], re: '\\brace\\b|ethnic' },
    { key: 'veteran', label: 'Veteran', group: 'eeo', options: YND, re: 'veteran|military' },
    { key: 'disability', label: 'Disability', group: 'eeo', options: YND, re: 'disabilit' },

    // Built from the fields above, never shown in settings.
    { key: 'fullName', virtual: true, ac: ['name'], re: 'full\\s*name|legal\\s*name|^(your\\s*)?name\\b' },
    { key: 'authNoSponsor', virtual: true, re: '(authori[sz]ed|eligible|right|able|legally).*without.*(sponsor|visa)' },
    { key: 'location', virtual: true, re: '^location\\b|current\\s*location|where are you (located|based)|city\\s*(and|,|\\/|&)\\s*state' }
  ];

  const GROUPS = [
    { id: 'you', title: 'About you' },
    { id: 'links', title: 'Links' },
    { id: 'work', title: 'Work' },
    { id: 'school', title: 'Education', note: 'Your most recent or highest.' },
    { id: 'elig', title: 'Eligibility questions' },
    { id: 'eeo', title: 'Voluntary questions', note: 'Optional. Anything left blank here is skipped on the form.' }
  ];

  // Repeating entries. Each can be added as many times as needed on the settings page.
  const REFERENCE_FIELDS = [
    { key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' },
    { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' },
    { key: 'company', label: 'Employer' }, { key: 'title', label: 'Job title' },
    { key: 'relationship', label: 'Relationship to you' }, { key: 'known', label: 'Years known' }
  ];
  const JOB_FIELDS = [
    { key: 'title', label: 'Job title' }, { key: 'employer', label: 'Employer' }, { key: 'location', label: 'Location' },
    { key: 'state', label: 'State (if not in Location)' }, { key: 'country', label: 'Country (if not in Location)' },
    { key: 'start', label: 'Start date', type: 'date' }, { key: 'end', label: 'End date (blank if current)', type: 'date' },
    { key: 'current', label: 'I work here now', options: YN },
    { key: 'manager', label: 'Supervisor' }, { key: 'managerPhone', label: 'Supervisor phone' },
    { key: 'reason', label: 'Reason for leaving' }, { key: 'duties', label: 'What you did', type: 'long' }
  ];

  // The first rule that matches wins, so specific ones come first.
  const ORDER = ['email', 'phone', 'linkedin', 'github', 'portfolio', 'workStatus', 'authNoSponsor', 'sponsorship', 'workAuth', 'relocate', 'over18',
    'veteran', 'disability', 'hispanic', 'gender', 'race', 'pronouns', 'howHeard', 'referredBy', 'yearsExperience', 'salary', 'startDate',
    'preferredName', 'firstName', 'middleName', 'lastName', 'currentCompany', 'currentTitle', 'school', 'degree', 'major',
    'gradYear', 'gpa', 'fullName', 'location', 'address2', 'address1', 'city', 'state', 'zip', 'country', 'website'];
  const BY_KEY = {};
  FIELDS.forEach(f => { f.rx = new RegExp(f.re, 'i'); BY_KEY[f.key] = f; });
  const MATCH = ORDER.map(k => BY_KEY[k]);

  const PROVIDERS = ['gemini', 'openai', 'claude'];
  const PROVIDER_NAMES = { gemini: 'Gemini', openai: 'OpenAI', claude: 'Claude' };

  const DEFAULTS = {
    profile: {},
    voice: { about: '', facts: '', notes: '', length: 'medium' },
    coverText: '',
    answers: [],
    taught: [],
    references: [],
    jobs: [],
    skills: [],
    sites: [],
    showPanel: true,
    autoFill: true,
    tickAll: false,
    autoSubmit: false,
    autoNext: false,
    ai: {
      order: PROVIDERS.slice(),
      keys: { gemini: '', openai: '', claude: '' },
      models: { gemini: 'gemini-3.8-flash', openai: 'gpt-6.2-sol', claude: 'claude-sonnet-5-5' },
      autoDraft: false
    }
  };

  function withDefaults(d) {
    d = d || {};
    const ai = d.ai || {};
    const order = (ai.order || []).filter(p => PROVIDERS.includes(p));
    PROVIDERS.forEach(p => { if (!order.includes(p)) order.push(p); });
    return {
      profile: Object.assign({}, d.profile),
      voice: Object.assign({}, DEFAULTS.voice, d.voice),
      coverText: d.coverText || '',
      answers: Array.isArray(d.answers) ? d.answers : [],
      taught: Array.isArray(d.taught) ? d.taught.filter(t => t && t.use && !/^(pick|type) this one( yourself| and jobarr)/i.test(t.use.text || '')) : [],
      references: Array.isArray(d.references) ? d.references : [],
      jobs: Array.isArray(d.jobs) ? d.jobs : [],
      skills: Array.isArray(d.skills) ? d.skills : [],
      sites: Array.isArray(d.sites) ? d.sites : [],
      showPanel: d.showPanel !== false,
      autoFill: d.autoFill !== false,
      tickAll: !!d.tickAll,
      autoSubmit: !!d.autoSubmit,
      autoNext: !!d.autoNext,
      ai: {
        order,
        keys: Object.assign({}, DEFAULTS.ai.keys, ai.keys),
        models: Object.assign({}, DEFAULTS.ai.models, ai.models),
        autoDraft: !!ai.autoDraft
      }
    };
  }

  // A page opened before Jobarr was reloaded keeps its old copy running, which can no longer reach your details. It just goes quiet.
  const gone = e => { let id = ''; try { id = chrome.runtime.id; } catch (x) { /* gone */ } if (id && !/context invalidated/i.test((e && e.message) || '')) throw e; return new Promise(() => {}); };
  async function load() {
    let r;
    try { r = await chrome.storage.local.get('jobarr'); } catch (e) { r = await gone(e); }
    return withDefaults(r.jobarr);
  }
  async function save(data) {
    try { await chrome.storage.local.set({ jobarr: data }); } catch (e) { await gone(e); }
  }

  function valueFor(data, key) {
    const p = data.profile;
    // Citizens and permanent residents can work here and need no visa, unless you said otherwise.
    if (/^(U\.S\. citizen|Permanent)/.test(p.workStatus || '')) {
      if (key === 'workAuth' && !p.workAuth) return 'Yes';
      if (key === 'sponsorship' && !p.sponsorship) return 'No';
    }
    if (key === 'fullName') return [p.firstName, p.lastName].filter(Boolean).join(' ');
    if (key === 'authNoSponsor') return p.workAuth === 'No' || p.sponsorship === 'Yes' ? 'No' : p.workAuth === 'Yes' && p.sponsorship === 'No' ? 'Yes' : '';
    if (key === 'location') return [p.city, p.state].filter(Boolean).join(', ');
    return (p[key] || '').trim();
  }

  const unique = list => { const seen = new Set(); return list.filter(x => { const k = x.toLowerCase().replace(/[^a-z0-9+#]/g, ''); return k && !seen.has(k) && seen.add(k); }); };
  // Skills from any plain list: one per line, or split by commas, semicolons or bullets. "Tools:" in front is a heading, not a skill.
  const parseSkills = text => unique((text || '').replace(/^\uFEFF/, '').split(/[\r\n,;\u2022|\t]+/).map(s => s.replace(/^\s*(?:[-*\u2013\u2014]|\d+[.)])\s+/, '').replace(/^[A-Za-z &]{3,30}:\s*/, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '')).filter(s => s.length >= 1 && s.length <= 60));
  const siteKey = u => (u || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#]+$/, '');
  const parseSites = text => { const seen = new Set(); return ((text || '').match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s,;)>"']*)?/gi) || []).filter((u, i, all) => !(text.includes('@' + u))).map(u => /^https?:/i.test(u) ? u : 'https://' + u).filter(u => { const k = siteKey(u); return !seen.has(k) && seen.add(k); }); };
  // Every site of yours, the ones in your details first.
  function allSites(data) {
    const seen = new Set();
    return ['linkedin', 'github', 'portfolio', 'website'].map(k => (data.profile[k] || '').trim()).concat(data.sites).filter(Boolean).map(u => /^https?:/i.test(u) ? u : 'https://' + u).filter(u => { const k = siteKey(u); return !seen.has(k) && seen.add(k); });
  }

  // Dates you taught: a set day { on: '2027-01-15' }, or a number of days from the day you fill { add: 0 }.
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const dayText = day => { if (day.on) return day.on; const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + (day.add || 0))); };
  const dayShow = day => new Date(dayText(day) + 'T12:00:00').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const dayLabel = day => day.on ? dayShow(day) : !day.add ? "Today's date, whenever you fill" : Math.abs(day.add) + (Math.abs(day.add) === 1 ? ' day ' : ' days ') + (day.add > 0 ? 'after' : 'before') + ' the day you fill';
  // Reads a written date, month first. Anything that is not a real date gives ''.
  function toIso(text) {
    const t = (text || '').trim();
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), u = /^(\d{1,2})[\/. -](\d{1,2})[\/. -](\d{4})$/.exec(t), w = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(t);
    const p = m ? [m[1], m[2], m[3]] : u ? [u[3], u[1], u[2]] : w ? [w[3], 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(w[1].slice(0, 3).toLowerCase()) / 3 + 1, w[2]] : null;
    if (!p) return '';
    const d = new Date(+p[0], p[1] - 1, +p[2]);
    return d.getMonth() === p[1] - 1 && d.getDate() === +p[2] ? iso(d) : '';
  }

  g.Jobarr = { parseSkills, parseSites, siteKey, allSites, REFERENCE_FIELDS, JOB_FIELDS, FIELDS, GROUPS, MATCH, BY_KEY, PROVIDERS, PROVIDER_NAMES, DEFAULTS, withDefaults, load, save, valueFor, dayText, dayShow, dayLabel, toIso };
})(self);
