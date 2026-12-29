// Reads the companies' public job boards and writes what the app needs about the openings: title, link, place and the names of skills. No text of an ad.
//   node read.mjs --out folder [--before folder] [--day 2026-12-29] [--from folder with saved boards]
// Out come openings.json for the app, and state.json, which tomorrow's run needs. --before is where yesterday's state.json is.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { reader } from './text.mjs';
const here = import.meta.dirname, asked = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : process.argv[i + 1]; };
const load = (folder, name) => { try { return JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')); } catch { return null; } };
const RULES = load(here, 'rules.json') ?? load(asked('rules') ?? '', 'rules.json'), COMPANIES = load(here, 'companies.json');
const { asks, wants, years, points, once, plain, cut, runs, isTech } = reader(RULES.words, RULES.other);
const out = asked('out'), day = asked('day') ?? new Date().toISOString().slice(0, 10), before = load(asked('before') ?? '', 'state.json')?.companies ?? {}, warnings = [];
const NEWEST = 60, EACH = 6, OLD = 7;   // openings shown for a job, the most of one company while others have some, and the days a company that can't be read keeps its last ones

// ---- the three systems most boards run on
const BOARD = {
  greenhouse: { url: t => `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`, page: t => `https://job-boards.greenhouse.io/${t}`, list: d => d.jobs.map(j => ({ id: j.id, title: j.title, html: j.content ?? '', url: j.absolute_url, place: j.location?.name, date: j.first_published })) },
  ashby: { url: t => `https://api.ashbyhq.com/posting-api/job-board/${t}`, page: t => `https://jobs.ashbyhq.com/${t}`, list: d => d.jobs.filter(j => j.isListed !== false).map(j => ({ id: j.id, title: j.title, html: j.descriptionHtml ?? '', url: j.jobUrl, place: j.location, date: j.publishedAt })) },
  lever: { url: t => `https://api.lever.co/v0/postings/${t}?mode=json`, page: t => `https://jobs.lever.co/${t}`, list: d => d.map(j => ({ id: j.id, title: j.text, html: j.description + '\n' + (j.lists ?? []).map(l => l.text + '\n' + l.content).join('\n') + (j.additional || ''), url: j.hostedUrl, place: j.categories?.location, date: new Date(j.createdAt).toISOString() })) } };
const wait = ms => new Promise(done => setTimeout(done, ms));
async function board(system, token) {
  if (asked('from')) return BOARD[system].list(JSON.parse(fs.readFileSync(path.join(asked('from'), `${system}-${token}.json`), 'utf8')));
  for (let tries = 1; ; tries++) {
    try {
      const answer = await fetch(BOARD[system].url(token), { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'job-openings-reader' } });
      if (!answer.ok) throw new Error('answered ' + answer.status);
      return BOARD[system].list(await answer.json());
    } catch (error) { if (tries === 3) throw error; await wait(tries * 4000); }
  }
}

// ---- which jobs an opening belongs to, by its title
const fits = (words, title) => new RegExp(words, 'i').test(title);
const PEOPLE = ['Product manager', 'UX designer', 'Technical writer', 'QA engineer', 'IT support specialist', 'Cybersecurity analyst', 'Growth marketer'];
const isTop = title => fits('director|head of|\\bvp\\b|vice president|\\bchief\\b|intern\\b|internship', title);
/// For someone who starts out: the title doesn't ask for more, and the text asks for two years at most or doesn't say.
const starts = (title, years) => years < 3 && !fits('senior|intermediate|\\bsr\\b|staff|principal|\\blead(?:er)?\\b|founding|distinguished|expert|architect|group|^manager|engineering manager|\\b(?:ii|iii|iv|v|[3-9]|l[3-9])\\b|ph\\.?d', title);
function kinds(title) {
  if (isTop(title)) return [];
  const tech = isTech(title), role = RULES.roles.find(([name, words]) => (tech || PEOPLE.includes(name)) && fits(words, title))?.[0];
  const isOff = role === 'Growth marketer' && fits('product marketing|partner|field marketing|event', title) || role === 'QA engineer' && (fits('robot|manufactur|hardware|server|sustaining|industrial|clinical|supplier', title) || !tech && !fits('\\bqa\\b|quality assurance', title)) || role === 'IT support specialist' && fits('account|sales', title) || role === 'Technical writer' && fits('documentation control|clinical', title) || PEOPLE.slice(1, 6).includes(role) && fits('\\bmanager\\b', title);
  const own = Object.entries(RULES.own).filter(([, [yes, no, all]]) => tech && fits(all, title) && fits(yes, title) && !fits(no, title)).map(([id]) => id);
  return [...own, ...(role && !isOff ? ['|' + role] : [])];
}
// "San Francisco, CA | Seattle, WA | Remote" is too long for a row in the app
const where = text => {
  const all = [...new Set(String(text ?? '').split(/\s*[;|•]\s*/).filter(Boolean))], far = all.slice(1).some(p => /remote/i.test(p)) && !/remote/i.test(all[0]);
  if (all.length < 2) return short(all[0], 60);
  return all.length === 2 && all.join(' or ').length <= 40 ? all.join(' or ') : `${short(all[0], 46)} and ${all.length - 1} more${far ? ', some remote' : ''}`;
};
const short = (text, most) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > most ? t.slice(0, most - 1).trimEnd() + '…' : t; };

const numberOf = (name, j) => crypto.createHash('md5').update(name + ' ' + j.id).digest('hex').slice(0, 8);

function company(name, list) {
  const mine = list.filter(j => j.title && /^https:\/\//.test(j.url ?? '')).map(j => ({ ...j, title: short(j.title, 90), kinds: kinds(j.title) })).filter(j => j.kinds.length).map(j => ({ ...j, lines: points(j.html), text: cut(plain(j.html)) }));
  // a line that stands under more than half of a company's job titles is about the company, not the job
  const under = new Map(), titles = new Set(mine.map(j => j.title)).size; for (const j of mine) for (const s of j.lines) under.set(s, (under.get(s) ?? new Set()).add(j.title));
  const read = mine.map(j => { const own = titles < 4 ? j.lines : j.lines.filter(s => under.get(s).size <= titles / 2); return { at: name, id: numberOf(name, j), title: j.title, url: j.url, place: /^n\/?a$/i.test(j.place ?? '') ? '' : where(j.place), date: String(j.date ?? '').slice(0, 10), kinds: j.kinds, years: years(j.text), wants: wants(own), runs: runs(j.text) }; });
  const kept = once(read.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1)));   // of the same ad in twelve cities the newest one stays
  return { day, count: list.length, live: list.map(j => numberOf(name, j)), openings: kept.map(({ runs, ...j }) => ({ ...j, starts: starts(j.title, j.years) })) };
}

// ---- all of them, six at a time. One that can't be read keeps yesterday's openings for a week
const companies = {}, line = [...COMPANIES];
await Promise.all(Array.from({ length: asked('from') ? 1 : 6 }, async () => {
  for (let one; (one = line.shift());) {
    const [name, system, token] = one, old = before[name];
    try {
      const now = company(name, await board(system, token));
      if (old && old.count > 20 && now.count < old.count / 4 && !old.fell) { companies[name] = { ...old, fell: day }; warnings.push(`${name}: only ${now.count} openings after ${old.count}. Yesterday's stay for one more day`); } else if (!now.count) throw new Error('no openings'); else {
        // one counts as closed once it was missing on two days, so a hiccup closes nothing. A second run on the same day says nothing new
        const here = new Set(now.live), missing = old ? old.live.filter(id => !here.has(id)) : [], again = new Set(old?.day === day ? [] : old?.missing ?? []);
        now.missing = missing.filter(id => !again.has(id)); now.live.push(...now.missing); companies[name] = now;
      }
    } catch (error) {
      const age = old ? (Date.parse(day) - Date.parse(old.day)) / 864e5 : Infinity;
      if (age <= OLD) companies[name] = old; warnings.push(`${name}: ${error.message}. ${age <= OLD ? `The openings of ${old.day} stay` : 'It is left out'}`);
    }
  }
}));
const names = COMPANIES.map(c => c[0]).filter(n => companies[n]), fresh = names.filter(n => companies[n].day === day);
if (fresh.length < COMPANIES.length * 2 / 3) { console.error(warnings.join('\n')); console.error(`Only ${fresh.length} of ${COMPANIES.length} companies could be read. Nothing is written.`); process.exit(1); }

// ---- what the app gets: for each job the newest openings that say enough, and first of all the ones for people who start out
const all = names.flatMap(n => companies[n].openings).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1)), sent = new Map(), groups = {};
function group(id, list, isOne) {
  const clear = list.filter(j => j.wants.length > 2), at = {}, order = [...clear.filter(j => j.starts), ...clear.filter(j => !j.starts)], first = isOne ? order : order.filter(j => (at[j.at] = (at[j.at] ?? 0) + 1) <= EACH), chosen = [...first, ...order.filter(j => !first.includes(j))].slice(0, NEWEST);
  groups[id] = { open: list.length, five: list.filter(j => j.years > 4).length, companies: new Set(list.map(j => j.at)).size, list: chosen.map(j => { if (!sent.has(j.id)) sent.set(j.id, [sent.size, j]); return sent.get(j.id)[0]; }) };
}
for (const id of [...Object.keys(RULES.own), ...RULES.roles.map(r => '|' + r[0])]) group(id, all.filter(j => j.kinds.includes(id)));
for (const id of RULES.listed) { const [at, role] = id.split('|'); if (companies[at]) group(id, all.filter(j => j.at === at && j.kinds.includes('|' + role)), true); }
const page = Object.fromEntries(COMPANIES.map(([name, system, token]) => [name, BOARD[system].page(token)]));
const file = { version: 1, day, companies: names.map(n => ({ name: n, page: page[n], day: companies[n].day })), like: RULES.like, other: [...Object.keys(RULES.other), 'Go', 'R'], groups,
  openings: [...sent.values()].map(([, j]) => ({ id: j.id, at: j.at, title: j.title, url: j.url, place: j.place, date: j.date, years: j.years, ...(j.starts && { starts: true }), wants: j.wants })), live: names.flatMap(n => companies[n].live).sort().join('') };

// ---- never hand on a file that can't be right
const wrong = [], jobs = [...Object.keys(RULES.own), ...Object.values(RULES.like)];
for (const id of jobs) if (!groups[id]?.list.length) (id in RULES.own ? wrong : warnings).push(`no openings for ${id}`);
if (all.length < 500) wrong.push(`only ${all.length} openings in all`);
if (file.openings.some(j => !j.title || !j.id || !j.wants.length || !/^\d{4}-\d\d-\d\d$/.test(j.date))) wrong.push('an opening without a title, a date or anything it asks for');
if (new Set(file.openings.map(j => j.id)).size !== file.openings.length) wrong.push('two openings with the same number');
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'openings.json'), JSON.stringify(file)); fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({ day, companies }));
console.log(`${day}: ${fresh.length} of ${COMPANIES.length} companies read. ${all.length} different openings, ${file.openings.length} for the app.`);
console.log(jobs.map(id => `${id.replace('|', '')} ${groups[id].open}/${groups[id].list.length}/${all.filter(j => j.starts && j.kinds.includes(id)).length}`).join(', ')); if (warnings.length) console.log('Look at this:\n' + warnings.join('\n'));
