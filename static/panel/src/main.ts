// The issue panel: the comment thread read as a page, Petal style. One sentence says what matters, then
// Needs an answer, Next, Decided, Done. A row is a sentence with who and when; its controls show on hover.
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/fraunces/opsz.css';
import './panel.css';
import { STATE_WORDS, statesOf, stripLine } from '../../../src/states.js';
import { wordCount } from './petal/headline';

type State = 'open' | 'blocked' | 'decided' | 'done' | 'next';
interface Comment { id: string; author: string; authorId: string | null; created: string; markdown: string }
interface Stated extends Comment { state: State | null; text: string; taggedBy: string | null; settles?: Stated | null }
interface Overlay { tags: Record<string, { label: State; by: string; at: string }>; settles: Record<string, string> }
interface Discussion { comments: Comment[]; overlay: Overlay; me: { accountId: string; displayName: string } }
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
let timeline = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const when = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const firstLine = (text: string): string => { const line = text.split('\n')[0] ?? ''; return line.charAt(0).toUpperCase() + line.slice(1); };

// Outside Jira (a preview, the seeded demo, a judge's first look) the panel shows a sample thread instead of failing.
const DEMO: Discussion = {
  me: { accountId: 'mei', displayName: 'Mei' },
  overlay: { tags: { c6: { label: 'open', by: 'Arjun', at: '2026-11-10T09:00:00.000Z' } }, settles: { c4: 'c3' } },
  comments: [
    { id: 'c1', author: 'Mei', authorId: 'mei', created: '2026-11-04T09:00:00.000Z', markdown: 'Proposing we cap at 5 retries with backoff, thoughts?' },
    { id: 'c2', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T09:20:00.000Z', markdown: '5 feels high given the partner rate limit, what about 3?' },
    { id: 'c3', author: 'Dana', authorId: 'dana', created: '2026-11-04T09:40:00.000Z', markdown: '**Open:** do webhook retries share this budget?' },
    { id: 'c4', author: 'Mei', authorId: 'mei', created: '2026-11-04T10:05:00.000Z', markdown: '**Decided:** max 3 retries with exponential backoff, and webhook retries share that budget. Not taken: 5 retries, a separate webhook budget.' },
    { id: 'c5', author: 'Sam', authorId: 'sam', created: '2026-11-05T08:00:00.000Z', markdown: '**Blocked:** on PAY-398, we need the idempotency keys first.' },
    { id: 'c6', author: 'Sam', authorId: 'sam', created: '2026-11-10T11:00:00.000Z', markdown: 'When do we roll prod?' },
    { id: 'c7', author: 'Mei', authorId: 'mei', created: '2026-11-10T11:30:00.000Z', markdown: '**Done:** PR #209 merged, flag payout-retry on in staging.' },
    { id: 'c8', author: 'Mei', authorId: 'mei', created: '2026-11-11T09:00:00.000Z', markdown: '**Next:** roll the flag to 10% in production after PAY-431 lands.' },
  ],
};

async function load(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const theme = params.get('theme');
  if (theme) document.documentElement.dataset.theme = theme; // a preview picks light or dark regardless of the Mac's setting
  if (params.has('demo')) { issueKey = 'PAY-412'; discussion = DEMO; render(); return; }
  const context = (await view.getContext()) as { extension?: { issue?: { key?: string }; project?: { key?: string } } };
  issueKey = context.extension?.issue?.key ?? '';
  projectKey = context.extension?.project?.key ?? issueKey.split('-')[0] ?? '';
  if (!issueKey) { panel.replaceChildren(el('p', 'error', 'No issue in context.')); return; }
  discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
}

// The one sentence the page opens with: what needs someone, then what happens next.
function headline(states: States): string {
  const needs = states.open.length + states.blocked.length;
  const who = states.next?.author;
  const count = ['', 'One thing is', 'Two things are', 'Three things are'][needs] ?? `${needs} things are`;
  if (needs && who) return `${count} still unresolved, and the next step is ${who}’s.`;
  if (needs) return `${count} still unresolved.`;
  if (states.next && who) return `Nothing is open. The next step is ${who}’s.`;
  if (states.decided.length) return 'Nothing is open and nothing is next.';
  return `${states.total} comments, none marked yet.`;
}

function stateSelect(current: State | null, onPick: (state: State | '') => void, empty: string): HTMLSelectElement {
  const select = el('select');
  select.append(new Option(empty, ''));
  for (const state of ['open', 'blocked', 'decided', 'done', 'next'] as State[]) select.append(new Option(STATE_WORDS[state], state, false, current === state));
  select.addEventListener('change', () => onPick(select.value as State | ''));
  return select;
}

// A row is one sentence, then who and when in small type. Its controls live in a menu that opens on hover or focus.
function row(item: Stated, states: States): HTMLElement {
  const box = el('article', `row row-${item.state ?? 'none'}`);
  box.tabIndex = 0;
  const sentence = el('p', 'sentence', firstLine(item.text));
  if (item.state === 'open' || item.state === 'blocked') sentence.prepend(el('span', 'kind', item.state === 'open' ? 'Open' : 'Blocked')); // the section holds both; the label says which
  box.append(sentence);
  if (item.state === 'decided' && item.settles) {
    const answers = el('p', 'answers');
    answers.append(el('span', 'answers-label', `Settles ${item.settles.author}’s question`), el('span', undefined, `“${firstLine(item.settles.text)}”`));
    box.append(answers);
  }
  // A Done is what its author reported, until Bitbucket or PostHog evidence backs it; the meta says so.
  const after = item.state === 'next' ? (item.text.match(/\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g) ?? []) : [];
  const meta = [
    item.state === 'done' ? `reported by ${item.author}` : item.state === 'next' ? `${item.author} owns it` : item.author,
    when(item.created),
    item.taggedBy ? `tagged by ${item.taggedBy}` : '',
    after.length ? `starts after ${after.join(', ')}` : '',
  ].filter(Boolean).join(' · ');
  box.append(el('p', 'meta', meta));

  const menu = el('div', 'menu');
  const mine = item.authorId === discussion?.me.accountId;
  if (mine) {
    menu.append(stateSelect(item.state, async (state) => {
      if (!state) return;
      const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: STATE_WORDS[state] })) as { error?: string };
      if (result?.error) { menu.append(el('span', 'error', result.error)); return; }
      await load();
    }, 'Mark as…'));
  } else {
    menu.append(stateSelect(item.taggedBy ? item.state : null, async (state) => {
      const result = (await invoke('tag', { issueKey, commentId: item.id, label: state || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    }, 'Tag as…'));
  }
  if (item.state === 'open' && states.decided.length) {
    const pick = el('select');
    pick.append(new Option('Link an answer…', ''));
    for (const decided of states.decided) pick.append(new Option(firstLine(decided.text), decided.id));
    pick.addEventListener('change', async () => {
      if (!pick.value) return;
      const result = (await invoke('settle', { issueKey, decidedId: pick.value, openId: item.id })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    });
    menu.append(pick);
  }
  if (item.state === 'decided') {
    const pick = el('select');
    pick.append(new Option('Answers which question?', ''));
    for (const open of [...states.open, ...(item.settles ? [item.settles] : [])]) pick.append(new Option(firstLine(open.text), open.id, false, item.settles?.id === open.id));
    pick.addEventListener('change', async () => {
      const result = (await invoke('settle', { issueKey, decidedId: item.id, openId: pick.value || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    });
    menu.append(pick);
  }
  box.append(menu);
  return box;
}

function section(title: string, items: Stated[], states: States, tint?: string): HTMLElement[] {
  if (!items.length) return [];
  return [el('h2', tint, title), ...items.map((item) => row(item, states))];
}

function render(): void {
  if (!discussion) return;
  const states = statesOf(discussion.comments, discussion.overlay) as States;
  const words = discussion.comments.reduce((sum, c) => sum + wordCount(c.markdown), 0);

  const kicker = el('p', 'kicker');
  kicker.append(el('span', undefined, `${stripLine(states).replace(/ · Next: .*$/, '')} · ${states.total} comments · ${words.toLocaleString()} words`));
  const toggle = el('button', 'toggle', timeline ? 'Read as states' : 'Read in order');
  toggle.type = 'button';
  toggle.addEventListener('click', () => { timeline = !timeline; render(); });
  kicker.append(toggle);

  const body: HTMLElement[] = [];
  if (timeline) {
    const stated = new Map<string, Stated>([...states.open, ...states.blocked, ...states.decided, ...states.done, ...(states.next ? [states.next] : [])].map((item) => [item.id, item]));
    for (const c of discussion.comments) {
      const item = stated.get(c.id);
      const box = el('article', 'row');
      const label = item?.state ? STATE_WORDS[item.state] + (item.taggedBy ? ` · tagged by ${item.taggedBy}` : '') : 'Unmarked';
      box.append(el('p', 'sentence', item ? firstLine(item.text) : c.markdown.replace(/\*\*/g, '')), el('p', 'meta', `${c.author} · ${when(c.created)} · ${label}`));
      body.push(box);
    }
  } else if (states.total === 0) {
    body.push(el('p', 'empty', 'No comments yet. The first comment starts the thread view.'));
    const seed = el('button', 'toggle', 'Create a sample issue in this project');
    seed.type = 'button';
    seed.addEventListener('click', async () => {
      seed.disabled = true;
      seed.textContent = 'Creating the sample issue and its forty comments…';
      const result = (await invoke('seedSample', { projectKey })) as { key?: string; error?: string };
      seed.textContent = result.error ? result.error : `Created ${result.key}. Open it and look at this panel.`;
    });
    body.push(seed);
  } else if (states.total === states.unmarked) {
    body.push(el('p', 'empty', 'Hover a comment and choose Mark as… to give it a state.'));
    body.push(...discussion.comments.map((c) => row({ ...c, state: null, text: c.markdown, taggedBy: null }, states)));
  } else {
    body.push(...section('Still unresolved', [...states.open, ...states.blocked], states, 'needs'));
    if (states.next) body.push(el('h2', undefined, 'Next'), row(states.next, states));
    body.push(...section('Decided', states.decided, states), ...section('Done', states.done, states));
    if (states.unmarked) body.push(el('p', 'empty', `${states.unmarked} unmarked comment${states.unmarked === 1 ? '' : 's'} when read in order.`));
  }
  panel.replaceChildren(kicker, el('h1', 'headline', timeline ? 'The thread, in order.' : headline(states)), ...body);
}

load().catch((error: Error) => panel.replaceChildren(el('p', 'error', `Couldn’t read this issue’s comments. ${error.message} · reload the page to retry`)));
