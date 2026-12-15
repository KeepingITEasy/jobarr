// Reads a plain-text job history: title, employer, location, a line of dates, then what you did.
(function (g) {
  const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  const WHEN = '(?:(\\d{1,2})\\s*/\\s*(\\d{4})|([a-z]{3,9})\\.?\\s+(\\d{4}))';
  const DATES = new RegExp('^\\(?\\s*' + WHEN + '\\s*(?:-|–|—|to)\\s*(?:' + WHEN + '|(present|current|now|today))\\s*\\)?$', 'i');
  const SCHOOL = /\b(university|college|institute|academy|school)\b/i;

  function iso(num, y1, word, y2) {
    const m = num ? +num : MONTHS.indexOf((word || '').slice(0, 3).toLowerCase()) + 1;
    const y = y1 || y2;
    return m >= 1 && m <= 12 && y ? y + '-' + String(m).padStart(2, '0') + '-01' : '';
  }

  function parse(text) {
    const lines = (text || '').replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim());
    const blocks = [];
    lines.forEach((l, i) => {
      const m = DATES.exec(l);
      if (!m) return;
      const start = iso(m[1], m[2], m[3], m[4]), now = !!m[9], end = now ? '' : iso(m[5], m[6], m[7], m[8]);
      if (!start || (!now && !end)) return;
      let top = i;
      while (top > 0 && !lines[top - 1]) top--;
      const last = top;
      while (top > 0 && lines[top - 1] && last - top < 4) top--;
      if (top === last) return;
      blocks.push({ top, at: i, head: lines.slice(top, last), start, end, now });
    });

    const out = { jobs: [], school: {}, linkedin: '' };
    const li = /https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s)]+/i.exec(text || '');
    if (li) out.linkedin = li[0];
    blocks.forEach((b, n) => {
      const body = lines.slice(b.at + 1, n + 1 < blocks.length ? blocks[n + 1].top : lines.length)
        .filter(l => !/^https?:\/\/(www\.)?linkedin\.com\S*$/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
      if (b.head.length <= 2 && SCHOOL.test(b.head[0])) {
        if (out.school.school) return;
        const cut = b.head[0].lastIndexOf(',');
        const gpa = /\bgpa\b\W*(\d(?:\.\d+)?)/i.exec(body);
        out.school = {
          school: cut > 0 ? b.head[0].slice(0, cut).trim() : b.head[0], schoolLocation: cut > 0 ? b.head[0].slice(cut + 1).trim() : '',
          degree: b.head[1] || '', schoolStart: b.start, schoolEnd: b.end, gpa: gpa ? gpa[1] : ''
        };
        return;
      }
      out.jobs.push({ title: b.head[0], employer: b.head[1] || '', location: b.head.slice(2).join(', '), start: b.start, end: b.end, current: b.now ? 'Yes' : 'No', duties: body });
    });
    return out;
  }

  const company = s => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(llc|inc|corp|co|ltd)\b/g, ' ').replace(/\s+/g, ' ').trim();

  // Adds what the file has. Anything you already typed is kept.
  // With `replace`, the file's wording also takes the place of what is there.
  function merge(data, found, replace) {
    const res = { added: 0, updated: 0, kept: [] };
    const fill = (to, from) => { let n = 0; for (const k in from) if (from[k] && !(to[k] || '').trim()) { to[k] = from[k]; n++; } return n; };
    data.jobs = data.jobs.filter(j => Object.values(j).some(Boolean));
    const used = new Set();
    for (const f of found.jobs) {
      const same = data.jobs.filter(j => !used.has(j) && company(j.employer) && company(j.employer) === company(f.employer));
      const job = same.find(j => j.start && j.start.slice(0, 7) === f.start.slice(0, 7)) || same.find(j => !j.start)
        // "Acme" in the file is "Acme by Globex" here when both started the same month.
        || data.jobs.find(j => !used.has(j) && j.start && j.start.slice(0, 7) === f.start.slice(0, 7) && company(f.employer).length >= 4 && ((' ' + company(j.employer) + ' ').includes(' ' + company(f.employer) + ' ') || (company(j.employer).length >= 4 && (' ' + company(f.employer) + ' ').includes(' ' + company(j.employer) + ' '))));
      if (job) {
        used.add(job);
        ['title', 'location', 'end', 'duties'].forEach(k => { if (!job[k] || !f[k] || job[k].trim() === f[k]) return; if (replace && k !== 'end') { job[k] = f[k]; res.replaced = (res.replaced || 0) + 1; } else res.kept.push(f.employer + ': ' + ({ duties: 'what you did', end: 'end date' }[k] || k)); });
        // "No end date" on your entry means current, so a past job's end date still goes in unless you said otherwise.
        const g = Object.assign({}, f);
        if (job.current === 'Yes') { g.end = ''; g.current = ''; }
        else if (job.end && !g.end) g.current = 'No';
        if (fill(job, g)) res.updated++;
      } else { const j = Object.assign({}, f); used.add(j); data.jobs.push(j); res.added++; }
    }
    const rank = j => j.current === 'Yes' ? '9999' + (j.start || '') : j.start || '0000';
    data.jobs = data.jobs.map((j, i) => [j, i]).sort((a, b) => rank(b[0]).localeCompare(rank(a[0])) || a[1] - b[1]).map(x => x[0]);
    const now = data.jobs.find(j => j.current === 'Yes');
    res.school = fill(data.profile, found.school);
    fill(data.profile, { linkedin: found.linkedin, currentTitle: now && now.title, currentCompany: now && now.employer });
    return res;
  }

  g.JobarrHistory = { parse, merge };
})(self);
