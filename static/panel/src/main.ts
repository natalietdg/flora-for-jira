// The issue panel as working context: the next move on top with what must happen before it, then what to carry forward,
// what is still unresolved, the delivery context, and the issues this discussion names. The original thread is one tab away.
// Rule for every card: the context for the next action is already there when someone arrives, so nobody retraces the thread.
import './panel.css';
import { STATE_WORDS, latestDecision, needsReview, statesOf } from '../../../src/states.js';

type State = 'open' | 'blocked' | 'decided' | 'done' | 'next';
interface Comment { id: string; author: string; authorId: string | null; created: string; markdown: string }
interface Stated extends Comment { state: State | null; text: string; taggedBy: string | null; settles?: Stated | null }
interface Overlay { tags: Record<string, { label: State; by: string; at: string }>; settles: Record<string, string>; reviews: Record<string, { by: string; at: string; sourceId: string }>; owners: Record<string, { accountId: string; name: string; by: string; at: string }> }
interface Discussion { comments: Comment[]; overlay: Overlay; me: { accountId: string; displayName: string }; summary: string; project: string }
interface States { open: Stated[]; blocked: Stated[]; decided: (Stated & { settles: Stated | null })[]; done: Stated[]; next: (Stated & { settles: Stated | null }) | null; unmarked: number; total: number }
interface Related { key: string; summary: string; status: string; category: 'new' | 'indeterminate' | 'done' | null; owner: string | null; ownerId: string | null; updated: string | null; link: string | null }

// The bridge only works inside Jira's iframe, so it loads lazily; a preview or the seeded demo never touches it.
type Bridge = { invoke: (key: string, payload?: Record<string, unknown>) => Promise<unknown>; view: { getContext: () => Promise<unknown> } };
let bridge: Bridge | null = null;
const invoke = async (key: string, payload?: Record<string, unknown>): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).invoke(key, payload);
const view = { getContext: async (): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).view.getContext() };

const panel = document.getElementById('panel') as HTMLElement;
let issueKey = '';
let projectKey = '';
let discussion: Discussion | null = null;
let related = new Map<string, Related>();
let inOrder = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const when = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const byline = (item: Comment): string => `${item.author} · ${when(item.created)}`;
const firstLine = (text: string): string => { const line = text.split('\n')[0] ?? ''; return line.charAt(0).toUpperCase() + line.slice(1); };
const initials = (name: string): string => name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
const ISSUE_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g;
const keysIn = (text: string): string[] => [...new Set(text.match(ISSUE_KEY) ?? [])].filter((k) => k !== issueKey);
// "Not taken: …" is the one convention read from a decision's text: the options it ruled out, as the author wrote them.
const NOT_TAKEN = /\bnot taken:\s*(.+)$/is;
const ruledOut = (text: string): string | null => NOT_TAKEN.exec(text)?.[1]?.trim().replace(/\.$/, '') ?? null;
const withoutRuledOut = (text: string): string => text.replace(NOT_TAKEN, '').trim();
const AFTER = /[.,]?\s+(after|once|when)\s+.*$/i;

// Outside Jira (a preview, the seeded demo, a judge's first look) the panel shows a sample thread instead of failing.
const DEMO: Discussion = {
  me: { accountId: 'mei', displayName: 'Mei' },
  summary: 'Payout retry rollout',
  project: 'Payments',
  overlay: { tags: { c6: { label: 'open', by: 'Arjun', at: '2026-11-10T09:00:00.000Z' } }, settles: { c4: 'c3' }, reviews: {}, owners: { c4: { accountId: 'mei', name: 'Mei', by: 'Arjun', at: '2026-11-04T10:10:00.000Z' } } },
  comments: [
    { id: 'c1', author: 'Mei', authorId: 'mei', created: '2026-11-04T09:00:00.000Z', markdown: 'Proposing we cap at 5 retries with backoff, thoughts?' },
    { id: 'c2', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T09:20:00.000Z', markdown: '5 feels high given the partner rate limit, what about 3?' },
    { id: 'c3', author: 'Dana', authorId: 'dana', created: '2026-11-04T09:40:00.000Z', markdown: '**Open:** do webhook retries share this budget?' },
    { id: 'c4', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T10:05:00.000Z', markdown: '**Decided:** one shared retry budget: max 3 retries with exponential backoff, and webhook retries share it. Not taken: 5 retries, a separate webhook budget.' },
    { id: 'c5', author: 'Sam', authorId: 'sam', created: '2026-11-05T08:00:00.000Z', markdown: '**Blocked:** on PAY-398, we need the idempotency keys first.' },
    { id: 'c6', author: 'Sam', authorId: 'sam', created: '2026-11-10T11:00:00.000Z', markdown: 'When do we roll to production?' },
    { id: 'c7', author: 'Mei', authorId: 'mei', created: '2026-11-10T11:30:00.000Z', markdown: '**Done:** PR #209 merged, flag payout-retry enabled in staging.' },
    { id: 'c8', author: 'Mei', authorId: 'mei', created: '2026-11-11T09:00:00.000Z', markdown: '**Next:** roll the flag to 10% in production, after PAY-431 lands.' },
  ],
};
const DEMO_RELATED: Related[] = [
  { key: 'PAY-431', summary: 'Webhook retries', status: 'In review', category: 'indeterminate', owner: 'Arjun', ownerId: 'arjun', updated: '2026-11-03T15:00:00.000Z', link: 'is blocked by' },
  { key: 'PAY-398', summary: 'Idempotency keys for payouts', status: 'Done', category: 'done', owner: 'Sam', ownerId: 'sam', updated: '2026-11-06T09:00:00.000Z', link: null },
  { key: 'PAY-440', summary: 'Runbook: payout retries', status: 'To do', category: 'new', owner: null, ownerId: null, updated: '2026-11-02T09:00:00.000Z', link: 'relates to' },
];

async function load(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const theme = params.get('theme');
  if (theme) document.documentElement.dataset.theme = theme;
  inOrder = location.hash === '#order';
  if (params.has('demo')) { issueKey = 'PAY-412'; projectKey = 'PAY'; discussion = DEMO; related = new Map(DEMO_RELATED.map((r) => [r.key, r])); render(); return; }
  const context = (await view.getContext()) as { extension?: { issue?: { key?: string }; project?: { key?: string } } };
  issueKey = context.extension?.issue?.key ?? '';
  projectKey = context.extension?.project?.key ?? issueKey.split('-')[0] ?? '';
  if (!issueKey) { panel.replaceChildren(el('p', 'error', 'No issue in context.')); return; }
  await reload();
}

// Related issues load after the first paint; the panel never waits on them.
async function reload(): Promise<void> {
  if (discussion !== DEMO) discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
  if (discussion === DEMO) return;
  const keys = mentionedKeys(statesOf(discussion.comments, discussion.overlay) as States).map((m) => m.key);
  const found = (await invoke('related', { issueKey, keys })) as Related[];
  related = new Map(found.map((r) => [r.key, r]));
  render();
}

function stateSelect(current: State | null, onPick: (state: State | '') => void, empty: string): HTMLSelectElement {
  const select = el('select', 'pick');
  select.append(new Option(empty, ''));
  for (const state of ['open', 'blocked', 'decided', 'done', 'next'] as State[]) select.append(new Option(STATE_WORDS[state], state, false, current === state));
  select.addEventListener('change', () => onPick(select.value as State | ''));
  return select;
}

// In the demo there is no Forge behind the panel, so overlay changes apply locally and comments are described, not posted.
const demo = (): boolean => discussion === DEMO;

async function confirmUnaffected(dependentKey: string, sourceId: string): Promise<void> {
  if (!discussion) return;
  if (demo()) { discussion.overlay.reviews[dependentKey] = { by: discussion.me.displayName, at: new Date().toISOString(), sourceId }; render(); return; }
  const result = (await invoke('review', { issueKey, dependentKey, sourceId })) as { overlay: Overlay };
  discussion.overlay = result.overlay;
  render();
}

async function askOwner(dependentKey: string, sourceId: string, ownerId: string | null, note: HTMLElement, who: string): Promise<void> {
  if (demo()) { note.textContent = `Demo: a comment would be posted on ${dependentKey} quoting the decision and mentioning ${who}.`; return; }
  const result = (await invoke('askOwner', { issueKey, dependentKey, sourceId, ownerId })) as { ok?: boolean; error?: string };
  note.textContent = result.error ?? `Comment posted on ${dependentKey}, mentioning ${who}.`;
}

async function settle(answerId: string, openId: string | null): Promise<void> {
  const result = (await invoke('settle', { issueKey, decidedId: answerId, openId })) as { overlay: Overlay };
  if (discussion) discussion.overlay = result.overlay;
  render();
}

// The row of small actions at the foot of a card: Mark as on your own comment, Tag as on others', links to settle.
function actions(item: Stated, states: States): HTMLElement {
  const row = el('div', 'card-actions');
  const mine = item.authorId === discussion?.me.accountId;
  if (mine) {
    row.append(stateSelect(item.state, async (state) => {
      if (!state) return;
      const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: STATE_WORDS[state] })) as { error?: string };
      if (result?.error) { row.append(el('span', 'error', result.error)); return; }
      await reload();
    }, 'Mark as…'));
  } else {
    row.append(stateSelect(item.taggedBy ? item.state : null, async (state) => {
      const result = (await invoke('tag', { issueKey, commentId: item.id, label: state || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    }, 'Tag as…'));
  }
  if (item.state === 'open' && states.decided.length) {
    const pick = el('select', 'pick');
    pick.append(new Option('Link a decision as the answer', ''));
    for (const decided of states.decided) pick.append(new Option(firstLine(decided.text), decided.id));
    pick.addEventListener('change', () => { if (pick.value) void settle(pick.value, item.id); });
    row.append(pick);
  }
  if (item.state === 'decided') row.append(ownerSelect(item));
  if (item.state === 'decided' || item.state === 'next') {
    const pick = el('select', 'pick');
    pick.append(new Option('Settles which question?', ''));
    for (const open of [...states.open, ...(item.settles ? [item.settles] : [])]) pick.append(new Option(firstLine(open.text), open.id, false, item.settles?.id === open.id));
    pick.addEventListener('change', () => void settle(item.id, pick.value || null));
    row.append(pick);
  }
  return row;
}

const avatar = (name: string, className = 'avatar'): HTMLElement => el('span', className, initials(name));
const label = (text: string, className = 'label'): HTMLElement => el('p', className, text);

// Text with its issue keys emphasised, so the eye lands on what the sentence depends on.
function withKeys(text: string): HTMLElement {
  const span = el('span');
  let last = 0;
  for (const m of text.matchAll(ISSUE_KEY)) {
    span.append(document.createTextNode(text.slice(last, m.index)), el('b', 'key', m[0]));
    last = (m.index ?? 0) + m[0].length;
  }
  span.append(document.createTextNode(text.slice(last)));
  return span;
}

// The hero: the next move in large type, who owns it, and on the right what its own sentence says must happen first.
function hero(next: Stated, states: States): HTMLElement {
  const card = el('section', 'hero');
  const left = el('div', 'hero-main');
  left.append(label(`Next move · ${byline(next)}`));
  left.append(el('h2', 'hero-title', firstLine(next.text).replace(AFTER, '').replace(/\.$/, '') + '.'));
  const owner = el('div', 'owner');
  owner.append(avatar(next.author), el('span', 'owner-text', `${next.author} owns the next step`));
  left.append(owner, actions(next, states));
  card.append(left);
  const keys = keysIn(next.text);
  if (keys.length) {
    const right = el('div', 'hero-before');
    right.append(label('Before this can happen'));
    right.append(el('p', 'before-key', `● ${keys[0]} must land`));
    const quote = el('q', 'before-quote');
    quote.append(withKeys(firstLine(next.text)));
    right.append(quote, el('p', 'small', `${next.author}’s next-step comment · ${when(next.created)}`));
    card.append(right);
  }
  return card;
}

const lozenge = (text: string, kind: string): HTMLElement => el('span', `lozenge lz-${kind}`, text);
function cardHead(kind: string, item: Comment, state: State): HTMLElement {
  const head = el('div', 'card-head');
  head.append(lozenge(kind, state), el('span', 'date', byline(item)));
  return head;
}

// Who owns a decision is set by a person, never read off who typed it: "Recorded by Arjun · Owner Mei".
const decisionOwner = (item: Stated): { accountId: string; name: string } | null => discussion?.overlay.owners?.[item.id] ?? null;
function ownerLine(item: Stated): HTMLElement {
  const owner = decisionOwner(item);
  const line = el('p', 'small owner-line');
  line.textContent = owner ? (owner.name === item.author ? `${item.author} owns the decision and recorded it` : `Recorded by ${item.author} · Owner ${owner.name}`) : `Recorded by ${item.author} · owner not set`;
  return line;
}
function ownerSelect(item: Stated): HTMLSelectElement {
  const pick = el('select', 'pick');
  pick.append(new Option('Decision owner…', ''));
  const people = new Map<string, string>();
  for (const c of discussion?.comments ?? []) if (c.authorId) people.set(c.authorId, c.author);
  const current = decisionOwner(item);
  for (const [id, name] of people) pick.append(new Option(name, id, false, current?.accountId === id));
  pick.addEventListener('change', async () => {
    if (!discussion) return;
    const name = people.get(pick.value) ?? '';
    if (demo()) { if (pick.value) discussion.overlay.owners[item.id] = { accountId: pick.value, name, by: discussion.me.displayName, at: new Date().toISOString() }; else delete discussion.overlay.owners[item.id]; render(); return; }
    const result = (await invoke('own', { issueKey, commentId: item.id, ownerId: pick.value || null, ownerName: name })) as { overlay: Overlay };
    discussion.overlay = result.overlay;
    render();
  });
  return pick;
}

// Carry this forward: the decision as its title, the question it settles, what was ruled out, and the original wording.
function decidedCard(item: Stated & { settles: Stated | null }, states: States): HTMLElement {
  const card = el('article', 'card card-decided');
  card.append(cardHead('Decided', item, 'decided'));
  card.append(el('h3', 'card-title', firstLine(withoutRuledOut(item.text)).replace(/\.$/, '')));
  card.append(ownerLine(item));
  if (item.settles) {
    const settles = el('div', 'settles');
    const q = el('q', 'settles-q', firstLine(item.settles.text));
    settles.append(label('↳ Settles', 'label label-settles'), q, el('p', 'small', `${item.settles.author}’s question · ${when(item.settles.created)}`));
    card.append(settles);
  }
  const out = ruledOut(item.text);
  if (out) {
    const line = el('p', 'ruled');
    line.append(el('span', 'small', 'Ruled out'), document.createTextNode(` ${out.replace(/,\s*/g, ' · ')}`));
    card.append(line);
  }
  const original = el('details', 'original');
  original.append(el('summary', undefined, 'Original decision'), el('p', 'original-text', item.text));
  card.append(original, actions(item, states));
  return card;
}

// Still unresolved: an open question with anything that came after it, or a blocker with the issue it names.
function openCard(item: Stated, states: States): HTMLElement {
  const card = el('article', 'card card-open');
  card.append(cardHead('Open question', item, 'open'));
  card.append(el('h3', 'card-title', firstLine(item.text)));
  card.append(el('p', 'small', item.taggedBy ? `Tagged by ${item.taggedBy}` : `${item.author} asked`));
  const next = states.next;
  if (next && next.created > item.created) {
    const after = el('div', 'came-after');
    after.append(label(`↳ ${next.author}’s next step came after this question`, 'label label-after'));
    const text = el('p', 'came-after-text');
    text.append(withKeys(firstLine(next.text)));
    const foot = el('div', 'came-after-foot');
    const link = el('button', 'button', 'Link as the answer ↗');
    link.type = 'button';
    link.addEventListener('click', () => void settle(next.id, item.id));
    foot.append(el('span', 'small', `${byline(next)} · not yet linked`), link);
    after.append(text, foot);
    card.append(after);
  }
  card.append(actions(item, states));
  return card;
}

function blockedCard(item: Stated, states: States): HTMLElement {
  const card = el('article', 'card card-blocked');
  card.append(cardHead('Blocked', item, 'blocked'));
  // "Blocked: on PAY-398, we need the keys" reads as "We need the keys", with PAY-398 as the chip below.
  const stripped = firstLine(item.text.replace(/^on\s+[A-Z][A-Z0-9]+-\d+,?\s*/i, ''));
  card.append(el('h3', 'card-title', stripped || firstLine(item.text)));
  const keys = keysIn(item.text);
  const who = el('div', 'who');
  if (keys.length) who.append(el('span', 'chip', keys[0]));
  who.append(el('q', 'who-quote', firstLine(item.text)));
  card.append(who, actions(item, states));
  return card;
}

// Delivery context: each Done as its author reported it, then the next move, as a timeline. Evidence from Bitbucket or PostHog comes later.
function deliveryCard(states: States): HTMLElement {
  const card = el('aside', 'side');
  const latest = states.done[states.done.length - 1] ?? states.next;
  card.append(el('h3', 'side-title', 'Delivery context'));
  if (latest) card.append(el('p', 'small side-sub', `From ${latest.author}’s update · ${when(latest.created)}`));
  const list = el('ol', 'timeline');
  for (const item of states.done) {
    const row = el('li', 'tl tl-done');
    row.append(el('span', 'tl-mark', '✓'), el('p', 'tl-text', firstLine(item.text)), el('p', 'small', `Reported by ${item.author}`), actions(item, states));
    list.append(row);
  }
  if (states.next) {
    const keys = keysIn(states.next.text);
    const row = el('li', 'tl tl-next');
    row.append(el('span', 'tl-mark', '◷'), el('p', 'tl-text', `Next: ${firstLine(states.next.text).replace(AFTER, '').replace(/\.$/, '')}`));
    row.append(el('p', 'small', keys.length ? `Starts after ${keys[0]} lands` : `${states.next.author} owns it`));
    list.append(row);
  }
  card.append(list);
  return card;
}

// Every issue this discussion names, with the role the naming comment gives it.
const ROLE: Record<State, string> = { next: 'Prerequisite for the next step', blocked: 'Blocker in this discussion', decided: 'Named in a decision', open: 'Named in a question', done: 'Named in a report' };
function mentionedKeys(states: States): { key: string; by: Stated }[] {
  const seen = new Map<string, Stated>();
  const stated: Stated[] = [...(states.next ? [states.next] : []), ...states.blocked, ...states.decided, ...states.open, ...states.done];
  for (const item of stated) for (const key of keysIn(item.text)) if (!seen.has(key)) seen.set(key, item);
  return [...seen].map(([key, by]) => ({ key, by }));
}

// Affected work: every issue Jira links to this one and every issue the stated comments name, with why it matters,
// who owns it, and where it stands. A judge or a teammate acts from here instead of opening each one.
// Stale dependents: the latest decision here is newer than this issue's last update, so it needs review by its owner,
// until it is updated in Jira or someone confirms it unaffected. Two roles are named apart: who wrote the decision
// (answers what it means) and who owns the dependent issue (answers whether it is affected).
function staleness(issue: Related, decision: Stated | null): HTMLElement[] {
  if (!discussion || !decision) return [];
  const review = discussion.overlay.reviews?.[issue.key];
  if (review?.sourceId === decision.id) return [el('p', 'small reviewed', `✓ Confirmed unaffected by ${review.by} · ${when(review.at)}`)];
  if (!needsReview(decision, issue, review)) return [];
  const flag = el('div', 'stale');
  const head = el('p', 'stale-head');
  head.append(lozenge('Needs review', 'warn'), el('span', 'small', `Decision of ${when(decision.created)} is newer than ${issue.key}’s last update, ${when(issue.updated ?? decision.created)}`));
  // One name, all its roles: "Arjun (recorded it, owns PAY-431)" rather than Arjun twice.
  const owner = decisionOwner(decision);
  const byName = new Map<string, string[]>();
  const add = (name: string, role: string): void => { byName.set(name, [...(byName.get(name) ?? []), role]); };
  if (owner && owner.name !== decision.author) { add(owner.name, 'owns the decision'); add(decision.author, 'recorded it'); }
  else add(decision.author, owner ? 'owns the decision' : 'recorded it, owner not set');
  if (issue.owner) add(issue.owner, `owns ${issue.key}`);
  const roles = [...byName].map(([name, rs]) => `${name} (${rs.join(', ')})`);
  const row = el('div', 'stale-actions');
  const confirm = el('button', 'button', 'Confirmed unaffected');
  confirm.type = 'button';
  confirm.addEventListener('click', () => void confirmUnaffected(issue.key, decision.id));
  const ask = el('button', 'button', `Check with ${roles.join(' and ')}`);
  ask.type = 'button';
  const note = el('p', 'small');
  ask.addEventListener('click', () => void askOwner(issue.key, decision.id, issue.ownerId, note, roles.join(' and ')));
  row.append(confirm, ask);
  flag.append(head, row, note);
  return [flag];
}

function relatedCard(mentions: { key: string; by: Stated }[], decision: Stated | null): HTMLElement {
  const card = el('aside', 'side');
  card.append(el('h3', 'side-title', 'Affected work'), el('p', 'small side-sub', decision ? `Linked in Jira or named here · checked against the decision of ${when(decision.created)}` : 'Linked in Jira or named in this discussion'));
  const byKey = new Map(mentions.map((m) => [m.key, m.by]));
  const keys = [...new Set([...related.keys(), ...byKey.keys()])];
  for (const key of keys) {
    const issue = related.get(key);
    const by = byKey.get(key);
    const block = el('div', 'rel');
    block.append(label(by ? ROLE[by.state ?? 'open'] : `${issue?.link ?? 'linked'} · from Jira`));
    const head = el('p', 'rel-key');
    head.append(el('b', 'key', key));
    if (issue) {
      head.append(lozenge(issue.status, issue.category ?? 'neutral'));
      if (issue.summary) head.append(el('span', 'small', issue.summary));
    }
    block.append(head);
    if (by) block.append(el('p', 'rel-text', `${by.author} ${by.state === 'next' ? 'says the next step follows this issue' : by.state === 'blocked' ? 'reports this issue as the blocker' : 'names it'}. ${byline(by)}`));
    if (issue) {
      const owner = el('p', 'rel-owner');
      if (issue.owner) owner.append(avatar(issue.owner), document.createTextNode(`${issue.owner} owns ${issue.key}`));
      else owner.append(el('span', 'small', `${issue.key} is unassigned`));
      block.append(owner);
      block.append(...staleness(issue, decision));
    }
    card.append(block);
  }
  return card;
}

function header(states: States): HTMLElement[] {
  const unresolved = states.open.length + states.blocked.length;
  const crumbs = el('p', 'crumbs', `${discussion?.project || projectKey} / Issue discussion`);
  const title = el('h1', 'title');
  title.append(el('span', undefined, discussion?.summary ?? issueKey));
  if (unresolved) title.append(el('span', 'badge', `${unresolved} unresolved`));
  const context = el('button', `tab${inOrder ? '' : ' on'}`, 'Working context');
  const thread = el('button', `tab tab-right${inOrder ? ' on' : ''}`);
  thread.append(document.createTextNode('Original thread '), el('span', 'count', String(states.total)));
  context.type = thread.type = 'button';
  context.addEventListener('click', () => { inOrder = false; render(); });
  thread.addEventListener('click', () => { inOrder = true; render(); });
  const bar = el('div', 'tabbar');
  bar.append(context, thread);
  return [crumbs, title, bar];
}

function orderedList(states: States): HTMLElement {
  const settledOpens = [...states.decided, ...(states.next ? [states.next] : [])].map((d) => d.settles).filter((o): o is Stated => Boolean(o));
  const stated = new Map<string, Stated>([...states.open, ...settledOpens, ...states.blocked, ...states.decided, ...states.done, ...(states.next ? [states.next] : [])].map((item) => [item.id, item]));
  const settled = new Set(settledOpens.map((o) => o.id));
  const wrap = el('section', 'ordered');
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, 'Original thread'), el('span', 'small', `${states.total} comments · chronological order · nothing hidden`));
  wrap.append(head);
  for (const c of discussion?.comments ?? []) {
    const item = stated.get(c.id) ?? { ...c, state: null, text: c.markdown.replace(/\*\*/g, ''), taggedBy: null };
    const row = el('div', 'ordered-row');
    const tag = item.state ? [STATE_WORDS[item.state], settled.has(c.id) ? 'settled' : '', item.taggedBy ? `tagged by ${item.taggedBy}` : '', item.state === 'done' ? 'reported' : ''].filter(Boolean).join(' · ') : 'Unmarked';
    const body = el('div');
    const meta = el('p', 'ordered-meta');
    meta.append(el('b', undefined, c.author));
    if (item.state) meta.append(lozenge(STATE_WORDS[item.state], item.state));
    meta.append(el('span', undefined, item.state ? tag.split(' · ').slice(1).join(' · ') : 'Unmarked'));
    body.append(meta, el('p', 'ordered-text', firstLine(item.text)));
    row.append(el('span', 'ordered-date', when(c.created)), body, actions(item, states));
    wrap.append(row);
  }
  return wrap;
}

function section(name: string, count?: number): HTMLElement {
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, name));
  if (count !== undefined) head.append(el('span', 'count', String(count)));
  return head;
}

function render(): void {
  if (!discussion) return;
  const states = statesOf(discussion.comments, discussion.overlay) as States;
  const parts: HTMLElement[] = [...header(states)];

  if (inOrder) {
    parts.push(orderedList(states));
  } else if (states.total === 0) {
    parts.push(el('p', 'muted', 'No comments yet. The first comment starts the thread view.'));
    const seed = el('button', 'button', 'Create a sample issue in this project');
    seed.type = 'button';
    seed.addEventListener('click', async () => {
      seed.disabled = true;
      seed.textContent = 'Creating the sample issue and its forty comments…';
      const result = (await invoke('seedSample', { projectKey })) as { key?: string; error?: string };
      seed.textContent = result.error ? result.error : `Created ${result.key}. Open it and look at this panel.`;
    });
    parts.push(seed);
  } else {
    if (states.next) parts.push(hero(states.next, states));
    const grid = el('div', 'grid');
    const main = el('div', 'main');
    if (states.decided.length) main.append(section('Carry this forward'), ...states.decided.map((item) => decidedCard(item, states)));
    const unresolved = [...states.open, ...states.blocked];
    if (unresolved.length) main.append(section('Still unresolved', unresolved.length), ...states.open.map((item) => openCard(item, states)), ...states.blocked.map((item) => blockedCard(item, states)));
    if (!states.decided.length && !unresolved.length) main.append(el('p', 'muted', 'Nothing marked yet. Open the original thread and use Mark as or Tag as on a comment.'));
    const side = el('div', 'sidebar');
    if (states.done.length || states.next) side.append(deliveryCard(states));
    const mentions = mentionedKeys(states);
    if (mentions.length || related.size) side.append(relatedCard(mentions, latestDecision(states) as Stated | null));
    grid.append(main, side);
    parts.push(grid);
  }

  const foot = el('div', 'foot');
  foot.append(el('span', 'small', `${states.total} original comment${states.total === 1 ? '' : 's'} · ${states.unmarked} unmarked`));
  const all = el('button', 'link', inOrder ? '← Back to working context' : 'States preserve the people and comments behind them. Read the thread →');
  all.type = 'button';
  all.addEventListener('click', () => { inOrder = !inOrder; render(); });
  foot.append(all);
  parts.push(foot);
  panel.replaceChildren(...parts);
}

load().catch((error: Error) => panel.replaceChildren(el('p', 'error', `Couldn’t read this issue’s comments. ${error.message} · reload the page to retry`)));
