// The issue panel: the comment thread read as states, Petal style. Open first, then Blocked, Decided, Done, one Next.
// Nothing is hidden, only reordered: Timeline shows the raw thread again.
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/fraunces/opsz.css';
import './panel.css';
import { invoke, view } from '@forge/bridge';
import { STATE_WORDS, statesOf, stripLine } from '../../../src/states.js';
import { wordCount } from './petal/headline';

type State = 'open' | 'blocked' | 'decided' | 'done' | 'next';
interface Comment { id: string; author: string; authorId: string | null; created: string; markdown: string }
interface Stated extends Comment { state: State | null; text: string; taggedBy: string | null; settles?: Stated | null }
interface Overlay { tags: Record<string, { label: State; by: string; at: string }>; settles: Record<string, string> }
interface Discussion { comments: Comment[]; overlay: Overlay; me: { accountId: string; displayName: string } }
interface States { open: Stated[]; blocked: Stated[]; decided: (Stated & { settles: Stated | null })[]; done: Stated[]; next: Stated | null; unmarked: number; total: number }

const panel = document.getElementById('panel') as HTMLElement;
let issueKey = '';
let discussion: Discussion | null = null;
let timeline = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const when = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

async function load(): Promise<void> {
  const context = (await view.getContext()) as { extension?: { issue?: { key?: string } } };
  issueKey = context.extension?.issue?.key ?? '';
  if (!issueKey) { panel.replaceChildren(el('p', 'error', 'No issue in context.')); return; }
  discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
}

function selectState(current: State | null, onPick: (state: State | '') => void, prefix: string): HTMLSelectElement {
  const select = el('select');
  select.append(new Option(`${prefix}…`, ''));
  for (const state of ['open', 'blocked', 'decided', 'done', 'next'] as State[]) select.append(new Option(STATE_WORDS[state], state, false, current === state));
  select.addEventListener('change', () => onPick(select.value as State | ''));
  return select;
}

function row(item: Stated, states: States): HTMLElement {
  const box = el('div', `row row-${item.state ?? 'none'}`);
  box.append(el('span', 'pill', item.state ? STATE_WORDS[item.state] : ''), el('span', 'text', item.text.split('\n')[0] ?? ''));
  const meta = [item.author, when(item.created), item.taggedBy ? `tagged by ${item.taggedBy}` : ''].filter(Boolean).join(' · ');
  box.append(el('p', 'meta', meta));
  if (item.state === 'decided' && item.settles) box.append(el('p', 'settles', `settles: ${item.settles.text.split('\n')[0]} · ${item.settles.author}`));
  const actions = el('div', 'actions');
  const mine = item.authorId === discussion?.me.accountId;
  if (mine) {
    actions.append(el('span', 'label', 'Mark as'), selectState(item.state, async (state) => {
      if (!state) return;
      const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: STATE_WORDS[state] })) as { error?: string };
      if (result?.error) { actions.append(el('span', 'error', result.error)); return; }
      await load();
    }, 'Mark as'));
  } else {
    actions.append(el('span', 'label', 'Tag as'), selectState(item.taggedBy ? item.state : null, async (state) => {
      const result = (await invoke('tag', { issueKey, commentId: item.id, label: state || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    }, 'Tag as'));
  }
  if (item.state === 'decided') {
    const pick = el('select');
    pick.append(new Option('Settles which open question?', ''));
    for (const open of [...states.open, ...(item.settles ? [item.settles] : [])]) pick.append(new Option(open.text.split('\n')[0] ?? '', open.id, false, item.settles?.id === open.id));
    pick.addEventListener('change', async () => {
      const result = (await invoke('settle', { issueKey, decidedId: item.id, openId: pick.value || null })) as { overlay: Overlay };
      if (discussion) discussion.overlay = result.overlay;
      render();
    });
    actions.append(pick);
  }
  box.append(actions);
  return box;
}

function section(title: string, items: Stated[], states: States): HTMLElement[] {
  if (!items.length) return [];
  const head = el('h2', undefined, title);
  head.append(el('span', 'count', String(items.length)));
  return [head, ...items.map((item) => row(item, states))];
}

function render(): void {
  if (!discussion) return;
  const states = statesOf(discussion.comments, discussion.overlay) as States;
  const strip = el('div', 'strip');
  strip.append(el('span', undefined, stripLine(states)));
  const words = discussion.comments.reduce((sum, c) => sum + wordCount(c.markdown), 0);
  strip.append(el('span', 'n', `· ${states.total} comments · ${words.toLocaleString()} words`));
  const toggle = el('button', 'timeline', timeline ? 'States' : 'Timeline');
  toggle.type = 'button';
  toggle.addEventListener('click', () => { timeline = !timeline; render(); });
  strip.append(toggle);

  const body: HTMLElement[] = [];
  if (timeline) {
    const list = el('ul', 'timeline-list');
    for (const c of discussion.comments) {
      const li = el('li');
      li.append(el('span', 'who', `${c.author} · ${when(c.created)}`), el('br'), document.createTextNode(c.markdown.replace(/\*\*/g, '')));
      list.append(li);
    }
    body.push(list);
  } else if (states.total === 0) {
    body.push(el('p', 'empty', 'No comments yet. The first comment starts the thread view.'));
  } else if (states.total === states.unmarked) {
    body.push(el('p', 'empty', `${states.total} comments, none marked yet. Open a comment's menu below and choose Mark as… to start.`));
    body.push(...discussion.comments.map((c) => row({ ...c, state: null, text: c.markdown, taggedBy: null }, states)));
  } else {
    body.push(...section('Open', states.open, states), ...section('Blocked', states.blocked, states), ...section('Decided', states.decided, states), ...section('Done', states.done, states));
    if (states.next) {
      const next = el('p', 'next-line');
      next.append(el('span', 'pill', 'Next'), document.createTextNode(`${next ? states.next.text.split('\n')[0] : ''} · ${states.next.author}`));
      body.push(next);
    }
    if (states.unmarked) body.push(el('p', 'empty', `${states.unmarked} unmarked comment${states.unmarked === 1 ? '' : 's'} in the Timeline.`));
  }
  panel.replaceChildren(strip, ...body);
}

load().catch((error: Error) => panel.replaceChildren(el('p', 'error', `Couldn’t read this issue’s comments. ${error.message} · reload the page to retry`)));
