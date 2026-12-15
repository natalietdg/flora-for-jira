// A comment's state is the bold label it opens with (Decided, Open, Blocked, Done, Next, Concluded), or a reviewer's tag on it.
// Petal's rule, carried over: the label is the state; nothing is guessed from prose.
export const STATE_WORDS = { open: 'Open', blocked: 'Blocked', decided: 'Decided', done: 'Done', next: 'Next', concluded: 'Concluded' };
// The /decided usage, one line for Slack's reply and the Channels footer.
export const decidedUsage = (key) => `/decided ${key} what was decided. Because: why. Not taken: the other option. Spec said: the old words it replaces.`;

export const LABEL = /^\s*\*\*\s*(open|open question|question|blocked|blocker|decided|decision|decide|done|next|concluded|conclusion)\s*:?\s*\*\*\s*:?\s*/i;
const KEY = { open: 'open', 'open question': 'open', question: 'open', blocked: 'blocked', blocker: 'blocked', decided: 'decided', decision: 'decided', decide: 'decided', done: 'done', next: 'next', concluded: 'concluded', conclusion: 'concluded' };

// Doesn't hold: the new decision typed after "Decided:", or '' when nothing follows it. Server and panel refuse '' alike.
export const NO_DECISION_INSTEAD = 'Say what was decided instead, after "Decided:"';
export const decisionInstead = (typed) => /^\s*(?:\*\*)?decided:(?:\*\*)?\s*(.+)$/is.exec(String(typed ?? ''))?.[1]?.trim() ?? '';
// The paragraph under the new decision, up to where the change's link goes: "Replaces: <old> · after <change> ".
export function replacesLead(replacedLine, evidence, url) {
  const after = evidence || url ? ` · after ${evidence}${evidence && url ? ' ' : ''}` : '';
  return `Replaces: ${replacedLine || 'an earlier decision'}${after}`;
}
// Doesn't hold writes "Replaces: …" as its own paragraph under the new Decided; it's the link back, not the decision.
const REPLACES_PARAGRAPH = /\n\s*\n\s*(?:\*\*)?Replaces:(?:\*\*)?[^\n]*/gi;
export function ownState(markdown) {
  const m = LABEL.exec(markdown ?? '');
  if (!m) return { state: null, text: (markdown ?? '').trim() };
  const state = KEY[m[1].toLowerCase()];
  const text = markdown.slice(m[0].length);
  return { state, text: (state === 'decided' ? text.replace(REPLACES_PARAGRAPH, '') : text).trim() };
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
// `issueKey`, when given, tells a replacement deleted from this thread apart from one on another issue.
// `existingIds`: every comment id on the issue, restricted ones too, when `comments` is only the public part.
/** @param {any[]} comments @param {any} [overlay] @param {string | null} [issueKey] @param {Set<string> | null} [existingIds] */
export function statesOf(comments, overlay = { tags: {}, settles: {} }, issueKey = null, existingIds = null) {
  const all = comments.map((c) => stateOf(c, overlay));
  const byId = new Map(all.map((c) => [c.id, c]));
  const exists = (id) => (existingIds ? existingIds.has(String(id)) : byId.has(id) || byId.has(String(id)));
  // A question leaves Open only while the comment that answers it is still in the thread.
  const settled = new Set(Object.entries(overlay.settles ?? {}).filter(([answerId]) => exists(answerId)).map(([, openId]) => openId));
  const group = (state) => all.filter((c) => c.state === state);
  // A decision another one replaced stays readable but leaves every list: Carry this forward, the register, the index.
  // A replacement on this issue that was deleted replaces nothing.
  const replaced = (c) => { const by = overlay.supersededBy?.[c.id]; return Boolean(by) && !(issueKey && by.key === issueKey && by.commentId && !exists(String(by.commentId))); };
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
    notAnswers: overlay.notAnswers ?? {}, // "Not this" on a likely answer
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
const ISSUE_KEY = /\b[A-Z][A-Z0-9_]{1,9}-\d{1,6}\b/g;
const oneLine = (text) => (text ?? '').split('\n')[0].trim();
export function waitingOn(me, issues) {
  const live = issues.filter((i) => i.category !== 'done');
  const mine = new Set(live.filter((i) => i.ownerId === me).map((i) => i.key));
  const rows = new Map();
  const add = (key, summary, kind, line, by, since) => { const id = `${key}|${kind}|${line}`; if (!rows.has(id)) rows.set(id, { key, summary, kind, line, by, since }); };
  for (const issue of live) {
    const s = statesOf(issue.comments ?? [], issue.overlay, issue.key);
    const owners = issue.overlay?.owners ?? {};
    // (a) a Next or an open question whose owner is this person: picked as owner, or mentioned in the comment.
    for (const c of [...(s.next ? [s.next] : []), ...s.open]) {
      const pick = owners[c.id];
      if (pick?.accountId === me) add(issue.key, issue.summary, 'owner', `${STATE_WORDS[c.state]}: ${oneLine(c.text)}`, c.author, pick.at ?? c.created);
      else if (!pick && (c.mentions ?? []).includes(me)) add(issue.key, issue.summary, 'owner', `${STATE_WORDS[c.state]}: ${oneLine(c.text)}`, c.author, c.created);
    }
    // (b) a Blocked comment that names one of this person's issues as the blocker.
    for (const b of s.blocked) {
      const named = (b.text.match(ISSUE_KEY) ?? []).find((k) => k !== issue.key && mine.has(k)); // an issue never blocks itself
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
      if (recordedElsewhere && owners[d.id]?.accountId === me && !d.settles && s.open.length) add(issue.key, issue.summary, 'slack', `Decided: ${decisionLine(d.text)}`, owners[d.id].name, d.created);
    }
  }
  const age = (r) => (r.since ? Date.parse(r.since) : Infinity); // no date (a link without a changelog entry) ranks last
  return [...rows.values()].sort((a, b) => age(a) - age(b));
}

// An across row's label and text. A Jira-linked blocker reads as the blocker line ("Blocked by KAN-8 · root PAY-398");
// a Blocked comment that names issues reads "Blocked on PAY-398" (on: the comment's word, by: a Jira link), and its
// text drops the leading "on PAY-398," it would otherwise repeat.
export const capital = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
function acrossView(r) {
  if (r.kind === 'Waiting') return { label: capital(r.waitingOn ?? 'blocked'), text: r.text };
  if (r.kind !== 'Blocked') return { label: r.kind, text: r.text };
  // blockedOn: the server's list of real issues the comment names; an unknown key never becomes "Blocked on".
  const named = r.blockedOn ?? [...new Set(r.text?.match(ISSUE_KEY) ?? [])].filter((k) => k !== r.issueKey);
  if (!named.length) return { label: 'Blocked', text: r.text };
  const rest = r.text.replace(/^\s*on\s+[A-Z][A-Z0-9_]{1,9}-\d{1,6}(?:\s*(?:,|and)\s*[A-Z][A-Z0-9_]{1,9}-\d{1,6})*\s*[,:]?\s*/, '');
  return { label: `Blocked on ${named.join(', ')}`, text: rest ? capital(rest) : r.text };
}
const FOCUS_LZ = { Blocked: 'blocked', Waiting: 'blocked', Next: 'next', 'Open question': 'open' };
// An across row as a focus chip: the same label and text Your list shows.
export const focusItemOf = (r) => { const v = acrossView(r); return { ref: r.ref, issueKey: r.issueKey, kind: v.label, text: v.text, who: r.who, lz: FOCUS_LZ[r.kind] ?? 'next' }; };
// Placed chips keep the text they had when placed; on read they take the live row with the same ref, and a placed next
// step takes its issue's current one. Anything with no live row stays as the person placed it.
export function refreshLanes(focus, across = []) {
  const byRef = new Map(across.map((r) => [r.ref, r]));
  const nextOf = new Map(across.filter((r) => r.ref.includes('|next:')).map((r) => [r.issueKey, r]));
  const lanes = {};
  for (const [lane, items] of Object.entries(focus.lanes)) {
    const seen = new Set();
    lanes[lane] = items.map((item) => {
      const live = byRef.get(item.ref) ?? (item.ref?.includes('|next:') ? nextOf.get(item.issueKey) : null);
      return live ? focusItemOf(live) : item;
    }).filter((item) => !seen.has(item.ref) && seen.add(item.ref));
  }
  return { ...focus, lanes };
}
// Your list: the across items (Blocked, Waiting, Next, Open question) and the waiting rows (blocker, link, owner, slack)
// as one ranking. Fixed rule: stuck, then yours to do, then open questions, then decisions to link; oldest first in each.
// Each issue shows once, as its highest-ranked item, with the others folded under it. Only the first row is red, and only when stuck.
const ACROSS_GROUP = { Blocked: 0, Waiting: 0, Next: 1, 'Open question': 2 };
const WAITING_GROUP = { blocker: 0, link: 0, owner: 1, slack: 3 };
const WAITING_LABEL = { blocker: 'Your issue blocks this', link: 'Your issue blocks this', owner: 'Yours to do', slack: 'Link to question' };
export function myList(across = [], waiting = []) {
  const items = [
    ...across.map((r) => ({ key: r.issueKey, summary: r.summary, ...acrossView(r), who: r.who, since: r.since, group: ACROSS_GROUP[r.kind] ?? 1, linked: Boolean(r.linked) })),
    ...waiting.map((r) => ({ key: r.key, summary: r.summary, label: WAITING_LABEL[r.kind], text: r.line, who: r.by ?? 'Jira link', since: r.since, group: WAITING_GROUP[r.kind] ?? 1 })),
  ];
  const age = (i) => (i.since ? Date.parse(i.since) : Infinity);
  // A Jira "is blocked by" link heads its issue, as on the panel and Team, at the place of its issue's oldest stuck item;
  // a Blocked comment's own wording folds under it. Other issues keep their order.
  const oldest = new Map();
  for (const i of items) { const k = `${i.key}|${i.group}`; oldest.set(k, Math.min(oldest.get(k) ?? Infinity, age(i))); }
  const rank = (i) => (i.linked ? oldest.get(`${i.key}|${i.group}`) : age(i));
  items.sort((a, b) => a.group - b.group || rank(a) - rank(b) || Number(b.linked ?? false) - Number(a.linked ?? false));
  const byKey = new Map();
  for (const item of items) {
    const kept = byKey.get(item.key);
    if (kept) { kept.others.push(item); kept.more += 1; } else byKey.set(item.key, { ...item, more: 0, others: [] });
  }
  return [...byKey.values()].map((item, i) => ({ ...item, red: i === 0 && item.group === 0 }));
}

// A Blocked that names issues, all of them Done, no longer blocks anything. isDone answers per key.
/** @param {string} text @param {(key: string) => boolean} isDone @param {string | null} [self] */
export function blockerCleared(text, isDone, self = null, isKnown = () => true) {
  const keys = [...new Set(text?.match(ISSUE_KEY) ?? [])].filter((k) => k !== self && isKnown(k)); // "SHA-256" is not an issue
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
const BLOCKER_LIKE = /\bblocked\b|^on [A-Z][A-Z0-9_]{1,9}-\d{1,6},|\bwe need\b.*\bfirst\b/i;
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

// A suggested answer for each open question: the decision or Next after it that shares the most words with it (two at
// least), each used once. Only ever offered; a person presses Link as answer. Words compare on their first four letters.
const STOP_WORDS = new Set('the a an and or of to in on at for is are be do does did we our us it its this that with by from as if just should would could can will what which who when how why not taken because get their own so than then'.split(' '));
const wordsOf = (text) => new Set(((text ?? '').toLowerCase().match(/[a-z0-9%][a-z0-9%-]*/g) ?? [])
  .filter((w) => w.length >= 2 && !STOP_WORDS.has(w)).map((w) => (/^\d/.test(w) ? w : w.slice(0, 4))));
const shared = (a, b) => [...a].filter((w) => b.has(w)).length;
const MIN_SHARED = 2;
// Likely answered: a later Decided sharing three words or more with the question. It is not counted as open until a
// person links it or presses Not this; the link stays the truth.
const LIKELY_SHARED = 3;
const dismissed = (states, q, c) => states.notAnswers?.[q.id]?.id === c.id;
function answerPairs(states) {
  const candidates = [...states.decided.filter((d) => !d.settles), ...(states.next && !states.next.settles ? [states.next] : [])];
  const pairs = states.open.flatMap((q) => candidates
    .filter((c) => Date.parse(c.created) >= Date.parse(q.created) && !dismissed(states, q, c))
    .map((c) => ({ q, c, score: shared(wordsOf(q.text), wordsOf(c.text)), decided: c.state === 'decided' })))
    .filter((p) => p.score >= MIN_SHARED)
    .sort((a, b) => b.score - a.score || Number(b.decided) - Number(a.decided));
  const kept = [];
  const asked = new Set();
  const used = new Set();
  for (const p of pairs) if (!asked.has(p.q.id) && !used.has(p.c.id)) { kept.push(p); asked.add(p.q.id); used.add(p.c.id); }
  return kept;
}
export function suggestAnswers(states) {
  return Object.fromEntries(answerPairs(states).map(({ q, c }) => [q.id, c]));
}
export function likelyAnswers(states) {
  return Object.fromEntries(answerPairs(states).filter((p) => p.decided && p.score >= LIKELY_SHARED).map(({ q, c }) => [q.id, c]));
}
// "N open questions": the open ones, less those likely answered.
export const openCount = (states) => states.open.length - Object.keys(likelyAnswers(states)).length;

// The owner a comment names in its own words: "Mei owns it" or "owner: Dana Lee". Shown as from the comment, never saved.
const OWNS_IT = /(?:^|[\s,;(])([A-Z][a-z'-]+(?: [A-Z][a-z'-]+)?) owns it\b/;
const OWNER_COLON = /\b[Oo]wner:\s*([A-Z][a-z'-]+(?: [A-Z][a-z'-]+)?)/;
export const ownerInText = (text) => OWNS_IT.exec(text ?? '')?.[1] ?? OWNER_COLON.exec(text ?? '')?.[1] ?? null;

// How long an issue has waited on its blockers, read alike by the panel and My focus: from its first blocker link,
// else the first Blocked comment naming a blocker, else its Next.
/** @param {{ blockers: { key: string }[], linkLog?: { key: string, at: string | null }[], blocked?: { text: string, created: string }[], next?: { created: string } | null }} args */
export function blockedSince({ blockers, linkLog = [], blocked = [], next = null }) {
  const keys = new Set(blockers.map((b) => b.key));
  const linkAt = linkLog.filter((l) => keys.has(l.key) && l.at).map((l) => l.at).sort()[0];
  if (linkAt) return linkAt;
  const naming = blocked.filter((b) => (b.text?.match(ISSUE_KEY) ?? []).some((k) => keys.has(k))).map((b) => b.created).sort()[0];
  return naming ?? next?.created ?? null;
}

// What blocks an issue, on every surface: its unfinished "is blocked by" links, then the issues its live Blocked
// comments name that are not Done. Links carry `relation` (server) or `link` (panel).
/** @param {{ self?: string | null, links?: any[], blocked?: { text: string }[], isDone?: (key: string) => boolean, isKnown?: (key: string) => boolean }} args */
export function issueBlockers({ self = null, links = [], blocked = [], isDone = () => false, isKnown = () => true }) {
  const out = links.filter((l) => /^is blocked by$/i.test(l.relation ?? l.link ?? '') && l.category !== 'done')
    .map((l) => ({ key: l.key, summary: l.summary ?? '', status: l.status ?? null, via: 'link' }));
  const seen = new Set(out.map((b) => b.key));
  for (const b of blocked) for (const key of b.text?.match(ISSUE_KEY) ?? []) {
    if (key === self || seen.has(key) || isDone(key) || !isKnown(key)) continue;
    seen.add(key);
    out.push({ key, summary: '', status: null, via: 'comment' });
  }
  return out;
}
// The issue keys a set of Blocked comments name, other than the issue's own.
export const blockedKeys = (blocked, self = null) => [...new Set(blocked.flatMap((b) => b.text?.match(ISSUE_KEY) ?? []))].filter((k) => k !== self);

// "5, and a separate webhook budget" is two options: split on commas and drop the joining "and" or "or".
export const notTakenOptions = (text) => (text ?? '').split(/\s*,(?!\d)\s*/).map((o) => o.replace(/^(?:and|or)\s+/i, '').trim()).filter(Boolean); // "1,000" is one number

// A page change in words: a version scheduled for a later date "publishes on" it; only from that date is it "now".
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayMonthYear = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
/** @param {{ state?: string, pageTitle?: string, title?: string, version: number, effectiveDate?: string | null }} flag @param {string} today YYYY-MM-DD */
export function pageChangeText(flag, today) {
  const title = flag.pageTitle ?? flag.title;
  const later = flag.state === 'scheduled' && flag.effectiveDate && flag.effectiveDate > today;
  return later ? `“${title}” version ${flag.version} publishes on ${dayMonthYear(flag.effectiveDate)}` : `“${title}” is now version ${flag.version}`;
}

// Stale dependents: a decision names the issues it touches (an explicit pick kept in the overlay). An issue needs review
// when the latest decision touching it is newer than the issue's last update, unless someone confirmed it unaffected
// against that decision. Nothing is inferred from wording; only picks, timestamps and clicks.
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
const anchorBody = (anchor) => (anchor.includes('*') ? globRegex(anchor).source : anchor.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
export const anchorMatches = (anchor, text) => new RegExp(`(?<!${TOKEN_EDGE})${anchorBody(anchor)}(?!${TOKEN_EDGE})`, 'i').test(text ?? ''); // config keys are often lower-case in YAML
export function prOf(text) {
  const m = PR_REF.exec(text ?? '');
  if (!m) return null;
  if (m[1]) { const url = m[1].replace(/[.,)]+$/, ''); const n = /\/(?:pull|pull-requests|merge_requests)\/(\d+)/.exec(url)?.[1]; return { label: n ? `PR #${n}` : 'Commit', url }; }
  return { label: `PR #${m[2]}`, url: null };
}
// The number a text sets an anchor to: "MAX_RETRIES=6", "MAX_RETRIES = 6", "MAX_RETRIES: 6", "MAX_RETRIES to 6". Null when none.
function anchorValueIn(anchor, text) {
  const m = new RegExp(`(?<!${TOKEN_EDGE})${anchorBody(anchor)}(?!${TOKEN_EDGE})\\s*(?:=|:|\\bto\\b|->|→)\\s*(\\d+(?:\\.\\d+)?)`, 'i').exec(text ?? '');
  return m ? Number(m[1]) : null;
}
// Words of an anchor four letters or longer: MAX_RETRIES → ["retries"]. "retries" and "retry" share their first four letters.
const conceptWords = (anchor) => anchor.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
const sameConcept = (word, concepts) => word.length >= 4 && concepts.some((c) => c.slice(0, 4) === word.toLowerCase().slice(0, 4));
// The numbers a decision states for an anchor: the anchor set to a value, or a number next to its concept ("Max 6 retries", "retries: 6").
function decisionValues(anchor, fullText) {
  const text = withoutClauses(fullText); // "Not taken: 5 retries" is the option refused, not a value the decision states
  const values = new Set();
  const set = anchorValueIn(anchor, text);
  if (set !== null) values.add(set);
  const concepts = conceptWords(anchor);
  for (const m of (text ?? '').matchAll(/(\d+(?:\.\d+)?)\s+([A-Za-z]+)/g)) if (sameConcept(m[2], concepts)) values.add(Number(m[1]));
  for (const m of (text ?? '').matchAll(/([A-Za-z]+)\s*(?:=|:|\bto\b|\bat\b|\bof\b)?\s*(\d+(?:\.\d+)?)/g)) if (sameConcept(m[1], concepts)) values.add(Number(m[2]));
  return values;
}
// A comment that sets the anchor to the one value the decision already states agrees with it. No value on either side, or
// a decision naming several values, still counts as a hit.
const agreesWithDecision = (anchor, decisionText, commentText) => {
  const said = anchorValueIn(anchor, commentText);
  if (said === null) return false;
  const values = decisionValues(anchor, decisionText);
  return values.size === 1 && values.has(said);
};
/** @param {any} decision @param {string[]} anchors @param {any[]} comments @param {{ upTo?: string } | null} [stillHolds] */
export function anchorHits(decision, anchors, comments, stillHolds = null) {
  if (!decision || !anchors?.length) return [];
  const after = Math.max(Date.parse(decision.created), stillHolds?.upTo ? Date.parse(stillHolds.upTo) : 0);
  const decisionText = decision.text ?? decision.markdown ?? '';
  const hits = [];
  for (const c of comments ?? []) {
    if (c.id === decision.id || Date.parse(c.created) <= after || isFloraAlert(c)) continue;
    const touched = anchors.filter((a) => anchorMatches(a, c.markdown) && !agreesWithDecision(a, decisionText, c.markdown));
    if (touched.length) hits.push({ commentId: c.id, anchors: touched, pr: prOf(c.markdown), by: c.author, at: c.created });
  }
  return hits;
}
// The same rule across a project: later comments on other issues that name an anchor, each hit tagged with its issue.
/** @param {any} decision @param {string[]} anchors @param {{ key: string, comments: any[] }[]} issues @param {{ upTo?: string } | null} [stillHolds] */
export function projectAnchorHits(decision, anchors, issues, stillHolds = null) {
  return (issues ?? []).filter((i) => i.key !== decision?.issueKey).flatMap((i) => anchorHits(decision, anchors, i.comments, stillHolds).map((h) => ({ ...h, key: i.key })));
}
// The panel's evidence for one decision: its own thread's hits and the hits found on other issues, oldest first, so the
// latest one shown is the one My focus shows and a Still holds up to it clears both.
/** @param {any} decision @param {string[]} anchors @param {any[]} comments @param {{ at: string, anchors: string[] }[]} [elsewhere] @param {{ upTo?: string } | null} [stillHolds] */
export function decisionAnchorHits(decision, anchors, comments, elsewhere = [], stillHolds = null) {
  if (!decision || !anchors?.length) return [];
  const after = Math.max(Date.parse(decision.created), stillHolds?.upTo ? Date.parse(stillHolds.upTo) : 0);
  const later = (elsewhere ?? []).filter((h) => Date.parse(h.at) > after && (h.anchors ?? []).some((a) => anchors.includes(a))); // an anchor since removed no longer counts
  return [...anchorHits(decision, anchors, comments, stillHolds), ...later].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// What a hit shows as evidence. "changed" needs a PR or commit reference; a comment that only names the anchor "named" it.
/** @param {{ anchors: string[], pr: { label: string } | null, by: string }} hit */
export const anchorVerb = (hit) => (hit.pr ? 'changed' : 'named');
export const anchorEvidence = (hit) => `${hit.pr?.label ?? `${hit.by}'s comment`} ${anchorVerb(hit)} ${hit.anchors.join(', ')}`;
// The comment Flora posts when an anchor changes names the anchor too, so it is recognised and never counted as evidence.
export const ALERT_MARK = ' · recheck “';
export const isFloraAlert = (c) => c?.authorType === 'app' && (c.markdown ?? '').split('\n')[0].includes(ALERT_MARK);
// How often Flora's alert mentioned a decision's owner on its issue, and when last: the alert quotes the decision's start.
// The alert keeps at least this many characters of the decision, so ownerMentions can find it again.
export const MENTION_QUOTE_CHARS = 12;
export function ownerMentions(decisionWords, comments) {
  if (!decisionWords) return null; // an empty quote would match every alert
  const quoted = `${ALERT_MARK}${decisionWords.slice(0, MENTION_QUOTE_CHARS)}`;
  const alerts = (comments ?? []).filter((c) => isFloraAlert(c) && c.markdown.includes(quoted));
  return alerts.length ? { times: alerts.length, at: alerts[alerts.length - 1].created } : null;
}
// Who hears about one new comment: the owner of each watched decision whose anchor it names. Never the person who wrote
// the comment, never for a comment by an app, never for a decision with no owner. `watched` items carry their issue key.
/** @param {{ issueKey: string, decision: any, anchors: string[], stillHolds?: any, ownerId: string | null }[]} watched @param {any} comment */
export function anchorAlerts(watched, comment) {
  if (!comment || comment.authorType === 'app') return [];
  return (watched ?? []).flatMap((w) => anchorHits(w.decision, w.anchors, [comment], w.stillHolds ?? null)
    .map((hit) => ({ issueKey: w.issueKey, decidedId: w.decision.id, ownerId: w.ownerId, anchors: hit.anchors, pr: hit.pr, by: hit.by, commentId: comment.id, from: comment.issueKey, holdsUpTo: w.stillHolds?.upTo ?? null })))
    .filter((a) => a.ownerId && a.ownerId !== comment.authorId);
}
// One mention per decision until its owner acts: the claim is the decision and its Still holds date, so later hits
// only collect in My focus, and pressing Still holds opens the next mention.
export const alertKey = (a) => `alert:${a.issueKey}:${a.decidedId}:${a.holdsUpTo ?? 'open'}`;

// Changed under you: at most five things that moved under the person's work, each with its evidence, oldest first in
// a fixed order (a decision to review, an anchor touched, a page changed, a follow-up gone quiet). The rest are counted.
const CHANGED_ORDER = { anchor: 0, review: 1, design: 2, page: 3, followup: 4 }; // the anchor row carries the pitch: first
// A decision shows once however many hits it has: its latest, counting the rest in `earlier`. Ids are anchor:ISSUE:DECISION:….
// Putting away that row puts away the decision; Still holds clears every hit up to it.
// `earlier` counts only hits newer than the last one this person put away, so a put-away row never comes back with a bigger count.
function foldAnchors(items, cleared = {}) {
  const groupOf = (i) => i.id.split(':').slice(0, 3).join(':');
  const anchorItems = items.filter((i) => i.kind === 'anchor');
  const latest = new Map();
  const putAwayUpTo = new Map(); // group → time of the newest hit put away
  for (const i of anchorItems) {
    const group = groupOf(i);
    if (!latest.has(group) || Date.parse(i.at ?? '') > Date.parse(latest.get(group).at ?? '')) latest.set(group, i);
    if (cleared[i.id]) putAwayUpTo.set(group, Math.max(putAwayUpTo.get(group) ?? -Infinity, Date.parse(i.at ?? '') || -Infinity));
  }
  const count = new Map();
  for (const i of anchorItems) {
    const group = groupOf(i);
    if ((Date.parse(i.at ?? '') || -Infinity) > (putAwayUpTo.get(group) ?? -Infinity) || i === latest.get(group)) count.set(group, (count.get(group) ?? 0) + 1);
  }
  const folded = [...latest.entries()].map(([group, i]) => (count.get(group) > 1 ? { ...i, earlier: count.get(group) - 1 } : i));
  return [...items.filter((i) => i.kind !== 'anchor'), ...folded];
}
// Rows that say the same thing from the same source (kind, text and evidence) become one row naming every issue, and
// so do rows about the same decision (a Needs review and an Anchor changed); `members` keeps each issue's own row, so
// putting the group away clears each one.
function groupSame(items) {
  const groups = new Map();
  for (const i of items) {
    const id = i.decision ? `decision|${i.decision}|${i.kind === 'anchor' ? 'anchor' : 'other'}` : i.text == null ? `id|${i.id}` : `${i.kind}|${i.text}|${i.evidence}`; // an anchor hit keeps its own row
    const g = groups.get(id);
    if (!g) { groups.set(id, { ...i, keys: [i.key], kinds: [i.kind], members: [i] }); continue; }
    g.members.push(i);
    if (!g.keys.includes(i.key)) g.keys.push(i.key);
    if (!g.kinds.includes(i.kind)) g.kinds.push(i.kind);
    g.evidence = [...new Set(g.members.map((m) => m.evidence).filter(Boolean))].join(' · ');
    if (g.kind === 'review' && i.kind !== 'review') { g.text = i.text; g.clear = i.clear; } // the decision itself, not "KAN-15 decided: …"; Still holds answers both
    g.url ??= i.url;
    if (Date.parse(i.at ?? '') > Date.parse(g.at ?? '')) g.at = i.at; // a group ranks by its newest event
  }
  return [...groups.values()];
}
// My focus paints the last full read at once while the fresh one loads: the same person only, under a week old.
const FOCUS_CACHE_MS = 7 * 864e5;
export const focusCacheEntry = (read, accountId, now = Date.now()) => JSON.stringify({ accountId, at: new Date(now).toISOString(), read });
export function focusFromCache(raw, accountId, now = Date.now()) {
  try {
    const entry = JSON.parse(raw ?? 'null');
    const fresh = now - Date.parse(entry?.at) < FOCUS_CACHE_MS;
    return entry && accountId && entry.accountId === accountId && fresh ? entry.read : null;
  } catch { return null; }
}

// KAN-9 before KAN-12: project, then issue number.
const byKey = (a, b) => a.localeCompare(b, 'en', { numeric: true });
export function changedList(items, cleared = {}, limit = 5) {
  const open = groupSame(foldAnchors(items, cleared).filter((i) => !cleared[i.id]));
  for (const g of open) g.keys.sort(byKey); // issues arrive in any order; the row reads the same every load
  const age = (i) => (i.at ? Date.parse(i.at) : Infinity);
  open.sort((a, b) => (CHANGED_ORDER[a.kind] ?? 9) - (CHANGED_ORDER[b.kind] ?? 9) || age(a) - age(b) || b.keys.length - a.keys.length || byKey(a.keys[0] ?? '', b.keys[0] ?? '') || a.id.localeCompare(b.id));
  return { shown: open.slice(0, limit), more: Math.max(0, open.length - limit) };
}

// The decision register: rows filtered by project and an inclusive date range (YYYY-MM-DD), then as CSV for a spreadsheet.
export function filterDecisions(rows, { project = '', from = '', to = '' } = {}) {
  return rows.filter((r) => (!project || r.project === project)
    && (!from || (r.at ?? '').slice(0, 10) >= from)
    && (!to || (r.at ?? '').slice(0, 10) <= to));
}
const CSV_COLUMNS = [['Issue', 'key'], ['Issue type', 'issueType'], ['Project', 'project'], ['Decision', 'text'], ['Who', 'who'], ['Recorded by', 'recordedBy'], ['When', 'at'], ['Because', 'because'], ['Not taken', 'notTaken'], ['Spec said', 'specSaid'], ['Settles', 'settles'], ['Source', 'source'], ['Edit history', 'history']];
const formulaSafe = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v); // Excel runs a cell starting = + - @ as a formula
const csvCell = (value) => { const v = formulaSafe(String(value ?? '')); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
// A decision nobody tagged was recorded by the person who wrote it, so "Recorded by" is never blank evidence.
const cellOf = (r, field) => (field === 'recordedBy' ? r.recordedBy || r.who : r[field]);
export function decisionsCsv(rows) {
  return [CSV_COLUMNS.map(([name]) => name).join(','), ...rows.map((r) => CSV_COLUMNS.map(([, field]) => csvCell(cellOf(r, field))).join(','))].join('\r\n');
}
// The searchable summary written to the flora-states issue property: counts and the latest Decided and Next, short.
// `isDone` and `isKnown` answer per named key: floraBlocked counts only Blocked comments still waiting on something.
export function stateIndex(states, overlay = null, { isDone = () => false, isKnown = () => true } = {}) {
  const latest = states.decided[states.decided.length - 1];
  const cut = (text) => oneLine(text).slice(0, 250);
  const liveBlocked = states.blocked.filter((b) => !blockerCleared(b.text, isDone, null, isKnown));
  return { decided: states.decided.length, open: states.open.length, blocked: liveBlocked.length, blockedOn: blockedKeys(liveBlocked).filter((k) => isKnown(k) && !isDone(k)).slice(0, 10), next: states.next ? cut(states.next.text) : '', latestDecided: latest ? cut(decisionLine(latest.text)) : '', ...(latest ? { latestDecidedAt: latest.created } : {}), touches: [...new Set(Object.values(overlay?.touches ?? {}).flatMap((t) => t.keys ?? []))].slice(0, 20),
    anchored: states.decided.filter((d) => overlay?.anchors?.[d.id]?.items?.length).length, // floraAnchored: the anchor check searches only these
    ...(openCount(states) < states.open.length ? { likely: states.open.length - openCount(states) } : {}) }; // the glance counts open less likely
}

// The register's chain line counts the decisions it shows and the edits recorded on them, so it matches the header.
/** @param {{ ok: boolean, brokenAt?: any } | null} chain @param {{ edits?: number }[]} rows */
export function chainLine(chain, rows) {
  if (!chain) return '';
  if (!chain.ok) return `Edit history chain broken at ${chain.brokenAt?.key ?? 'a record'} record ${(chain.brokenAt?.index ?? 0) + 1} · a stored edit was changed outside Flora`;
  const edits = rows.reduce((n, r) => n + (r.edits ?? 0), 0);
  return `Edit history chain verified · ${rows.length} decision${rows.length === 1 ? '' : 's'} · ${edits} edit${edits === 1 ? '' : 's'}`;
}
// "Because: …", "Not taken: …" and "Spec said: …" in a decision's text, read the same way by the register and the panel. A clause ends at
// the next clause or the paragraph break, so "Recorded from Slack by …" stays out of it.
// "Spec said:" counts only where a sentence or a middot part starts, so "keep what the spec said: 100" in prose is not a clause.
// It quotes one line of the old spec, so it also ends at a single line break.
const SPEC_LABEL = '(?<=^|[.!?;·]\\s{0,3}|\\n\\s{0,3})spec said:';
const CLAUSE_LABEL = (name) => (name === 'spec said' ? SPEC_LABEL : `\\b${name}:`);
const CLAUSE_END = (name) => `(?=\\b(?:because|not taken):|${SPEC_LABEL}|\\n${name === 'spec said' ? '' : '\\s*\\n'}|$)`;
// Jira bold arrives as **Because:** (adf.js); the label reads the same with or without it.
const BOLD_LABEL = /\*\*\s*(because|not taken|spec said)\s*(:?)\s*\*\*\s*(:?)[ \t]*/gi;
const plainLabels = (text) => String(text ?? '').replace(BOLD_LABEL, (_, name, a, b) => `${name}${a || b} `); // one space after, so "Not taken: 1%" never reads "Not taken:1%"
/** @param {string} text @param {'because' | 'not taken' | 'spec said'} name */
export const clauseOf = (text, name) => new RegExp(`${CLAUSE_LABEL(name)}\\s*(.+?)\\s*${CLAUSE_END(name)}`, 'is').exec(plainLabels(text))?.[1]?.trim().replace(/\.$/, '') ?? '';
/** One clause out of the text, the rest kept as written. @param {string} text @param {'because' | 'not taken' | 'spec said'} name */
export const withoutClause = (text, name) => plainLabels(text).replace(new RegExp(`\\s*${CLAUSE_LABEL(name)}\\s*.+?${CLAUSE_END(name)}`, 'gis'), ' ').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
/** @param {string} text */
export const withoutClauses = (text) => ['because', 'not taken', 'spec said'].reduce((t, name) => withoutClause(t, name), text ?? '');
// One decision's words on every surface (card, PRD row, My focus, Your list, Slack): the first line once its clauses,
// bold, a repeated "Decided:" and one closing period are taken off. A decision written only as clauses keeps its first line.
const REPEATED_DECIDED = /^(?:decided|decision|decide)\s*:+\s*/i;
const plainDecisionLine = (text) => String(text ?? '').replace(/\*\*/g, '').split('\n')[0].trim().replace(REPEATED_DECIDED, '').replace(/(?<!\.)\.$/, '').trim();
// A line longer than `max` is cut at the last space before it and ends in "…", never mid-word ("…share the").
/** @param {string} line @param {number} max */
export function cutAtWord(line, max) {
  if (line.length <= max) return line;
  const lastSpace = line.lastIndexOf(' ', max - 1);
  return `${line.slice(0, lastSpace > 0 ? lastSpace : max - 1).trimEnd()}…`;
}
/** @param {string} text a decision's text or whole comment */
export function decisionLine(text) {
  const own = String(text ?? '').replace(LABEL, '');
  return plainDecisionLine(withoutClauses(own)) || plainDecisionLine(own);
}
// Who recorded a decision: the person, never the app. A Slack decision is posted by the app and names its recorder in
// its last line; failing that, the decision's owner.
const RECORDED_FROM_SLACK = /Recorded from Slack by (.+?)\.?\s*$/;
export function recorderOf(decision, overlay) {
  if (decision.authorType !== 'app') return decision.author;
  return RECORDED_FROM_SLACK.exec(decision.markdown ?? decision.text ?? '')?.[1] ?? overlay?.owners?.[decision.id]?.name ?? decision.author;
}
// Each state with the people the panel names: its owner (the pick, then the comment's words, then its author) and
// who recorded it (the person, never the app). For the Rovo action.
// The recorder owns it only when a person is named: the app itself is never an owner.
const ownerFromRecorder = (c, overlay) => { const who = recorderOf(c, overlay); return c.authorType === 'app' && who === c.author ? null : who; };
export function withPeople(states, overlay) {
  const named = (c) => (c ? { ...c, owner: overlay?.owners?.[c.id]?.name ?? ownerInText(c.text) ?? ownerFromRecorder(c, overlay), recordedBy: recorderOf(c, overlay) } : c);
  const each = (list) => (list ?? []).map(named);
  return { ...states, open: each(states.open), blocked: each(states.blocked), decided: each(states.decided), superseded: each(states.superseded), done: each(states.done), next: named(states.next), nextAll: each(states.nextAll), concluded: each(states.concluded) };
}

// A policy page changed more than once shows once: its newest version that was not cancelled, per page.
export function latestPageFlags(flags) {
  const byPage = new Map();
  for (const f of flags ?? []) {
    if (f.state === 'cancelled') continue;
    const page = f.pageId ?? f.pageTitle ?? f.title;
    const kept = byPage.get(page);
    if (!kept || f.version > kept.version || (f.version === kept.version && (f.at ?? '') > (kept.at ?? ''))) byPage.set(page, f);
  }
  return [...byPage.values()];
}

// The register file proves which cut it is: the period in its name, and a cover line with range, time, who, rows, hash.
export function registerFileName({ from = '', to = '', today }) {
  return `flora-decisions_${from || 'start'}_to_${to || today}.csv`;
}
// With the ledger's chain: "chain verified · N edits", or where it broke, so a rewritten history is named in the file.
// `edits` counts the edits on the rows in the file, so the cover's numbers describe the same rows.
const chainClause = (chain, edits) => (!chain ? '' : chain.ok ? ` · chain verified · ${edits} edit${edits === 1 ? '' : 's'}` : ` · chain broken at ${chain.brokenAt?.key ?? 'a record'} record ${(chain.brokenAt?.index ?? 0) + 1}`);
// `gaps` names what the export left out (issues not read, a search cut at its cap), so a partial file never reads as whole.
/** @param {{ from?: string, to?: string, generatedAt: string, by: string, rows: number, edits?: number, sha256: string, chain?: any, gaps?: string }} args */
export function registerCover({ from = '', to = '', generatedAt, by, rows, edits = 0, sha256, chain = null, gaps = '' }) {
  return `# Flora decision register · range ${from || 'start'} to ${to || generatedAt.slice(0, 10)} · generated ${generatedAt} · by ${by} · ${rows} row${rows === 1 ? '' : 's'}${chainClause(chain, edits)}${gaps ? ` · incomplete: ${gaps}` : ''} · sha256 of the rows below ${sha256}`;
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

// The end of one issue's "blocked by" chain: follow the first blocker until an issue blocked by nothing known. Null when
// the issue is not blocked, or its blocker is the end already.
/** @param {string} key @param {Map<string, string[]>} blockedBy */
export function rootOf(key, blockedBy) {
  const seen = new Set([key]);
  let at = blockedBy.get(key)?.[0] ?? null;
  if (!at) return null;
  while (blockedBy.get(at)?.length && !seen.has(blockedBy.get(at)[0])) { seen.add(at); at = blockedBy.get(at)[0]; }
  return at === blockedBy.get(key)[0] ? null : at;
}
// The one blocker line every surface shows: "blocked by KAN-8", plus "· root PAY-398" when the chain goes further.
/** @param {string[]} direct @param {string | null} root */
export const blockerText = (direct, root) => `blocked by ${direct.join(', ')}${root && !direct.includes(root) ? ` · root ${root}` : ''}`;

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

// The team view in reading order: each root, its held issues right under it when unfolded, then every other stuck row.
// A row held by a root shows only under that root, so an unrelated issue never lands inside a chain.
/** @param {any[]} rows @param {{ key: string, holding: string[] }[]} roots @param {Iterable<string>} open */
export function teamOrder(rows, roots, open) {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const unfolded = new Set(open);
  const held = new Set(roots.flatMap((root) => root.holding));
  const placed = new Set();
  const out = [];
  for (const root of roots) {
    out.push({ type: 'root', root });
    if (!unfolded.has(root.key)) continue;
    for (const key of root.holding) {
      const row = byKey.get(key);
      if (row && !placed.has(key)) { placed.add(key); out.push({ type: 'row', row, chainOf: root.key }); }
    }
  }
  for (const row of sortTeam(rows)) if (!held.has(row.key)) out.push({ type: 'row', row, chainOf: null });
  return out;
}

// When an issue entered its current status, read from the changelog: the date a status age is honest about.
const latestWhere = (histories, test) => (histories ?? []).filter((h) => (h.items ?? []).some(test)).map((h) => h.created).sort().pop() ?? null;
export function statusSince(histories, statusName) {
  const wanted = (statusName ?? '').toLowerCase();
  return latestWhere(histories, (item) => item.field === 'status' && (item.toString ?? '').toLowerCase() === wanted);
}
// A review waits from the later of entering the review status and this person being named in a reviewer field.
export function reviewWaitingSince({ histories, status, accountId, fieldNames, created }) {
  const names = new Set((fieldNames ?? []).map((n) => n.toLowerCase()));
  const named = latestWhere(histories, (item) => names.has((item.field ?? '').toLowerCase()) && String(item.to ?? '').includes(accountId) && !String(item.from ?? '').includes(accountId));
  const entered = statusSince(histories, status);
  return [named, entered].filter(Boolean).sort().pop() ?? created ?? null;
}

// Who must act on an issue: the named reviewers while it is in review or approval, otherwise the assignee.
const IN_REVIEW = /review|approv/i;
export function holderOf({ status, assignee, reviewers, meId }) {
  const nameOf = (u) => (u.accountId === meId ? 'you' : u.displayName ?? 'someone');
  if (IN_REVIEW.test(status ?? '') && reviewers?.length) return { name: reviewers.map(nameOf).join(' and '), role: 'reviewer' };
  return { name: assignee ? nameOf(assignee) : 'unassigned', role: 'assignee' };
}
// One "Waiting on your review" row, or null. Named in a Reviewer or Approver field counts. Only on a site with no such
// field does an assigned issue in review count, and never one you reported yourself: that is your own work handed off.
/** @param {any} issue @param {{ id: string, name: string }[]} fields @param {string} meId */
export function reviewRow(issue, fields, meId) {
  const f = issue.fields ?? {};
  const namedIn = fields.find((field) => [].concat(f[field.id] ?? []).some((u) => u?.accountId === meId));
  const assignedReview = !fields.length && f.assignee?.accountId === meId && f.reporter?.accountId !== meId && IN_REVIEW.test(f.status?.name ?? '');
  if (!namedIn && !assignedReview) return null;
  const since = reviewWaitingSince({ histories: issue.changelog?.histories, status: f.status?.name, accountId: meId, fieldNames: fields.map((x) => x.name), created: f.created });
  return { key: issue.key, summary: f.summary ?? '', status: f.status?.name ?? '', asker: f.reporter?.displayName ?? 'unknown', since, why: namedIn ? `named in ${namedIn.name}` : `assigned · ${f.status?.name}` };
}

// The edit ledger is a hash chain: each record carries the hash of the one before it, so an edit or a removal shows.
// `hash` is SHA-256 hex from the caller (node:crypto on the server), keeping this file free of runtime imports.
const canonical = (e) => JSON.stringify([e.commentId ?? null, e.field, e.old ?? null, e.new ?? null, e.by, e.at]);
/** @param {string} prev @param {any} entry @param {(s: string) => string} hash */
export function chainEntry(prev, entry, hash) {
  return { ...entry, prev, hash: hash(`${prev}|${canonical(entry)}`) };
}
/** @param {any[]} records @param {(s: string) => string} hash */
export function verifyChain(records, hash) {
  let prev = '';
  for (let i = 0; i < records.length; i += 1) {
    const r = records[i];
    if (r.prev !== prev || r.hash !== hash(`${prev}|${canonical(r)}`)) return { ok: false, records: records.length, brokenAt: i };
    prev = r.hash;
  }
  return { ok: true, records: records.length, brokenAt: null };
}
// The issue property is a mirror of the ledger's last entries per decision. It differs when it is not the ledger's tail.
const sameEdit = (a, b) => canonical({ ...a, commentId: null }) === canonical({ ...b, commentId: null });
export function mirrorDiffers(mirror, ledger) {
  for (const [commentId, entries] of Object.entries(mirror ?? {})) {
    const kept = (ledger ?? []).filter((r) => r.commentId === commentId);
    if (!kept.length) continue; // edits from before the ledger existed live only on the issue
    if (entries.length > kept.length) return true;
    const tail = kept.slice(-entries.length);
    if (entries.some((e, i) => !sameEdit(e, tail[i]))) return true;
  }
  return false;
}

// How long a team row has been stuck, as an age rather than a date.
const daysBetween = (since, now) => Math.max(0, Math.floor((now - Date.parse(since)) / 86400000));
export function stuckFor(since, now = Date.now()) {
  if (!since) return 'stuck · no date';
  const d = daysBetween(since, now);
  return d < 1 ? 'stuck since today' : `stuck ${d} day${d === 1 ? '' : 's'}`;
}
// One line per project: how many stuck, the median stuck days, and the root holding most of its rows.
export function teamSummary(rows, roots, now = Date.now()) {
  const projects = [...new Set(rows.map((r) => r.project))];
  return projects.map((project) => {
    const mine = rows.filter((r) => r.project === project);
    const days = mine.filter((r) => r.since).map((r) => daysBetween(r.since, now)).sort((a, b) => a - b);
    const mid = Math.floor(days.length / 2);
    const medianDays = !days.length ? null : days.length % 2 ? days[mid] : Math.floor((days[mid - 1] + days[mid]) / 2);
    const keys = new Set(mine.map((r) => r.key));
    // A root not on this site is never the top root.
    const top = roots.filter((root) => !root.missing).map((root) => ({ key: root.key, n: root.holding.filter((k) => keys.has(k)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n)[0];
    return { project, blocked: mine.length, medianDays, topRoot: top?.key ?? null };
  });
}

// The words of the team view, shared with the morning digest so Slack reads exactly what the page shows.
export const holderText = (name, role) => (role === 'reviewer' ? `${name}, as reviewer` : name);
const daysWord = (d) => `${d} day${d === 1 ? '' : 's'}`;
/** @param {{ project: string, blocked: number, medianDays: number | null, topRoot: string | null }} line */
export const teamLine = (line) => `${line.project} · ${line.blocked} blocked${line.medianDays === null ? '' : ` · median stuck ${daysWord(line.medianDays)}`}${line.topRoot ? ` · top root ${line.topRoot}` : ''}`;
/** @param {{ owner: string, role?: string, status: string, since?: string | null, holding: string[] }} root */
export const rootText = (root, now = Date.now()) => (root.missing ? `not on this site · holding ${root.holding.join(', ')}` : [holderText(root.owner, root.role), `${(root.status ?? '').toLowerCase()}${root.status && root.since ? ` ${daysWord(daysBetween(root.since, now))}` : ''}`, `holding ${root.holding.join(', ')}`].filter(Boolean).join(' · '));
// The morning digest: each project's line, then the root holding most of it. Nothing stuck says nothing.
export function digestText({ rows, roots, now = Date.now(), header = 'Stuck this morning' }) {
  if (!rows?.length) return null;
  const lines = teamSummary(rows, roots, now).flatMap((line) => {
    const root = roots.find((r) => r.key === line.topRoot);
    return [teamLine(line), ...(root ? [`${root.key} · ${rootText(root, now)}`] : [])];
  });
  return [header, ...lines].join('\n');
}
// What the digest says, without its ages: projects, stuck counts, top roots and the root keys. A new value means news.
export function digestSignature(rows, roots) {
  const lines = teamSummary(rows ?? [], roots ?? []).map((l) => [l.project, l.blocked, l.topRoot]).sort();
  return JSON.stringify({ lines, roots: (roots ?? []).map((r) => [r.key, [...r.holding].sort()]).sort() });
}

// A Slack message link pasted into /decided becomes the source, and leaves the decision text. Slack sends links as
// <url|label>, <url> or bare; only a message permalink (/archives/CHANNEL/pTIMESTAMP) is taken.
const SLACK_MESSAGE = /<?(https:\/\/[\w-]+\.slack\.com\/archives\/[A-Z0-9]+\/p\d{10,}[^\s|>]*)(?:\|[^>]*)?>?/;
export function slackPermalink(text) {
  const m = SLACK_MESSAGE.exec(text ?? '');
  if (!m) return { text: text ?? '', url: null };
  return { text: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trim(), url: m[1] };
}

// The issue glance: the "Next step" button with a short lozenge beside it. The step itself is in the glance view, so
// the lozenge stays short enough that Jira never cuts the button label; blocked is information, not an alarm.
const GLANCE_MAX = 20;
export const stepSentence = (next) => { const line = oneLine(next); return line ? `${line.charAt(0).toUpperCase()}${line.slice(1)}`.replace(/([^.?!])$/, '$1.') : ''; };
// A key is never clipped, since a cut key reads as another issue: two blockers are counted, a long key stands alone.
const waitsOn = (blockers) => {
  if (blockers.length > 1) return `Waits on ${blockers.length} issues`;
  const line = `Waits on ${blockers[0]}`;
  return line.length <= GLANCE_MAX ? line : blockers[0];
};
export function glanceStatus({ next = '', blockers = [] }) {
  if (blockers.length) return { type: 'lozenge', value: { label: waitsOn(blockers), type: 'inprogress' } };
  if (oneLine(next)) return { type: 'lozenge', value: { label: 'Ready', type: 'inprogress' } };
  return { type: 'lozenge', value: { label: 'Not set', type: 'default' } };
}

// My focus order: Your list comes before Team unless the person saved team projects, the sign they run a team.
// Waiting on your review sits above Your list; it shows only when something waits on you.
export function focusOrder({ teamSaved }) {
  return teamSaved ? ['changed', 'reviews', 'team', 'list'] : ['changed', 'list', 'reviews', 'team']; // one order at every width
}

// PRs linked to issues (Jira's Teamwork Graph), as review rows: open, and naming you as a reviewer who has not answered.
// The reviewer is matched by Atlassian account id, or by display name when the provider only sends a name.
export function prReviewRows(issues, me) {
  const idOf = (u) => u.accountId ?? u.id?.match(/^ari:cloud:identity::user\/(.+)$/)?.[1]; // the graph's User gives an identity ARI, not accountId
  const isMe = (u) => Boolean(u) && (idOf(u) === me.accountId || (!idOf(u) && u.name === me.displayName));
  return (issues ?? []).flatMap((issue) => (issue.prs ?? [])
    .filter((pr) => pr.status === 'OPEN' && (pr.reviewers ?? []).some((r) => isMe(r.user) && r.approvalStatus === 'UNAPPROVED'))
    .map((pr) => ({ key: issue.key, summary: issue.summary, status: `PR ${pr.displayId}`, asker: pr.title, since: pr.lastUpdatedAt ?? null, why: 'PR waiting on your review', url: pr.url })));
}
