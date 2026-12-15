import { clauseOf, withoutClause } from './states.js';

// PRD line: on a Confluence page, what changed in the Jira work it names since its approved version.
// Nothing is inferred: an issue counts only when the page names it (a Jira macro or a /browse/KEY link).

const JIRA_MACRO = /<ac:structured-macro[^>]*ac:name="jira"[\s\S]*?<ac:parameter ac:name="key">([A-Z][A-Z0-9_]+-\d+)<\/ac:parameter>/g;
// The link's host, when it has one, is kept so a link to another Atlassian site is not read as this site's issue.
const BROWSE_LINK = /(?:(?:https?:)?\/\/([^/\s"'<>]+)(?:\/[^\s"'<>?#=&,]*?)?)?\/browse\/([A-Z][A-Z0-9_]+-\d+)/g; // a path before /browse ("/jira") keeps the host; a query or comma ends it, so one URL never runs into the next
// A Jira macro that lists issues by a query instead of one key: the query is run as the viewer.
const JQL_MACRO = /<ac:structured-macro[^>]*ac:name="jira"[\s\S]*?<ac:parameter ac:name="jqlQuery">([\s\S]*?)<\/ac:parameter>/g;
const unescapeXml = (t) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const jqlQueriesOnPage = (storage) => [...String(storage ?? '').matchAll(JQL_MACRO)].map((m) => unescapeXml(m[1]).trim()).filter(Boolean);
export const PRD_SHOWN = 5; // rows listed before "N more"

// Every issue the page names, once each, in page order.
const CODE = /<ac:structured-macro[^>]*ac:name="code"[\s\S]*?<\/ac:structured-macro>|<code>[\s\S]*?<\/code>|<pre>[\s\S]*?<\/pre>/g;
export function issueKeysOnPage(storage, siteHost = '') {
  const text = String(storage ?? '').replace(CODE, ''); // a key quoted in a code sample is not work the page names
  const bare = (host) => host.toLowerCase().replace(/:443$/, ''); // "site:443" is the same site
  const here = (host) => !host || !siteHost || bare(host) === bare(siteHost);
  const macros = [...text.matchAll(JIRA_MACRO)].map((m) => ({ at: m.index, key: m[1] }));
  const links = [...text.matchAll(BROWSE_LINK)].filter((m) => here(m[1])).map((m) => ({ at: m.index, key: m[2] }));
  const keys = [...macros, ...links].sort((a, b) => a.at - b.at).map((m) => m.key);
  return [...new Set(keys)];
}

// Jira writes times as +0800, Confluence as Z: compare instants, never the text.
const ms = (iso) => (iso ? Date.parse(iso) : NaN);

// What "since" means: Policy Approvals' newest receipt when the page has one (the approved version), else the page's
// current version. A "Still holds" from the page owner after that moves the line forward to its own time.
export function prdBaseline({ receipts = [], page, stillHolds = null }) {
  const approved = [...receipts].filter((r) => r.mergedAt).sort((a, b) => b.version - a.version)[0]; // a receipt with no time cannot be a baseline
  const base = approved ? { version: approved.version, at: approved.mergedAt, approved: true } : { version: page.version, at: page.versionAt, approved: false };
  // `approvedAt` stays: a Still holds confirms the page, not that a decision against its spec went away.
  return stillHolds && ms(stillHolds.at) > ms(base.at) ? { ...base, at: stillHolds.at, approvedAt: base.at, heldBy: stillHolds.by } : base;
}

// Sprint ids grow as sprints are created; a move to a higher id is a move later. `from`/`to` list ids, comma-separated.
const newestSprint = (ids) => Math.max(...String(ids).split(',').map((x) => Number(x.trim())).filter(Number.isFinite));
const laterSprint = (from, to) => newestSprint(to) > newestSprint(from);
// Unfinished at sprint close, kept in the old sprint too: routine, not a slip. A late due date still shows.
const sprintIds = (ids) => String(ids ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const carriedOver = (item) => sprintIds(item.from).length < sprintIds(item.to).length && sprintIds(item.from).every((id) => sprintIds(item.to).includes(id)); // ids, never names: a sprint name can hold a comma
const CATEGORY_ORDER = { new: 0, indeterminate: 1, done: 2 };
const after = (since) => (at) => ms(at) > ms(since);

// An edit names its words: what went out and what came in, between the words both versions share at each end.
// A few words (a typo, a rename) are shown but not counted as a scope change, unless they flip or resize the meaning.
const MINOR_WORDS = 3, QUOTED_WORDS = 12;
const quoted = (words) => `"${words.slice(0, QUOTED_WORDS).join(' ')}${words.length > QUOTED_WORDS ? ' …' : ''}"`;
const NEGATION = /\b(not|no|never|without|out of)\b/gi;
const NUMBER = /\d+(?:[.,]\d+)*/g;
const matchesOf = (pattern, words) => (words.join(' ').match(pattern) ?? []).map((m) => m.toLowerCase()).sort().join('|');
const changesMeaning = (out, inn) => matchesOf(NEGATION, out) !== matchesOf(NEGATION, inn) || matchesOf(NUMBER, out) !== matchesOf(NUMBER, inn);
export function editedText(what, from, to) {
  const before = String(from ?? '').split(/\s+/).filter(Boolean), after = String(to ?? '').split(/\s+/).filter(Boolean);
  if (!before.length && !after.length) return { text: `${what} edited` }; // Jira sent no words: counted, as before
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  const out = before.slice(start, before.length - end), inn = after.slice(start, after.length - end);
  const changed = Math.max(out.length, inn.length);
  const words = !out.length ? `added ${quoted(inn)}` : !inn.length ? `removed ${quoted(out)}` : `${quoted(out)} → ${quoted(inn)}`;
  return { text: `${what} edited: ${words}`, ...(changed <= MINOR_WORDS && !changesMeaning(out, inn) ? { minor: true } : {}) };
}

// The changes on one issue since the baseline: decisions recorded, scope added or edited, and slips (backward moves only).
// `issue`: { key, summary, created, decisions: [{ text, at, by }], changelog: [{ created, author, items: [{ field, fromString, toString }] }] }
// `categoryOf`: status id → 'new' | 'indeterminate' | 'done'.
// `specSince`: decisions naming the spec they override count from the approval, even past a Still holds.
export function issueChanges(issue, since, categoryOf, specSince = since) {
  const isNew = after(since);
  const isNewAgainstSpec = after(specSince);
  const out = [];
  const added = isNew(issue.created);
  if (added) out.push({ kind: 'scope', key: issue.key, text: `Added: ${issue.summary}`, at: issue.created, by: issue.createdBy ?? '' });
  for (const d of issue.decisions ?? []) if (isNew(d.at) || (d.spec && isNewAgainstSpec(d.at))) out.push({ kind: 'decision', key: issue.key, text: d.text, at: d.at, by: d.by, commentId: d.commentId ?? null, ...(d.spec ? { spec: d.spec } : {}) });
  // An issue added since the baseline is one change: its own edits and moves are part of being new, not more rows.
  for (const h of added ? [] : issue.changelog ?? []) {
    if (!isNew(h.created)) continue;
    for (const item of h.items ?? []) {
      const by = h.author ?? '';
      if (item.field === 'description' || item.field === 'summary') out.push({ kind: 'scope', key: issue.key, ...editedText(item.field === 'summary' ? 'Title' : 'Description', item.fromString, Object.hasOwn(item, 'toString') ? item.toString : null), history: true, at: h.created, by });
      else if (item.field === 'duedate' && item.from && item.to && item.to > item.from) out.push({ kind: 'slip', key: issue.key, text: `Due date moved from ${dayMonthYear(item.from)} to ${dayMonthYear(item.to)}`, history: true, at: h.created, by }); // from/to are YYYY-MM-DD
      else if (item.field === 'Sprint' && item.from && item.to && laterSprint(item.from, item.to) && !carriedOver(item)) out.push({ kind: 'slip', key: issue.key, text: `Moved from ${item.fromString} to ${item.toString}`, history: true, at: h.created, by });
      else if (item.field === 'status' && (CATEGORY_ORDER[categoryOf(item.to)] ?? 1) < (CATEGORY_ORDER[categoryOf(item.from)] ?? 1)) {
        const reopened = categoryOf(item.from) === 'done'; // rework after Done, not a schedule miss
        out.push({ kind: 'slip', key: issue.key, text: `${reopened ? 'Reopened' : 'Moved back'} from ${item.fromString} to ${item.toString}`, ...(reopened ? { label: 'Reopened' } : {}), history: true, at: h.created, by });
      }
    }
  }
  return out;
}

// An approved version waiting for its date: open work due after that date is a slip against it, whatever the
// changelog says. `issue.due` is YYYY-MM-DD or null; `issue.done` is true when its status is in the done category.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonthYear = (ymd) => { const [y, m, d] = ymd.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const afterScheduled = (next) => `after v${next.version} takes effect ${dayMonthYear(next.effectiveDate)}`;
export function dueAfterScheduledVersion(issue, next) {
  if (!next?.effectiveDate || !issue.due || issue.done || issue.due.slice(0, 10) <= next.effectiveDate.slice(0, 10)) return null;
  return `Due ${dayMonthYear(issue.due)}, ${afterScheduled(next)}`;
}
// Adds that line to the issue's own due-date slip when it has one, else as a slip of its own: one issue, one row.
export function withScheduledSlips(changes, issues, next) {
  const out = [...changes];
  for (const issue of issues) {
    const late = dueAfterScheduledVersion(issue, next);
    if (!late) continue;
    const i = out.findLastIndex((c) => c.key === issue.key && ((c.kind === 'slip' && c.text.startsWith('Due date moved')) || (c.kind === 'scope' && c.text.startsWith('Added: '))));
    const moved = i >= 0 && out[i].kind === 'slip' && out[i].text.endsWith(dayMonthYear(issue.due)); // its own line already ends on today's due date
    if (i >= 0) out[i] = { ...out[i], text: `${out[i].text} · ${moved ? afterScheduled(next) : late}`, late: !moved }; // an added issue that is late is a slip as well
    else out.push({ kind: 'slip', key: issue.key, text: late, at: null, by: '' });
  }
  return out;
}

// Scope-story row: a decision that names the spec text it overrides ("Spec said: 100-user pilot"). The recorder names
// it; Flora only checks it against the approved version, then the live page, and never guesses a nearby sentence.
const SPEC_MIN = 8; // characters: shorter words ("1", "v2") match too much of any page to count as the sentence
const NBSP = /&nbsp;|&#160;|\u00a0/g;
const CURLY = /[\u2018\u2019\u201c\u201d]/g;
const comparable = (text) => unescapeXml(String(text ?? '').replace(NBSP, ' ')).replace(CURLY, (q) => (q === '\u2018' || q === '\u2019' ? "'" : '"')).replace(/\s+/g, ' ').trim().toLowerCase();
// A page's words as one line: tags dropped, so bold or a table cell never splits a sentence.
export const pageText = (storage) => comparable(String(storage ?? '').replace(/<[^>]+>/g, ' '));
export function withSpecSaid(changes, { approvedText = null, approvedVersion = null, liveText = '' }) {
  return changes.map((c) => {
    const said = c.kind === 'decision' ? (c.spec || clauseOf(c.text, 'spec said')).replace(/^["'\u201c\u201d]+|["'\u201c\u201d.]+$/g, '') : '';
    if (!said) return c;
    const needle = comparable(said);
    const text = withoutClause(c.text, 'spec said').replace(/\.$/, '');
    const where = needle.length < SPEC_MIN ? null : approvedText?.includes(needle) ? `spec v${approvedVersion} said` : liveText.includes(needle) ? 'page says' : null;
    const missing = needle.length < SPEC_MIN ? 'too short to check against the page' : 'not found on this page';
    return { ...c, specSaid: said, specFound: Boolean(where), ...(where ? { decision: text, specWhere: where } : {}), text: where ? `${text} · ${where} "${said}"` : `${text} · ${c.by || 'the recorder'} says the spec said "${said}" · ${missing}` };
  });
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// The line under the PRD title, and the rows behind it: decisions first, then scope, then slips, newest first in each.
// `read` of `named` issues: when fewer were read, the line says which part it counts; none read claims nothing.
export function prdLine(baseline, changes, { read = null, named = null } = {}) {
  if (named && read === 0) return { title: `Flora could not read ${named === 1 ? 'the issue' : `any of the ${named} issues`} this page names`, since: '', counts: [], against: 0, stillDiffers: 0, shown: [], more: 0, unread: true };
  const order = { decision: 0, scope: 1, slip: 2 };
  const recency = (c) => (c.at ? ms(c.at) : Number.MAX_SAFE_INTEGER); // a date slip is the state now: first among slips
  const againstSpec = (c) => (c.specFound ? 0 : 1);
  const minorLast = (c) => (c.minor ? 1 : 0);
  const sorted = [...changes].sort((a, b) => order[a.kind] - order[b.kind] || againstSpec(a) - againstSpec(b) || minorLast(a) - minorLast(b) || recency(b) - recency(a));
  // After a Still holds, a decision against the spec from before it is still shown, but it is not a change since then.
  const carried = (c) => Boolean(baseline.heldBy && c.at && ms(c.at) <= ms(baseline.at));
  const fresh = changes.filter((c) => !carried(c));
  const count = (k) => fresh.filter((c) => (c.kind === k && !c.minor) || (k === 'slip' && c.late)).length;
  const spec = fresh.filter((c) => c.specFound).length; // a claim not found on the page is shown, never counted
  const stillDiffers = changes.filter((c) => carried(c) && c.specFound).length;
  const counts = [['decision', count('decision'), 'decision'], ['scope', count('scope'), 'scope change'], ['slip', count('slip'), 'slip']].filter(([, n]) => n).map(([kind, n, w]) => ({ kind, n, text: plural(n, w) }));
  const parts = counts.map((c) => c.text);
  if (spec) parts[0] += spec === counts[0].n ? ' against the spec' : ` (${spec} against the spec)`; // decisions come first whenever one is counted; the popup's chip reads the same
  const where = named && read !== null && read < named ? ` in the ${read} of ${plural(named, 'issue')} read` : '';
  const since = (baseline.heldBy ? `Since ${baseline.heldBy} said it still holds` : baseline.approved ? `Since v${baseline.version} was approved` : `Since v${baseline.version}`) + where;
  const line = parts.length ? `${since}: ${parts.join(', ')}` : `${since}: nothing changed`;
  const differs = stillDiffers ? ` · ${plural(stillDiffers, 'decision')} still ${stillDiffers === 1 ? 'differs' : 'differ'} from the spec` : '';
  return { title: `${line}${differs}`, since, counts, against: spec, stillDiffers, shown: sorted.slice(0, PRD_SHOWN).map((c) => (carried(c) ? { ...c, carried: true } : c)), more: Math.max(0, sorted.length - PRD_SHOWN) };
}
