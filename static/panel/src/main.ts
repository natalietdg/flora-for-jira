// The issue panel, as cards: Needs attention and Decided on the left, Next move and Reported complete on the right.
// At a glance reorders; Read in order shows the original comments with their labels. Nothing is hidden.
// Rule for every card: the context for the next action is already there when someone arrives, so nobody retraces the thread.
import '@fontsource-variable/newsreader/opsz.css';
import './panel.css';
import { STATE_WORDS, statesOf } from '../../../src/states.js';

type State = 'open' | 'blocked' | 'decided' | 'done' | 'next';
interface Comment { id: string; author: string; authorId: string | null; created: string; markdown: string }
interface Stated extends Comment { state: State | null; text: string; taggedBy: string | null; settles?: Stated | null }
interface Overlay { tags: Record<string, { label: State; by: string; at: string }>; settles: Record<string, string> }
interface Discussion { comments: Comment[]; overlay: Overlay; me: { accountId: string; displayName: string }; summary: string; project: string }
interface States { open: Stated[]; blocked: Stated[]; decided: (Stated & { settles: Stated | null })[]; done: Stated[]; next: Stated | null; unmarked: number; total: number }

// The bridge only works inside Jira's iframe, so it loads lazily; a preview or the seeded demo never touches it.
type Bridge = { invoke: (key: string, payload?: Record<string, unknown>) => Promise<unknown>; view: { getContext: () => Promise<unknown> } };
let bridge: Bridge | null = null;
const invoke = async (key: string, payload?: Record<string, unknown>): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).invoke(key, payload);
const view = { getContext: async (): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).view.getContext() };

const panel = document.getElementById('panel') as HTMLElement;
let issueKey = '';
let projectKey = '';
let discussion: Discussion | null = null;
let inOrder = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const when = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const firstLine = (text: string): string => { const line = text.split('\n')[0] ?? ''; return line.charAt(0).toUpperCase() + line.slice(1); };
const initials = (name: string): string => name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
const ISSUE_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g;

// Outside Jira (a preview, the seeded demo, a judge's first look) the panel shows a sample thread instead of failing.
const DEMO: Discussion = {
  me: { accountId: 'mei', displayName: 'Mei' },
  summary: 'Payout retry rollout',
  project: 'Payments',
  overlay: { tags: { c6: { label: 'open', by: 'Arjun', at: '2026-11-10T09:00:00.000Z' } }, settles: { c4: 'c3' } },
  comments: [
    { id: 'c1', author: 'Mei', authorId: 'mei', created: '2026-11-04T09:00:00.000Z', markdown: 'Proposing we cap at 5 retries with backoff, thoughts?' },
    { id: 'c2', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T09:20:00.000Z', markdown: '5 feels high given the partner rate limit, what about 3?' },
    { id: 'c3', author: 'Dana', authorId: 'dana', created: '2026-11-04T09:40:00.000Z', markdown: '**Open:** do webhook retries share this budget?' },
    { id: 'c4', author: 'Mei', authorId: 'mei', created: '2026-11-04T10:05:00.000Z', markdown: '**Decided:** one shared retry budget: max 3 retries with exponential backoff, and webhook retries share it. Not taken: 5 retries, a separate webhook budget.' },
    { id: 'c5', author: 'Sam', authorId: 'sam', created: '2026-11-05T08:00:00.000Z', markdown: '**Blocked:** on PAY-398, we need the idempotency keys first.' },
    { id: 'c6', author: 'Sam', authorId: 'sam', created: '2026-11-10T11:00:00.000Z', markdown: 'When do we roll to production?' },
    { id: 'c7', author: 'Mei', authorId: 'mei', created: '2026-11-10T11:30:00.000Z', markdown: '**Done:** PR #209 merged, flag payout-retry enabled in staging.' },
    { id: 'c8', author: 'Mei', authorId: 'mei', created: '2026-11-11T09:00:00.000Z', markdown: '**Next:** roll out to 10% in production, after PAY-431 lands.' },
  ],
};

async function load(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const theme = params.get('theme');
  if (theme) document.documentElement.dataset.theme = theme;
  inOrder = location.hash === '#order';
  if (params.has('demo')) { issueKey = 'PAY-412'; projectKey = 'PAY'; discussion = DEMO; render(); return; }
  const context = (await view.getContext()) as { extension?: { issue?: { key?: string }; project?: { key?: string } } };
  issueKey = context.extension?.issue?.key ?? '';
  projectKey = context.extension?.project?.key ?? issueKey.split('-')[0] ?? '';
  if (!issueKey) { panel.replaceChildren(el('p', 'error', 'No issue in context.')); return; }
  discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
}

async function reload(): Promise<void> {
  if (discussion === DEMO) { render(); return; }
  discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
}

function stateSelect(current: State | null, onPick: (state: State | '') => void, empty: string): HTMLSelectElement {
  const select = el('select', 'pick');
  select.append(new Option(empty, ''));
  for (const state of ['open', 'blocked', 'decided', 'done', 'next'] as State[]) select.append(new Option(STATE_WORDS[state], state, false, current === state));
  select.addEventListener('change', () => onPick(select.value as State | ''));
  return select;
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
    pick.append(new Option('Link an answer', ''));
    for (const decided of states.decided) pick.append(new Option(firstLine(decided.text), decided.id));
    pick.addEventListener('change', async () => {
      if (!pick.value) return;
      const result = (await invoke('settle', { issueKey, decidedId: pick.value, openId: item.id })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    });
    row.append(pick);
  }
  if (item.state === 'decided') {
    const pick = el('select', 'pick');
    pick.append(new Option('Settles which question?', ''));
    for (const open of [...states.open, ...(item.settles ? [item.settles] : [])]) pick.append(new Option(firstLine(open.text), open.id, false, item.settles?.id === open.id));
    pick.addEventListener('change', async () => {
      const result = (await invoke('settle', { issueKey, decidedId: item.id, openId: pick.value || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    });
    row.append(pick);
  }
  return row;
}

const avatar = (name: string): HTMLElement => el('span', 'avatar', initials(name));

// A Needs attention card: kind, date, the sentence, who and how it got its state, then the actions.
function attentionCard(item: Stated, states: States): HTMLElement {
  const card = el('article', `card card-${item.state}`);
  const head = el('div', 'card-head');
  head.append(el('span', 'kind', item.state === 'open' ? 'Open question' : 'Blocked'), el('span', 'date', when(item.created)));
  card.append(head, el('h3', 'card-title', firstLine(item.text)));
  const who = el('div', 'who');
  const keys = item.text.match(ISSUE_KEY) ?? [];
  if (item.state === 'blocked' && keys.length) who.append(el('span', 'chip', keys[0]), el('span', 'who-text', `Dependency reported by ${item.author}`));
  else who.append(avatar(item.author), el('span', 'who-text', `${item.author} ${item.state === 'open' ? 'asked' : 'reported'}`));
  if (item.taggedBy) who.append(el('span', 'tagged', `Tagged by ${item.taggedBy}`));
  card.append(who, actions(item, states));
  return card;
}

// A Decided card: the decision as the title, then the question it settles, called out.
function decidedCard(item: Stated & { settles: Stated | null }, states: States): HTMLElement {
  const card = el('article', 'card card-decided');
  const head = el('div', 'card-head');
  head.append(el('span', 'kind', '✓ Decision'), el('span', 'date', `${item.author} · ${when(item.created)}`));
  card.append(head, el('h3', 'card-title', firstLine(item.text)));
  if (item.settles) {
    const settles = el('div', 'settles');
    settles.append(el('span', 'settles-label', `↳ Settles ${item.settles.author}’s question`), el('q', 'settles-q', firstLine(item.settles.text)));
    card.append(settles);
  }
  card.append(actions(item, states));
  return card;
}

// The Next move card: the step in large type, its owner, and what it starts after, read from issue keys in its text.
function nextCard(item: Stated, states: States): HTMLElement {
  const card = el('aside', 'side next');
  card.append(el('p', 'side-label', 'Next move'));
  card.append(el('h3', 'next-title', firstLine(item.text).replace(/[.,]?\s+(after|once|when)\s+.*$/i, '').replace(/\.$/, '')));
  card.append(el('p', 'next-sub', `${discussion?.project || projectKey} · ${when(item.created)}`));
  const owner = el('div', 'owner');
  owner.append(avatar(item.author), el('span', 'side-label', 'Owner'), el('span', 'owner-name', item.author));
  card.append(owner);
  const keys = item.text.match(ISSUE_KEY) ?? [];
  if (keys.length) {
    const after = el('div', 'after');
    after.append(el('span', 'side-label', 'Starts after'), el('span', 'chip', keys[0]), el('span', undefined, 'lands'));
    card.append(after);
  }
  card.append(actions(item, states));
  return card;
}

// Reported complete: each Done as its author reported it, until evidence from Bitbucket or PostHog backs it.
function reportedCard(items: Stated[], states: States): HTMLElement {
  const card = el('aside', 'side reported');
  const head = el('div', 'side-head');
  head.append(el('span', 'side-title', 'Reported complete'), el('span', 'tick', '✓'));
  card.append(head);
  for (const item of items) {
    const block = el('div', 'reported-item');
    block.append(el('p', 'reported-text', firstLine(item.text)), el('p', 'reported-by', `Reported by ${item.author} · ${when(item.created)}`), actions(item, states));
    card.append(block);
  }
  return card;
}

function header(states: States): HTMLElement[] {
  const unresolved = states.open.length + states.blocked.length;
  const crumbs = el('p', 'crumbs', `${discussion?.project || projectKey} / Issue discussion`);
  const title = el('h1', 'title');
  title.append(document.createTextNode(discussion?.summary ?? issueKey));
  if (unresolved) title.append(el('span', 'badge', `${unresolved} unresolved`));
  const tabs = el('div', 'tabs');
  const glance = el('button', `tab${inOrder ? '' : ' on'}`, 'At a glance');
  const order = el('button', `tab${inOrder ? ' on' : ''}`);
  order.append(document.createTextNode('Read in order '), el('span', 'count', String(states.total)));
  glance.type = order.type = 'button';
  glance.addEventListener('click', () => { inOrder = false; render(); });
  order.addEventListener('click', () => { inOrder = true; render(); });
  const bar = el('div', 'tabbar');
  tabs.append(glance, order);
  bar.append(tabs, el('span', 'preserved', 'Original comments preserved'));
  return [crumbs, title, bar];
}

function orderedList(states: States): HTMLElement {
  const settledOpens = states.decided.map((d) => d.settles).filter((o): o is Stated => Boolean(o));
  const stated = new Map<string, Stated>([...states.open, ...settledOpens, ...states.blocked, ...states.decided, ...states.done, ...(states.next ? [states.next] : [])].map((item) => [item.id, item]));
  const settled = new Set(settledOpens.map((o) => o.id));
  const wrap = el('section', 'ordered');
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, 'The original discussion'), el('span', 'muted', `${states.total} comments · chronological order`));
  wrap.append(head);
  for (const c of discussion?.comments ?? []) {
    const item = stated.get(c.id) ?? { ...c, state: null, text: c.markdown.replace(/\*\*/g, ''), taggedBy: null };
    const row = el('div', 'ordered-row');
    const label = item.state ? [STATE_WORDS[item.state], settled.has(c.id) ? 'settled' : '', item.taggedBy ? `tagged by ${item.taggedBy}` : '', item.state === 'done' ? 'reported' : ''].filter(Boolean).join(' · ') : 'Unmarked';
    const body = el('div');
    const meta = el('p', 'ordered-meta');
    meta.append(el('b', undefined, c.author), el('span', undefined, label));
    body.append(meta, el('p', 'ordered-text', firstLine(item.text)));
    row.append(el('span', 'ordered-date', when(c.created)), body, actions(item, states));
    wrap.append(row);
  }
  return wrap;
}

function render(): void {
  if (!discussion) return;
  const states = statesOf(discussion.comments, discussion.overlay) as States;
  const parts: HTMLElement[] = [...header(states)];

  if (inOrder) {
    parts.push(orderedList(states));
  } else if (states.total === 0) {
    parts.push(el('p', 'muted', 'No comments yet. The first comment starts the thread view.'));
    const seed = el('button', 'tab on', 'Create a sample issue in this project');
    seed.type = 'button';
    seed.addEventListener('click', async () => {
      seed.disabled = true;
      seed.textContent = 'Creating the sample issue and its forty comments…';
      const result = (await invoke('seedSample', { projectKey })) as { key?: string; error?: string };
      seed.textContent = result.error ? result.error : `Created ${result.key}. Open it and look at this panel.`;
    });
    parts.push(seed);
  } else {
    const grid = el('div', 'grid');
    const main = el('div', 'main');
    const attention = [...states.open, ...states.blocked];
    if (attention.length) {
      const head = el('div', 'section-head');
      head.append(el('h2', undefined, 'Needs attention'), el('span', 'count', String(attention.length)));
      main.append(head, ...attention.map((item) => attentionCard(item, states)));
    }
    if (states.decided.length) {
      const head = el('div', 'section-head');
      head.append(el('h2', undefined, 'Decided'), el('span', 'count', String(states.decided.length)));
      main.append(head, ...states.decided.map((item) => decidedCard(item, states)));
    }
    if (!attention.length && !states.decided.length) main.append(el('p', 'muted', 'Nothing marked yet. Switch to Read in order and use Mark as or Tag as on a comment.'));
    const side = el('div', 'sidebar');
    if (states.next) side.append(nextCard(states.next, states));
    if (states.done.length) side.append(reportedCard(states.done, states));
    grid.append(main, side);
    parts.push(grid);
  }

  const foot = el('div', 'foot');
  foot.append(el('span', 'muted', `○ ${states.unmarked} unmarked comment${states.unmarked === 1 ? '' : 's'}`));
  const all = el('button', 'link', inOrder ? 'Back to At a glance →' : `Read all ${states.total} comments →`);
  all.type = 'button';
  all.addEventListener('click', () => { inOrder = !inOrder; render(); });
  foot.append(all);
  parts.push(foot);
  panel.replaceChildren(...parts);
}

load().catch((error: Error) => panel.replaceChildren(el('p', 'error', `Couldn’t read this issue’s comments. ${error.message} · reload the page to retry`)));
