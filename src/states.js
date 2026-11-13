// A comment's state is the bold label it opens with (Decided, Open, Blocked, Done, Next), or a reviewer's tag on it.
// Petal's rule, carried over: the label is the state; nothing is guessed from prose.
export const STATES = ['open', 'blocked', 'decided', 'done', 'next'];
export const STATE_WORDS = { open: 'Open', blocked: 'Blocked', decided: 'Decided', done: 'Done', next: 'Next' };

const LABEL = /^\s*\*\*\s*(open|open question|question|blocked|blocker|decided|decision|decide|done|next)\s*:?\s*\*\*\s*:?\s*/i;
const KEY = { open: 'open', 'open question': 'open', question: 'open', blocked: 'blocked', blocker: 'blocked', decided: 'decided', decision: 'decided', decide: 'decided', done: 'done', next: 'next' };

// The state a comment's own text declares, and the text after the label.
export function ownState(markdown) {
  const m = LABEL.exec(markdown ?? '');
  if (!m) return { state: null, text: (markdown ?? '').trim() };
  return { state: KEY[m[1].toLowerCase()], text: markdown.slice(m[0].length).trim() };
}

// One comment with its state: the author's own label wins; a reviewer's tag fills in when there is none.
export function stateOf(comment, overlay) {
  const own = ownState(comment.markdown);
  if (own.state) return { ...comment, state: own.state, text: own.text, taggedBy: null };
  const tag = overlay?.tags?.[comment.id];
  if (tag) return { ...comment, state: tag.label, text: own.text, taggedBy: tag.by };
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
    unmarked: all.filter((c) => !c.state).length,
    total: all.length,
  };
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
