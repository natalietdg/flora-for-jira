// The issue panel as working context: the next move on top with what must happen before it, then what to carry forward,
// what is still unresolved, the delivery context, and the issues this discussion names. The original thread is one tab away.
// Rule for every card: the context for the next action is already there when someone arrives, so nobody retraces the thread.
import './panel.css';
import { STATE_WORDS, concludedParts, decisionFor, needsReview, statesOf } from '../../../src/states.js';
import { SAMPLE_CONCLUDED_TEXT, sampleConcluded, samplePolicyFlags, sampleWaiting } from '../../../src/sample.js';

type State = 'open' | 'blocked' | 'decided' | 'done' | 'next' | 'concluded';
const ALL_STATES: State[] = ['open', 'blocked', 'decided', 'done', 'next', 'concluded'];
interface Comment { id: string; author: string; authorId: string | null; created: string; markdown: string }
interface Stated extends Comment { state: State | null; text: string; taggedBy: string | null; settles?: Stated | null }
interface Overlay { tags: Record<string, { label: State; by: string; at: string }>; settles: Record<string, string>; reviews: Record<string, { by: string; at: string; sourceId: string; reason?: string }>; owners: Record<string, { accountId: string; name: string; by: string; at: string }>; touches: Record<string, { keys: string[]; pages?: TouchedPage[]; by: string; at: string }>; sources: Record<string, { url: string; by: string; at: string }> }
interface FocusItem { ref: string; issueKey: string; kind: string; text: string; who: string; lz: string }
interface Lanes { today: FocusItem[]; tomorrow: FocusItem[]; later: FocusItem[] }
type Lane = keyof Lanes;
interface Focus { date: string | null; expanded: boolean; lanes: Lanes; askDaily?: boolean } // askDaily false: no start-of-day modal for this person
// Two generations of the flag: older ones carry the page title as `title`, the proposal as `proposal`, the merger as
// `by` and the sentence under `change`; newer ones carry pageTitle / title / mergedBy and the sentence flat, plus state and reason.
type PolicyState = 'scheduled' | 'published' | 'cancelled';
interface PolicyFlag { pageId: string; title: string; pageTitle?: string; version: number; effectiveDate: string | null; proposal?: string; proposalId?: string; state?: PolicyState; reason?: string | null; change?: { newText: string; oldText: string | null; more: number } | null; newText?: string; oldText?: string | null; more?: number; at: string; by?: string; mergedBy?: string; confirmedBy?: string; confirmedAt?: string; changedBy?: string; changedAt?: string }
interface Status { name: string; category: 'new' | 'indeterminate' | 'done' | null }
interface Discussion { comments: Comment[]; overlay: Overlay; me: { accountId: string; displayName: string }; summary: string; project: string; status?: Status | null; focus?: Focus; policyFlags?: PolicyFlag[]; candidates?: FocusItem[] }
interface States { open: Stated[]; blocked: Stated[]; decided: (Stated & { settles: Stated | null })[]; done: Stated[]; next: (Stated & { settles: Stated | null }) | null; concluded: Stated[]; unmarked: number; total: number }
// Waiting on you: one row per thing that waits for this person, each behind a comment someone wrote or a link someone set.
interface WaitingRow { key: string; summary: string; kind: 'owner' | 'blocker' | 'link' | 'slack'; line: string; by: string | null; since: string | null }
interface ConcludedRow { key: string; summary: string; status: string; line: string; by: string; at: string }
interface Related { key: string; summary: string; status: string; category: 'new' | 'indeterminate' | 'done' | null; owner: string | null; ownerId: string | null; updated: string | null; link: string | null }

// The bridge only works inside Jira's iframe, so it loads lazily; a preview or the seeded demo never touches it.
type Bridge = { invoke: (key: string, payload?: Record<string, unknown>) => Promise<unknown>; router: { open: (url: string) => Promise<void> }; view: { getContext: () => Promise<unknown>; close: (payload?: unknown) => Promise<void> }; Modal: new (opts: { resource: string; size?: string; context?: Record<string, unknown>; onClose?: (payload?: unknown) => void }) => { open: () => Promise<void> } };
let bridge: Bridge | null = null;
const invoke = async (key: string, payload?: Record<string, unknown>): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).invoke(key, payload);
const view = { getContext: async (): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).view.getContext() };

const panel = document.getElementById('panel') as HTMLElement;
let issueKey = '';
let projectKey = '';
let discussion: Discussion | null = null;
let related = new Map<string, Related>();
interface LinkedPage { id?: string | null; title: string; url: string; app: string | null; relationship: string | null }
interface TouchedPage { id: string; title: string; url: string }
let pages: LinkedPage[] = [];
let inOrder = false;
let waiting: WaitingRow[] | null = null; // null until the My focus page or the day modal has asked
let concludedWeek: ConcludedRow[] = [];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const when = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const onDate = (ymd: string): string => new Date(`${ymd}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });   // a page's effective date, as people say it
const byline = (item: Comment): string => `${item.author} · ${when(item.created)}`;
const firstLine = (text: string): string => { const line = text.split('\n')[0] ?? ''; return line.charAt(0).toUpperCase() + line.slice(1); };
const initials = (name: string): string => name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
const ISSUE_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g;
const keysIn = (text: string): string[] => [...new Set(text.match(ISSUE_KEY) ?? [])].filter((k) => k !== issueKey);
// "Not taken: …" is the one convention read from a decision's text: the options it ruled out, as the author wrote them.
const NOT_TAKEN = /\bnot taken:\s*(.+)$/is;
const ruledOut = (text: string): string | null => NOT_TAKEN.exec(text)?.[1]?.trim().replace(/\.$/, '') ?? null;
const withoutRuledOut = (text: string): string => text.replace(NOT_TAKEN, '').trim();
// "Because: …" is the other convention: why the chosen option won, as the author wrote it.
const BECAUSE = /\bbecause:\s*(.+)$/is;
const reasonOf = (text: string): string | null => BECAUSE.exec(withoutRuledOut(text))?.[1]?.trim().replace(/\.$/, '') ?? null;
const withoutReason = (text: string): string => withoutRuledOut(text).replace(BECAUSE, '').trim();
// A precondition is shown only from a Jira link that says this issue is blocked; never from the wording of a comment.
const BLOCKING = /^is blocked by$/i;

// Outside Jira (a preview, the seeded demo, a judge's first look) the panel shows a sample thread instead of failing.
const DEMO: Discussion = {
  me: { accountId: 'mei', displayName: 'Mei' },
  summary: 'Payout retry rollout',
  project: 'Payments',
  status: { name: 'In progress', category: 'indeterminate' },
  // Set yesterday, so the demo opens on the start-of-day prompt; one item comes from another issue.
  focus: { date: '2026-11-12', expanded: true, lanes: {
    today: [{ ref: 'PAY-412|dep:PAY-431', issueKey: 'PAY-412', kind: 'Needs review', text: 'PAY-431 · Webhook retries', who: 'Arjun', lz: 'warn' }, { ref: 'PAY-420|next:c3', issueKey: 'PAY-420', kind: 'Next', text: 'Send the partner the new rate-limit numbers.', who: 'Mei', lz: 'next' }],
    tomorrow: [{ ref: 'PAY-412|next:c8', issueKey: 'PAY-412', kind: 'Next', text: 'Roll the flag to 10% in production, after PAY-431 lands.', who: 'Mei', lz: 'next' }],
    later: [] } },
  overlay: { tags: { c6: { label: 'open', by: 'Arjun', at: '2026-11-10T09:00:00.000Z' } }, settles: { c4: 'c3' }, reviews: {}, owners: { c4: { accountId: 'mei', name: 'Mei', by: 'Arjun', at: '2026-11-04T10:10:00.000Z' } }, touches: { c4: { keys: ['PAY-431', 'PAY-440'], by: 'Arjun', at: '2026-11-04T10:12:00.000Z' } }, sources: { c4: { url: 'https://paymentsteam.slack.com/archives/C01PAY/p1762250700000100', by: 'Arjun', at: '2026-11-04T10:06:00.000Z' } } },
  comments: [
    { id: 'c1', author: 'Mei', authorId: 'mei', created: '2026-11-04T09:00:00.000Z', markdown: 'Proposing we cap at 5 retries with backoff, thoughts?' },
    { id: 'c2', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T09:20:00.000Z', markdown: '5 feels high given the partner rate limit, what about 3?' },
    { id: 'c3', author: 'Dana', authorId: 'dana', created: '2026-11-04T09:40:00.000Z', markdown: '**Open:** do webhook retries share this budget?' },
    { id: 'c4', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T10:05:00.000Z', markdown: '**Decided:** one shared retry budget: max 3 retries with exponential backoff, and webhook retries share it. Because: the partner allows 10 requests a second per key, so 3 is safe for both paths. Not taken: 5 retries, a separate webhook budget.' },
    { id: 'c5', author: 'Sam', authorId: 'sam', created: '2026-11-05T08:00:00.000Z', markdown: '**Blocked:** on PAY-398, we need the idempotency keys first.' },
    { id: 'c6', author: 'Sam', authorId: 'sam', created: '2026-11-10T11:00:00.000Z', markdown: 'When do we roll to production?' },
    { id: 'c7', author: 'Mei', authorId: 'mei', created: '2026-11-10T11:30:00.000Z', markdown: '**Done:** PR #209 merged, flag payout-retry enabled in staging.' },
    { id: 'c8', author: 'Mei', authorId: 'mei', created: '2026-11-11T09:00:00.000Z', markdown: '**Next:** roll the flag to 10% in production, after PAY-431 lands.' },
  ],
  // The lead-time case: a page change approved on the 13th that publishes on 1 Dec, waiting for this issue's answer.
  policyFlags: samplePolicyFlags() as PolicyFlag[],
};
const DEMO_RELATED: Related[] = [
  { key: 'PAY-431', summary: 'Webhook retries', status: 'In review', category: 'indeterminate', owner: 'Arjun', ownerId: 'arjun', updated: '2026-11-03T15:00:00.000Z', link: 'is blocked by' },
  { key: 'PAY-398', summary: 'Idempotency keys for payouts', status: 'Done', category: 'done', owner: 'Sam', ownerId: 'sam', updated: '2026-11-06T09:00:00.000Z', link: null },
  { key: 'PAY-440', summary: 'Runbook: payout retries', status: 'To do', category: 'new', owner: null, ownerId: null, updated: '2026-11-02T09:00:00.000Z', link: 'relates to' },
];

async function load(): Promise<void> {
  const params = new URLSearchParams(location.search);
  // Published as a Claude artifact: a global marks demo mode and the hash picks the view (#working, #unmarked).
  const host = window as unknown as { __PETAL_DEMO__?: string };
  if (host.__PETAL_DEMO__) document.body.classList.add('demo');
  if (host.__PETAL_DEMO__ && !params.has('demo')) params.set('demo', location.hash === '#unmarked' ? 'unlabelled' : location.hash === '#focus' ? 'focus' : '1');
  const theme = params.get('theme');
  if (theme) document.documentElement.dataset.theme = theme;
  inOrder = location.hash === '#order';
  if (params.has('demo')) {
    isDemo = true; issueKey = 'PAY-412'; projectKey = 'PAY'; related = new Map(DEMO_RELATED.map((r) => [r.key, r]));
    pages = [{ id: '4210', title: 'Runbook: payout retries', url: 'https://example.atlassian.net/wiki/spaces/PAY/pages/4210/Runbook+payout+retries', app: 'Confluence', relationship: 'mentioned in' }];
    waiting = sampleWaiting() as WaitingRow[]; concludedWeek = [sampleConcluded() as ConcludedRow];
    // ?demo=unlabelled: the same thread before anyone marked anything, the way most real threads arrive.
    // ?demo=done: the issue is Done with no conclusion yet, so the Concluded form shows. ?demo=concluded: the card.
    const which = params.get('demo');
    if (which === 'focus') { focusOnly = true; discussion = { ...DEMO, comments: [], summary: 'My focus', project: '' }; render(); return; }
    const done: Status = { name: 'Done', category: 'done' };
    const concludedComment: Comment = { id: 'c9', author: 'Sam', authorId: 'sam', created: sampleConcluded().at, markdown: SAMPLE_CONCLUDED_TEXT };
    discussion = which === 'unlabelled'
      ? { ...DEMO, overlay: { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} }, comments: DEMO.comments.map((c) => ({ ...c, markdown: c.markdown.replace(/^\*\*[^*]+\*\*\s*/, '') })) }
      : which === 'done' ? { ...DEMO, status: done, comments: [...DEMO.comments] }
      : which === 'concluded' ? { ...DEMO, status: done, comments: [...DEMO.comments, concludedComment] }
      : DEMO;
    render(); return;
  }
  const context = (await view.getContext()) as { siteUrl?: string; extension?: { type?: string; issue?: { key?: string }; project?: { key?: string } } };
  siteUrl = context.siteUrl ?? '';
  if (context.extension?.type === 'jira:adminPage') { adminOnly = true; panel.replaceChildren(el('p', 'crumbs', 'Petal for Jira'), el('h1', 'title', 'Channels'), channelsAdmin()); return; }
  issueKey = context.extension?.issue?.key ?? '';
  projectKey = context.extension?.project?.key ?? issueKey.split('-')[0] ?? '';
  const modal = (context as { extension?: { modal?: { focusModal?: boolean; issueKey?: string; projectKey?: string } } }).extension?.modal;
  if (modal?.focusModal) { inModal = true; issueKey = modal.issueKey ?? ''; projectKey = modal.projectKey ?? ''; if (issueKey) { [, waiting] = await Promise.all([reload(), loadWaiting()]); render(); } else await loadFocusPage(); return; }
  if (!issueKey) { await loadFocusPage(); return; }
  await reload();
  if (shouldAsk(focusOf())) void openDayModal();
}

// Related issues load after the first paint; the panel never waits on them.
// The My focus page: the same box, no issue behind it, so no tray; items link back to their issues.
let focusOnly = false;
let adminOnly = false; // jira:adminPage: the site half of Channels, nothing else
let waitingError = ''; // a failed search says so, rather than reading as "nothing is waiting"
const loadWaiting = async (): Promise<WaitingRow[]> => { const r = (await invoke('waitingOn')) as { rows?: WaitingRow[]; error?: string }; waitingError = r.error ?? ''; return r.rows ?? []; };
async function loadFocusPage(): Promise<void> {
  focusOnly = true;
  const [mine, rows, week] = await Promise.all([invoke('myFocus') as Promise<{ me: Discussion['me']; focus: Focus; candidates: FocusItem[] }>, loadWaiting(), invoke('concludedWeek') as Promise<{ rows?: ConcludedRow[] }>]);
  const { me, focus, candidates } = mine;
  waiting = rows; concludedWeek = week.rows ?? [];
  discussion = { comments: [], overlay: { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} }, me, summary: 'My focus', project: '', focus, candidates };
  render();
}

async function reload(): Promise<void> {
  if (discussion !== DEMO) discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
  if (discussion === DEMO) return;
  const keys = mentionedKeys(statesOf(discussion.comments, discussion.overlay) as States).map((m) => m.key);
  const found = (await invoke('related', { issueKey, keys })) as { issues: Related[]; pages: LinkedPage[] };
  related = new Map(found.issues.map((r) => [r.key, r]));
  pages = found.pages;
  render();
}

function stateSelect(current: State | null, onPick: (state: State | '') => void, empty: string): HTMLSelectElement {
  const select = el('select', 'pick');
  select.append(new Option(empty, ''));
  for (const state of ALL_STATES) select.append(new Option(STATE_WORDS[state], state, false, current === state));
  select.addEventListener('change', () => onPick(select.value as State | ''));
  return select;
}

// In the demo there is no Forge behind the panel, so overlay changes apply locally and comments are described, not posted.
let isDemo = false;
const demo = (): boolean => isDemo;

async function policyComplies(f: PolicyFlag): Promise<void> {
  if (!discussion) return;
  if (demo()) { f.confirmedBy = discussion.me.displayName; f.confirmedAt = new Date().toISOString(); render(); return; }
  const r = (await invoke('policyComplies', { issueKey, pageId: f.pageId, version: f.version })) as { flags?: PolicyFlag[]; error?: string };
  if (r.flags) discussion.policyFlags = r.flags;
  render();
}

async function policyChanges(f: PolicyFlag, text: string): Promise<void> {
  if (!discussion || !text) return;
  if (demo()) { f.changedBy = discussion.me.displayName; f.changedAt = new Date().toISOString(); render(); return; }
  const r = (await invoke('policyChanges', { issueKey, pageId: f.pageId, version: f.version, text })) as { flags?: PolicyFlag[]; error?: string };
  if (r.flags) discussion.policyFlags = r.flags;
  await reload();
}

async function confirmUnaffected(dependentKey: string, sourceId: string, reason: string): Promise<void> {
  if (!discussion) return;
  if (demo()) { discussion.overlay.reviews[dependentKey] = { by: discussion.me.displayName, at: new Date().toISOString(), sourceId, reason }; render(); return; }
  const result = (await invoke('review', { issueKey, dependentKey, sourceId, reason })) as { overlay: Overlay };
  discussion.overlay = result.overlay;
  render();
}

async function askOwner(dependentKey: string, sourceId: string, ownerId: string | null, note: HTMLElement, who: string, message: string): Promise<void> {
  if (demo()) { note.textContent = `Demo: this comment would be posted on ${dependentKey}, mentioning ${who}, with the decision quoted under it.`; return; }
  const result = (await invoke('askOwner', { issueKey, dependentKey, sourceId, ownerId, message })) as { ok?: boolean; error?: string };
  note.textContent = result.error ?? `Comment posted on ${dependentKey}, mentioning ${who}.`;
}

async function touch(decidedId: string, keys: string[], touchedPages: TouchedPage[] = []): Promise<void> {
  if (!discussion) return;
  if (demo()) { if (keys.length || touchedPages.length) discussion.overlay.touches[decidedId] = { keys, pages: touchedPages, by: discussion.me.displayName, at: new Date().toISOString() }; else delete discussion.overlay.touches[decidedId]; render(); return; }
  const result = (await invoke('touch', { issueKey, decidedId, keys, pages: touchedPages })) as { overlay: Overlay };
  discussion.overlay = result.overlay;
  render();
}

async function setSource(commentId: string, url: string): Promise<void> {
  if (!discussion) return;
  if (demo()) { if (url) discussion.overlay.sources[commentId] = { url, by: discussion.me.displayName, at: new Date().toISOString() }; else delete discussion.overlay.sources[commentId]; render(); return; }
  const result = (await invoke('source', { issueKey, commentId, url })) as { overlay?: Overlay; error?: string };
  if (result.overlay) discussion.overlay = result.overlay;
  render();
}

async function settle(answerId: string, openId: string | null): Promise<void> {
  if (demo() && discussion) { if (openId) discussion.overlay.settles[answerId] = openId; else delete discussion.overlay.settles[answerId]; render(); return; }
  const result = (await invoke('settle', { issueKey, decidedId: answerId, openId })) as { overlay: Overlay };
  if (discussion) discussion.overlay = result.overlay;
  render();
}

// The row of small actions at the foot of a card: Mark as on your own comment, Tag as on others', links to settle.
function actions(item: Stated, states: States): HTMLElement {
  const row = el('div', 'card-actions');
  const field = (name: string, control: HTMLElement): HTMLElement => { const f = el('label', 'field'); f.append(el('span', undefined, name), control); return f; };
  const mine = item.authorId === discussion?.me.accountId;
  if (mine) {
    row.append(stateSelect(item.state, async (state) => {
      if (!state) return;
      if (state === 'decided') { row.append(whyForm(item)); return; }
      if (demo()) { await markByDrop(item.id, state); return; }
      const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: STATE_WORDS[state] })) as { error?: string };
      if (result?.error) { row.append(el('span', 'error', result.error)); return; }
      await reload();
    }, 'Mark as…'));
    if (item.state === 'decided' && !reasonOf(item.text)) { const add = el('button', 'link', 'Add why'); add.type = 'button'; add.addEventListener('click', () => row.append(whyForm(item))); row.append(add); }
  } else {
    row.append(stateSelect(item.taggedBy ? item.state : null, async (state) => {
      if (demo() && discussion) { if (state) await markByDrop(item.id, state); else { delete discussion.overlay.tags[item.id]; render(); } return; }
      const result = (await invoke('tag', { issueKey, commentId: item.id, label: state || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    }, 'Tag as…'));
  }
  // The links (Answered by, Owner, Answers) fold under More: the first-time eye meets Mark as / Tag as alone.
  const more = el('span', 'card-more');
  if (item.state === 'open' && states.decided.length) {
    const pick = el('select', 'pick');
    pick.append(new Option('Choose a decision', ''));
    for (const decided of states.decided) pick.append(new Option(firstLine(decided.text), decided.id));
    pick.addEventListener('change', () => { if (pick.value) void settle(pick.value, item.id); });
    more.append(field('Answered by', pick));
  }
  // Owner on a Next or an open question is what puts it under "Waiting on you" for that person.
  if (item.state === 'decided' || item.state === 'next' || item.state === 'open') more.append(field('Owner', ownerSelect(item)));
  if (item.state === 'decided' || item.state === 'next') {
    const pick = el('select', 'pick');
    pick.append(new Option('Choose a question', ''));
    for (const open of [...states.open, ...(item.settles ? [item.settles] : [])]) pick.append(new Option(firstLine(open.text), open.id, false, item.settles?.id === open.id));
    pick.addEventListener('change', () => void settle(item.id, pick.value || null));
    more.append(field('Answers', pick));
  }
  if (more.childElementCount) {
    const already = Boolean(decisionOwner(item) || item.settles);
    const toggle = el('button', 'link', already ? 'Less' : 'More'); toggle.type = 'button';
    more.classList.toggle('open', already);
    toggle.addEventListener('click', () => { const open = more.classList.toggle('open'); toggle.textContent = open ? 'Less' : 'More'; });
    row.append(toggle, more);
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
function hero(next: Stated & { settles: Stated | null }, states: States): HTMLElement {
  const card = el('section', 'hero');
  const left = el('div', 'hero-main');
  left.append(label('Next', 'label hero-label'));
  left.append(el('h2', 'hero-title', firstLine(next.text).replace(/\.$/, '') + '.'));
  const meta = el('p', 'hero-meta');
  meta.append(avatar(next.author), document.createTextNode(`${next.author} · ${when(next.created)}`));
  left.append(meta);
  // Which question this answers: the explicit Settles pick, or how many open questions still wait.
  if (next.settles) {
    const q = el('p', 'hero-q');
    q.append(el('span', 'hero-q-label', 'Answers'), el('q', undefined, firstLine(next.settles.text)), el('span', 'small', ` ${next.settles.author} · ${when(next.settles.created)}`));
    left.append(q);
  } else if (states.open.length) {
    left.append(el('p', 'hero-q small', `${states.open.length} open question${states.open.length === 1 ? '' : 's'} not answered yet · below under Still unresolved`));
  }
  left.append(actions(next, states));
  card.append(left);
  const blockers = [...related.values()].filter((r) => BLOCKING.test(r.link ?? ''));
  if (blockers.length) {
    const right = el('div', 'hero-before');
    right.append(label('Waiting on'));
    for (const b of blockers) {
      const line = el('p', 'before-key');
      line.append(el('b', 'key', b.key), document.createTextNode(`: ${b.status} · ${b.owner ?? 'unassigned'}`));
      right.append(line);
    }
    right.append(el('p', 'small', `Jira link: this issue is blocked by ${blockers.map((b) => b.key).join(' and ')}`));
    card.append(right);
  }
  return card;
}

// Concluded on Done: three one-line fields become one comment in the person's name, so a closed ticket says why.
async function conclude(what: string, result: string, impact: string, note: HTMLElement): Promise<void> {
  if (!discussion || !what.trim()) { note.textContent = 'Say what was done, in one line.'; return; }
  if (demo()) {
    const line = (name: string, value: string): string => (value.trim() ? `\n\n${name}: ${value.trim().replace(/\.$/, '')}.` : '');
    discussion.comments.push({ id: `c${discussion.comments.length + 1}`, author: discussion.me.displayName, authorId: discussion.me.accountId, created: new Date().toISOString(), markdown: `**Concluded:** ${what.trim().replace(/\.$/, '')}.${line('Result', result)}${line('Impact', impact)}` });
    render(); return;
  }
  const r = (await invoke('conclude', { issueKey, what, result, impact })) as { ok?: boolean; error?: string };
  if (r.error) { note.textContent = r.error; return; }
  await reload();
}
function concludeForm(): HTMLElement {
  const card = el('section', 'hero hero-concluded');
  const main = el('div', 'hero-main');
  main.append(label('Concluded', 'label hero-label'), el('h2', 'hero-title', 'Concluded · what was done, the result, the impact'));
  main.append(el('p', 'small', 'This issue is Done. One comment in your name says why it closed; the next reader does not retrace the thread.'));
  const what = field('What was done', 'text'); const result = field('Result', 'text'); const impact = field('Impact', 'text');
  const note = el('p', 'small error');
  const save = el('button', 'button primary', 'Record as Concluded'); save.type = 'button';
  save.addEventListener('click', () => void conclude(what.value, result.value, impact.value, note));
  const form = el('div', 'compose conclude-form'); form.append(what, result, impact);
  const row = el('div', 'compose-actions'); row.append(save, el('span', 'small', 'Posted as a comment in your name'));
  main.append(form, row, note);
  card.append(main);
  return card;
}
// The Concluded card stands where the Next hero stood, and stays even if the issue is reopened: the status sits beside it.
function concludedCard(item: Stated, states: States): HTMLElement {
  const card = el('section', 'hero hero-concluded');
  const main = el('div', 'hero-main');
  const head = el('p', 'hero-label-row');
  head.append(label('Concluded', 'label hero-label'));
  const status = discussion?.status;
  if (status) head.append(lozenge(status.name, status.category ?? 'neutral'));
  main.append(head);
  const parts = concludedParts(item.text) as { what: string; result: string | null; impact: string | null };
  main.append(el('h2', 'hero-title', firstLine(parts.what).replace(/\.$/, '') + '.'));
  for (const [name, value] of [['Result', parts.result], ['Impact', parts.impact]] as const) {
    if (!value) continue;
    const line = el('p', 'concluded-line'); line.append(el('span', 'hero-q-label', name), withKeys(value));
    main.append(line);
  }
  const meta = el('p', 'hero-meta');
  meta.append(avatar(item.author), document.createTextNode(`${item.taggedBy ? `Tagged by ${item.taggedBy} · ` : ''}${item.author} · ${when(item.created)}`));
  main.append(meta, actions(item, states));
  card.append(main);
  return card;
}

// Waiting on you: the rows ranked oldest first, each a link to its issue. Empty says so; nothing is suggested.
const KIND_WORD: Record<WaitingRow['kind'], string> = { owner: 'Owner', blocker: 'Blocker is yours', link: 'Jira link', slack: 'Slack decision' };
const waitingFor = (since: string | null): string => {
  if (!since) return 'waiting, date not in the changelog';
  const days = Math.floor((Date.now() - Date.parse(since)) / 86400000);
  return days < 1 ? 'waiting since today' : `waiting ${days} day${days === 1 ? '' : 's'}`;
};
// Forge's iframe does not let a plain link open a tab; the bridge router does. The href stays for hover and copy.
async function openIssue(key: string): Promise<void> { const b = (bridge ??= (await import('@forge/bridge')) as unknown as Bridge); await b.router.open(`/browse/${key}`); }
function issueAnchor(key: string, className: string, text?: string): HTMLAnchorElement {
  const a = el('a', className, text); a.href = `${siteUrl}/browse/${key}`; a.target = '_blank'; a.rel = 'noopener';
  if (!demo()) a.addEventListener('click', (e) => { e.preventDefault(); void openIssue(key); });
  return a;
}
function issueLink(key: string): HTMLAnchorElement { return issueAnchor(key, 'key', key); }
function waitingLane(rows: WaitingRow[] | null): HTMLElement {
  const box = el('section', 'waiting');
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, 'Waiting on you'), el('span', 'small', rows === null ? 'checking your issues…' : rows.length ? `${rows.length} item${rows.length === 1 ? '' : 's'} · oldest first` : ''));
  box.append(head);
  if (rows === null) return box;
  if (waitingError) { box.append(el('p', 'small error', `${waitingError} · reload to retry`)); return box; }
  if (!rows.length) { box.append(el('p', 'small muted', 'Nothing is waiting on you')); return box; }
  for (const r of rows) {
    const a = issueAnchor(r.key, 'waiting-row');
    const top = el('p', 'focus-top');
    top.append(lozenge(KIND_WORD[r.kind], r.kind === 'blocker' || r.kind === 'link' ? 'blocked' : r.kind === 'slack' ? 'decided' : 'next'), el('b', 'key', r.key), el('span', 'small', r.summary));
    const line = el('p', 'focus-text'); line.append(withKeys(r.line));
    a.append(top, line, el('p', 'small', `${r.by ?? 'Jira link'} · ${waitingFor(r.since)}`));
    box.append(a);
  }
  return box;
}
// Concluded this week: the person's Done issues that got a Concluded comment in the last seven days.
function concludedTray(rows: ConcludedRow[]): HTMLElement | null {
  if (!rows.length) return null;
  const box = el('div', 'tray tray-concluded');
  box.append(el('p', 'label', `Concluded this week · ${rows.length}`));
  for (const r of rows) {
    const row = el('p', 'tray-row');
    row.append(lozenge('Concluded', 'concluded'), issueLink(r.key), el('span', undefined, ` ${firstLine(r.line).replace(/\.$/, '')} `), el('span', 'small', `· ${r.status} · ${r.by} · ${when(r.at)}`));
    box.append(row);
  }
  return box;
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
  pick.append(new Option('Not set', ''));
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

// Marking your own comment Decided asks why it won and what was ruled out, in the same gesture; both are optional
// and go into the comment itself as "Because:" and "Not taken:", so they survive without the app.
function whyForm(item: Stated): HTMLElement {
  const form = el('div', 'compose');
  const reason = el('input'); reason.placeholder = 'Because… (why this option won, optional)';
  const notTaken = el('input'); notTaken.placeholder = 'Not taken: … (the options ruled out, optional)';
  const save = el('button', 'button primary', 'Mark as Decided'); save.type = 'button';
  const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', () => form.remove());
  save.addEventListener('click', async () => {
    if (!discussion) return;
    if (demo()) {
      const c = discussion.comments.find((x) => x.id === item.id);
      if (c) {
        const clause = (name: string, value: string): string => (value.trim() ? ` ${name}: ${value.trim().replace(/\.$/, '')}.` : '');
        c.markdown = `**Decided:** ${withoutReason(c.markdown.replace(/^\*\*[^*]+\*\*\s*/, ''))}${clause('Because', reason.value)}${clause('Not taken', notTaken.value)}`;
      }
      render(); return;
    }
    const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: 'Decided', reason: reason.value, notTaken: notTaken.value })) as { error?: string };
    if (result?.error) { form.append(el('span', 'error', result.error)); return; }
    await reload();
  });
  const actionsRow = el('div', 'compose-actions'); actionsRow.append(save, cancel);
  form.append(label('Why did this win?', 'small'), reason, notTaken, actionsRow);
  return form;
}

// Touches: the decision's own pick of the affected issues it changes, as toggles over Affected work. Nothing is pre-ticked.
function touchesLine(item: Stated): HTMLElement {
  const line = el('div', 'touches');
  const touches = discussion?.overlay.touches?.[item.id];
  const picked = new Set(touches?.keys ?? []);
  const pickedPages = new Map((touches?.pages ?? []).map((p) => [p.id, p]));
  line.append(el('span', 'small', picked.size || pickedPages.size ? 'Touches' : 'Touches: nothing picked yet'));
  const save = (): void => void touch(item.id, [...picked], [...pickedPages.values()]);
  for (const key of related.keys()) {
    const toggle = el('button', `chip${picked.has(key) ? ' chip-on' : ''}`, key);
    toggle.type = 'button';
    toggle.title = picked.has(key) ? `${key} is picked as affected by this decision` : `Pick ${key} as affected by this decision`;
    toggle.addEventListener('click', () => { if (picked.has(key)) picked.delete(key); else picked.add(key); save(); });
    line.append(toggle);
  }
  // Linked Confluence pages can be picked too: the page is told once, and Policy review lists the decision there.
  for (const page of pages.filter((p) => p.id)) {
    const id = page.id as string;
    const toggle = el('button', `chip${pickedPages.has(id) ? ' chip-on' : ''}`, page.title);
    toggle.type = 'button';
    toggle.title = pickedPages.has(id) ? 'This page is picked as touched; it was told once' : 'Pick this page as touched: it gets a comment naming the decision';
    toggle.addEventListener('click', () => { if (pickedPages.has(id)) pickedPages.delete(id); else pickedPages.set(id, { id, title: page.title, url: page.url }); save(); });
    line.append(toggle);
  }
  if (!related.size && !pages.some((p) => p.id)) line.append(el('span', 'small', 'no linked or named issues or pages yet'));
  return line;
}

// Source: where the decision was made when that was elsewhere (Slack, a meeting), as a link a person pasted.
function sourceLine(item: Stated): HTMLElement {
  const line = el('p', 'small source');
  const src = discussion?.overlay.sources?.[item.id];
  if (src) {
    let host = src.url; try { host = new URL(src.url).hostname.replace(/^www\./, ''); } catch { /* shown as typed */ }
    const a = el('a', undefined, `Made in ${host} ↗`);
    a.href = src.url; a.target = '_blank'; a.rel = 'noopener';
    line.append(a, document.createTextNode(` · link added by ${src.by}`));
    return line;
  }
  const add = el('button', 'link', 'Decided elsewhere? Add the Slack or meeting link…');
  add.type = 'button';
  add.addEventListener('click', () => {
    const input = el('input'); input.type = 'url'; input.placeholder = 'https://…';
    const save = el('button', 'button', 'Save'); save.type = 'button';
    save.addEventListener('click', () => void setSource(item.id, input.value.trim()));
    line.replaceChildren(input, save);
  });
  line.append(add);
  return line;
}

// Carry this forward: the decision as its title, the question it settles, what was ruled out, and the original wording.
function decidedCard(item: Stated & { settles: Stated | null }, states: States): HTMLElement {
  const card = el('article', 'card card-decided');
  card.append(cardHead('Decided', item, 'decided'));
  card.append(el('h3', 'card-title', firstLine(withoutReason(item.text)).replace(/\.$/, '')));
  const why = reasonOf(item.text);
  if (why) { const line = el('p', 'why'); line.append(el('span', 'small', 'Because'), document.createTextNode(` ${why}`)); card.append(line); }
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
  card.append(touchesLine(item), sourceLine(item));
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
    const blockers = [...related.values()].filter((r) => BLOCKING.test(r.link ?? ''));
    const row = el('li', 'tl tl-next');
    row.append(el('span', 'tl-mark', '◷'), el('p', 'tl-text', `Next: ${firstLine(states.next.text).replace(/\.$/, '')}`));
    const owner = decisionOwner(states.next)?.name ?? states.next.author; // the Owner pick wins over who typed it
    row.append(el('p', 'small', blockers.length ? `Blocked in Jira by ${blockers.map((b) => b.key).join(', ')} · ${owner} owns it` : `${owner} owns it`));
    list.append(row);
  }
  card.append(list);
  return card;
}

// Every issue this discussion names, with the role the naming comment gives it.
const ROLE: Record<State, string> = { next: 'Prerequisite for the next step', blocked: 'Blocker in this discussion', decided: 'Named in a decision', open: 'Named in a question', done: 'Named in a report', concluded: 'Named in the conclusion' };
function mentionedKeys(states: States): { key: string; by: Stated }[] {
  const seen = new Map<string, Stated>();
  const stated: Stated[] = [...(states.next ? [states.next] : []), ...states.blocked, ...states.decided, ...states.open, ...states.done, ...states.concluded];
  for (const item of stated) for (const key of keysIn(item.text)) if (!seen.has(key)) seen.set(key, item);
  return [...seen].map(([key, by]) => ({ key, by }));
}

// Affected work: every issue Jira links to this one and every issue the stated comments name, with why it matters,
// who owns it, and where it stands. A judge or a teammate acts from here instead of opening each one.
// Stale dependents: the decision that says it touches this issue is newer than the issue's last update, so it needs
// review by its owner, until it is updated in Jira or someone confirms it unaffected with a reason. Three roles are
// named apart: who owns the decision, who recorded it, and who owns the dependent issue.
const textarea = (value: string, placeholder: string, rows = 3): HTMLTextAreaElement => { const t = el('textarea'); t.value = value; t.placeholder = placeholder; t.rows = rows; return t; };
function staleness(issue: Related, decision: Stated | null): HTMLElement[] {
  if (!discussion || !decision) return [];
  const review = discussion.overlay.reviews?.[issue.key];
  if (review?.sourceId === decision.id) return [el('p', 'small reviewed', `✓ Unaffected by the decision of ${when(decision.created)} · ${review.by}, ${when(review.at)}${review.reason ? ` · “${review.reason}”` : ''}`)];
  if (!needsReview(decision, issue, review)) return [];
  const flag = el('div', 'stale');
  const head = el('p', 'stale-head');
  head.append(lozenge('Needs review', 'warn'), el('span', 'small', `decision of ${when(decision.created)}`));
  // The decision itself, so the reviewer sees what changed without leaving the card.
  const quote = el('q', 'stale-quote', firstLine(withoutReason(decision.text)));
  const why = el('p', 'small', `${issue.key} was last updated ${when(issue.updated ?? decision.created)}, before this decision.`);
  // One name, all its roles: "Arjun (recorded it, owns PAY-431)" rather than Arjun twice.
  const owner = decisionOwner(decision);
  const byName = new Map<string, string[]>();
  const add = (name: string, role: string): void => { byName.set(name, [...(byName.get(name) ?? []), role]); };
  if (owner && owner.name !== decision.author) { add(owner.name, 'owns the decision'); add(decision.author, 'recorded it'); }
  else add(decision.author, owner ? 'owns the decision' : 'recorded it, owner not set');
  if (issue.owner) add(issue.owner, `owns ${issue.key}`);
  const roles = [...byName].map(([name, rs]) => `${name} (${rs.join(', ')})`);
  const names = [...byName.keys()].join(' and ');
  const row = el('div', 'stale-actions');
  const form = el('div', 'compose');
  form.hidden = true;
  const note = el('p', 'small');
  const cancel = (): void => { form.hidden = true; form.replaceChildren(); };
  const buttons = (primary: HTMLButtonElement): HTMLElement => { const r = el('div', 'compose-actions'); const c = el('button', 'link', 'Cancel'); c.type = 'button'; c.addEventListener('click', cancel); r.append(primary, c); return r; };
  const confirm = el('button', 'button', 'Unaffected ✓');
  confirm.type = 'button';
  confirm.addEventListener('click', () => {
    const reason = textarea('', `Why ${issue.key} is unaffected, in one line`, 2);
    const save = el('button', 'button', 'Save'); save.type = 'button';
    save.addEventListener('click', () => void confirmUnaffected(issue.key, decision.id, reason.value.trim()));
    form.replaceChildren(label(`Mark ${issue.key} unaffected`, 'small'), reason, buttons(save));
    form.hidden = false;
  });
  const ask = el('button', 'button', `Ask ${names}`);
  ask.type = 'button';
  ask.addEventListener('click', () => {
    const message = textarea(`The decision of ${when(decision.created)} on ${issueKey} is newer than ${issue.key}’s last update. Does ${issue.key} need changing, or is it unaffected?`, 'Your question, in your words');
    const post = el('button', 'button', `Post on ${issue.key}`); post.type = 'button';
    post.addEventListener('click', () => { void askOwner(issue.key, decision.id, issue.ownerId, note, names, message.value); cancel(); });
    form.replaceChildren(label(`Comment to post on ${issue.key}`, 'small'), message, el('p', 'small', `Mentions ${roles.join(', ')} · the decision is quoted under it`), buttons(post));
    form.hidden = false;
  });
  row.append(confirm, ask);
  flag.append(head, quote, why, row, form, note);
  return [flag];
}

// Only issues Jira returned are listed: a named key Jira does not know (a typo, a hash that looks like a key) is dropped.
function relatedCard(mentions: { key: string; by: Stated }[], states: States): HTMLElement {
  const card = el('aside', 'side');
  card.append(el('h3', 'side-title', 'Affected work'), el('p', 'small side-sub', 'Linked in Jira or named here · each checked against the decision that picked it'));
  const byKey = new Map(mentions.map((m) => [m.key, m.by]));
  for (const issue of related.values()) {
    const by = byKey.get(issue.key);
    const block = el('div', 'rel');
    block.append(label(by ? ROLE[by.state ?? 'open'] : `${issue.link ?? 'linked'} · from Jira`));
    const head = el('p', 'rel-key');
    head.append(el('b', 'key', issue.key), lozenge(issue.status, issue.category ?? 'neutral'));
    if (issue.summary) head.append(el('span', 'small', issue.summary));
    block.append(head);
    if (by) block.append(el('p', 'rel-text', `${by.author} ${by.state === 'next' ? 'says the next step follows this issue' : by.state === 'blocked' ? 'reports this issue as the blocker' : 'names it'}. ${byline(by)}`));
    const owner = el('p', 'rel-owner');
    if (issue.owner) owner.append(avatar(issue.owner), document.createTextNode(`${issue.owner} owns ${issue.key}`));
    else owner.append(el('span', 'small', `${issue.key} is unassigned`));
    block.append(owner);
    const decision = discussion ? (decisionFor(states, discussion.overlay, issue.key) as Stated | null) : null;
    block.append(...staleness(issue, decision));
    if (!decision) block.append(el('p', 'small muted', 'No decision picks this issue yet'));
    card.append(block);
  }
  for (const page of pages) {
    const block = el('div', 'rel');
    block.append(label(`${page.relationship ?? 'linked'} · ${page.app ?? 'page'} · from Jira`));
    const head = el('p', 'rel-key');
    const a = el('a', 'key', page.title); a.href = page.url; a.target = '_blank'; a.rel = 'noopener';
    head.append(a);
    block.append(head, el('p', 'small muted', 'Linked from this issue. Whether it reflects the decision is for its owner to say; the app does not read it.'));
    card.append(block);
  }
  return card;
}

// The first-run strip on an unmarked thread: the three labels, one example, and where Mark as lives. Dismissed once
// per browser; nothing is inferred from the thread to fill it.
const HOWTO_KEY = 'petal-howto-dismissed';
function howTo(): HTMLElement {
  const strip = el('div', 'howto');
  let dismissed = false; try { dismissed = localStorage.getItem(HOWTO_KEY) === '1'; } catch { dismissed = false; }
  if (dismissed) { strip.append(el('p', 'small muted', 'Nothing is marked yet. Mark your own comment, or tag someone else’s, and this view reorganises around it.')); return strip; }
  strip.append(el('p', 'label', 'How this thread becomes a working context'));
  const ex = el('p', 'howto-example');
  ex.append(el('b', undefined, 'Decided:'), document.createTextNode(' hold refunds 7 days. '), el('b', undefined, 'Because:'), document.createTextNode(' chargebacks land inside the hold. '), el('b', undefined, 'Not taken:'), document.createTextNode(' a 3-day hold.'));
  strip.append(el('p', 'small', 'Start a comment with Decided:, Next:, Open:, Blocked: or Done: and it becomes a card here. Because and Not taken go into the comment itself, so they survive without the app.'), ex, el('p', 'small', 'Already written? Use Mark as on your own comment, or Tag as on someone else’s. The tag shows who placed it. Nothing is guessed.'));
  const got = el('button', 'link', 'Got it'); got.type = 'button';
  got.addEventListener('click', () => { try { localStorage.setItem(HOWTO_KEY, '1'); } catch { /* private mode */ } render(); });
  strip.append(got);
  return strip;
}

// Nothing marked yet: most real threads arrive like this. The latest word from each person, with the issues it names,
// is still worth reading, and Mark as or Tag as sits on each card so the first state is one click away.
function unlabelled(states: States): HTMLElement[] {
  const latest = new Map<string, Comment>();
  for (const c of discussion?.comments ?? []) latest.set(c.author, c);
  const people = [...latest.values()].sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  const parts: HTMLElement[] = [section('Latest from each person', people.length)];
  if (states.total) parts.push(howTo());
  for (const c of people) {
    const item: Stated = { ...c, state: null, text: c.markdown.replace(/\*\*/g, ''), taggedBy: null };
    const card = el('article', 'card card-plain');
    const head = el('div', 'card-head');
    head.append(avatar(c.author), el('b', undefined, c.author), el('span', 'date', when(c.created)));
    card.append(head, el('p', 'card-text', firstLine(item.text)));
    const keys = keysIn(item.text).filter((k) => related.has(k));
    if (keys.length) card.append(el('p', 'small', `Names ${keys.join(', ')}`));
    card.append(actions(item, states));
    parts.push(card);
  }
  return parts;
}

// ---- Focus: one person's Today / Tomorrow / Later across issues, placed by hand. On a new day Tomorrow rolls into
// Today and the person is asked once: review it, or continue with it. Nothing is suggested or inferred.
const todayStr = (): string => { const d = new Date(); const two = (n: number): string => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
function focusItems(states: States): FocusItem[] {
  const items: FocusItem[] = [];
  const ref = (id: string): string => `${issueKey}|${id}`;
  if (states.next) items.push({ ref: ref(`next:${states.next.id}`), issueKey, kind: 'Next', text: firstLine(states.next.text), who: states.next.author, lz: 'next' });
  for (const o of states.open) items.push({ ref: ref(`open:${o.id}`), issueKey, kind: 'Open question', text: firstLine(o.text), who: o.author, lz: 'open' });
  for (const b of states.blocked) items.push({ ref: ref(`blocked:${b.id}`), issueKey, kind: 'Blocked', text: firstLine(b.text), who: b.author, lz: 'blocked' });
  for (const issue of related.values()) {
    const decision = discussion ? (decisionFor(states, discussion.overlay, issue.key) as Stated | null) : null;
    if (decision && needsReview(decision, issue, discussion?.overlay.reviews?.[issue.key])) items.push({ ref: ref(`dep:${issue.key}`), issueKey, kind: 'Needs review', text: `${issue.key} · ${issue.summary}`, who: issue.owner ?? 'unassigned', lz: 'warn' });
  }
  return items;
}
const focusOf = (): Focus => discussion?.focus ?? { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } };
// Ask at the start of a day only when there is something to ask about; never on a first visit with nothing placed.
const shouldAsk = (f: Focus): boolean => f.date !== todayStr() && f.askDaily !== false && f.lanes.today.length + f.lanes.tomorrow.length > 0;
async function saveFocus(focus: Focus): Promise<void> {
  if (!discussion) return;
  discussion.focus = focus;
  if (!demo()) { const result = (await invoke('focus', { focus })) as { focus: Focus }; discussion.focus = result.focus; }
  render();
}
function placeFocus(item: FocusItem, lane: Lane | null, before: string | null): Promise<void> {
  const f = focusOf();
  const lanes: Lanes = { today: [], tomorrow: [], later: [] };
  for (const k of ['today', 'tomorrow', 'later'] as Lane[]) lanes[k] = f.lanes[k].filter((x) => x.ref !== item.ref);
  if (lane) { const list = lanes[lane]; const at = before ? list.findIndex((x) => x.ref === before) : -1; if (at >= 0) list.splice(at, 0, item); else list.push(item); }
  return saveFocus({ ...f, lanes });
}
// A new day: Tomorrow becomes Today, Later stays. The person then reviews or continues.
function rolled(f: Focus): Focus {
  return { ...f, date: todayStr(), lanes: { today: [...f.lanes.today, ...f.lanes.tomorrow], tomorrow: [], later: f.lanes.later } };
}
let dragging: FocusItem | string | null = null;
function dragSource(node: HTMLElement, payload: FocusItem | string): void {
  node.draggable = true;
  node.addEventListener('dragstart', (e) => { dragging = payload; node.classList.add('dragging'); e.dataTransfer?.setData('text/plain', typeof payload === 'string' ? payload : payload.ref); });
  node.addEventListener('dragend', () => { dragging = null; node.classList.remove('dragging'); });
}
function dropTarget(node: HTMLElement, onDrop: (payload: FocusItem | string) => void): void {
  node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('over'); });
  node.addEventListener('dragleave', () => node.classList.remove('over'));
  node.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); node.classList.remove('over'); if (dragging !== null) onDrop(dragging); });
}
function focusCard(item: FocusItem, lane: Lane | null): HTMLElement {
  const c = el('div', 'focus-item');
  const top = el('p', 'focus-top');
  top.append(lozenge(item.kind, item.lz), el('b', 'key', item.issueKey), el('span', 'small', item.who));
  c.append(top, el('p', 'focus-text', item.text));
  const pick = el('select', 'pick pick-lane');
  for (const [v, t] of [['', 'Not placed'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['later', 'Later']] as const) pick.append(new Option(t, v, false, (lane ?? '') === v));
  pick.addEventListener('change', () => void placeFocus(item, (pick.value || null) as Lane | null, null));
  c.append(pick);
  dragSource(c, item);
  dropTarget(c, (p) => { if (typeof p !== 'string' && p.ref !== item.ref) void placeFocus(p, lane, item.ref); });
  return c;
}
function laneColumn(lane: Lane, title: string, items: FocusItem[]): HTMLElement {
  const col = el('div', `lane lane-${lane}`);
  col.append(el('p', 'label', title));
  for (const item of items) col.append(focusCard(item, lane));
  if (!items.length) col.append(el('p', 'small lane-empty', 'Drop here'));
  dropTarget(col, (p) => { if (typeof p !== 'string') void placeFocus(p, lane, null); });
  return col;
}
// The tray of states not yet placed: this issue's on the panel, your issues' on the My focus page.
function tray(title: string, items: FocusItem[]): HTMLElement {
  const box = el('div', 'tray');
  box.append(el('p', 'label', `${title} · ${items.length}`));
  const list = el('div', 'tray-list');
  for (const item of items) list.append(focusCard(item, null));
  box.append(list);
  dropTarget(box, (p) => { if (typeof p !== 'string') void placeFocus(p, null, null); });
  return box;
}
function mineTray(f: Focus): HTMLElement | null {
  const placed = new Set([...f.lanes.today, ...f.lanes.tomorrow, ...f.lanes.later].map((i) => i.ref));
  const rest = (discussion?.candidates ?? []).filter((i) => !placed.has(i.ref));
  return focusOnly && rest.length ? tray('From your issues, not placed', rest) : null;
}
function focusBox(states: States): HTMLElement {
  const f = focusOf();
  const box = el('section', 'focus');
  const head = el('div', 'section-head');
  const me = discussion?.me.displayName ?? 'you';
  if (f.date !== todayStr() && !shouldAsk(f)) { void saveFocus({ ...rolled(f), expanded: f.expanded }); }
  if (f.date !== todayStr()) { head.append(el('h2', undefined, 'Today'), el('span', 'small', 'waiting for your start-of-day choice')); box.append(head); return box; }
  // 2. Continue mode: just Today, compact, one click to edit.
  if (!f.expanded) {
    head.append(el('h2', undefined, 'Today'), el('span', 'small', `${f.lanes.today.length} item${f.lanes.today.length === 1 ? '' : 's'} · ${me}`));
    const edit = el('button', 'link', 'Edit focus'); edit.type = 'button';
    edit.addEventListener('click', () => void saveFocus({ ...f, expanded: true }));
    head.append(edit);
    const row = el('div', 'today-row');
    for (const item of f.lanes.today) { const chip = el('span', 'today-chip'); chip.append(lozenge(item.kind, item.lz), el('b', 'key', item.issueKey), document.createTextNode(` ${item.text}`)); row.append(chip); }
    if (!f.lanes.today.length) row.append(el('span', 'small', 'Nothing placed for today'));
    box.append(head, row);
    const mine = mineTray(f); if (mine) box.append(mine);
    return box;
  }
  // 3. Review mode: three lanes and the tray of this issue's candidates.
  head.append(el('h2', undefined, 'Your focus'), el('span', 'small', `${me} only · drag, or pick a day`));
  const done = el('button', 'link', 'Done'); done.type = 'button';
  done.addEventListener('click', () => void saveFocus({ ...f, expanded: false }));
  if (f.askDaily === false) { const on = el('button', 'link', 'Ask me at the start of the day again'); on.type = 'button'; on.addEventListener('click', () => void saveFocus({ ...f, askDaily: true })); head.append(on); }
  head.append(done);
  const lanes = el('div', 'lanes');
  lanes.append(laneColumn('today', 'Today', f.lanes.today), laneColumn('tomorrow', 'Tomorrow', f.lanes.tomorrow), laneColumn('later', 'Later', f.lanes.later));
  box.append(head, lanes);
  const placed = new Set([...f.lanes.today, ...f.lanes.tomorrow, ...f.lanes.later].map((i) => i.ref));
  const rest = focusItems(states).filter((i) => !placed.has(i.ref));
  if (rest.length) box.append(tray(`On ${issueKey}, not placed`, rest));
  const mine = mineTray(f); if (mine) box.append(mine);
  return box;
}

// ---- Start of day: the first landing of a new day opens a modal. Inside Jira it is a real modal from the Forge
// bridge, loading this same resource with focusModal in its context; in the demo it is an overlay over the panel.
let modalMode: 'prompt' | 'lanes' = 'prompt';
let inModal = false;
const modalPayload = (): Record<string, unknown> => ({ focusModal: true, issueKey, projectKey });
async function openDayModal(): Promise<void> {
  const b = (bridge ??= (await import('@forge/bridge')) as unknown as Bridge);
  await new b.Modal({ resource: 'panel', size: 'large', context: modalPayload(), onClose: async () => { await reload(); const f = focusOf(); if (f.date !== todayStr()) await saveFocus({ ...rolled(f), expanded: false }); } }).open();
}
async function closeDayModal(): Promise<void> {
  if (inModal && !demo()) { await (bridge as Bridge).view.close(); return; }
  modalMode = 'prompt';
  render();
}
function dayModalContent(states: States): HTMLElement {
  const f = focusOf();
  const me = discussion?.me.displayName ?? 'you';
  const wrap = el('div', 'modal-body');
  if (modalMode === 'prompt') {
    const carried = f.lanes.tomorrow.length;
    const count = f.lanes.today.length + carried;
    wrap.append(el('p', 'label', `Start of day · ${me}`));
    wrap.append(el('h2', 'modal-title', count ? `${count} item${count === 1 ? '' : 's'} in your focus for today` : 'Nothing in your focus yet'));
    wrap.append(el('p', 'modal-text', count ? `${carried ? `${carried} carried over from Tomorrow. ` : ''}Review the list, or continue with it as it is?` : 'Place what you will work on today, or continue without a list.'));
    wrap.append(waitingLane(waiting)); // what waits on you comes before what you placed
    const preview = el('div', 'today-row');
    for (const item of [...f.lanes.today, ...f.lanes.tomorrow]) { const chip = el('span', 'today-chip'); chip.append(lozenge(item.kind, item.lz), el('b', 'key', item.issueKey), document.createTextNode(` ${item.text}`)); preview.append(chip); }
    if (count) wrap.append(preview);
    const row = el('div', 'compose-actions');
    const review = el('button', 'button primary', count ? 'Review today’s focus' : 'Place items'); review.type = 'button';
    review.addEventListener('click', () => { modalMode = 'lanes'; void saveFocus({ ...rolled(f), expanded: true }); });
    const keep = el('button', 'button', count ? 'Continue with it' : 'Continue without'); keep.type = 'button';
    keep.addEventListener('click', () => { void saveFocus({ ...rolled(f), expanded: false }).then(closeDayModal); });
    row.append(review, keep);
    const off = el('button', 'link', 'Don’t ask me at the start of the day'); off.type = 'button';
    off.addEventListener('click', () => { void saveFocus({ ...rolled(f), expanded: false, askDaily: false }).then(closeDayModal); });
    row.append(off);
    wrap.append(row);
    return wrap;
  }
  wrap.append(el('p', 'label', `Today’s focus · ${me}`));
  const lanes = el('div', 'lanes');
  lanes.append(laneColumn('today', 'Today', f.lanes.today), laneColumn('tomorrow', 'Tomorrow', f.lanes.tomorrow), laneColumn('later', 'Later', f.lanes.later));
  wrap.append(lanes);
  const placed = new Set([...f.lanes.today, ...f.lanes.tomorrow, ...f.lanes.later].map((i) => i.ref));
  const rest = issueKey ? focusItems(states).filter((i) => !placed.has(i.ref)) : [];
  if (rest.length) {
    const tray = el('div', 'tray');
    tray.append(el('p', 'label', `On ${issueKey}, not placed · ${rest.length}`));
    const list = el('div', 'tray-list');
    for (const item of rest) list.append(focusCard(item, null));
    tray.append(list);
    dropTarget(tray, (p) => { if (typeof p !== 'string') void placeFocus(p, null, null); });
    wrap.append(tray);
  }
  const done = el('button', 'button primary', 'Done for today'); done.type = 'button';
  done.addEventListener('click', () => { void saveFocus({ ...focusOf(), expanded: false }).then(closeDayModal); });
  const row = el('div', 'compose-actions'); row.append(done);
  wrap.append(row);
  return wrap;
}
function dayOverlay(states: States): HTMLElement {
  const backdrop = el('div', 'modal-backdrop');
  const box = el('div', 'modal');
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  box.append(dayModalContent(states));
  backdrop.append(box);
  return backdrop;
}

// ---- Drag to mark: drop a comment from the thread onto a state; your own gets Mark as, anyone else's gets Tag as.
async function markByDrop(commentId: string, state: State): Promise<void> {
  if (!discussion) return;
  const c = discussion.comments.find((x) => x.id === commentId);
  if (!c) return;
  const mine = c.authorId === discussion.me.accountId;
  if (demo()) {
    if (mine) c.markdown = `**${STATE_WORDS[state]}:** ${c.markdown.replace(/^\*\*[^*]+\*\*\s*/, '')}`;
    else discussion.overlay.tags[commentId] = { label: state, by: discussion.me.displayName, at: new Date().toISOString() };
    render(); return;
  }
  if (mine) { await invoke('markOwn', { issueKey, commentId, label: STATE_WORDS[state] }); await reload(); return; }
  const result = (await invoke('tag', { issueKey, commentId, label: state })) as { overlay: Overlay };
  discussion.overlay = result.overlay;
  render();
}
function dropBar(): HTMLElement {
  const bar = el('div', 'dropbar');
  bar.append(el('span', 'small', 'Drag a comment onto a state:'));
  for (const state of ALL_STATES) {
    const t = el('span', `drop lozenge lz-${state}`, STATE_WORDS[state]);
    dropTarget(t, (p) => { if (typeof p === 'string') void markByDrop(p, state); });
    bar.append(t);
  }
  return bar;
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
  wrap.append(head, dropBar());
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
    dragSource(row, c.id);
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

let siteUrl = ''; // https://site.atlassian.net, for the links in Slack posts
// Channels, two halves. Site half (admin page only): the Slack and Teams webhooks and the Slack signing secret.
// Person half (board / My focus): link my Slack with the code Slack gave me. Nothing about who-is-who is inferred.
interface ChannelSettings { slack: boolean; teams: boolean; signing: boolean; inbound: string | null; slackUserId: string | null; suggested?: { slackUserId: string; from: string } | null }
const field = (placeholder: string, type = 'url'): HTMLInputElement => { const i = el('input'); i.type = type; i.placeholder = placeholder; i.autocomplete = 'off'; return i; };
const linkButton = (text: string, onClick: () => void): HTMLButtonElement => { const b = el('button', 'link', text); b.type = 'button'; b.addEventListener('click', onClick); return b; };
function channelsAdmin(): HTMLElement {
  const block = el('div', 'card slack');
  block.append(el('p', 'label', 'Channels · site'));
  const status = el('p', 'small', demo() ? 'Slack connected · Teams connected.' : 'Checking…');
  const slack = field('Slack incoming webhook · https://hooks.slack.com/services/…');
  const teams = field('Teams workflow webhook · https://….webhook.office.com/…');
  const signing = field('Slack signing secret, for the way back in', 'password');
  const inbound = el('p', 'small muted', '');
  const show = (s: ChannelSettings): void => {
    status.textContent = `${s.slack ? 'Slack connected' : 'Slack not connected'} · ${s.teams ? 'Teams connected' : 'Teams not connected'} · ${s.signing ? 'signing secret set' : 'no signing secret, so nothing comes back in'}.`;
    inbound.textContent = s.inbound ? `One Slack app serves both apps. Paste this URL as the /decided slash command's request URL: ${s.inbound} · Policy review's URL goes under Interactivity, and the same signing secret is saved on both admin pages.` : '';
  };
  const refresh = async (): Promise<void> => { if (!demo()) show((await invoke('channelSettings')) as ChannelSettings); };
  const save = linkButton('Save', async () => {
    if (demo()) { status.textContent = 'Saved.'; return; }
    const payload: Record<string, unknown> = { siteUrl };
    if (slack.value.trim()) payload.slackUrl = slack.value.trim();
    if (teams.value.trim()) payload.teamsUrl = teams.value.trim();
    if (signing.value.trim()) payload.signingSecret = signing.value.trim();
    if (Object.keys(payload).length === 1) return;
    const r = (await invoke('channelSet', payload)) as { error?: string; delivered?: { slack?: boolean; teams?: boolean } };
    if (r.error) { status.textContent = r.error; return; }
    const failed = Object.entries(r.delivered ?? {}).filter(([, ok]) => !ok).map(([k]) => k);
    if (failed.length) { status.textContent = `Saved, but the test post to ${failed.join(' and ')} failed. Check the URL.`; return; }
    slack.value = teams.value = signing.value = '';
    await refresh();
  });
  const disconnect = linkButton('Disconnect all', async () => { if (demo()) return; await invoke('channelSet', { slackUrl: '', teamsUrl: '', signingSecret: '' }); await refresh(); });
  const row = el('div', 'row'); row.append(save, disconnect);
  block.append(status, slack, teams, signing, row, inbound, el('p', 'small muted', 'Out: every state mark, check-with-owner and confirmation posts one line to Slack and Teams. In: /decided KAN-9 … from Slack records a Decided in the sender’s name.'), el('p', 'small muted', 'The signing secret is kept per Forge app, so it is pasted here and on Policy review’s settings page. There is no shared store between two apps for a secret.'));
  void refresh();
  return block;
}
function channelsMine(): HTMLElement {
  const block = el('div', 'card slack');
  block.append(el('p', 'label', 'Channels'));
  const status = el('p', 'small', demo() ? 'Slack connected · Teams connected · you are linked as U02ABCDEF.' : 'Checking…');
  const code = field('Pairing code from Slack, or your member ID', 'text');
  const found = el('p', 'small'); found.hidden = true;
  const show = (s: ChannelSettings): void => {
    status.textContent = `${s.slackUserId ? `You are linked as ${s.slackUserId}` : 'Your Slack is not linked'} · site webhooks: Slack ${s.slack ? 'set' : 'not set'}, Teams ${s.teams ? 'set' : 'not set'} (an admin's, under Apps → Petal for Jira channels).`;
    found.replaceChildren(); found.hidden = !s.suggested;
    if (s.suggested) {
      const use = el('button', 'link', 'Use it'); use.type = 'button';
      const id = s.suggested.slackUserId;
      use.addEventListener('click', () => { void (async () => { const r = (await invoke('pairSlack', { slackUserId: id })) as { error?: string }; if (r.error) status.textContent = r.error; await refresh(); })(); });
      found.append(document.createTextNode(`Found your Slack link from ${s.suggested.from}: ${id} · `), use);
    }
  };
  const refresh = async (): Promise<void> => { if (!demo()) show((await invoke('channelSettings')) as ChannelSettings); };
  const link = linkButton('Link', async () => {
    if (demo()) { status.textContent = 'Linked.'; return; }
    if (!code.value.trim()) return;
    const r = (await invoke('pairSlack', { slackUserId: code.value.trim() })) as { error?: string; replayed?: string };
    if (r.error) { status.textContent = r.error; return; }
    code.value = '';
    await refresh();
    if (r.replayed) status.textContent = `${r.replayed} ${status.textContent}`;
  });
  const unlink = linkButton('Unlink me', async () => { if (demo()) return; await invoke('pairSlack', { slackUserId: '' }); await refresh(); });
  const row = el('div', 'row'); row.append(link, unlink);
  block.append(status, found, code, row, el('p', 'small muted', 'In Slack: /decided KAN-9 what was decided. Because: why. Not taken: the other option. The first time it answers with a 6-character code; type it here and that decision is recorded. Already linked in Policy review? Paste the same member ID. Nothing is matched by name or email.'));
  void refresh();
  return block;
}

// A policy page that names this issue changed: Policy review wrote the flag at merge. The issue's owner answers it.
// The flag's two generations read as one record here; a flag without a state is a published one.
const flagView = (f: PolicyFlag): { state: PolicyState; pageTitle: string; proposal: string; by: string; change: { newText: string; oldText: string | null; more: number } | null } => ({
  state: f.state ?? 'published',
  pageTitle: f.pageTitle ?? f.title,
  proposal: f.pageTitle ? f.title : (f.proposal ?? ''),
  by: f.mergedBy ?? f.by ?? '',
  change: f.change ?? (f.newText ? { newText: f.newText, oldText: f.oldText ?? null, more: f.more ?? 0 } : null),
});
function policyCard(flags: PolicyFlag[]): HTMLElement {
  const card = el('article', 'card policy-flag');
  let askable = false; // the footer explains the two answers only when a flag still offers them
  for (const f of flags.slice(-3).reverse()) {
    const v = flagView(f);
    const item = el('div', 'policy-item');
    const pageLink = (text: string): HTMLAnchorElement => { const a = el('a', 'key', text); a.href = `${siteUrl}/wiki/pages/viewpage.action?pageId=${f.pageId}`; a.target = '_blank'; a.rel = 'noopener'; return a; };
    if (v.state === 'cancelled') {
      item.append(el('p', 'small muted', `Scheduled publish of “${v.pageTitle}” version ${f.version} was cancelled`));
      card.append(item); continue;
    }
    const p = el('p', 'card-text');
    if (v.state === 'scheduled') {
      item.append(label(`Page change approved · publishes ${onDate(f.effectiveDate!)}`, 'label'));
      p.append(pageLink(`“${v.pageTitle}” will be version ${f.version} on ${onDate(f.effectiveDate!)}`), document.createTextNode(` · approved · ${v.proposal}`));
    } else {
      item.append(label('Page changed', 'label'));
      p.append(pageLink(`“${v.pageTitle}” is now version ${f.version}`), document.createTextNode(` · ${v.proposal}${f.effectiveDate ? ` · effective ${onDate(f.effectiveDate)}` : ''} · merged by ${v.by} · ${when(f.at)}`));
    }
    item.append(p);
    // The sentence that changed, quoted here, so nobody opens the page to hunt for it.
    if (v.change) { const q = el('p', 'before-quote'); q.append(el('q', undefined, v.change.newText), document.createTextNode(`${v.change.oldText ? ` · was: ${v.change.oldText}` : ''}${v.change.more > 0 ? ` · +${v.change.more} more on the page` : ''}`)); item.append(q); }
    if (f.reason) { const why = el('p', 'why'); why.append(el('span', 'small', 'Why'), document.createTextNode(` ${f.reason}`)); item.append(why); }
    if (f.confirmedBy) item.append(el('p', 'small', `Still complies · confirmed by ${f.confirmedBy} · ${when(f.confirmedAt ?? f.at)}`));
    else if (f.changedBy) item.append(el('p', 'small', `Something changes · decided by ${f.changedBy} · ${when(f.changedAt ?? f.at)} · see the Decided card`));
    else {
      askable = true;
      const row = el('div', 'card-actions'); row.style.opacity = '1';
      const form = el('div', 'compose'); form.style.display = 'none'; // the class sets display, so hidden alone would lose
      const text = textarea('', 'What changes on this issue, in one line', 2);
      const save = el('button', 'button primary', 'Record as Decided'); save.type = 'button';
      save.addEventListener('click', () => void policyChanges(f, text.value.trim()));
      const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', () => { form.style.display = 'none'; });
      const actionsRow = el('div', 'compose-actions'); actionsRow.append(save, cancel);
      form.append(text, actionsRow);
      row.append(linkButton('Still complies', () => void policyComplies(f)), linkButton('Something changes', () => { form.style.display = ''; text.focus(); }));
      if (v.state === 'scheduled') row.append(el('span', 'small', `Confirm before ${onDate(f.effectiveDate!)}`));
      item.append(row, form);
    }
    card.append(item);
  }
  if (askable) card.append(el('p', 'small muted', 'Still complies records it on the issue and the page. Something changes writes a Decided comment in your name, with the policy version as the reason.'));
  return card;
}

function render(): void {
  if (!discussion) return;
  const states = statesOf(discussion.comments, discussion.overlay) as States;
  const parts: HTMLElement[] = [...header(states)];

  if (inModal) { panel.replaceChildren(dayModalContent(states)); return; }
  const newDay = shouldAsk(focusOf()) || modalMode === 'lanes';
  if (focusOnly) {
    const week = concludedTray(concludedWeek);
    panel.replaceChildren(el('p', 'crumbs', 'Petal for Jira'), el('h1', 'title', 'My focus'), waitingLane(waiting), focusBox(states), ...(week ? [week] : []), el('p', 'small muted', 'Placed by you on each issue’s panel, or here. Ask Rovo “What is my focus today?” anywhere it runs.'), channelsMine());
    if (newDay && demo()) panel.append(dayOverlay(states));
    return;
  }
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
    // The issue's own Next leads; the focus row sits under it unless the person has the lanes open.
    const focusFirst = focusOf().expanded || focusOnly;
    if (focusFirst) parts.push(focusBox(states));
    // A Concluded comment takes the hero; a Done issue without one asks for it first, above the Next.
    const concluded = states.concluded[states.concluded.length - 1];
    if (concluded) parts.push(concludedCard(concluded, states));
    else if (discussion.status?.category === 'done') parts.push(concludeForm());
    if (states.next && !concluded) parts.push(hero(states.next, states));
    if (discussion.policyFlags?.length) parts.push(policyCard(discussion.policyFlags));
    if (!focusFirst) parts.push(focusBox(states));
    const grid = el('div', 'grid');
    const main = el('div', 'main');
    if (states.decided.length) main.append(section('Carry this forward'), ...states.decided.map((item) => decidedCard(item, states)));
    const unresolved = [...states.open, ...states.blocked];
    if (unresolved.length) main.append(section('Still unresolved', unresolved.length), ...states.open.map((item) => openCard(item, states)), ...states.blocked.map((item) => blockedCard(item, states)));
    if (!states.decided.length && !unresolved.length) main.append(...unlabelled(states));
    const side = el('div', 'sidebar');
    const mentions = mentionedKeys(states);
    if (related.size || pages.length) side.append(relatedCard(mentions, states));
    if (states.done.length || states.next) side.append(deliveryCard(states));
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
  if (newDay && demo()) parts.push(dayOverlay(states));
  panel.replaceChildren(...parts);
}

load().catch((error: Error) => panel.replaceChildren(el('p', 'error', `Couldn’t read this issue’s comments. ${error.message} · reload the page to retry`)));
