// A comment's state is the bold label it opens with (Decided, Open, Blocked, Done, Next, Concluded), or a reviewer's tag on it.
// Petal's rule, carried over: the label is the state; nothing is guessed from prose.
export const STATES = ['open', 'blocked', 'decided', 'done', 'next', 'concluded'];
export const STATE_WORDS = { open: 'Open', blocked: 'Blocked', decided: 'Decided', done: 'Done', next: 'Next', concluded: 'Concluded' };

const LABEL = /^\s*\*\*\s*(open|open question|question|blocked|blocker|decided|decision|decide|done|next|concluded|conclusion)\s*:?\s*\*\*\s*:?\s*/i;
const KEY = { open: 'open', 'open question': 'open', question: 'open', blocked: 'blocked', blocker: 'blocked', decided: 'decided', decision: 'decided', decide: 'decided', done: 'done', next: 'next', concluded: 'concluded', conclusion: 'concluded' };

// The state a comment's own text declares, and the text after the label.
export function ownState(markdown) {
  const m = LABEL.exec(markdown ?? '');
  if (!m) return { state: null, text: (markdown ?? '').trim() };
  return { state: KEY[m[1].toLowerCase()], text: markdown.slice(m[0].length).trim() };
}

// One comment with its state: the author's own label wins; a tag (a reader's, or the author's own Mark as) fills in
// when there is none. A tag's Because and Not taken read as if written after the text, so every reader sees one shape.
const tagClauses = (tag) => [tag.reason?.trim() && `Because: ${tag.reason.trim().replace(/\.$/, '')}.`, tag.notTaken?.trim() && `Not taken: ${tag.notTaken.trim().replace(/\.$/, '')}.`].filter(Boolean).join(' ');
export function stateOf(comment, overlay) {
  const own = ownState(comment.markdown);
  if (own.state) return { ...comment, state: own.state, text: own.text, taggedBy: null };
  const tag = overlay?.tags?.[comment.id];
  if (tag) { const extra = tagClauses(tag); return { ...comment, state: tag.label, text: extra ? `${own.text} ${extra}` : own.text, taggedBy: tag.by }; }
  return { ...comment, state: null, text: own.text, taggedBy: null };
}

// The whole discussion grouped: open first, blocked, decided (with the question each settles), done, and one Next.
export function statesOf(comments, overlay = { tags: {}, settles: {} }) {
  const all = comments.map((c) => stateOf(c, overlay));
  const byId = new Map(all.map((c) => [c.id, c]));
  const settled = new Set(Object.values(overlay.settles ?? {}));
  const group = (state) => all.filter((c) => c.state === state);
  const decided = group('decided').map((c) => ({ ...c, settles: byId.get(overlay.settles?.[c.id]) ?? null }));
  const nextAll = group('next');
  const latest = nextAll.length ? nextAll[nextAll.length - 1] : null; // one per issue: the latest wins
  const next = latest ? { ...latest, settles: byId.get(overlay.settles?.[latest.id]) ?? null } : null; // a next step can answer a question too
  return {
    open: group('open').filter((c) => !settled.has(c.id)),
    blocked: group('blocked'),
    decided,
    done: group('done'),
    next,
    nextAll, // every comment marked Next, for the thread list; only the latest leads
    concluded: group('concluded'),
    unmarked: all.filter((c) => !c.state).length,
    total: all.length,
  };
}

// A Concluded comment is three lines: what was done after the label, then "Result: …" and "Impact: …" as their own lines.
export function concludedParts(text) {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const clause = (name) => lines.find((l) => new RegExp(`^${name}:`, 'i').test(l))?.replace(/^[^:]+:\s*/, '').replace(/\.$/, '') ?? null;
  return { what: lines.find((l) => !/^(result|impact):/i.test(l)) ?? '', result: clause('Result'), impact: clause('Impact') };
}

// Waiting on you: across issues, what waits for one person, each row traced to a comment or a Jira link, oldest first.
// Each issue carries key, summary, category, ownerId, links [{ key, summary, relation, category }], linkLog [{ key, by, at }],
// comments (with the account ids they mention) and overlay. Rows clear by themselves: a Done issue, a settled question,
// a superseded Next, a blocker moved to Done (it is no longer among `issues`) or a decision linked to its question.
const ISSUE_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g;
const oneLine = (text) => (text ?? '').split('\n')[0].trim();
export function waitingOn(me, issues) {
  const live = issues.filter((i) => i.category !== 'done');
  const mine = new Set(live.filter((i) => i.ownerId === me).map((i) => i.key));
  const rows = new Map();
  const add = (key, summary, kind, line, by, since) => { const id = `${key}|${kind}|${line}`; if (!rows.has(id)) rows.set(id, { key, summary, kind, line, by, since }); };
  for (const issue of live) {
    const s = statesOf(issue.comments ?? [], issue.overlay);
    const owners = issue.overlay?.owners ?? {};
    // (a) a Next or an open question whose owner is this person: picked as owner, or mentioned in the comment.
    for (const c of [...(s.next ? [s.next] : []), ...s.open]) {
      const pick = owners[c.id];
      if (pick?.accountId === me) add(issue.key, issue.summary, 'owner', `${STATE_WORDS[c.state]}: ${oneLine(c.text)}`, c.author, pick.at ?? c.created);
      else if ((c.mentions ?? []).includes(me)) add(issue.key, issue.summary, 'owner', `${STATE_WORDS[c.state]}: ${oneLine(c.text)}`, c.author, c.created);
    }
    // (b) a Blocked comment that names one of this person's issues as the blocker.
    for (const b of s.blocked) {
      const named = (b.text.match(ISSUE_KEY) ?? []).find((k) => mine.has(k));
      if (named) add(issue.key, issue.summary, 'blocker', `Blocked: ${oneLine(b.text)}`, b.author, b.created);
    }
    // (c) a Jira link: this issue is blocked by one of this person's issues, read from either end of the link.
    for (const link of issue.links ?? []) {
      const log = (issue.linkLog ?? []).find((l) => l.key === link.key);
      if (/^is blocked by$/i.test(link.relation ?? '') && mine.has(link.key)) add(issue.key, issue.summary, 'link', `Blocked by ${link.key}, which is yours`, log?.by ?? null, log?.at ?? null);
      if (/^blocks$/i.test(link.relation ?? '') && mine.has(issue.key) && link.category !== 'done') add(link.key, link.summary ?? link.key, 'link', `Blocked by ${issue.key}, which is yours`, log?.by ?? null, log?.at ?? null);
    }
    // (d) a decision recorded elsewhere (Slack, a meeting) in this person's name, not yet linked to the question it settles.
    for (const d of s.decided) {
      const recordedElsewhere = Boolean(issue.overlay?.sources?.[d.id]);
      if (recordedElsewhere && owners[d.id]?.accountId === me && !d.settles && s.open.length) add(issue.key, issue.summary, 'slack', `Decided: ${oneLine(d.text)}`, owners[d.id].name, d.created);
    }
  }
  const age = (r) => (r.since ? Date.parse(r.since) : Infinity); // no date (a link without a changelog entry) ranks last
  return [...rows.values()].sort((a, b) => age(a) - age(b));
}

// Your list: the across items (Blocked, Waiting, Next, Open question) and the waiting rows (blocker, link, owner, slack)
// as one ranking. Fixed rule: stuck, then yours to do, then open questions, then decisions to link; oldest first in each.
// Each issue shows once, as its highest-ranked item, with the others folded under it. Only the first row is red, and only when stuck.
const ACROSS_GROUP = { Blocked: 0, Waiting: 0, Next: 1, 'Open question': 2 };
const WAITING_GROUP = { blocker: 0, link: 0, owner: 1, slack: 3 };
const WAITING_LABEL = { blocker: 'Your issue blocks this', link: 'Your issue blocks this', owner: 'Yours to do', slack: 'Link to question' };
export function myList(across = [], waiting = []) {
  const items = [
    ...across.map((r) => ({ key: r.issueKey, summary: r.summary, label: r.kind === 'Waiting' ? `Waiting on ${r.waitingOn}` : r.kind, text: r.text, who: r.who, since: r.since, group: ACROSS_GROUP[r.kind] ?? 1 })),
    ...waiting.map((r) => ({ key: r.key, summary: r.summary, label: WAITING_LABEL[r.kind], text: r.line, who: r.by ?? 'Jira link', since: r.since, group: WAITING_GROUP[r.kind] ?? 1 })),
  ];
  const age = (i) => (i.since ? Date.parse(i.since) : Infinity);
  items.sort((a, b) => a.group - b.group || age(a) - age(b));
  const byKey = new Map();
  for (const item of items) {
    const kept = byKey.get(item.key);
    if (kept) { kept.others.push(item); kept.more += 1; } else byKey.set(item.key, { ...item, more: 0, others: [] });
  }
  return [...byKey.values()].map((item, i) => ({ ...item, red: i === 0 && item.group === 0 }));
}

// A Blocked that names issues, all of them Done, no longer blocks anything. isDone answers per key.
/** @param {string} text @param {(key: string) => boolean} isDone @param {string | null} [self] */
export function blockerCleared(text, isDone, self = null) {
  const keys = [...new Set(text?.match(ISSUE_KEY) ?? [])].filter((k) => k !== self);
  return keys.length > 0 && keys.every((k) => isDone(k));
}

// Team rows, oldest stuck first across every project; a row with no date goes last.
export function sortTeam(rows) {
  const age = (r) => (r.since ? Date.parse(r.since) : Infinity);
  return [...rows].sort((a, b) => age(a) - age(b));
}

// The guessed next step offers only comments that read as an action. Unconfirmed until the person presses Confirm.
const STATED = /^(done|decided|open|blocked|concluded|next):/i;
const REPORTED = /\b(merged|deployed|shipped|released|enabled|fixed|closed)\b/i;
const BLOCKER_LIKE = /\bblocked\b|^on [A-Z][A-Z0-9]{1,9}-\d{1,6},|\bwe need\b.*\bfirst\b/i;
const DECISION_LIKE = /\b(decided|agreed|because:|not taken:)|\b(we[’']ll|we will|let[’']s) go with\b/i;
// "Looks like a decision": an unmarked comment whose wording reads as one. Only ever a chip a person presses.
export function looksLikeDecision(markdown) {
  const plain = (markdown ?? '').replace(/\*\*/g, '').trim();
  return !STATED.test(plain) && DECISION_LIKE.test(plain);
}
export function guessable(markdown) {
  const plain = (markdown ?? '').replace(/\*\*/g, '').trim();
  const line = oneLine(plain);
  return !STATED.test(plain) && !/\?\s*$/.test(line) && !REPORTED.test(line) && !BLOCKER_LIKE.test(line) && !DECISION_LIKE.test(plain);
}

// The collapsed strip: "3 decided · 2 open · 1 blocked · Next: ship behind flag".
export function stripLine(states) {
  const parts = [];
  if (states.decided.length) parts.push(`${states.decided.length} decided`);
  if (states.open.length) parts.push(`${states.open.length} open`);
  if (states.blocked.length) parts.push(`${states.blocked.length} blocked`);
  if (states.next) parts.push(`Next: ${states.next.text.split('\n')[0]}`);
  return parts.join(' · ') || `${states.total} comments, none marked yet`;
}

// Stale dependents: a decision names the issues it touches (an explicit pick kept in the overlay). An issue needs review
// when the latest decision touching it is newer than the issue's last update, unless someone confirmed it unaffected
// against that decision. Nothing is inferred from wording; only picks, timestamps and clicks.
export function latestDecision(states) {
  return states.decided.length ? states.decided[states.decided.length - 1] : null;
}
export function decisionFor(states, overlay, key) {
  const touching = states.decided.filter((d) => (overlay?.touches?.[d.id]?.keys ?? []).includes(key));
  return touching.length ? touching[touching.length - 1] : null;
}
export function needsReview(decision, dependent, review) {
  if (!decision || !dependent?.updated) return false;
  if (review?.sourceId === decision.id) return false;
  return Date.parse(dependent.updated) < Date.parse(decision.created);
}

// The decision register: rows filtered by project and an inclusive date range (YYYY-MM-DD), then as CSV for a spreadsheet.
export function filterDecisions(rows, { project = '', from = '', to = '' } = {}) {
  return rows.filter((r) => (!project || r.project === project)
    && (!from || (r.at ?? '').slice(0, 10) >= from)
    && (!to || (r.at ?? '').slice(0, 10) <= to));
}
const CSV_COLUMNS = [['Issue', 'key'], ['Project', 'project'], ['Decision', 'text'], ['Who', 'who'], ['When', 'at'], ['Because', 'because'], ['Not taken', 'notTaken'], ['Settles', 'settles'], ['Source', 'source']];
const csvCell = (value) => { const v = String(value ?? ''); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
export function decisionsCsv(rows) {
  return [CSV_COLUMNS.map(([name]) => name).join(','), ...rows.map((r) => CSV_COLUMNS.map(([, field]) => csvCell(r[field])).join(','))].join('\r\n');
}
// The searchable summary written to the flora-states issue property: counts and the latest Decided and Next, short.
export function stateIndex(states) {
  const latest = states.decided[states.decided.length - 1];
  const cut = (text) => oneLine(text).slice(0, 250);
  return { decided: states.decided.length, open: states.open.length, blocked: states.blocked.length, next: states.next ? cut(states.next.text) : '', latestDecided: latest ? cut(latest.text) : '' };
}
