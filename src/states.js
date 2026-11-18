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
  // A decision another one replaced stays readable but leaves every list: Carry this forward, the register, the index.
  const replaced = (c) => Boolean(overlay.supersededBy?.[c.id]);
  const decided = group('decided').filter((c) => !replaced(c)).map((c) => ({ ...c, settles: byId.get(overlay.settles?.[c.id]) ?? null }));
  const superseded = group('decided').filter(replaced).map((c) => ({ ...c, supersededBy: overlay.supersededBy[c.id] }));
  const nextAll = group('next');
  const latest = nextAll.length ? nextAll[nextAll.length - 1] : null; // one per issue: the latest wins
  const next = latest ? { ...latest, settles: byId.get(overlay.settles?.[latest.id]) ?? null } : null; // a next step can answer a question too
  return {
    open: group('open').filter((c) => !settled.has(c.id)),
    blocked: group('blocked'),
    decided,
    superseded,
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
// Cleared only by an answer to this decision: an explicit review against it, or a Decided or Done on the dependent
// issue, dated after the decision, that names it (its issue key or a link to the decision's comment). Jira's
// `updated` moves on any comment, label or bot, and an unrelated Done says nothing about this decision.
export function needsReview(decision, dependent, review, sourceKey = decision?.issueKey ?? null) {
  if (!decision || !dependent) return false;
  if (review?.sourceId === decision.id) return false;
  const after = Date.parse(decision.created);
  return !(dependent.answers ?? []).some((a) => Date.parse(a.at) > after && namesDecision(a.text, sourceKey, decision.id));
}
const namesDecision = (text, sourceKey, decisionId) => Boolean((sourceKey && new RegExp(`(^|[^A-Z0-9-])${sourceKey}(?![0-9])`).test(text ?? '')) || (decisionId && (text ?? '').includes(`focusedCommentId=${decisionId}`)));
// An issue's own answers: each Decided or Done on it, typed or tagged, with its date and text.
export function answersOf(comments, overlay) {
  const s = statesOf(comments ?? [], overlay ?? { tags: {}, settles: {} });
  return [...s.decided, ...s.superseded, ...s.done].map((c) => ({ at: c.created, text: c.markdown ?? c.text }));
}

// Anchors: the file paths, config keys, flags or endpoints a decision rests on, named by a person. A comment after the
// decision that names an anchor is evidence it changed; a PR or commit it names is shown as that evidence. Plain
// matching only: exact text, or a glob with * for paths. A "Still holds" up to a date clears what came before it.
// A PR reference needs the word PR (or MR) or a pull-request URL; a bare "#12" is not one.
const PR_REF = /(https?:\/\/\S+\/(?:pull|pull-requests|merge_requests|commit|commits)\/[\w.-]+)|\b(?:PR|MR)\s*#?(\d+)\b/i;
const globRegex = (anchor) => new RegExp(anchor.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^\\s]*'));
// Whole tokens only: MAX_RETRIES does not match MAX_RETRIES_WEBHOOK, and retry/* does not match a longer word.
const TOKEN_EDGE = '[A-Za-z0-9_]';
export const anchorMatches = (anchor, text) => {
  const body = anchor.includes('*') ? globRegex(anchor).source : anchor.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<!${TOKEN_EDGE})${body}(?!${TOKEN_EDGE})`).test(text ?? '');
};
export function prOf(text) {
  const m = PR_REF.exec(text ?? '');
  if (!m) return null;
  if (m[1]) { const url = m[1].replace(/[.,)]+$/, ''); const n = /\/(?:pull|pull-requests|merge_requests)\/(\d+)/.exec(url)?.[1]; return { label: n ? `PR #${n}` : 'Commit', url }; }
  return { label: `PR #${m[2]}`, url: null };
}
/** @param {any} decision @param {string[]} anchors @param {any[]} comments @param {{ upTo?: string } | null} [stillHolds] */
export function anchorHits(decision, anchors, comments, stillHolds = null) {
  if (!decision || !anchors?.length) return [];
  const after = Math.max(Date.parse(decision.created), stillHolds?.upTo ? Date.parse(stillHolds.upTo) : 0);
  const hits = [];
  for (const c of comments ?? []) {
    if (c.id === decision.id || Date.parse(c.created) <= after) continue;
    const touched = anchors.filter((a) => anchorMatches(a, c.markdown));
    if (touched.length) hits.push({ commentId: c.id, anchors: touched, pr: prOf(c.markdown), by: c.author, at: c.created });
  }
  return hits;
}

// Changed under you: at most five things that moved under the person's work, each with its evidence, oldest first in
// a fixed order (a decision to review, an anchor touched, a page changed, a follow-up gone quiet). The rest are counted.
const CHANGED_ORDER = { review: 0, anchor: 1, page: 2, followup: 3 };
export function changedList(items, cleared = {}, limit = 5) {
  const open = items.filter((i) => !cleared[i.id]);
  const age = (i) => (i.at ? Date.parse(i.at) : Infinity);
  open.sort((a, b) => (CHANGED_ORDER[a.kind] ?? 9) - (CHANGED_ORDER[b.kind] ?? 9) || age(a) - age(b));
  return { shown: open.slice(0, limit), more: Math.max(0, open.length - limit) };
}

// The decision register: rows filtered by project and an inclusive date range (YYYY-MM-DD), then as CSV for a spreadsheet.
export function filterDecisions(rows, { project = '', from = '', to = '' } = {}) {
  return rows.filter((r) => (!project || r.project === project)
    && (!from || (r.at ?? '').slice(0, 10) >= from)
    && (!to || (r.at ?? '').slice(0, 10) <= to));
}
const CSV_COLUMNS = [['Issue', 'key'], ['Issue type', 'issueType'], ['Project', 'project'], ['Decision', 'text'], ['Who', 'who'], ['When', 'at'], ['Because', 'because'], ['Not taken', 'notTaken'], ['Settles', 'settles'], ['Source', 'source'], ['Edit history', 'history']];
const csvCell = (value) => { const v = String(value ?? ''); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
export function decisionsCsv(rows) {
  return [CSV_COLUMNS.map(([name]) => name).join(','), ...rows.map((r) => CSV_COLUMNS.map(([, field]) => csvCell(r[field])).join(','))].join('\r\n');
}
// The searchable summary written to the flora-states issue property: counts and the latest Decided and Next, short.
export function stateIndex(states, overlay = null) {
  const latest = states.decided[states.decided.length - 1];
  const cut = (text) => oneLine(text).slice(0, 250);
  return { decided: states.decided.length, open: states.open.length, blocked: states.blocked.length, next: states.next ? cut(states.next.text) : '', latestDecided: latest ? cut(latest.text) : '', touches: [...new Set(Object.values(overlay?.touches ?? {}).flatMap((t) => t.keys ?? []))].slice(0, 20) };
}

// The register file proves which cut it is: the period in its name, and a cover line with range, time, who, rows, hash.
export function registerFileName({ from = '', to = '', today }) {
  return `flora-decisions_${from || 'start'}_to_${to || today}.csv`;
}
export function registerCover({ from = '', to = '', generatedAt, by, rows, sha256 }) {
  return `# Flora decision register · range ${from || 'start'} to ${to || generatedAt.slice(0, 10)} · generated ${generatedAt} · by ${by} · ${rows} row${rows === 1 ? '' : 's'} · sha256 of the rows below ${sha256}`;
}
// One line per edit of Source, Owner or Affects: who changed it, when, from what, to what.
export function historyLine(entry) {
  const show = (v) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? 'none' : Array.isArray(v) ? v.join(' ') : String(v));
  return `${entry.field} · ${entry.by} · ${entry.at.slice(0, 16).replace('T', ' ')} · ${show(entry.old)} → ${show(entry.new)}`;
}

// Chains in the team view: the issue at the root of each "blocked by" chain, and every stuck issue it holds.
// rows carry key and blockedBy (keys); a root is a blocker that is not itself stuck on something in the list.
export function rootBlockers(rows, minHeld = 2) {
  const by = new Map(rows.map((r) => [r.key, r.blockedBy ?? []]));
  const rootsOf = (key, seen = new Set()) => {
    if (seen.has(key)) return [];
    seen.add(key);
    const up = by.get(key) ?? [];
    return up.length ? up.flatMap((k) => (by.has(k) ? rootsOf(k, seen) : [k])) : [key];
  };
  const held = new Map();
  for (const r of rows) for (const root of new Set((r.blockedBy ?? []).length ? rootsOf(r.key) : [])) {
    if (root === r.key) continue;
    if (!held.has(root)) held.set(root, []);
    held.get(root).push(r.key);
  }
  return [...held.entries()].filter(([, keys]) => keys.length >= minHeld).map(([key, keys]) => ({ key, holding: [...keys].sort((a, b) => Number(!by.get(a).includes(key)) - Number(!by.get(b).includes(key))) })).sort((a, b) => b.holding.length - a.holding.length);
}

// A follow-up gone quiet: an Incident or Bug, or a Task linked to an Incident, whose Next is older than `days`
// and that no person (not a bot or app) has commented on in `days`. Silence is measured from people only.
export function quietFollowup({ type, linkedIncident, next, comments, now = Date.now(), days = 14 }) {
  const counts = /^(incident|bug)$/i.test(type ?? '') || (/^(task|sub-task|subtask)$/i.test(type ?? '') && linkedIncident);
  if (!counts || !next) return null;
  const quietSince = now - days * 86400000;
  if (Date.parse(next.created) >= quietSince) return null;
  const people = (comments ?? []).filter((c) => (c.authorType ?? 'atlassian') === 'atlassian');
  const lastHuman = people.reduce((latest, c) => Math.max(latest, Date.parse(c.created)), 0);
  if (lastHuman >= quietSince) return null;
  return { quietDays: Math.floor((now - Math.max(lastHuman, Date.parse(next.created))) / 86400000) };
}
