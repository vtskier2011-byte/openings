// How an ad is read: its own lines, the skills they name, the years of work, and which ads are the same one again.
// It knows no words by itself. ../any-job/ads.mjs gives it the ones of the library, and read.mjs the ones packed for GitHub.
export function reader(WORDS, OTHER) {
  const finder = Object.fromEntries(Object.entries({ ...WORDS, ...OTHER }).map(([k, w]) => [k, new RegExp('(^|[^a-z0-9])(?:' + w + ')(?![a-z0-9])', 'i')]));
  const isGo = t => /(?:\bGolang\b|\bGo\b(?=[,/);.]| or | and )(?! to)|(?:[,/]|\bor|\band|\blike) Go\s*$)/m.test(t.replace(/\bGo to\b/g, ''));   // the language, not the verb
  const isR = t => /(?:[,/(]|\b(?:or|and|in|with|like|using|know)) ?R(?![\w&'’+-])(?! and D\b)|(?<![\w&])R(?=[,/]| or | and )(?! and D\b)/.test(t);   // the language, not "R&D"
  const asks = t => [...Object.keys(finder).filter(k => finder[k].test(t)), ...(isGo(t) ? ['Go'] : []), ...(isR(t) ? ['R'] : [])];
  const spot = (line, k) => k === 'Go' ? line.search(/\bGo(?:lang)?\b/) : k === 'R' ? line.search(/(?<![\w&])R(?![\w&'’+-])/) : line.search(finder[k]);

  // ---- what an ad wants. Languages mostly come as a choice: "Python, Java or similar" is one want with two answers, and "Python and SQL" is two wants. So do the tools for building pages
  const FAMILIES = [['Py', 'Ts', 'Jv', 'Java', 'C++', 'C# and .NET', 'Go', 'Rust', 'Ruby', 'Kotlin', 'Swift', 'Scala', 'PHP', 'R'], ['Re', 'Angular', 'Vue']];
  const CHOICE = /\bor\b|such as|similar|comparable|e\.g|\blike\b|for example|for instance|one or more|at least|\betc\b/i;
  /// Every want is a list of what would do. The words for a choice have to stand near the languages: "or" somewhere else in a long line says nothing about them.
  function wants(lines) {
    const sure = new Set(), picks = [];
    for (const line of lines) {
      const named = asks(line); named.filter(k => !FAMILIES.some(f => f.includes(k))).forEach(k => sure.add(k));
      for (const family of FAMILIES) {
        const some = named.filter(k => family.includes(k)), spots = some.map(k => spot(line, k)).filter(i => i >= 0), near = line.slice(Math.max(0, Math.min(...spots) - 60), Math.max(...spots) + 45);
        const web = some.includes('Ts') && some.includes('Jv') ? ['Ts', 'Jv'] : [];   // TypeScript and JavaScript are one language in two forms
        if (some.length > 1 && CHOICE.test(near)) picks.push(some); else { if (web.length) picks.push(web); some.filter(k => !web.includes(k)).forEach(k => sure.add(k)); }
      }
    }
    // a list is met already when one of its languages is wanted for sure, and of two lists the shorter one says more
    const left = picks.filter(p => !p.some(k => sure.has(k))), lists = left.filter((p, i) => !left.some((o, j) => j !== i && o.every(k => p.includes(k)) && (o.length < p.length || j < i)));
    return [...[...sure].map(k => [k]), ...lists];
  }

  /// The most years of work an ad asks for. "Over 30 years ago" and "Series B, 6 years in" don't count: the words after the number have to be about work.
  const years = text => Math.max(0, ...[...text.matchAll(/(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years|yrs)\b(.{0,90})/gis)].filter(m => +m[1] < 21 && /experien|building|working|engineer|develop|professional|hands-on|in a|relevant/i.test(m[2])).map(m => +m[1]));

  // ---- the postings: title, text without the company's own legal part, link
  const plain = h => h.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/<li[^>]*>/g, '\n• ').replace(/<\/(p|h\d|li|ul|div)>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ');
  const cut = t => { const end = t.search(/About OpenAI\s*\n?\s*OpenAI is an AI research|\n\s*About Anthropic\s*\n|Annual (?:compensation|Salary)|The annual compensation range|For (?:additional )?US(?:-| )based candidates|We are an equal opportunity|Logistics\s*\n|Our (?:Benefits|Culture)\s*\n|Who we are\s*\n\s*About Stripe/i); return end > 1200 ? t.slice(0, end) : t; };
  /// What an ad asks for stands in its bullet points: what the person will do and what they bring. The rest tells about the company. An ad without bullets counts as a whole.
  const points = html => { const lines = cut(plain(html.replace(/(&lt;|<)li.*?(&gt;|>)\s*((&lt;|<)p.*?(&gt;|>))?\s*/g, '\n• '))).split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean), marked = lines.filter(s => /^[•·▪*–-]\s*\S/.test(s)); return marked.length > 2 ? marked.map(s => s.replace(/^[•·▪*–-]\s*/, '')) : lines; };
  /// How many of a role's postings name a number of years, the middle of those, and how many want five or more.
  const ages = list => { const x = list.map(j => j.years).filter(Boolean).sort((a, b) => a - b); return { say: x.length, middle: x[x.length >> 1] || 0, five: x.filter(n => n >= 5).length }; };
  const runs = text => { const w = text.slice(0, 5000).toLowerCase().replace(/[^a-z ]/g, ' ').split(/ +/), s = new Set(); for (let i = 0; i + 6 < w.length; i++) s.add(w.slice(i, i + 6).join(' ')); return s; };   // every run of six words
  const isTech = title => /engineer|developer|scientist|analyst|architect|sre\b/i.test(title) && !/manager|mechanical|electrical|civil|hardware|facilities|construction|power|cooling|recruit|sales engineer|director|head of|intern\b/i.test(title);
  /// The same ad goes up once for every city. Each different text counts once, or twelve cities would outvote eight other jobs.
  const alike = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n > 0.8 * Math.min(a.size, b.size); };
  const once = list => list.reduce((ads, j) => (ads.some(a => a.at === j.at && alike(a.runs, j.runs)) ? ads : [...ads, j]), []);
  return { asks, FAMILIES, CHOICE, wants, years, points, ages, once, plain, cut, runs, isTech };
}
