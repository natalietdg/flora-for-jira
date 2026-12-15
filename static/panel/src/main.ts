// The issue panel as working context: what to carry forward on top, then the next move with what must happen before it,
// what is still unresolved, the delivery context, and the issues this discussion names. The original thread is one tab away.
// Rule for every card: the context for the next action is already there when someone arrives, so nobody retraces the thread.
import './panel.css';
import { STATE_WORDS, dayMonthYear, decidedUsage, blockedSince, focusCacheEntry, focusFromCache, likelyAnswers, ownerInText, pageChangeText, issueBlockers, notTakenOptions, suggestAnswers, decisionAnchorHits, decisionInstead, NO_DECISION_INSTEAD, ownState, replacesLead, anchorVerb, blockerCleared, chainLine, changedList, clauseOf, cutAtWord, decisionLine, withoutClauses, focusOrder, historyLine, registerCover, registerFileName, rootBlockers, concludedParts, decisionFor, decisionsCsv, filterDecisions, guessable, looksLikeDecision, myList, needsReview, holderText, rootText, statesOf, stuckFor, teamLine, teamOrder, teamSummary } from '../../../src/states.js';
import { SAMPLE_ANSWERS, SAMPLE_ANCHORS, SAMPLE_ANCHOR_FOLLOWUP, SAMPLE_SUMMARY, sampleComments, sampleConcluded, samplePolicyFlags, sampleWaiting } from '../../../src/sample.js';

type State = 'open' | 'blocked' | 'decided' | 'done' | 'next' | 'concluded';
const ALL_STATES: State[] = ['open', 'blocked', 'decided', 'done', 'next', 'concluded'];
interface Comment { id: string; author: string; authorId: string | null; created: string; markdown: string }
interface Stated extends Comment { state: State | null; text: string; taggedBy: string | null; settles?: Stated | null }
// One Still holds answer: when, who, and the change it answered (the PR, with its link when there is one).
interface HeldAnswer { upTo: string; by: string; at: string; reason?: string; evidence?: string; url?: string | null }
// A decision replaced by another; `doesntHold` when it was replaced from an Anchor changed alert, with what changed.
interface Replacement { key: string; commentId: string | null; by: string; at: string; doesntHold?: { evidence: string; url: string | null; upTo: string | null } }
interface Overlay { tags: Record<string, { label: State; by: string; at: string; reason?: string; notTaken?: string }>; settles: Record<string, string>; reviews: Record<string, { by: string; at: string; sourceId: string; reason?: string }>; owners: Record<string, { accountId: string | null; name: string; by: string; at: string }>; notAnswers?: Record<string, { id: string; by: string; at: string }>; touches: Record<string, { keys: string[]; pages?: TouchedPage[]; by: string; at: string }>; sources: Record<string, { url: string; by: string; at: string }>; anchors?: Record<string, { items: string[]; by: string; at: string }>; stillHolds?: Record<string, HeldAnswer & { history?: HeldAnswer[] }>; supersededBy?: Record<string, Replacement>; history?: Record<string, HistoryEntry[]> }
interface HistoryEntry { field: string; old: unknown; new: unknown; by: string; at: string }
interface FocusItem { ref: string; issueKey: string; kind: string; text: string; who: string; lz: string }
interface Lanes { today: FocusItem[]; tomorrow: FocusItem[]; later: FocusItem[] }
interface Focus { date: string | null; expanded: boolean; lanes: Lanes; askDaily?: boolean } // askDaily false: no start-of-day modal for this person
// Two generations of the flag: older ones carry the page title as `title`, the proposal as `proposal`, the merger as
// `by` and the sentence under `change`; newer ones carry pageTitle / title / mergedBy and the sentence flat, plus state and reason.
type PolicyState = 'scheduled' | 'published' | 'cancelled';
interface PolicyFlag { pageId: string; title: string; pageTitle?: string; version: number; effectiveDate: string | null; proposal?: string; proposalId?: string; state?: PolicyState; reason?: string | null; change?: { newText: string; oldText: string | null; more: number } | null; newText?: string; oldText?: string | null; more?: number; at: string; by?: string; mergedBy?: string; confirmedBy?: string; confirmedAt?: string; changedBy?: string; changedAt?: string }
interface Status { name: string; category: 'new' | 'indeterminate' | 'done' | null }
interface Ledger { records: (HistoryEntry & { commentId: string })[]; chain?: Chain; differs?: boolean }
interface Chain { ok: boolean; records: number; brokenAt: number | { key: string; index: number } | null }
interface Discussion { comments: Comment[]; overlay: Overlay; me: { accountId: string; displayName: string }; summary: string; project: string; status?: Status | null; focus?: Focus; policyFlags?: PolicyFlag[]; candidates?: FocusItem[]; ledger?: Ledger; blockers?: { key: string; summary: string; status: string | null; via: string }[]; blockedSince?: string | null; anchorsElsewhere?: Record<string, AnchorHit[]> }
// A later comment naming a decision's anchor; `key` is set when the comment is on another issue.
interface AnchorHit { key?: string; commentId: string; anchors: string[]; pr: { label: string; url: string | null } | null; by: string; at: string }
interface States { superseded?: (Stated & { supersededBy: Replacement })[]; nextAll?: Stated[]; open: Stated[]; blocked: Stated[]; decided: (Stated & { settles: Stated | null })[]; done: Stated[]; next: (Stated & { settles: Stated | null }) | null; concluded: Stated[]; unmarked: number; total: number }
// Waiting on you: one row per thing that waits for this person, each behind a comment someone wrote or a link someone set.
interface WaitingRow { key: string; summary: string; kind: 'owner' | 'blocker' | 'link' | 'slack'; line: string; by: string | null; since: string | null }
interface ConcludedRow { key: string; summary: string; status: string; line: string; by: string; at: string }
interface Related { key: string; summary: string; status: string; category: 'new' | 'indeterminate' | 'done' | null; owner: string | null; ownerId: string | null; updated: string | null; link: string | null; answers?: { at: string; text: string }[]; holder?: string; holderRole?: 'reviewer' | 'assignee'; statusSince?: string | null }

// The bridge only works inside Jira's iframe, so it loads lazily; a preview or the seeded demo never touches it.
type Bridge = { invoke: (key: string, payload?: Record<string, unknown>) => Promise<unknown>; router: { open: (url: string) => Promise<void> }; view: { getContext: () => Promise<unknown>; close: (payload?: unknown) => Promise<void>; theme: { enable: () => Promise<void> } }; Modal: new (opts: { resource: string; size?: string; context?: Record<string, unknown>; onClose?: (payload?: unknown) => void }) => { open: () => Promise<void> } };
let bridge: Bridge | null = null;
const callResolver = async (key: string, payload?: Record<string, unknown>): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).invoke(key, payload);
// Saves whose callers read `result.error`: a call that fails outright (timeout, network) answers the same way, so no save fails silently.
const SAVES = new Set(['tag', 'settle', 'notAnswer', 'own', 'touch', 'source', 'review', 'stillHolds', 'anchors', 'supersede', 'replaceDecision', 'markOwn', 'askOwner', 'conclude', 'policyComplies', 'policyChanges', 'clearChanged']);
const notSaved = (e: unknown): string => {
  const message = String((e as Error)?.message ?? e).replace(/^There was an error invoking the function - /, '');
  return /\bsav|^Not /i.test(message) ? message : `Not saved · ${message}`;
};
const invoke = (key: string, payload?: Record<string, unknown>): Promise<unknown> =>
  (SAVES.has(key) ? callResolver(key, payload).catch((e: unknown) => ({ error: notSaved(e) })) : callResolver(key, payload));
const view = { getContext: async (): Promise<unknown> => (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).view.getContext() };

const panel = document.getElementById('panel') as HTMLElement;
// Same words as the server's refusal (src/index.js LICENCE_ENDED). Shown once, above the panel, so re-renders keep it.
const LICENCE_ENDED = 'Flora\'s trial has ended on this site. Ask your Jira admin to subscribe on the Atlassian Marketplace.';
function showLicenceEnded(): void {
  document.body.classList.add('licence-ended');
  panel.before(el('p', 'licence-line', LICENCE_ENDED));
}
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
// Across your issues: every Next, Open and Blocked on your open issues, ranked; and the team's stuck next steps.
interface AcrossRow { ref: string; issueKey: string; summary: string; kind: 'Blocked' | 'Waiting' | 'Next' | 'Open question'; text: string; who: string; since: string; rank: number; waitingOn: string | null; linked?: boolean } // Waiting: waitingOn is the blocker line
interface TeamRow { project: string; key: string; summary: string; assignee: string; next: string | null; why: string; since: string | null; blockedBy?: string[] }
interface TeamRoot { key: string; missing?: boolean; summary: string; status: string; owner: string; role?: 'reviewer' | 'assignee'; since: string | null; holding: string[] }
let across: AcrossRow[] | null = null;
let team: { projects: string[]; rows: TeamRow[]; roots?: TeamRoot[]; error?: string; more?: boolean; saved?: boolean } | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
// "4 Nov 2026", as everywhere else: a bare date as written, a timestamp on the viewer's own day.
const localYmd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atTime = (iso: string): string => `${when(iso)} ${new Date(iso).toTimeString().slice(0, 5)}`; // trail steps often share a day
const when = (iso: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(Date.parse(iso)) ? dayMonthYear(iso) : dayMonthYear(localYmd(new Date(iso))));
const onDate = (ymd: string): string => new Date(`${ymd}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });   // a page's effective date, as people say it
const byline = (item: Comment): string => `${item.author} · ${when(item.created)}`;
const firstLine = (text: string): string => { const line = text.replace(/\*\*/g, '').split('\n')[0] ?? ''; return line.charAt(0).toUpperCase() + line.slice(1); };
const initials = (name: string): string => name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
const ISSUE_KEY = /\b[A-Z][A-Z0-9_]{1,9}-\d{1,6}\b/g;
const keysIn = (text: string): string[] => [...new Set(text.match(ISSUE_KEY) ?? [])].filter((k) => k !== issueKey);
// "Not taken: …" is the one convention read from a decision's text: the options it ruled out, as the author wrote them.
const ruledOut = (text: string): string | null => clauseOf(text, 'not taken') || null;
// "Because: …" is the other convention: why the chosen option won, as the author wrote it.
// Both are read by the register's own reader (states.js), which stops at a paragraph break.
const reasonOf = (text: string): string | null => clauseOf(text, 'because') || null;
const withoutReason = (text: string): string => withoutClauses(text);
// A precondition is shown only from a Jira link that says this issue is blocked; never from the wording of a comment.
const BLOCKING = /^is blocked by$/i;
// What blocks this issue, by the rule the glance and My focus use: its links, then the issues its Blocked comments name.
// The panel read returns the list (discussion.blockers), so links and Blocked comments paint together; the demo works it out.
const blockersHere = (states: States): { key: string; via: string }[] => discussion?.blockers ?? issueBlockers({ self: issueKey, links: [...related.values()], blocked: states.blocked, isDone: (k: string) => related.get(k)?.category === 'done' });
// How long this issue has waited on them, by the rule My focus uses, so both say the same number of days.
const waitingSince = (states: States): string | null => discussion?.blockedSince !== undefined ? discussion.blockedSince : blockedSince({ blockers: blockersHere(states), linkLog: [], blocked: states.blocked, next: states.next });

// The demo's ranked list and team view, consistent with the demo thread: Mei owns PAY-412, Arjun owns PAY-431.
const sampleAcross = (): AcrossRow[] => [
  { ref: 'PAY-412|next:c8', issueKey: 'PAY-412', summary: 'Payout retry rollout', kind: 'Waiting', text: 'Roll the flag to 10% in production, after PAY-431 lands.', who: 'Mei', since: '2026-11-11T09:00:00.000Z', rank: 0, waitingOn: 'blocked by PAY-431', linked: true },
  { ref: 'PAY-405|next:c3', issueKey: 'PAY-405', summary: 'Partner rate-limit numbers', kind: 'Next', text: 'Send the partner the new rate-limit numbers.', who: 'Dana', since: '2026-11-06T09:00:00.000Z', rank: 1, waitingOn: null },
  { ref: 'PAY-412|open:c6', issueKey: 'PAY-412', summary: 'Payout retry rollout', kind: 'Open question', text: 'When do we roll to production?', who: 'Sam', since: '2026-11-10T11:00:00.000Z', rank: 2, waitingOn: null },
  { ref: 'PAY-427|open:c2', issueKey: 'PAY-427', summary: 'Alerts when retries run out', kind: 'Open question', text: 'Who gets paged when a payout runs out of retries?', who: 'Priya', since: '2026-11-09T10:00:00.000Z', rank: 2, waitingOn: null },
];
const sampleTeam = (): { projects: string[]; rows: TeamRow[] } => ({ projects: ['PAY', 'RISK', 'LEDG', 'APP'], rows: [
  { project: 'PAY', key: 'PAY-412', summary: 'Payout retry rollout', assignee: 'Mei', next: 'Roll the flag to 10% in production, after PAY-431 lands.', why: 'blocked by PAY-431', since: '2026-11-11T09:00:00.000Z', blockedBy: ['PAY-431'] },
  { project: 'PAY', key: 'PAY-433', summary: 'Payout retry dashboard', assignee: 'Arjun', next: null, why: 'On PAY-412, the retry flag must be on in production first.', since: '2026-11-05T08:00:00.000Z', blockedBy: ['PAY-412'] },
  { project: 'PAY', key: 'PAY-418', summary: 'Payout report for finance', assignee: 'Arjun', next: null, why: 'blocked by PAY-412 · root PAY-431', since: '2026-11-10T14:00:00.000Z', blockedBy: ['PAY-412'] },
  { project: 'RISK', key: 'RISK-77', summary: 'Chargeback rules for retried payouts', assignee: 'Lena', next: 'Ship the rule after legal signs off.', why: 'Waiting on the legal review of the hold period.', since: '2026-11-08T10:00:00.000Z', blockedBy: [] },
  { project: 'LEDG', key: 'LEDG-203', summary: 'One ledger entry per retry', assignee: 'Omar', next: 'Write the backfill for old retries.', why: 'blocked by RISK-77', since: '2026-11-09T09:00:00.000Z', blockedBy: ['RISK-77'] },
] });
// The demo has no Forge storage, so the filter is kept for the tab: the box and the rows always agree.
const DEMO_TEAM_KEY = 'flora:demo:team';
const demoRoots = (rows: TeamRow[]): TeamRoot[] => (rootBlockers(rows) as { key: string; holding: string[] }[]).map((r) => { const info = DEMO_RELATED.find((x) => x.key === r.key); return { ...r, summary: info?.summary ?? '', status: info?.status ?? '', owner: info?.holder ?? info?.owner ?? 'unassigned', role: info?.holderRole ?? 'assignee', since: info?.statusSince ?? null }; });
// ?cap=1 shows the search cap notice, as a site with more stuck issues than one search returns would.
const demoTeam = (keys: string[]): NonNullable<typeof team> => { const all = sampleTeam(); const rows = keys.length ? all.rows.filter((r) => keys.includes(r.project)) : all.rows; return { projects: keys.length ? keys : all.projects, rows, roots: demoRoots(rows), saved: keys.length > 0, more: new URLSearchParams(location.search).has('cap') }; };
// The demo has no storage behind Still holds: the panel's answer is kept for the tab, so My focus clears the same hits.
const DEMO_HELD_KEY = 'flora:demo:held';
const demoHeld = (item: ChangedItem): boolean => { try { const h = JSON.parse(sessionStorage.getItem(DEMO_HELD_KEY) ?? 'null') as { decision: string; upTo: string } | null; return Boolean(h && item.kind === 'anchor' && item.decision === h.decision && item.at && Date.parse(item.at) <= Date.parse(h.upTo)); } catch { return false; } };
const savedDemoTeam = (): string[] => { try { return JSON.parse(sessionStorage.getItem(DEMO_TEAM_KEY) ?? '[]') as string[]; } catch { return []; } };

// Outside Jira (a preview, the seeded demo, a judge's first look) the panel shows a sample thread instead of failing.
const DEMO: Discussion = {
  me: { accountId: 'mei', displayName: 'Mei' },
  summary: 'Payout retry rollout',
  project: 'Payments',
  status: { name: 'In progress', category: 'indeterminate' },
  // Set yesterday, so the demo opens on the start-of-day prompt; one item comes from another issue.
  focus: { date: '2026-11-12', expanded: true, lanes: {
    today: [{ ref: 'PAY-412|dep:PAY-431', issueKey: 'PAY-412', kind: 'Needs review', text: 'PAY-431 · Webhook retries', who: 'Arjun', lz: 'warn' }, { ref: 'PAY-405|next:c3', issueKey: 'PAY-405', kind: 'Next', text: 'Send the partner the new rate-limit numbers.', who: 'Mei', lz: 'next' }],
    tomorrow: [{ ref: 'PAY-412|next:c8', issueKey: 'PAY-412', kind: 'Next', text: 'Roll the flag to 10% in production, after PAY-431 lands.', who: 'Mei', lz: 'next' }],
    later: [] } },
  overlay: { tags: { c6: { label: 'open', by: 'Arjun', at: '2026-11-10T09:00:00.000Z' } }, settles: { c4: 'c3' }, reviews: {}, owners: { c4: { accountId: 'mei', name: 'Mei', by: 'Arjun', at: '2026-11-04T10:10:00.000Z' } }, touches: { c4: { keys: ['PAY-431', 'PAY-440'], by: 'Arjun', at: '2026-11-04T10:12:00.000Z' } }, anchors: { c4: { items: ['MAX_RETRIES'], by: 'Arjun', at: '2026-11-04T10:13:00.000Z' } }, stillHolds: {}, supersededBy: {}, sources: { c4: { url: 'https://paymentsteam.slack.com/archives/C01PAY/p1793786700000100', by: 'Arjun', at: '2026-11-04T10:06:00.000Z' } } },
  comments: [
    { id: 'c1', author: 'Mei', authorId: 'mei', created: '2026-11-04T09:00:00.000Z', markdown: 'Proposing we cap at 5 retries with backoff, thoughts?' },
    { id: 'c2', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T09:20:00.000Z', markdown: '5 feels high given the partner rate limit, what about 3?' },
    { id: 'c3', author: 'Dana', authorId: 'dana', created: '2026-11-04T09:40:00.000Z', markdown: '**Open:** do webhook retries share this budget?' },
    { id: 'c4', author: 'Arjun', authorId: 'arjun', created: '2026-11-04T10:05:00.000Z', markdown: '**Decided:** one shared retry budget: max 3 retries with exponential backoff, and webhook retries share it. Because: the partner allows 10 requests a second per key, so 3 is safe for both paths. Not taken: 5 retries, a separate webhook budget. Spec said: webhook retries have their own budget.' },
    { id: 'c5', author: 'Sam', authorId: 'sam', created: '2026-11-05T08:00:00.000Z', markdown: '**Blocked:** on PAY-398, we need the idempotency keys first.' },
    { id: 'c6', author: 'Sam', authorId: 'sam', created: '2026-11-10T11:00:00.000Z', markdown: 'When do we roll to production?' },
    { id: 'c7', author: 'Mei', authorId: 'mei', created: '2026-11-10T11:30:00.000Z', markdown: '**Done:** PR #209 merged, flag payout-retry enabled in staging.' },
    { id: 'c8', author: 'Mei', authorId: 'mei', created: '2026-11-11T09:00:00.000Z', markdown: '**Next:** roll the flag to 10% in production, after PAY-431 lands.' },
    { id: 'c10', author: 'Priya', authorId: 'priya', created: '2026-11-15T22:40:00.000Z', markdown: 'Hotfix https://github.com/acme/payouts/pull/231 merged during the incident, sets MAX_RETRIES=5 for now.' },
  ],
  // The lead-time case: a page change approved on the 13th that publishes on 1 Dec, waiting for this issue's answer.
  policyFlags: samplePolicyFlags() as PolicyFlag[],
  // The same later hit My focus lists for c4: an incident on another issue.
  anchorsElsewhere: { c4: [{ key: 'INC-88', commentId: 'i1', anchors: ['MAX_RETRIES'], pr: { label: 'PR #236', url: 'https://github.com/acme/payouts/pull/236' }, by: 'Priya', at: '2026-11-17T03:10:00.000Z' }] },
};
const DEMO_RELATED: Related[] = [
  { key: 'PAY-431', summary: 'Webhook retries', status: 'In review', category: 'indeterminate', owner: 'Arjun', ownerId: 'arjun', updated: '2026-11-18T15:00:00.000Z', link: 'is blocked by', answers: [], holder: 'you', holderRole: 'reviewer', statusSince: '2026-11-04T10:00:00.000Z' },
  { key: 'PAY-398', summary: 'Idempotency keys for payouts', status: 'Done', category: 'done', owner: 'Sam', ownerId: 'sam', updated: '2026-11-06T09:00:00.000Z', link: null },
  { key: 'PAY-440', summary: 'Runbook: payout retries', status: 'To do', category: 'new', owner: null, ownerId: null, updated: '2026-11-02T09:00:00.000Z', link: 'relates to' },
];

// ?demo=kan15: the seeded sample as the dev site's KAN-15 had it in round 13: one answer linked, the 10% question not,
// no owner picked on the Next. The blockers come with the panel read and the related read lands later, as live.
function showKan15(): void {
  const thread: Comment[] = sampleComments('PAY-431').map((c, i) => ({ id: `c${i}`, author: c.author, authorId: c.author.toLowerCase(), created: c.at, markdown: c.text }));
  thread.push({ id: 'c40', author: 'Dana', authorId: 'dana', created: '2026-11-12T09:00:00.000Z', markdown: SAMPLE_ANCHOR_FOLLOWUP });
  const idOf = (start: string): string => thread.find((c) => c.markdown.startsWith(start))?.id ?? '';
  const [decided, open] = SAMPLE_ANSWERS[0]!;
  const firstDecided = idOf(decided);
  const at = '2026-11-12T08:00:00.000Z';
  discussion = { ...DEMO, summary: SAMPLE_SUMMARY, comments: thread, policyFlags: [],
    overlay: { tags: {}, settles: { [firstDecided]: idOf(open) }, reviews: {}, owners: { [firstDecided]: { accountId: 'mei', name: 'Mei', by: 'Mei', at } }, touches: {}, sources: {}, anchors: { [firstDecided]: { items: SAMPLE_ANCHORS, by: 'Mei', at } } },
    blockers: [{ key: 'PAY-431', summary: 'Webhook retries', status: 'In review', via: 'link' }, { key: 'PAY-398', summary: '', status: null, via: 'comment' }], blockedSince: '2026-11-05T08:00:00.000Z' };
  related = new Map();
  render();
  setTimeout(() => { related = new Map(DEMO_RELATED.filter((r) => r.key === 'PAY-431').map((r) => [r.key, r])); render(); }, 400);
}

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
    waiting = sampleWaiting() as WaitingRow[]; concludedWeek = [{ ...sampleConcluded(), at: new Date(Date.now() - 2 * 86400000).toISOString() } as ConcludedRow]; // inside this week whatever day the demo opens
    // ?demo=unlabelled: the same thread before anyone marked anything, the way most real threads arrive.
    // ?demo=done: the issue is Done with no conclusion yet, so the Concluded form shows. ?demo=concluded: the card. ?demo=empty: no comments.
    const which = params.get('demo');
    across = sampleAcross(); team = demoTeam(savedDemoTeam()); changed = { items: sampleChanged().filter((i) => !demoHeld(i)), cleared: {}, scans: new URLSearchParams(location.search).has('scan') ? [{ project: 'PAY', checked: 50, total: 63 }] : [] }; reviews = { rows: sampleReviews() };
    if (which === 'glance') { panel.replaceChildren(glanceView(sampleGlance())); return; }
    if (which === 'prd') { showPrd(params.has('unread') ? { ...samplePrd(), read: 0, title: 'Flora could not read any of the 3 issues this page names', counts: [], against: 0, shown: [] } : samplePrd()); return; }
    if (which === 'admin') { panel.replaceChildren(el('p', 'crumbs', 'Flora'), el('h1', 'title', 'Flora settings'), channelsAdmin()); return; }
    if (which === 'focus') { focusOnly = true; discussion = { ...DEMO, comments: [], summary: 'My focus', project: '' }; render(); return; }
    const done: Status = { name: 'Done', category: 'done' };
    const concludedComment: Comment = { id: 'c9', author: 'Mei', authorId: 'mei', created: '2026-11-14T10:00:00.000Z', markdown: '**Concluded:** payout retries on in production at 10%.\n\nResult: 0 double payouts in the first 1,000 retries.\n\nImpact: PAY-433 and PAY-418 can start.' };
    if (which === 'kan15') { showKan15(); return; }
    discussion = which === 'unlabelled'
      ? { ...DEMO, overlay: { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} }, comments: DEMO.comments.map((c) => ({ ...c, markdown: c.markdown.replace(/^\*\*[^*]+\*\*\s*/, '') })) }
      : which === 'done' ? { ...DEMO, status: done, comments: [...DEMO.comments] }
      : which === 'empty' ? { ...DEMO, comments: [] } // an issue with no comments yet
      : which === 'concluded' ? { ...DEMO, status: done, comments: [...DEMO.comments, concludedComment] }
      : DEMO;
    if (params.has('tamper')) discussion = { ...discussion, ledger: { records: [], differs: true } };
    render(); restoreView(); return;
  }
  // Follow the person's Jira theme: Jira sets the ADS token variables the stylesheet reads, light or dark.
  try { await (bridge ??= (await import('@forge/bridge')) as unknown as Bridge).view.theme.enable(); } catch { /* older hosts: light fallbacks */ }
  const context = (await view.getContext()) as { siteUrl?: string; accountId?: string; license?: { active?: boolean }; extension?: { type?: string; issue?: { key?: string }; project?: { key?: string } } };
  siteUrl = context.siteUrl ?? '';
  if (context.license?.active === false) showLicenceEnded(); // undefined (dev, staging, sharing links) keeps every control
  if (context.extension?.type === 'confluence:contentBylineItem') { panel.replaceChildren(el('p', 'muted', 'Reading the Jira work this page names…')); showPrd(((await invoke('prdState').catch((e: Error) => ({ error: `Couldn’t read the Jira work. ${e.message}` })))) as PrdState); return; }
  if (context.extension?.type === 'jira:adminPage') { panel.replaceChildren(el('p', 'crumbs', 'Flora'), el('h1', 'title', 'Flora settings'), channelsAdmin()); return; }
  issueKey = context.extension?.issue?.key ?? '';
  if (context.extension?.type === 'jira:issueGlance') { panel.replaceChildren(glanceView((await invoke('glanceView', { issueKey })) as GlanceData)); return; }
  projectKey = context.extension?.project?.key ?? issueKey.split('-')[0] ?? '';
  if (!issueKey) { await loadFocusPage(context.accountId); return; }
  await reload();
  restoreView();
}

// The glance view: the next step, what blocks it and the counts. Compact on purpose; the Flora panel holds the discussion.
interface GlanceData { next: string; blockers: { key: string; summary: string; status: string | null }[]; open: number; decided: number; error?: string }
// The demo thread's glance: its Next, its one blocker, one open question (c6) and one decision (c4).
const sampleGlance = (): GlanceData => ({ next: 'Roll the flag to 10% in production, after PAY-431 lands.', blockers: [{ key: 'PAY-431', summary: 'Webhook retries', status: 'In review' }], open: 1, decided: 1 });
function glanceView(g: GlanceData): HTMLElement {
  const box = el('section', 'glance-view');
  if (g.error) { box.append(el('p', 'small error', g.error)); return box; }
  const next = el('p', 'glance-next'); next.append(g.next ? withKeys(g.next, 'nowrap') : 'No next step yet. Mark one in the Flora panel.');
  box.append(el('p', 'label', 'Next step'), next);
  if (g.blockers.length) {
    box.append(el('p', 'label', 'Blocked by'));
    for (const b of g.blockers) { const p = el('p', 'small'); p.append(issueLink(b.key), document.createTextNode(` · ${[b.summary, b.status].filter(Boolean).join(' · ') || 'named in a Blocked comment'}`)); box.append(p); }
  }
  const counts = [g.open ? `${g.open} open question${g.open === 1 ? '' : 's'}` : '', g.decided ? `${g.decided} decided` : ''].filter(Boolean).join(' · ');
  if (counts) box.append(el('p', 'small muted glance-counts', counts));
  return box;
}

// Related issues load after the first paint; the panel never waits on them.
// The My focus page: the same box, no issue behind it, so no tray; items link back to their issues.
let focusOnly = false;
let waitingError = ''; // a failed search says so, rather than reading as "nothing is waiting"
let acrossError = '';
type FocusRead = { me: Discussion['me']; across?: AcrossRow[]; acrossError?: string; waiting?: WaitingRow[]; waitingError?: string; changed?: { items: ChangedItem[]; cleared: Record<string, unknown> }; reviews?: { rows: ReviewRow[]; more?: number; error?: string }; pending?: number };
let focusPending = 0; // issues My focus reads after the first paint
const FOCUS_CACHE_KEY = 'flora-focus-last';
let focusUpdating = false; // the list on screen is the last visit's while the fresh read runs
async function loadFocusPage(accountId?: string): Promise<void> {
  focusOnly = true;
  void loadTeam(null);
  void loadPriceOffer();
  let raw: string | null = null; try { raw = localStorage.getItem(FOCUS_CACHE_KEY); } catch { /* private mode */ }
  const last = focusFromCache(raw, accountId) as FocusRead | null;
  if (last) { focusUpdating = true; showFocus(last); } else panel.replaceChildren(...focusSkeleton());
  // Without a last visit the first rows paint first; with one, the full list replaces it in one step.
  const [mine, week] = await Promise.all([invoke('myFocus', { first: true }) as Promise<FocusRead>, invoke('concludedWeek') as Promise<{ rows?: ConcludedRow[] }>]);
  concludedWeek = week.rows ?? [];
  if (!last) showFocus(mine);
  const full = mine.pending ? ((await invoke('myFocus').catch(() => ({ ...mine, pending: false, acrossError: 'Jira didn\'t answer in time, so this list may be missing items. Open it again to retry.' }))) as FocusRead) : mine; // a failed full read keeps the first rows
  focusUpdating = false; showFocus(full);
  const partial = Boolean(full.acrossError || full.waitingError); // a partial read is never the "last full read"
  if (!partial) try { localStorage.setItem(FOCUS_CACHE_KEY, focusCacheEntry(full, accountId) as string); } catch { /* private mode or full */ }
}
// The first visit has no last read to show: the page's own header and three rows' worth of shape while Jira answers.
function focusSkeleton(): HTMLElement[] {
  const head = section('Changed under you');
  const rows = [0, 1, 2].map(() => el('div', 'skeleton-row'));
  return [el('p', 'crumbs', 'Flora'), el('h1', 'title', 'My focus'), head, ...rows, el('p', 'small muted', 'Checking what changed under your work · the first visit takes about 10 seconds, later ones open from the last read.')];
}
function showFocus(mine: FocusRead): void {
  const { me } = mine;
  focusPending = mine.pending ?? 0;
  across = mine.across ?? []; acrossError = mine.acrossError ?? '';
  waiting = mine.waiting ?? []; waitingError = mine.waitingError ?? '';
  changed = mine.changed ?? { items: [], cleared: {} }; reviews = mine.reviews ?? { rows: [] };
  discussion = { comments: [], overlay: { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} }, me, summary: 'My focus', project: '' };
  render();
}

// null reads the projects this person saved; a list (from Show) is searched and saved.
// A refused save keeps the rows already shown and says why, rather than "0 stuck". A saved set whose search failed shows
// the new projects with the error; a call that throws or times out says so instead of hanging on "reading the projects…".
async function loadTeam(projects: string[] | null, shown: typeof team = null): Promise<void> {
  try {
    const next = (await invoke('teamBlocked', projects ? { projects, save: true } : {})) as NonNullable<typeof team> & { notSaved?: boolean };
    team = next.notSaved && shown ? { ...shown, error: next.error } : next;
  } catch {
    team = { projects: projects ?? shown?.projects ?? [], rows: [], saved: shown?.saved, error: "Jira didn't answer in time. Press Show to try again." }; // `saved` keeps Team's place above Your list
  }
  render();
}
async function reload(): Promise<void> {
  if (discussion !== DEMO) discussion = (await invoke('discussion', { issueKey })) as Discussion;
  render();
  if (discussion === DEMO) return;
  const keys = mentionedKeys(statesOf(discussion.comments, discussion.overlay, issueKey) as States).map((m) => m.key);
  const found = (await invoke('related', { issueKey, keys }).catch(() => ({ issues: [], pages: [] }))) as { issues: Related[]; pages: LinkedPage[] }; // a failed read keeps the thread on screen
  related = new Map(found.issues.map((r) => [r.key, r]));
  pages = found.pages;
  render();
  if (!Object.values(discussion.overlay.anchors ?? {}).some((a) => a.items.length)) return;
  const elsewhere = (await invoke('anchorsElsewhere', { issueKey }).catch(() => ({}))) as { hits?: Record<string, AnchorHit[]> }; // a failed search leaves the thread's own hits
  discussion.anchorsElsewhere = elsewhere.hits ?? {};
  render();
}

function stateSelect(current: State | null, onPick: (state: State | '') => void, empty: string): HTMLSelectElement {
  const select = el('select', 'pick');
  select.setAttribute('aria-label', current ? `${empty.replace('…', '')} · now ${STATE_WORDS[current]}` : empty.replace('…', ''));
  select.append(new Option(empty, ''));
  for (const state of ALL_STATES) select.append(new Option(STATE_WORDS[state], state, false, current === state));
  select.addEventListener('change', () => onPick(select.value as State | ''));
  return select;
}

// In the demo there is no Forge behind the panel, so overlay changes apply locally and comments are described, not posted.
let isDemo = false;
// Where the person was: scroll and the unfolded questions, per issue, kept for this tab.
const viewKey = (): string => (focusOnly ? 'flora:view:focus' : `flora:view:${issueKey}`); // My focus keeps its own place
function saveView(): void { try { sessionStorage.setItem(viewKey(), JSON.stringify({ y: window.scrollY, q: heroQOpen, m: moreOpen })); } catch { /* storage blocked */ } }
function restoreView(): void { try { const v = JSON.parse(sessionStorage.getItem(viewKey()) ?? 'null') as { y: number; q: boolean; m?: boolean } | null; if (v) { heroQOpen = v.q; moreOpen = v.m ?? false; render(); window.scrollTo(0, v.y); setTimeout(() => window.scrollTo(0, v.y), 400); } } catch { /* nothing saved */ } }
let scrollTimer = 0;
window.addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = window.setTimeout(saveView, 200); });
const demo = (): boolean => isDemo;

async function policyComplies(f: PolicyFlag): Promise<void> {
  if (!discussion) return;
  if (demo()) { f.confirmedBy = discussion.me.displayName; f.confirmedAt = new Date().toISOString(); render(); return; }
  const r = (await invoke('policyComplies', { issueKey, pageId: f.pageId, version: f.version })) as { flags?: PolicyFlag[]; error?: string };
  if (r.flags) discussion.policyFlags = r.flags;
  render();
  if (r.error) flash(r.error, true);
}

async function policyChanges(f: PolicyFlag, text: string, note: HTMLElement): Promise<void> {
  if (!discussion) return;
  if (!text) { note.textContent = 'Say what changes, in one line'; return; }
  if (demo()) {
    f.changedBy = discussion.me.displayName; f.changedAt = new Date().toISOString();
    discussion.comments.push({ id: `c${discussion.comments.length + 1}`, author: discussion.me.displayName, authorId: discussion.me.accountId, created: f.changedAt, markdown: `**Decided:** ${text.replace(/\.$/, '')}. Because: “${f.pageTitle ?? f.title}” changed to version ${f.version}.` });
    render(); return;
  }
  const r = (await invoke('policyChanges', { issueKey, pageId: f.pageId, version: f.version, text })) as { flags?: PolicyFlag[]; error?: string };
  if (r.error) { note.textContent = r.error; return; }
  if (r.flags) discussion.policyFlags = r.flags;
  await reload();
}

// An overlay write answers with the new overlay, or with an error the person sees.
function applyOverlay(result: { overlay?: Overlay; error?: string }): void {
  if (result.error) flash(result.error, true);
  else if (result.overlay && discussion) discussion.overlay = result.overlay;
  render();
}
async function confirmUnaffected(dependentKey: string, sourceId: string, reason: string): Promise<void> {
  if (!discussion) return;
  if (demo()) { discussion.overlay.reviews[dependentKey] = { by: discussion.me.displayName, at: new Date().toISOString(), sourceId, reason }; render(); return; }
  applyOverlay((await invoke('review', { issueKey, dependentKey, sourceId, reason })) as { overlay?: Overlay; error?: string });
}

async function askOwner(dependentKey: string, sourceId: string, ownerId: string | null, note: HTMLElement, who: string, message: string): Promise<void> {
  if (demo()) { note.textContent = 'Demo · not posted'; return; }
  const result = (await invoke('askOwner', { issueKey, dependentKey, sourceId, ownerId, message })) as { ok?: boolean; error?: string };
  if (result.error) note.textContent = result.error; else note.replaceChildren('Comment posted on ', issueLink(dependentKey), `, mentioning ${who}.`);
}

// Every edit to a decision's fields keeps who, when, old and new. On a site the full record is Flora's ledger in app
// storage; the issue property is its mirror. The demo keeps the same record in memory, uncapped.
function rememberEdit(commentId: string, field: string, old: unknown, value: unknown): void {
  if (!discussion || JSON.stringify(old ?? null) === JSON.stringify(value ?? null)) return;
  const entry = { field, old: old ?? null, new: value ?? null, by: discussion.me.displayName, at: new Date().toISOString() };
  const history = (discussion.overlay.history ??= {});
  history[commentId] = [...(history[commentId] ?? []), entry];
  if (discussion.ledger) discussion.ledger.records.push({ commentId, ...entry });
}
const editsOf = (commentId: string): HistoryEntry[] => {
  const kept = (discussion?.ledger?.records ?? []).filter((r) => r.commentId === commentId);
  return kept.length ? kept : discussion?.overlay.history?.[commentId] ?? [];
};
const historyOf = (commentId: string, field: string): string => editsOf(commentId).filter((h) => h.field === field).map((h) => historyLine(h)).join('\n');
// History, visible rather than on hover: the count, and every edit unfolded in place, newest last.
const historyOpen = new Set<string>();
function historyRow(commentId: string): RowSpec | null {
  const edits = editsOf(commentId);
  if (!edits.length) return null;
  const value = el('span', 'history');
  const open = historyOpen.has(commentId);
  const toggle = el('button', 'link history-toggle', `${edits.length} edit${edits.length === 1 ? '' : 's'} ${open ? '⌄' : '›'}`); toggle.type = 'button'; toggle.setAttribute('aria-expanded', String(open));
  toggle.addEventListener('click', () => { if (open) historyOpen.delete(commentId); else historyOpen.add(commentId); render(); });
  value.append(toggle);
  if (open) { const list = el('ol', 'history-list'); for (const h of edits) list.append(el('li', 'small', historyLine(h))); value.append(list); }
  return { tag: 'History', value, empty: '' };
}
async function touch(decidedId: string, keys: string[], touchedPages: TouchedPage[] = []): Promise<void> {
  if (!discussion) return;
  if (demo()) {
    const label = (t?: { keys?: string[]; pages?: TouchedPage[] }): string[] => [...(t?.keys ?? []), ...(t?.pages ?? []).map((p) => p.title)];
    rememberEdit(decidedId, 'Affects', label(discussion.overlay.touches[decidedId]), label({ keys, pages: touchedPages })); if (keys.length || touchedPages.length) discussion.overlay.touches[decidedId] = { keys, pages: touchedPages, by: discussion.me.displayName, at: new Date().toISOString() }; else delete discussion.overlay.touches[decidedId]; render(); return; }
  const result = (await invoke('touch', { issueKey, decidedId, keys, pages: touchedPages })) as { overlay?: Overlay; error?: string; note?: string };
  applyOverlay(result);
  if (result.note) flash(result.note); // a restricted decision is never written to the page
}

async function setSource(commentId: string, url: string): Promise<void> {
  if (!discussion) return;
  if (url && !/^https?:\/\/\S+$/i.test(url)) { flash('Paste a link (https://…)', true); return; }
  if (demo()) { rememberEdit(commentId, 'Source', discussion.overlay.sources[commentId]?.url, url || null); if (url) discussion.overlay.sources[commentId] = { url, by: discussion.me.displayName, at: new Date().toISOString() }; else delete discussion.overlay.sources[commentId]; render(); return; }
  applyOverlay((await invoke('source', { issueKey, commentId, url })) as { overlay?: Overlay; error?: string });
}

async function settle(answerId: string, openId: string | null): Promise<void> {
  if (demo() && discussion) { rememberEdit(answerId, 'Answers', discussion.overlay.settles[answerId], openId); if (openId) discussion.overlay.settles[answerId] = openId; else delete discussion.overlay.settles[answerId]; render(); return; }
  applyOverlay((await invoke('settle', { issueKey, decidedId: answerId, openId })) as { overlay?: Overlay; error?: string });
}

// Not this: the likely answer is not the answer, so the question counts as open again.
async function notAnswer(openId: string, candidateId: string): Promise<void> {
  if (demo() && discussion) { rememberEdit(openId, 'Not the answer', discussion.overlay.notAnswers?.[openId]?.id, candidateId); (discussion.overlay.notAnswers ??= {})[openId] = { id: candidateId, by: discussion.me.displayName, at: new Date().toISOString() }; render(); return; }
  applyOverlay((await invoke('notAnswer', { issueKey, openId, candidateId })) as { overlay?: Overlay; error?: string });
}

// Mark as on your own comment keeps the state beside the comment (the overlay), leaving the text as written.
// "Also write the label into my comment" puts it in the text instead, so it survives an uninstall.
const WRITE_LABEL_KEY = 'flora:write-label';
const writeLabel = (): boolean => { try { return localStorage.getItem(WRITE_LABEL_KEY) === '1'; } catch { return false; } };
async function markMine(item: Stated, state: State | '', reason = '', notTaken = ''): Promise<string | null> {
  if (!discussion) return null;
  const inText = Boolean(item.state && !item.taggedBy); // the label was typed into the comment
  const toText = state ? writeLabel() : inText;
  if (demo()) {
    const c = discussion.comments.find((x) => x.id === item.id);
    if (c && (toText || inText)) c.markdown = c.markdown.replace(/^\s*\*\*[^*]+\*\*\s*:?\s*/, '');
    if (state && toText && c) { const clause = (name: string, value: string): string => (value.trim() ? ` ${name}: ${value.trim().replace(/\.$/, '')}.` : ''); c.markdown = `**${STATE_WORDS[state]}:** ${withoutReason(c.markdown)}${clause('Because', reason)}${clause('Not taken', notTaken)}${clause('Spec said', clauseOf(c.markdown, 'spec said'))}`; }
    if (state && !toText) discussion.overlay.tags[item.id] = { label: state, by: discussion.me.displayName, at: new Date().toISOString(), ...(reason.trim() ? { reason: reason.trim() } : {}), ...(notTaken.trim() ? { notTaken: notTaken.trim() } : {}) };
    else delete discussion.overlay.tags[item.id];
    render(); return null;
  }
  if (toText) {
    const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: state ? STATE_WORDS[state] : null, reason, notTaken })) as { error?: string };
    if (result?.error) return result.error;
    const untagged = (item.taggedBy ? await invoke('tag', { issueKey, commentId: item.id, label: null }) : {}) as { error?: string };
    await reload(); return untagged.error ?? null;
  }
  const result = (await invoke('tag', { issueKey, commentId: item.id, label: state || null, reason, notTaken })) as { overlay?: Overlay; error?: string };
  if (result.error) return result.error;
  const untexted = (inText ? await invoke('markOwn', { issueKey, commentId: item.id, label: null }) : {}) as { error?: string }; // one place per state: the typed label goes
  applyOverlay(result);
  if (inText) await reload();
  return untexted.error ?? null;
}
// The state control: Mark as… on every comment; on someone else's, Flora keeps the mark and the words stay. Picking Decided opens the why form
// where the caller places it. On someone else's comment this is the only control.
function stateControl(item: Stated, placeForm: (form: HTMLElement) => void, onError: (message: string) => void): HTMLSelectElement {
  const mine = item.authorId === discussion?.me.accountId;
  if (mine) {
    const own = stateSelect(item.state, async (state) => {
      if (!state && !item.state) return;
      if (state === 'decided') { placeForm(whyForm(item)); return; }
      const error = await markMine(item, state);
      if (error) { own.value = item.state ?? ''; onError(error); } // back to what is saved
    }, 'Mark as…');
    return own;
  }
  const select = stateSelect(item.taggedBy ? item.state : null, async (state) => {
    if (demo() && discussion) { if (state) await markByDrop(item.id, state); else { rememberEdit(item.id, 'Tag', discussion.overlay.tags[item.id]?.label, null); delete discussion.overlay.tags[item.id]; render(); } return; }
    applyOverlay((await invoke('tag', { issueKey, commentId: item.id, label: state || null })) as { overlay?: Overlay; error?: string });
  }, 'Mark as…');
  select.title = 'Someone else’s comment: Flora keeps your mark and their words stay as written';
  return select;
}
// Whether Mark as on your own comment also writes "Decided:" into its text. Beside the control it applies to.
function writeLabelBox(): HTMLElement {
  const pref = el('label', 'small write-label'); const box = el('input'); box.type = 'checkbox'; box.checked = writeLabel();
  box.addEventListener('change', () => { try { localStorage.setItem(WRITE_LABEL_KEY, box.checked ? '1' : '0'); } catch { /* private mode */ } });
  pref.append(box, document.createTextNode(' Also write the label into my comment'));
  return pref;
}
// The strip at the foot of a card without rows: the state control alone, and on your own comment the write-label box.
function actions(item: Stated): HTMLElement {
  const row = el('div', 'card-actions');
  row.append(stateControl(item, (form) => row.append(form), (message) => row.append(el('span', 'error', message))));
  if (item.authorId === discussion?.me.accountId) row.append(writeLabelBox());
  return row;
}
// A summary card head: the state as a lozenge. Mark as lives in the Original thread tab.
function controlHead(item: Stated): HTMLElement {
  const head = el('div', 'card-head');
  head.append(lozenge(STATE_WORDS[item.state!], item.state!), el('span', 'date', byline(item)));
  return head;
}

// Folded rows at a card's foot: a tag, a one-line value, Edit on hover. Click opens that row's editor alone, with
// Save and Cancel. Filled rows always show; the Add line for empty ones shows when the card is hovered or focused.
interface RowSpec { tag: string; value: Node | string | null; empty: string; editor?: (close: () => void) => HTMLElement }
// Filled rows show as rows. Empty rows the viewer can edit fold into one "Add why · source · …" line; empty rows they can't edit show nothing.
function foldedRows(specs: (RowSpec | null)[]): HTMLElement {
  const box = el('div', 'rows');
  let closeOpen: (() => void) | null = null;
  const mount = (spec: RowSpec, row: HTMLElement, onClose?: () => void): (() => void) => {
    const fold = (): void => {
      row.classList.remove('row-open');
      row.replaceChildren(el('span', 'row-tag', spec.tag), spec.value ?? el('span', 'row-none', spec.empty));
      if (spec.editor) { const edit = el('button', 'link row-edit', 'Edit'); edit.type = 'button'; edit.addEventListener('click', open); row.append(edit); }
    };
    const open = (): void => {
      closeOpen?.();
      closeOpen = onClose ?? fold;
      row.classList.add('row-open');
      row.replaceChildren(el('span', 'row-tag', spec.tag), spec.editor!(() => { closeOpen = null; if (onClose) onClose(); else { fold(); row.querySelector<HTMLElement>('.row-edit')?.focus(); } }));
      row.querySelector<HTMLElement>('.row-editor :is(input, select, textarea, button)')?.focus();
    };
    fold();
    return open;
  };
  const addable: RowSpec[] = [];
  for (const spec of specs) {
    if (!spec) continue;
    if (spec.value === null) { if (spec.editor) addable.push(spec); continue; }
    const row = el('div', 'row');
    mount(spec, row);
    box.append(row);
  }
  if (addable.length) {
    const add = el('div', 'row row-empty row-add');
    add.append(el('span', 'row-tag', 'Add'));
    const links = el('span', 'row-add-links'); // wraps on a phone; each "· word" stays whole
    add.append(links);
    addable.forEach((spec, i) => {
      const item = el('span', 'nowrap', i ? '· ' : '');
      links.append(...(i ? [' '] : []), item);
      const link = el('button', 'link', spec.tag === 'Superseded' ? 'superseded by' : spec.tag.toLowerCase()); link.type = 'button';
      link.addEventListener('click', () => {
        const row = el('div', 'row');
        box.insertBefore(row, add);
        mount(spec, row, () => { row.remove(); link.focus(); })(); // cancelled: the row goes back into the Add line
      });
      item.append(link);
    });
    box.append(add);
  }
  return box;
}
function editor(control: HTMLElement, onSave: () => void | Promise<void>, close: () => void): HTMLElement {
  const box = el('div', 'row-editor');
  const save = el('button', 'button primary', 'Save'); save.type = 'button'; save.addEventListener('click', () => void onSave());
  const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', close);
  const buttons = el('div', 'compose-actions'); buttons.append(save, cancel);
  box.append(control, buttons);
  return box;
}
const quoteBy = (q: Stated): HTMLElement => { const s = el('span'); s.append(el('q', 'row-quote', firstLine(q.text)), ` · ${q.author}`); return s; };

// WHY and NOT TAKEN live in the comment's own text, so they are added while empty and read from the text after.
async function addClause(item: Stated, reason: string, notTaken: string): Promise<string | null> {
  if (!discussion) return null;
  // A decision marked beside the comment keeps its why there too; one typed into the text gets it in the text.
  if (item.taggedBy && item.authorId === discussion.me.accountId) { const tag = discussion.overlay.tags[item.id]; return markMine(item, 'decided', reason || tag?.reason || '', notTaken || tag?.notTaken || ''); }
  if (demo()) {
    const c = discussion.comments.find((x) => x.id === item.id);
    const clause = (name: string, value: string | null): string => (value?.trim() ? ` ${name}: ${value.trim().replace(/\.$/, '')}.` : '');
    if (c) c.markdown = `**Decided:** ${withoutReason(c.markdown.replace(/^\*\*[^*]+\*\*\s*/, ''))}${clause('Because', reason || reasonOf(item.text))}${clause('Not taken', notTaken || ruledOut(item.text))}${clause('Spec said', clauseOf(item.text, 'spec said'))}`;
    render(); return null;
  }
  const result = (await invoke('markOwn', { issueKey, commentId: item.id, label: 'Decided', reason, notTaken })) as { error?: string };
  if (result?.error) return result.error;
  await reload();
  return null;
}
function clauseRows(item: Stated): RowSpec[] {
  const mine = item.authorId === discussion?.me.accountId;
  const why = reasonOf(item.text);
  const out = ruledOut(item.text);
  const spec = clauseOf(item.text, 'spec said') || null;
  const add = (name: 'Because' | 'Not taken', placeholder: string) => (close: () => void): HTMLElement => {
    const input = el('input'); input.placeholder = placeholder;
    return editor(input, async () => { const error = await addClause(item, name === 'Because' ? input.value : '', name === 'Not taken' ? input.value : ''); if (error) input.after(el('span', 'error', error)); }, close);
  };
  return [
    { tag: 'Why', value: why, empty: 'not yet', editor: mine && !why ? add('Because', 'e.g. partner allows 10 requests a second') : undefined },
    { tag: 'Not taken', value: out ? (notTakenOptions(out) as string[]).join(' · ') : null, empty: 'not yet', editor: mine && !out ? add('Not taken', 'e.g. 5 retries · a separate webhook budget') : undefined },
    ...(spec ? [{ tag: 'Spec said', value: spec, empty: '' }] : []), // the spec text this decision overrides, as the recorder wrote it
  ];
}
function ownerRow(item: Stated): RowSpec {
  const owner = decisionOwner(item);
  const changes = item.id ? historyOf(item.id, 'Owner') : '';
  const worded = owner ? null : (ownerInText(item.text) as string | null); // "Mei owns it" when nobody picked an owner
  const value = owner?.name ? (() => { const v = el('span', undefined, owner.name); if (changes) v.title = changes; return v; })()
    : worded ? (() => { const v = el('span', 'owner-worded'); v.append(worded, el('span', 'small muted', ' · from the comment')); return v; })() : null;
  return { tag: 'Owner', value, empty: 'not set', editor: (close) => { const pick = ownerPick(item); return editor(pick, () => saveOwner(item, pick.value, pick.selectedOptions[0]?.text ?? ''), close); } };
}
// Which open question a Decided or Next answers. No row when the thread has no open question and none is picked.
function answersRow(item: Stated & { settles?: Stated | null }, states: States): RowSpec | null {
  if (!states.open.length && !item.settles) return null;
  return { tag: 'Answers', value: item.settles ? quoteBy(item.settles) : null, empty: 'none', editor: (close) => {
    const pick = el('select', 'pick');
    pick.append(new Option('Pick…', ''));
    for (const open of [...states.open, ...(item.settles ? [item.settles] : [])]) pick.append(new Option(firstLine(open.text), open.id, false, item.settles?.id === open.id));
    return editor(pick, () => settle(item.id, pick.value || null), close);
  } };
}
// Affects: the decision's own pick of the issues and pages it changes. Nothing is pre-ticked; Save writes the set.
function affectsRow(item: Stated): RowSpec {
  const touches = discussion?.overlay.touches?.[item.id];
  const keys = touches?.keys ?? [];
  const pagesPicked = touches?.pages ?? [];
  let value: HTMLElement | null = null;
  if (keys.length || pagesPicked.length) { value = el('span', 'row-chips'); for (const k of keys) value.append(el('span', 'chip', k)); for (const p of pagesPicked) value.append(el('span', 'chip', p.title)); const changes = historyOf(item.id, 'Affects'); if (changes) value.title = changes; }
  const editable = related.size > 0 || pages.some((p) => p.id);
  if (!editable) return { tag: 'Affects', value, empty: 'No linked issues or pages' };
  return { tag: 'Affects', value, empty: 'none', editor: (close) => {
    const picked = new Set(keys);
    const pickedPages = new Map(pagesPicked.map((p) => [p.id, p]));
    const chips = el('span', 'row-chips');
    const chip = (text: string, on: () => boolean, flip: () => void, titles: [string, string]): void => {
      const toggle = el('button', `chip toggle${on() ? ' chip-on' : ''}`, text); toggle.type = 'button'; toggle.title = on() ? titles[0] : titles[1];
      toggle.addEventListener('click', () => { flip(); toggle.classList.toggle('chip-on', on()); toggle.title = on() ? titles[0] : titles[1]; });
      chips.append(toggle);
    };
    for (const key of related.keys()) chip(key, () => picked.has(key), () => { if (picked.has(key)) picked.delete(key); else picked.add(key); }, [`${key} · affected`, `Mark ${key} as affected`]);
    for (const page of pages.filter((p) => p.id)) { const id = page.id as string; chip(page.title, () => pickedPages.has(id), () => { if (pickedPages.has(id)) pickedPages.delete(id); else pickedPages.set(id, { id, title: page.title, url: page.url }); }, ['Affected · page notified', 'Mark page as affected']); }
    return editor(chips, () => touch(item.id, [...picked], [...pickedPages.values()]), close);
  } };
}
// Source: where the decision was made when that was elsewhere (Slack, a meeting), as a link a person pasted.
function sourceRow(item: Stated): RowSpec {
  const src = discussion?.overlay.sources?.[item.id];
  let value: HTMLElement | null = null;
  if (src) {
    let host = src.url; try { host = new URL(src.url).hostname.replace(/^www\./, ''); } catch { /* shown as typed */ }
    const a = externalAnchor('row-link', `${host} ↗`, src.url); a.setAttribute('aria-label', `Source: ${host}, opens in a new tab`);
    a.title = [`Added by ${src.by} · ${when(src.at)}`, historyOf(item.id, 'Source')].filter(Boolean).join('\n');
    const wrap = el('span'); wrap.append(a, el('span', 'small muted', ` · added ${when(src.at)} by ${src.by}`));
    value = wrap;
  } else {
    // A cleared Source stays visible: who cleared it and when, so removing the evidence leaves a trace.
    const last = editsOf(item.id).filter((h) => h.field === 'Source').pop();
    if (last) value = el('span', 'small muted source-cleared', `cleared ${when(last.at)} by ${last.by}${last.old ? ` · was ${String(last.old)}` : ''}`);
  }
  return { tag: 'Source', value, empty: 'none', editor: (close) => { const input = el('input'); input.type = 'url'; input.placeholder = 'https://…'; input.value = src?.url ?? ''; return editor(input, () => setSource(item.id, input.value.trim()), close); } };
}

const avatar = (name: string, className = 'avatar'): HTMLElement => el('span', className, initials(name));
const label = (text: string, className = 'label'): HTMLElement => el('p', className, text);

// Text with its issue keys emphasised and kept on one line; 'nowrap' keeps them unbroken without the bold.
function withKeys(text: string, plain?: 'nowrap'): HTMLElement {
  const span = el('span');
  let last = 0;
  for (const m of text.matchAll(ISSUE_KEY)) {
    span.append(document.createTextNode(text.slice(last, m.index)), plain ? el('span', 'nowrap', m[0]) : el('b', 'key', m[0]));
    last = (m.index ?? 0) + m[0].length;
  }
  span.append(document.createTextNode(text.slice(last)));
  return span;
}

// The hero: the next move in large type, who owns it, and on the right what its own sentence says must happen first.
let heroQOpen = false; // the open questions unfolded under the next step
let moreOpen = false; // "More on this issue" unfolded
let focusMoreOpen = false; // "Your list, reviews and team" unfolded
function hero(next: Stated & { settles: Stated | null }, states: States): HTMLElement {
  const card = el('section', 'hero');
  const left = el('div', 'hero-main');
  const head = el('div', 'hero-label-row');
  head.append(lozenge(STATE_WORDS.next, 'next'));
  left.append(head);
  const t = firstLine(next.text); left.append(el('h2', 'hero-title', /[.?!]$/.test(t) ? t : `${t}.`));
  const meta = el('p', 'hero-meta');
  meta.append(avatar(next.author), document.createTextNode(`${next.author} · ${when(next.created)}`));
  left.append(meta);
  // How many open questions still wait, as a jump to them; the Answers row below carries the pick.
  // The open questions unfold in place under the next step; nothing scrolls.
  const stillOpen = stillOpenOf(states); // likely answered ones are not counted until linked or dismissed
  if (!next.settles && stillOpen.length) {
    const a = el('button', 'link hero-q small', `${stillOpen.length} open question${stillOpen.length === 1 ? '' : 's'} ${heroQOpen ? '⌄' : '›'}`); a.type = 'button'; a.setAttribute('aria-expanded', String(heroQOpen));
    a.addEventListener('click', () => { heroQOpen = !heroQOpen; saveView(); render(); });
    left.append(a);
    if (heroQOpen) { const list = el('div', 'hero-qs'); for (const q of stillOpen) list.append(el('p', 'small', `${firstLine(q.text)} · ${q.author}`)); left.append(list); }
  }
  left.append(foldedRows([ownerRow(next), answersRow(next, states)]));
  card.append(left);
  const blockers = blockersHere(states);
  if (blockers.length) {
    const right = el('div', 'hero-before');
    right.append(label('Waiting on'));
    for (const blocker of blockers) {
      const b = related.get(blocker.key);
      const info = blocker as { key: string; via: string; summary?: string; status?: string | null };
      const line = el('p', 'before-key');
      line.append(issueLink(blocker.key));
      // Holder and status from the related read when it is in; until then the panel read's own status, never a gap.
      if (b) line.append(document.createTextNode(`: ${b.status} · ${holderText(b.holder ?? b.owner ?? 'unassigned', b.holderRole)}`));
      else line.append(document.createTextNode(info.status ? `: ${info.status}` : info.via === 'link' ? '' : ': named in a Blocked comment'));
      right.append(line);
    }
    // One age for the issue, from the rule My focus uses (blockedSince), so the two never disagree.
    right.append(el('p', 'small muted hero-waiting', waitingFor(waitingSince(states))));
    card.append(right);
  }
  return card;
}

// Concluded on Done: three one-line fields become one comment in the person's name, so a closed ticket says why.
// The draft lives outside the DOM because every step re-renders the panel.
const CONCLUDE_STEPS = ['What', 'Result', 'Impact', 'Review'] as const;
const CONCLUDE_FIELDS = ['what', 'result', 'impact'] as const;
let concludeStep = 0;
let concludeDraft: Record<typeof CONCLUDE_FIELDS[number], string> = { what: '', result: '', impact: '' };
// The draft is kept for this tab, per issue, so a reload mid-way returns to the same step.
const draftKey = (): string => `flora:conclude:${issueKey}`;
let draftLoaded = '';
const saveDraft = (): void => { try { sessionStorage.setItem(draftKey(), JSON.stringify({ step: concludeStep, draft: concludeDraft })); } catch { /* storage blocked */ } };
const loadDraft = (): void => {
  if (draftLoaded === issueKey) return;
  draftLoaded = issueKey;
  try { const v = JSON.parse(sessionStorage.getItem(draftKey()) ?? 'null') as { step: number; draft: typeof concludeDraft } | null; if (v) { concludeStep = v.step; concludeDraft = v.draft; } } catch { /* nothing saved */ }
};
const resetConclude = (): void => { concludeStep = 0; concludeDraft = { what: '', result: '', impact: '' }; try { sessionStorage.removeItem(draftKey()); } catch { /* storage blocked */ } };
const sentence = (value: string): string => `${value.trim().replace(/\.$/, '')}.`;
async function conclude(what: string, result: string, impact: string, note: HTMLElement): Promise<void> {
  if (!discussion || !what.trim()) { note.textContent = 'Say what was done, in one line.'; return; }
  if (demo()) {
    const line = (name: string, value: string): string => (value.trim() ? `\n\n${name}: ${sentence(value)}` : '');
    discussion.comments.push({ id: `c${discussion.comments.length + 1}`, author: discussion.me.displayName, authorId: discussion.me.accountId, created: new Date().toISOString(), markdown: `**Concluded:** ${sentence(what)}${line('Result', result)}${line('Impact', impact)}` });
    resetConclude();
    render(); return;
  }
  const r = (await invoke('conclude', { issueKey, what, result, impact })) as { ok?: boolean; error?: string };
  if (r.error) { note.textContent = r.error; return; }
  resetConclude();
  await reload();
}
// One step open at a time: What, Result, Impact, then Review shows the comment as it will post. Only What is required.
function concludeForm(): HTMLElement {
  loadDraft();
  const card = el('section', 'hero hero-concluded');
  const main = el('div', 'hero-main');
  main.append(label('Concluded', 'label hero-label'), el('h2', 'hero-title', 'What closed this issue?'));
  const bar = el('div', 'steps-bar');
  CONCLUDE_STEPS.forEach((_, i) => bar.append(el('span', `steps-seg${i <= concludeStep ? ' on' : ''}`)));
  main.append(bar, el('p', 'small', `Step ${concludeStep + 1} of ${CONCLUDE_STEPS.length}`));
  const rows = el('div', 'rows');
  const note = el('p', 'small error');
  let input: HTMLInputElement | null = null;
  const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button';
  const hasDraft = (): boolean => concludeStep > 0 || CONCLUDE_FIELDS.some((f) => concludeDraft[f].trim());
  const commit = (): void => { if (input) concludeDraft[CONCLUDE_FIELDS[concludeStep]!] = input.value; saveDraft(); };
  const go = (step: number): void => { commit(); concludeStep = step; saveDraft(); pendingFocus = step < CONCLUDE_FIELDS.length ? '.hero-concluded .row-open input' : '.hero-concluded .button.primary'; render(); };
  CONCLUDE_FIELDS.forEach((field, i) => {
    const row = el('div', `row${i === concludeStep ? ' row-open' : ''}`);
    row.append(el('span', 'row-tag', CONCLUDE_STEPS[i]));
    if (i === concludeStep) {
      input = el('input'); input.type = 'text'; input.value = concludeDraft[field]; input.placeholder = i === 0 ? 'What was done' : 'Optional';
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } }); // the Enter must not also press the button focused next
      input.addEventListener('input', () => { commit(); cancel.hidden = !hasDraft(); });
      row.append(input);
    } else {
      row.append(concludeDraft[field] ? el('span', undefined, concludeDraft[field]) : el('span', 'row-none', i < concludeStep ? 'skipped' : ''));
      if (i < concludeStep) { const edit = el('button', 'link row-edit', 'Edit'); edit.type = 'button'; edit.addEventListener('click', () => go(i)); row.append(edit); }
    }
    rows.append(row);
  });
  main.append(rows);
  const review = concludeStep === CONCLUDE_STEPS.length - 1;
  if (review) {
    const preview = el('div', 'review-preview');
    const first = el('p'); first.append(el('b', undefined, 'Concluded:'), ` ${sentence(concludeDraft.what)}`);
    preview.append(first);
    if (concludeDraft.result.trim()) preview.append(el('p', undefined, `Result: ${sentence(concludeDraft.result)}`));
    if (concludeDraft.impact.trim()) preview.append(el('p', undefined, `Impact: ${sentence(concludeDraft.impact)}`));
    main.append(preview);
  }
  const next = (): void => {
    commit();
    if (concludeStep === 0 && !concludeDraft.what.trim()) { note.textContent = 'What was done is required'; return; }
    go(concludeStep + 1);
  };
  const buttons = el('div', 'steps-actions');
  cancel.addEventListener('click', () => { resetConclude(); pendingFocus = '.hero-concluded .row-open input'; render(); });
  cancel.hidden = !hasDraft();
  const right = el('div', 'steps-right');
  if (concludeStep > 0) { const back = el('button', 'button', 'Back'); back.type = 'button'; back.addEventListener('click', () => go(concludeStep - 1)); right.append(back); }
  if (review) {
    const save = el('button', 'button primary', 'Record as Concluded'); save.type = 'button'; save.title = 'Posted as a comment in your name';
    save.addEventListener('click', () => void conclude(concludeDraft.what, concludeDraft.result, concludeDraft.impact, note));
    right.append(save);
  } else { const forward = el('button', 'button primary', 'Next'); forward.type = 'button'; forward.addEventListener('click', next); right.append(forward); }
  buttons.append(cancel, right);
  main.append(note, buttons);
  card.append(main);
  return card;
}
// The Concluded card stands where the Next hero stood, and stays even if the issue is reopened: the status sits beside it.
function concludedCard(item: Stated): HTMLElement {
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
  main.append(meta);
  card.append(main);
  return card;
}

const waitingFor = (since: string | null): string => {
  if (!since) return 'waiting · no date';
  const days = Math.floor((Date.now() - Date.parse(since)) / 86400000);
  return days < 1 ? 'waiting since today' : `waiting ${days} day${days === 1 ? '' : 's'}`;
};
// Forge's iframe does not let a plain link open a tab; the bridge router does. The href stays for hover and copy.
async function openIssue(key: string): Promise<void> { const b = (bridge ??= (await import('@forge/bridge')) as unknown as Bridge); await b.router.open(`/browse/${key}`); }
// A link out of the panel (page, PR, pasted source) opens through the router too; the demo page is no frame, so it keeps the plain link.
function externalAnchor(className: string, text: string, url: string): HTMLAnchorElement {
  const a = el('a', className, text); a.href = url; a.target = '_blank'; a.rel = 'noopener';
  a.addEventListener('click', (e) => { if (demo()) return; e.preventDefault(); void (async () => { const b = (bridge ??= (await import('@forge/bridge')) as unknown as Bridge); await b.router.open(url); })(); });
  return a;
}
// The PRD line's popup: the line as a headline with its counts, the changes behind it, and the one action.
interface PrdChange { kind: 'decision' | 'scope' | 'slip'; key: string; text: string; at: string | null; by: string; commentId?: string | null; label?: string; minor?: boolean; history?: boolean; decision?: string; specSaid?: string; specWhere?: string; carried?: boolean }
interface PrdCount { kind: PrdChange['kind']; n: number; text: string }
interface PrdState { error?: string; keys: string[]; read?: number; title: string | null; since?: string; counts?: PrdCount[]; against?: number; shown: PrdChange[]; more: number; queriesSkipped?: number; stillDiffers?: number; next?: { version: number; effectiveDate: string | null } | null; held?: { by: string; at: string; earlier: number } | null }
const PRD_WORD: Record<PrdChange['kind'], string> = { decision: 'Decided', scope: 'Scope', slip: 'Slipped' };
const PRD_DECISION: PrdChange = { kind: 'decision', key: 'PAY-412', text: 'One shared retry budget: max 3 retries with exponential backoff, and webhook retries share it · spec v7 said "webhook retries have their own budget"', decision: 'One shared retry budget: max 3 retries with exponential backoff, and webhook retries share it', specSaid: 'webhook retries have their own budget', specWhere: 'spec v7 said', at: '2026-11-04T10:05:00.000Z', by: 'Arjun', commentId: 'c4' };
// The demo thread's decision (c4) and its Spec said, as the page line reads them: one story across the demo views.
const samplePrd = (): PrdState => ({ keys: ['PAY-412', 'PAY-431', 'PAY-440'], read: 3, title: 'Since v7 was approved: 1 decision against the spec, 1 scope change, 1 slip', since: 'Since v7 was approved', against: 1, more: 0,
  counts: [{ kind: 'decision', n: 1, text: '1 decision' }, { kind: 'scope', n: 1, text: '1 scope change' }, { kind: 'slip', n: 1, text: '1 slip' }],
  shown: [PRD_DECISION,
    { kind: 'scope', key: 'PAY-440', text: 'Added: Retry report for finance', at: '2026-11-22T09:00:00.000Z', by: 'Dana' },
    { kind: 'slip', key: 'PAY-431', text: 'Moved from Sprint 14 to Sprint 15', history: true, at: '2026-11-24T08:00:00.000Z', by: 'Arjun' }] });
// After Still holds in the demo: nothing changed since, and the decision against the spec from before still differs (prdLine).
const sampleReviewed = (): PrdState => ({ ...samplePrd(), title: 'Since you said it still holds: nothing changed · 1 decision still differs from the spec', since: 'Since you said it still holds', counts: [], against: 0, stillDiffers: 1, shown: [{ ...PRD_DECISION, carried: true }], held: { by: 'you', at: new Date().toISOString(), earlier: 0 } });
const HISTORY_TAB = '?page=com.atlassian.jira.plugin.system.issuetabpanels%3Achangehistory-tabpanel';
const countChip = (c: PrdCount, against: number): string => (c.kind !== 'decision' || !against ? c.text : against === c.n ? `${c.text} against the spec` : `${c.text} (${against} against the spec)`);
function prdView(state: PrdState, undoable = false): HTMLElement {
  const box = el('section', 'prd');
  if (state.error) { box.append(el('p', 'error', state.error)); return box; }
  if (!state.keys.length) { box.append(el('p', 'small muted', 'This page names no Jira issues. Add a Jira issue to the page and Flora lists what changes in it.')); return box; }
  const unread = state.read === 0; // no issue read: claim no change and offer nothing to confirm
  const counts = unread ? [] : state.counts ?? [];
  const total = counts.reduce((n, c) => n + c.n, 0);
  const since = state.since ?? (state.title ?? '').split(':')[0] ?? '';
  const changedLine = `${total ? `${total} ${total === 1 ? 'thing' : 'things'}` : 'Nothing'} in Jira changed ${since.charAt(0).toLowerCase()}${since.slice(1)}`;
  // A decision against the spec from before the last Still holds still counts, but not as a change since then.
  const differs = state.stillDiffers ? `${state.stillDiffers} ${state.stillDiffers === 1 ? 'decision still differs' : 'decisions still differ'} from the spec` : '';
  box.append(el('h2', 'prd-headline', unread ? state.title ?? 'Flora could not read the issues this page names' : !total && differs ? differs : changedLine));
  if (counts.length || differs) {
    const chips = el('p', 'prd-counts');
    for (const c of counts) chips.append(el('span', 'prd-count', countChip(c, state.against ?? 0)));
    if (differs) chips.append(el('span', 'prd-count', total ? differs : changedLine));
    box.append(chips);
  }
  if (!unread) box.append(el('p', 'small muted', 'Each decision’s owner gets one Jira @mention when what it rests on changes, until they confirm it on their issue.'));
  for (const c of state.shown) {
    const row = el('div', 'prd-row');
    // Why this: the exact comment a decision is, the issue's history for an edit or a slip, else the issue.
    const why = el('a', 'row-link', 'Why this'); why.target = '_blank'; why.rel = 'noopener';
    why.href = c.commentId ? `${siteUrl}/browse/${c.key}?focusedCommentId=${c.commentId}` : `${siteUrl}/browse/${c.key}${c.history ? HISTORY_TAB : ''}`;
    // A plain link does not open from inside the app frame; the bridge router does.
    why.addEventListener('click', (e) => { e.preventDefault(); if (demo()) flash(`Demo · opens ${c.key}${c.commentId ? ' at the decision comment' : c.history ? ' at its history' : ''}`); else void (async () => { const b = (bridge ??= (await import('@forge/bridge')) as unknown as Bridge); await b.router.open(why.href); })(); });
    const meta = el('span', 'small muted', c.by);
    const part = (bit: string | HTMLElement): void => { const after = Boolean(meta.textContent); const span = el('span', 'nowrap', `${after ? '· ' : ''}${typeof bit === 'string' ? bit : ''}`); if (typeof bit !== 'string') span.append(bit); meta.append(after ? ' ' : '', span); }; // "· part" wraps as one, no dangling dot
    if (c.at) part(dayMonthYear(c.at));
    if (c.minor) part('not counted');
    if (c.carried) part('from before the last check'); // shown, not counted
    part(why);
    const text = el('span', 'focus-text', c.decision ?? c.text);
    row.append(lozenge(c.label ?? PRD_WORD[c.kind], 'neutral'), issueAnchor(c.key, 'key', c.key), text);
    if (c.decision && c.specSaid) {
      const diff = el('span', 'prd-diff small');
      diff.append(`${firstLine(c.specWhere ?? 'spec said')}: `, el('del', undefined, c.specSaid)); // the decision itself is the row's text
      row.append(diff);
    }
    row.append(meta);
    box.append(row);
  }
  if (state.more) box.append(el('p', 'small muted', `${state.more} more on the issues this page names`));
  if (state.next) box.append(el('p', 'small muted', `Version ${state.next.version} is approved${state.next.effectiveDate ? ` and takes effect ${dayMonthYear(state.next.effectiveDate)}` : ''}; this line counts from the version in force until then, and open work due after that date is a slip.`));
  // Who said it still holds, and that it has been before: the history stays with the page. Undo joins the same line.
  if (state.held || undoable) box.append(heldLine(state.held ?? null, undoable));
  if (!undoable && state.counts?.length) box.append(reviewButton()); // nothing new since: nothing to confirm
  if (unread) return box; // the headline already says none could be read
  const read = state.read ?? state.keys.length;
  const named = state.keys.length;
  const rest = named > 20 ? 'past the first 20 or not open to you' : 'not open to you';
  const footer = el('p', 'small muted');
  footer.append(`Read ${read} of the ${named} issue${named === 1 ? '' : 's'} this page names${read < named ? ` (the rest are ${rest})` : ''}: `, withKeys(`${state.keys.slice(0, 6).join(', ')}${named > 6 ? ', …' : ''}`, 'nowrap'), state.queriesSkipped ? ` · ${state.queriesSkipped} more Jira list${state.queriesSkipped === 1 ? '' : 's'} on this page not read` : '');
  box.append(footer);
  return box;
}
// Still holds moves the line for every reader, so it asks first; Undo stays for ten seconds after.
let prdBefore: PrdState | null = null;
function reviewButton(): HTMLElement {
  const hold = el('button', 'button write', 'Still holds'); hold.type = 'button';
  hold.title = 'The page still says what the work does; count changes from now';
  hold.addEventListener('click', () => {
    const ask = el('div', 'prd-confirm');
    const reset = el('button', 'button primary', 'Still holds'); reset.type = 'button';
    const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button';
    ask.append(el('span', 'small', 'Count from now for everyone who reads this page?'), reset, cancel);
    cancel.addEventListener('click', () => { ask.replaceWith(hold); hold.focus(); });
    reset.addEventListener('click', () => void markReviewed(reset));
    hold.replaceWith(ask); reset.focus();
  });
  return hold;
}
async function markReviewed(reset: HTMLButtonElement): Promise<void> {
  document.querySelector('.demo-note')?.remove(); // a Why this note belongs to the rows this replaces
  const before = (panel.firstElementChild as HTMLElement & { prdState?: PrdState } | null)?.prdState ?? null;
  if (demo()) { prdBefore = before; showPrd(sampleReviewed(), true); return; }
  reset.disabled = true;
  const next = (await invoke('prdStillHolds').catch((e: Error) => ({ error: `Not saved · ${e.message}` }))) as PrdState;
  reset.disabled = false;
  if (next.error) { flash(next.error, true); return; } // the rows stay; only the answer failed
  prdBefore = before; showPrd(next, true);
}
function heldLine(held: PrdState['held'], undoable: boolean): HTMLElement {
  const line = el('p', `small muted${undoable ? ' prd-undo' : ''}`, held ? `Still holds · ${held.by} · ${when(held.at)}${held.earlier ? ` · ${held.earlier} earlier` : ''}` : 'Still holds');
  if (!undoable) return line;
  const tail = el('span', 'nowrap', '· '); // "· Undo" wraps as one
  line.append(' ', tail);
  const undo = el('button', 'link', 'Undo'); undo.type = 'button';
  undo.addEventListener('click', async () => {
    if (demo()) { showPrd(prdBefore ?? samplePrd()); return; }
    undo.disabled = true; // a second press would send a second undo
    const back = (await invoke('prdStillHolds', { undo: true }).catch((e: Error) => ({ error: `Not undone · ${e.message}` }))) as PrdState;
    if (back.error) { undo.disabled = false; flash(back.error, true); return; }
    showPrd(back);
  });
  tail.append(undo);
  // After ten seconds Undo goes; focus moves only if it was on Undo, so a reader elsewhere on the page stays put.
  setTimeout(() => {
    if (!line.isConnected) return;
    const hadFocus = document.activeElement === undo;
    tail.previousSibling?.remove(); tail.remove(); line.classList.remove('prd-undo');
    const shown = (panel.firstElementChild as HTMLElement & { prdState?: PrdState } | null)?.prdState;
    if (shown?.counts?.length) line.after(reviewButton()); // an undated change still counts: it can be confirmed again
    if (hadFocus) focusHeadline();
  }, 10000);
  return line;
}
function showPrd(state: PrdState, undoable = false): void {
  const view = prdView(state, undoable) as HTMLElement & { prdState?: PrdState };
  view.prdState = state;
  panel.replaceChildren(view);
  if (undoable) view.querySelector<HTMLElement>('.prd-undo .link')?.focus({ preventScroll: true }); else focusHeadline();
}
function focusHeadline(): void {
  const headline = panel.querySelector<HTMLElement>('.prd-headline');
  if (!headline) return;
  if (!headline.hasAttribute('tabindex')) headline.tabIndex = -1; // focusable by script, not a Tab stop
  headline.focus({ preventScroll: true });
}
function issueAnchor(key: string, className: string, text?: string): HTMLAnchorElement {
  const a = el('a', className, text); a.href = `${siteUrl}/browse/${key}`; a.target = '_blank'; a.rel = 'noopener';
  a.addEventListener('click', (e) => { e.preventDefault(); if (demo()) demoOpen(key); else void openIssue(key); });
  return a;
}
// The demo has one issue to open; any other key says where it would open, so no click is dead.
function demoOpen(key: string): void {
  if (key === 'PAY-412') { const params = new URLSearchParams(location.search); params.set('demo', '1'); location.search = params.toString(); return; }
  flash(`Demo · ${key} opens in Jira`);
}
// One short line at the foot of the window: where a demo link would go, or why a save did not happen.
function flash(text: string, error = false, link: HTMLElement | null = null): void {
  document.querySelector('.demo-note')?.remove();
  const note = el('p', `demo-note${error ? ' error-note' : ''}`); note.setAttribute('role', error ? 'alert' : 'status');
  note.append(withKeys(text, 'nowrap')); // "PAY-412" in a save error never breaks at its hyphen
  if (link) note.append(' ', link);
  document.body.append(note); setTimeout(() => note.remove(), error || link ? 6000 : 2500);
}
function issueLink(key: string): HTMLAnchorElement { return issueAnchor(key, 'key', key); }
interface FinishedSample { key: string; unmarked?: string; page?: { url?: string | null; error?: string } | null }
function sampleLine(made: FinishedSample, lead: string): HTMLElement {
  const line = el('p', 'muted');
  // The spec page leads: its line and Why this are the first thing to open.
  if (made.page?.url) {
    line.append(`${lead} `, externalAnchor('row-link', 'the sample spec page ↗', made.page.url), '. Start there: its line says what changed in ', issueLink(made.key), ', and Why this opens the comment behind each row.');
    if (made.unmarked) line.append(' ', issueLink(made.unmarked), ' is a plain thread.');
    return line;
  }
  line.append(`${lead} `, issueLink(made.key), ', a thread with decisions');
  if (made.unmarked) line.append(', and ', issueLink(made.unmarked), ', a plain thread');
  if (made.page?.error) line.append(`. ${made.page.error}`);
  line.append('.');
  return line;
}
// Changed under you: up to five things that moved under your work, each with its evidence and one action that clears it.
interface ChangedItem { id: string; kind: 'review' | 'anchor' | 'design' | 'page' | 'followup'; key: string; decision?: string; text: string; evidence: string; url: string | null; at: string | null; clear: Record<string, unknown> & { action: string }; mention?: { who: string; times: number; at: string }; earlier?: number }
interface ChangedRow extends ChangedItem { keys: string[]; kinds: ChangedItem['kind'][]; members: ChangedItem[] } // one row for every issue the same change reached
interface AnchorScan { project: string; checked: number; total: number | null }
let changed: { items: ChangedItem[]; cleared: Record<string, unknown>; scans?: AnchorScan[] } | null = null;
const CHANGED_WORD: Record<ChangedItem['kind'], string> = { review: 'Needs review', anchor: 'Anchor changed', design: 'Design changed', page: 'Page changed', followup: 'Follow-up quiet' };
// One verb for every "this still stands" answer; Drop it stays for a quiet follow-up, where Still holds would mean the opposite.
const CLEAR_WORD: Record<string, string> = { review: 'Still holds', stillHolds: 'Still holds', policyComplies: 'Still holds', stillMatches: 'Still holds', dismiss: 'Drop it' };
const sampleChanged = (): ChangedItem[] => [
  { id: 'review:RISK-77:c2:PAY-405', kind: 'review', key: 'PAY-405', text: 'RISK-77 decided: hold refunds 7 days', evidence: 'Lena · 8 Nov 2026', url: null, at: '2026-11-08T10:00:00.000Z', clear: { action: 'review' } },
  // The same decision also needs review on PAY-431: one row names both issues and both reasons.
  { id: 'review:PAY-412:c4:PAY-431', kind: 'review', key: 'PAY-431', decision: 'PAY-412:c4', text: 'PAY-412 decided: One shared retry budget: max 3 retries', evidence: 'Arjun · 4 Nov 2026', url: null, at: '2026-11-04T10:05:00.000Z', clear: { action: 'review' } },
  { id: 'anchor:PAY-412:c4:c10', kind: 'anchor', key: 'PAY-412', decision: 'PAY-412:c4', text: 'One shared retry budget: max 3 retries', evidence: 'PR #231 changed MAX_RETRIES', url: 'https://github.com/acme/payouts/pull/231', at: '2026-11-15T22:40:00.000Z', clear: { action: 'stillHolds' } },
  { id: 'anchor:PAY-412:c4:INC-88:i1', kind: 'anchor', key: 'PAY-412', decision: 'PAY-412:c4', text: 'One shared retry budget: max 3 retries', evidence: 'INC-88 · PR #236 changed MAX_RETRIES', url: 'https://github.com/acme/payouts/pull/236', at: '2026-11-17T03:10:00.000Z', clear: { action: 'stillHolds' }, mention: { who: 'Mei', times: 1, at: '2026-11-17T03:11:00.000Z' } },
  // Figma is not in the pitch: the Design changed row shows only with ?design.
  ...(new URLSearchParams(location.search).has('design') ? [{ id: 'design:PAY-433:F1:1:2:2026-11-18T09:30:00.000Z', kind: 'design', key: 'PAY-433', text: 'Retry dashboard / Summary', evidence: 'Mei · “Spacing fix” · 18 Nov 2026', url: 'https://www.figma.com/design/F1/Payouts?node-id=1-2', at: '2026-11-18T09:30:00.000Z', clear: { action: 'stillMatches' } } as ChangedItem] : []),
  // The same page change reached two issues: one row names both.
  ...['PAY-412', 'PAY-440'].map((key): ChangedItem => ({ id: `page:${key}:4210:4`, kind: 'page', key, text: pageChangeText(samplePolicyFlags()[0]!, new Date().toISOString().slice(0, 10)), evidence: 'Dana · effective 1 Dec 2026', url: null, at: '2026-11-13T10:00:00.000Z', clear: { action: 'policyComplies' } })),
  { id: 'followup:PAY-377:c3', kind: 'followup', key: 'PAY-377', text: 'Add an alert when retries run out', evidence: `Incident · no word from a person for ${Math.floor((Date.now() - Date.parse('2026-10-28T09:00:00.000Z')) / 86400000)} days`, url: null, at: '2026-10-28T09:00:00.000Z', clear: { action: 'dismiss' } }, // the live wording, aged from today
];
// A grouped row answers on each issue it names; its plain clears go in one call, so none overwrites another.
// A cleared row leaves one line in its place for five seconds, so the list does not jump and the click shows it landed.
const recentClears = new Map<string, { word: string; height: number }>();
async function clearRow(row: ChangedRow, height: number, reason = ''): Promise<void> {
  const word = `${CLEAR_WORD[row.clear.action] ?? 'Cleared'} recorded`;
  for (const m of row.members) recentClears.set(m.id, { word, height });
  setTimeout(() => { for (const m of row.members) recentClears.delete(m.id); render(); }, 5000);
  await clearItems(row.members, reason);
}
async function clearItems(items: ChangedItem[], reason = ''): Promise<void> {
  if (!changed) return;
  const at = new Date().toISOString();
  for (const item of items) changed.cleared[item.id] = { at, reason }; // gone from the lane at once; the answer is written behind it
  render();
  if (demo()) return;
  const answered = items.filter((i) => ANSWERED_ON_ISSUE.has(i.clear.action));
  const personal = items.filter((i) => !ANSWERED_ON_ISSUE.has(i.clear.action));
  const saves = [...answered.map((i) => ({ items: [i], save: saveAnswer(i) })), ...(personal.length ? [{ items: personal, save: saveClears(personal, reason) }] : [])];
  await Promise.all(saves.map(async ({ items: saved, save }) => {
    const result = (await save.catch((e: Error) => ({ error: `Not saved · ${e.message}` }))) as { error?: string };
    if (!result?.error || !changed) return;
    for (const i of saved) { delete changed.cleared[i.id]; recentClears.delete(i.id); }
    flash(result.error, true); render();
  }));
}
// Answered on the issue itself: the review, Still holds, Still complies. Anything else is a clear for this person only.
const ANSWERED_ON_ISSUE = new Set(['review', 'stillHolds', 'policyComplies']);
function saveAnswer(item: ChangedItem): Promise<unknown> {
  const c = item.clear;
  if (c.action === 'review') return invoke('review', { issueKey: c.issueKey, dependentKey: c.dependentKey, sourceId: c.sourceId, reason: 'Checked from My focus' });
  if (c.action === 'stillHolds') return invoke('stillHolds', { issueKey: c.issueKey, decidedId: c.decidedId, upTo: c.upTo });
  return invoke('policyComplies', { issueKey: c.issueKey, pageId: c.pageId, version: c.version });
}
function saveClears(items: ChangedItem[], reason: string): Promise<unknown> {
  return invoke('clearChanged', { entries: items.map((i) => ({ id: i.id, reason: i.clear.action === 'stillMatches' ? 'Still matches' : reason })) });
}
function changedSection(): HTMLElement | null {
  if (!changed) return null;
  const cleared = Object.fromEntries(Object.entries(changed.cleared).filter(([id]) => !recentClears.has(id)));
  const { shown, more } = changedList(changed.items, cleared) as { shown: ChangedRow[]; more: number };
  const scans = changed.scans ?? [];
  if (!shown.length && !scans.length) return null;
  const box = el('section', 'waiting changed');
  const head = el('div', 'section-head');
  const live = shown.filter((r) => !r.members.every((m) => recentClears.has(m.id)));
  head.append(el('h2', undefined, 'Changed under you'), el('span', 'small', `${live.length + more}${more ? ` · showing ${live.length}` : ''}`));
  box.append(head);
  // A capped anchor check says so: anchors on the issues it did not read can change without a row here.
  for (const s of scans) box.append(el('p', 'small muted anchor-scan', `Anchor check read ${s.checked} of ${s.total ?? 'more'} anchored issues in ${s.project}`));
  // Two lines per row: what and which issue with its one action, then the evidence. Dropping a follow-up asks why.
  for (const item of shown) {
    const done = item.members.every((m) => recentClears.has(m.id));
    if (done) {
      const clear = recentClears.get(item.members[0]!.id);
      const line = el('p', 'small changed-done', clear?.word ?? 'Recorded');
      if (clear?.height) line.style.minHeight = `${clear.height}px`; // the cleared row's own height, at any width
      box.append(line); continue;
    }
    const row = el('div', 'changed-row kbd-row');
    const top = el('p', 'focus-top');
    for (const kind of item.kinds) top.append(lozenge(CHANGED_WORD[kind], 'neutral')); // one decision, every reason it is here
    const keys = el('span', 'changed-keys');
    item.keys.forEach((k, n) => { if (n) keys.append(', '); keys.append(issueAnchor(k, 'key', k)); });
    const line = el('span', 'focus-text'); line.append(withKeys(item.text));
    top.append(keys, line);
    const evidence = el('p', 'small muted');
    evidence.append(item.url ? externalAnchor('row-link', item.evidence, item.url) : item.evidence);
    if (item.earlier) evidence.append(` · ${item.earlier} earlier`);
    // The one mention Flora sent the owner, so the row shows it went out.
    const mention = item.members.find((m) => m.mention)?.mention;
    if (mention) evidence.append(` · ${mention.who} was mentioned ${mention.times === 1 ? 'once' : `${mention.times} times`}, ${when(mention.at).replace(/ \d{4}$/, '')}`);
    const clear = el('button', 'button write', CLEAR_WORD[item.clear.action] ?? 'Clear'); clear.type = 'button';
    if (item.clear.action === 'review') { // it records your issue still holds, not the other issue's decision
      const what = `${item.keys.join(' and ')} still ${item.keys.length === 1 ? 'holds' : 'hold'} after ${String(item.clear.issueKey ?? item.id.split(':')[1])}’s decision`;
      clear.title = what; clear.setAttribute('aria-label', `Still holds · ${what}`);
    }
    if (item.clear.action === 'dismiss') clear.addEventListener('click', () => {
      const form = el('span', 'drop-reason'); const why = el('input'); why.placeholder = 'Why, in one line'; why.setAttribute('aria-label', 'Why drop it');
      const drop = el('button', 'button write', 'Drop'); drop.type = 'button';
      const cancel = linkButton('Cancel', () => { form.replaceWith(clear); clear.focus(); });
      const go = (): void => { if (!why.value.trim()) { why.focus(); flash('Say why, in one line', true); return; } void clearRow(item, row.offsetHeight, why.value.trim()); };
      drop.addEventListener('click', go); why.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      form.append(why, drop, cancel); clear.replaceWith(form); why.focus();
    });
    else clear.addEventListener('click', () => void clearRow(item, row.offsetHeight));
    // One button, its alternative as a link beside it; on a phone the pair takes its own line under the text.
    const act = el('span', 'changed-actions'); act.append(clear);
    if (item.clear.action === 'stillHolds' && item.decision) act.append(doesntHoldButton(item, item.decision, row));
    top.append(act);
    row.append(top, evidence);
    box.append(row);
  }
  const offer = priceOfferFooter();
  if (offer) box.append(offer);
  return box;
}
// Price test: would alerts across all projects sell? One click is recorded; nothing is charged or sent anywhere.
let priceOffer: { show: boolean; answer: 'yes' | 'no' | null } | null = null;
async function loadPriceOffer(): Promise<void> {
  priceOffer = demo() ? { show: true, answer: null } : ((await invoke('priceOffer').catch(() => null)) as typeof priceOffer);
  render();
}
async function answerPriceOffer(answer: 'yes' | 'no'): Promise<void> {
  if (!priceOffer) return;
  priceOffer.answer = answer;
  render();
  if (!demo()) await invoke('priceInterest', { answer }).catch(() => undefined); // a lost click changes nothing for the person
}
function priceOfferFooter(): HTMLElement | null {
  if (!priceOffer?.show) return null;
  const foot = el('p', 'small muted price-offer');
  if (priceOffer.answer === 'no') { foot.append('Noted. Nothing changes.'); return foot; }
  if (priceOffer.answer === 'yes') {
    foot.append('Alerts across all projects will be a paid add-on at about $0.60 per user a month. Noted that you\'re interested. Nothing changes today. ');
    foot.append(linkButton('Not interested', () => void answerPriceOffer('no')));
    return foot;
  }
  foot.append(linkButton('Turn on alerts for all projects', () => void answerPriceOffer('yes')));
  return foot;
}
// My focus Doesn't hold: the issue page's replace form, inline under the row. `decision` is "PAY-412:c4".
function doesntHoldButton(item: ChangedRow, decision: string, row: HTMLElement): HTMLElement {
  const [rowIssueKey = '', decidedId = ''] = decision.split(':');
  const breaks = el('button', 'link', 'Doesn’t hold'); breaks.type = 'button';
  const change: DoesntHoldChange = { evidence: item.evidence, url: item.url, upTo: String(item.clear.upTo ?? item.at ?? '') };
  breaks.addEventListener('click', () => { breaks.disabled = true; row.append(replaceForm({ issueKey: rowIssueKey, decidedId }, change, () => { breaks.disabled = false; breaks.focus(); })); });
  return breaks;
}
// Waiting on your review: issues where you are a named reviewer or approver, or assigned while the status says review.
interface ReviewRow { key: string; summary: string; status: string; asker: string; since: string | null; why: string; url?: string }
let reviews: { rows: ReviewRow[]; more?: number; error?: string } | null = null;
const sampleReviews = (): ReviewRow[] => [
  { key: 'PAY-431', summary: 'Webhook retries', status: 'In review', asker: 'Arjun', since: '2026-11-04T10:00:00.000Z', why: 'named in Reviewers' },
  { key: 'PAY-431', summary: 'Webhook retries', status: 'PR #233', asker: 'Webhook retries share the payout budget', since: '2026-11-12T08:00:00.000Z', why: 'PR waiting on your review', url: 'https://github.com/acme/payouts/pull/233' },
];
function reviewsSection(): HTMLElement | null {
  if (!reviews || (!reviews.rows.length && !reviews.error)) return null;
  const box = el('section', 'waiting reviews');
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, 'Waiting on your review'), el('span', 'small', `${reviews.rows.length + (reviews.more ?? 0)} waiting`));
  box.append(head);
  if (reviews.error) { box.append(el('p', 'small error', `${reviews.error} · reload to retry`)); return box; }
  for (const r of reviews.rows) {
    const row = el('div', 'changed-row kbd-row');
    // The same two lines as Changed under you. A PR row links to the PR itself; its title stands where the asker would.
    const top = el('p', 'focus-top');
    const what: HTMLElement = r.url ? externalAnchor('row-link focus-text', r.asker, r.url) : el('span', 'focus-text', r.summary);
    top.append(lozenge(r.status, 'neutral'), issueAnchor(r.key, 'key', r.key), what);
    row.append(top, el('p', 'small muted', `${r.url ? r.summary : r.asker} · ${waitingFor(r.since)} · ${r.why}`));
    box.append(row);
  }
  return box;
}
// Your list: what you wrote or own and what waits on you, one ranking, each issue once. Errors say so; empty says so.
interface ListItem { label: string; text: string; who: string; since: string | null; group: number }
interface ListRow extends ListItem { key: string; summary: string; more: number; others: ListItem[]; red: boolean }
let kbdIndex = -1; // the row j and k have moved to, among every .kbd-row on the page; -1 is none
let kbdOpen = false; // the ? sheet
const listOpen = new Set<string>(); // rows whose folded items are unfolded
const GROUP_LZ = ['blocked', 'next', 'open', 'neutral']; // one colour per kind: stuck, yours, question, decision to link
function listSection(): HTMLElement {
  const box = el('section', 'waiting across');
  const loading = across === null || waiting === null;
  const rows = loading ? [] : (myList(across ?? [], waiting ?? []) as ListRow[]);
  const head = el('div', 'section-head');
  const status = loading ? 'reading your issues…' : [rows.length ? `${rows.length} · stuck first` : '', focusPending ? `reading ${focusPending} more issue${focusPending === 1 ? '' : 's'}…` : '', focusUpdating ? 'updating…' : ''].filter(Boolean).join(' · ');
  head.append(el('h2', undefined, 'Your list'), el('span', 'small', status));
  box.append(head);
  if (loading) return box;
  for (const error of [acrossError, waitingError].filter(Boolean)) box.append(el('p', 'small error', `${error} · reload to retry`));
  if (!rows.length) { if (!acrossError && !waitingError && !focusPending) box.append(el('p', 'small muted', 'Nothing on your list')); return box; }
  rows.forEach((r) => {
    const a = issueAnchor(r.key, `waiting-row kbd-row${r.red ? ' first' : ''}`);
    const top = el('p', 'focus-top');
    top.append(lozenge(r.label, GROUP_LZ[r.group] ?? 'neutral'), el('b', 'key', r.key));
    const line = el('span', 'focus-text'); line.append(withKeys(r.text)); top.append(line);
    const open = listOpen.has(r.key);
    if (r.more) {
      const more = el('button', 'link small', open ? 'Hide' : `+${r.more} more`); more.type = 'button';
      more.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (open) listOpen.delete(r.key); else listOpen.add(r.key); render(); });
      top.append(more);
    }
    a.append(top, el('p', 'small muted', `${r.summary} · ${r.who} · ${waitingFor(r.since)}`));
    if (open) for (const o of r.others) { const p = el('p', 'focus-top folded'); const t = el('span', 'focus-text'); t.append(withKeys(o.text)); p.append(lozenge(o.label, GROUP_LZ[o.group] ?? 'neutral'), t, el('span', 'small muted', `${o.who} · ${waitingFor(o.since)}`)); a.append(p); }
    box.append(a);
  });
  return box;
}
// Esc closes the day overlay wherever focus is, even in the instant before it moves into the dialog.
// Keys on every list and panel: j and k move through each row and card, Enter opens or acts, Esc closes, ? shows them.
// On My focus the first j lands on Changed under you, else Your list. Typing in a field is left alone.
const KEYS: [string, string][] = [['j / k', 'next / previous row or card'], ['Enter', 'open the row, or reach the card’s first control'], ['Esc', 'close an open editor, this sheet or the cursor'], ['?', 'show or hide these keys']];
function kbdSheet(): HTMLElement[] {
  if (!kbdOpen) return [];
  const sheet = el('div', 'kbd-hint kbd-sheet'); sheet.setAttribute('role', 'note'); sheet.setAttribute('aria-label', 'Keyboard shortcuts');
  sheet.append(el('p', 'small muted', 'j k move · Enter open · Esc close'));
  const list = el('dl', 'kbd-list');
  for (const [key, what] of KEYS) list.append(el('dt', undefined, key), el('dd', 'small', what));
  sheet.append(list);
  return [sheet];
}
const kbdRows = (): HTMLElement[] => [...panel.querySelectorAll<HTMLElement>('.kbd-row')].filter((r) => r.offsetParent !== null);
function applyCursor(scroll = false): void {
  const rows = kbdRows();
  panel.querySelectorAll('.kbd-row.cursor').forEach((r) => r.classList.remove('cursor'));
  const row = rows[kbdIndex];
  if (!row) return;
  row.classList.add('cursor');
  if (scroll) { if (row.tabIndex < 0 && !(row instanceof HTMLAnchorElement)) row.tabIndex = -1; row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }); }
}
// Escape inside an "are you sure" line or an inline form runs its Cancel, which puts focus back on the button that opened it.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const cancel = (e.target as HTMLElement | null)?.closest?.('.prd-confirm, .confirm, .replace-form, .drop-reason')?.querySelector<HTMLButtonElement>('button.link');
  if (!cancel) return;
  e.preventDefault(); e.stopImmediatePropagation(); cancel.click();
}, true);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || !discussion) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) { if (e.key === 'Escape') target.closest('.row-open')?.querySelector<HTMLButtonElement>('.row-editor .link')?.click(); return; }
  if (e.key === '?') { kbdOpen = !kbdOpen; render(); return; }
  if (e.key === 'Escape') {
    const editor = panel.querySelector<HTMLButtonElement>('.row-open .row-editor .link');
    if (kbdOpen) { kbdOpen = false; render(); } else if (editor) editor.click(); else { kbdIndex = -1; applyCursor(); }
    return;
  }
  const rows = kbdRows();
  if (!rows.length) return;
  if (e.key === 'j' || e.key === 'k') {
    e.preventDefault();
    if (kbdIndex < 0) { const first = ['.changed', '.across'].map((s) => rows.findIndex((r) => r.closest(s))).find((i) => i >= 0); kbdIndex = first ?? 0; }
    else kbdIndex = Math.max(0, Math.min(rows.length - 1, kbdIndex + (e.key === 'j' ? 1 : -1)));
    applyCursor(true);
  } else if (e.key === 'Enter' && kbdIndex >= 0) {
    const row = rows[kbdIndex]!;
    if (document.activeElement !== row && row.contains(document.activeElement)) return; // a control inside the row has it
    if (row instanceof HTMLAnchorElement) { if (document.activeElement !== row) row.click(); return; }
    e.preventDefault();
    const control = row.querySelector<HTMLElement>('a.key, a.row-link, button, select, summary');
    if (control instanceof HTMLAnchorElement) control.click(); else control?.focus();
  }
});
// The team view: stuck next steps in up to four projects, oldest stuck first across all of them. Your projects are remembered.
let teamDraft: string | null = null; // typed in the projects box, not yet shown
const teamChainsOpen = new Set<string>(); // root blockers whose held issues are unfolded
let teamNote = '';
const TEAM_FOLD_KEY = 'flora:team-folded';
let teamCollapsed = (() => { try { return localStorage.getItem(TEAM_FOLD_KEY) === '1'; } catch { return false; } })();
function teamSection(): HTMLElement {
  const box = el('section', 'waiting team');
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, 'Team · stuck next steps'), el('span', 'small', team === null ? 'reading the projects…' : team.projects.length ? `${team.rows.length} stuck${team.roots?.length ? ` · ${team.roots.length} root${team.roots.length === 1 ? '' : 's'}` : ''}` : 'no projects yet'));
  // Folded or not is remembered per browser, so an individual contributor folds it once.
  const fold = el('button', 'link team-fold', teamCollapsed ? 'Show' : 'Hide'); fold.type = 'button'; fold.setAttribute('aria-expanded', String(!teamCollapsed));
  fold.addEventListener('click', () => { teamCollapsed = !teamCollapsed; try { localStorage.setItem(TEAM_FOLD_KEY, teamCollapsed ? '1' : '0'); } catch { /* private mode */ } render(); });
  head.append(fold);
  box.append(head);
  if (teamCollapsed) { box.classList.add('folded'); return box; }
  const form = el('div', 'compose-actions team-form');
  const label = el('label', 'team-projects'); label.append(el('span', 'label', 'Projects'));
  const input = el('input'); input.placeholder = 'PAY RISK'; input.autocomplete = 'off'; input.value = teamDraft ?? team?.projects.join(' ') ?? '';
  input.addEventListener('input', () => { teamDraft = input.value; });
  label.append(input);
  const go = el('button', 'button', 'Show'); go.type = 'button';
  const show = (): void => {
    const typed = input.value.toUpperCase().split(/[\s,]+/).filter(Boolean);
    const keys = typed.slice(0, 4);
    teamDraft = null; teamNote = typed.length > 4 ? `Showing the first 4 · ${typed.slice(4).join(' ')} left out` : '';
    if (demo()) { team = demoTeam(keys); try { sessionStorage.setItem(DEMO_TEAM_KEY, JSON.stringify(keys)); } catch { /* storage blocked */ } render(); return; }
    const shown = team; team = null; render(); void loadTeam(keys, shown); // a refused save puts the shown rows back
  };
  go.addEventListener('click', show);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') show(); });
  form.append(label, go); box.append(form);
  if (teamNote) box.append(el('p', 'small muted', teamNote));
  if (team === null) return box;
  if (team.error) { box.append(el('p', 'small error', team.error)); if (!team.rows.length) return box; } // a refused save keeps the rows below
  if (!team.rows.length) { box.append(el('p', 'small muted', 'Nothing stuck in these projects')); return box; }
  // One line per project, the numbers a manager reads out: how many stuck, the median age, the root holding most.
  for (const line of teamSummary(team.rows, team.roots ?? []) as { project: string; blocked: number; medianDays: number | null; topRoot: string | null }[]) {
    box.append(el('p', 'small team-line', teamLine(line)));
  }
  // Each root, its own held issues right under it when unfolded, then every other stuck row oldest first.
  for (const item of teamOrder(team.rows, team.roots ?? [], teamChainsOpen) as ({ type: 'root'; root: TeamRoot } | { type: 'row'; row: TeamRow; chainOf: string | null })[]) {
    if (item.type === 'root') {
      const root = item.root;
      const a = issueAnchor(root.key, 'waiting-row root-row kbd-row');
      const top = el('p', 'focus-top'); top.append(lozenge(`Holding ${root.holding.length}`, 'blocked'), el('b', 'key', root.key));
      const text = el('span', 'focus-text'); text.append(withKeys(rootText(root), 'nowrap')); top.append(text); // "PAY-412" never breaks at its hyphen
      const open = teamChainsOpen.has(root.key);
      const toggle = el('button', 'link small', open ? 'Hide' : `Show ${root.holding.length}`); toggle.type = 'button';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (open) teamChainsOpen.delete(root.key); else teamChainsOpen.add(root.key); render(); });
      top.append(toggle);
      a.append(top, el('p', 'small muted', root.summary));
      box.append(a);
      continue;
    }
    const r = item.row;
    const a = issueAnchor(r.key, `waiting-row kbd-row${item.chainOf ? ' chain-row' : ''}`);
    const top = el('p', 'focus-top'); top.append(el('b', 'key', r.key));
    const line = el('span', 'focus-text'); line.append(withKeys(r.next ?? r.summary)); top.append(line);
    const why = el('p', 'small muted'); why.append(withKeys(`${r.assignee} · ${r.why} · ${stuckFor(r.since)}`));
    a.append(top, why);
    box.append(a);
  }
  // The search stops at its cap; say so, so a long tail is never read as "nothing else is stuck".
  if (team.more) box.append(el('p', 'small muted team-cap', `Showing the oldest ${team.rows.length} stuck issues · more in Jira`));
  return box;
}
// The decision register: every Decided in your projects, filtered by project and date, one CSV away. Read on first open.
interface DecisionRow { key: string; issueType: string; summary: string; project: string; text: string; who: string; recordedBy?: string; at: string; because: string; notTaken: string; specSaid?: string; settles: string; source: string; history: string; edits?: number }
let register: { projects: string[]; rows: DecisionRow[]; error?: string; more?: boolean; chain?: Chain } | null = null;
// What the register left out, said on screen and on the CSV cover.
const registerGaps = (): string => [register?.rows.length ? register.error : '', register?.more ? 'only the 200 most recently updated issues were searched' : ''].filter(Boolean).join(' · ');
let registerOpen = false;
// The filter is kept per viewer across reloads, so a cut is never silently replaced by all time.
const REGISTER_FILTER_KEY = 'flora:register-filter';
const registerFilter: { project: string; from: string; to: string } = (() => { try { return { project: '', from: '', to: '', ...JSON.parse(localStorage.getItem(REGISTER_FILTER_KEY) ?? '{}') }; } catch { return { project: '', from: '', to: '' }; } })();
const keepRegisterFilter = (): void => { try { localStorage.setItem(REGISTER_FILTER_KEY, JSON.stringify(registerFilter)); } catch { /* private mode */ } };
const sampleDecisions = (): DecisionRow[] => [
  { key: 'PAY-412', summary: 'Payout retry rollout', project: 'PAY', text: 'One shared retry budget: max 3 retries with exponential backoff, and webhook retries share it', who: 'Arjun', recordedBy: 'Arjun', at: '2026-11-04T10:05:00.000Z', because: 'the partner allows 10 requests a second per key, so 3 is safe for both paths', notTaken: '5 retries, a separate webhook budget', specSaid: 'webhook retries have their own budget', settles: 'do webhook retries share this budget?', source: 'https://paymentsteam.slack.com/archives/C01PAY/p1793786700000100', issueType: 'Story', history: '', edits: 3 },
  { key: 'PAY-420', summary: 'Sandbox partner timeouts', project: 'PAY', text: 'Sandbox goes through the same client', who: 'Mei', recordedBy: 'Mei', at: '2026-11-12T16:30:00.000Z', because: '', notTaken: 'a separate sandbox client', settles: '', source: '', issueType: 'Bug', history: '' },
  { key: 'RISK-77', summary: 'Chargeback rules for retried payouts', project: 'RISK', text: 'Hold refunds 7 days', who: 'Lena', recordedBy: 'Dana', at: '2026-11-08T10:00:00.000Z', because: 'chargebacks land inside the hold', notTaken: 'a 3-day hold', settles: '', source: '', issueType: 'Incident', history: 'Owner · Lena · 2026-11-09 08:00 · none → Lena', edits: 1 },
];
async function loadRegister(): Promise<void> {
  // The demo's ledger chain: verified, or broken at a record with ?tamper=1, the way a rewritten store would read.
  const demoChain: Chain = new URLSearchParams(location.search).has('tamper') ? { ok: false, records: 4, brokenAt: { key: 'RISK-77', index: 1 } } : { ok: true, records: 4, brokenAt: null };
  register = demo() ? { projects: ['PAY', 'RISK'], rows: sampleDecisions(), chain: demoChain } : (await invoke('decisionRegister', {})) as typeof register;
  render();
}
async function downloadCsv(rows: DecisionRow[]): Promise<void> {
  const body = decisionsCsv(rows);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const generatedAt = new Date().toISOString();
  const cover = registerCover({ from: registerFilter.from, to: registerFilter.to, generatedAt, by: discussion?.me.displayName ?? 'unknown', rows: rows.length, edits: rows.reduce((n, r) => n + (r.edits ?? 0), 0), sha256, chain: register?.chain ?? null, gaps: registerGaps() });
  const blob = new Blob(['\ufeff', `${cover}\r\n${body}`], { type: 'text/csv;charset=utf-8' }); // the BOM tells Excel it is UTF-8; it sits outside the hashed rows
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = registerFileName({ from: registerFilter.from, to: registerFilter.to, today: generatedAt.slice(0, 10) });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function registerSection(): HTMLElement {
  const box = el('details', 'more register'); box.open = registerOpen;
  box.addEventListener('toggle', () => { registerOpen = box.open; if (box.open && register === null) void loadRegister(); });
  const rows = register ? (filterDecisions(register.rows, registerFilter) as DecisionRow[]) : [];
  box.append(el('summary', undefined, register ? `Decision register · ${rows.length}` : 'Decision register'));
  if (!registerOpen) return box;
  if (concludedWeek.length) box.append(concludedRows(concludedWeek));
  if (register === null) { box.append(el('p', 'small muted', 'Reading your projects…')); return box; }
  if (register.error && !register.rows.length) { box.append(el('p', 'small error', `${register.error} · reload to retry`)); return box; }
  if (registerGaps()) box.append(el('p', 'small error', `Incomplete · ${registerGaps()} · reload to retry`)); // one unreadable issue never hides the rest
  const filters = el('div', 'register-filters');
  const project = el('select', 'pick'); project.setAttribute('aria-label', 'Project');
  project.append(new Option('All projects', ''), ...register.projects.map((k) => new Option(k, k, false, registerFilter.project === k)));
  project.addEventListener('change', () => { registerFilter.project = project.value; keepRegisterFilter(); render(); });
  const date = (name: 'from' | 'to', text: string): HTMLLabelElement => {
    const wrap = el('label', 'small'); const input = el('input'); input.type = 'date'; input.value = registerFilter[name];
    input.addEventListener('change', () => { registerFilter[name] = input.value; keepRegisterFilter(); render(); });
    wrap.append(`${text} `, input); return wrap;
  };
  const csv = el('button', 'button', 'Download CSV'); csv.type = 'button'; csv.disabled = !rows.length;
  csv.addEventListener('click', () => void downloadCsv(rows));
  filters.append(project, date('from', 'From'), date('to', 'To'), csv);
  box.append(filters);
  // The ledger behind the register: verified for the decisions shown, with their edit count, or the record where it broke.
  const chain = register.chain;
  if (chain) box.append(el('p', `small chain-line ${chain.ok ? 'muted' : 'error'}`, chainLine(chain, rows)));
  if (registerFilter.project || registerFilter.from || registerFilter.to) box.append(el('p', 'small muted', `Kept from your last visit · ${registerFilter.project || 'all projects'} · ${registerFilter.from || 'start'} to ${registerFilter.to || 'today'}`));
  if (!rows.length) { box.append(el('p', 'small muted', 'No decisions match')); return box; }
  for (const r of rows) {
    const item = el('div', 'waiting-row register-row');
    const top = el('p', 'focus-top'); top.append(lozenge('Decided', 'decided'), issueAnchor(r.key, 'key', r.key));
    const line = el('span', 'focus-text', r.text); top.append(line);
    item.append(top, el('p', 'small muted', `${r.issueType ? `${r.issueType} · ` : ''}${r.summary} · ${r.who}${r.recordedBy && r.recordedBy !== r.who ? ` · recorded by ${r.recordedBy}` : ''} · ${when(r.at)}`));
    const detail = (name: string, value: string): void => { if (value) { const p = el('p', 'small'); p.append(el('b', undefined, `${name} `), value); item.append(p); } };
    detail('Because', r.because); detail('Not taken', r.notTaken); detail('Spec said', r.specSaid ?? ''); detail('Settles', r.settles);
    if (r.source) { const p = el('p', 'small'); const a = externalAnchor('row-link', 'Source ↗', r.source); a.setAttribute('aria-label', 'Source, opens in a new tab'); p.append(a); item.append(p); }
    box.append(item);
  }
  return box;
}

// Concluded this week, inside the register in its own row style: the person's Done issues with a Concluded comment.
function concludedRows(rows: ConcludedRow[]): HTMLElement {
  const box = el('div', 'concluded-week');
  box.append(el('p', 'label', `Concluded this week · ${rows.length}`));
  for (const r of rows) {
    const item = el('div', 'waiting-row register-row');
    const top = el('p', 'focus-top'); top.append(lozenge('Concluded', 'neutral'), issueLink(r.key), el('span', 'focus-text', firstLine(r.line).replace(/\.$/, '')));
    item.append(top, el('p', 'small muted', `${r.status} · ${r.by} · ${dayMonthYear(r.at)}`));
    box.append(item);
  }
  return box;
}
const lozenge = (text: string, kind: string): HTMLElement => el('span', `lozenge lz-${kind}`, text);

// Who owns a decision is set by a person, never read off who typed it. The pick saves on Save, not on change.
const decisionOwner = (item: Stated): { accountId: string | null; name: string } | null => discussion?.overlay.owners?.[item.id] ?? null;
function ownerPick(item: Stated): HTMLSelectElement {
  const pick = el('select', 'pick');
  pick.append(new Option('Not set', ''));
  const people = new Map<string, string>();
  for (const c of discussion?.comments ?? []) if (c.authorId) people.set(c.authorId, c.author);
  const current = decisionOwner(item);
  if (current && !current.accountId) pick.append(new Option(`${current.name} · no Jira account`, KEEP_OWNER, false, true)); // a sample's named owner
  for (const [id, name] of people) pick.append(new Option(name, id, false, current?.accountId === id));
  return pick;
}
const KEEP_OWNER = '__keep';
async function saveOwner(item: Stated, ownerId: string, name: string): Promise<void> {
  if (!discussion || ownerId === KEEP_OWNER) { render(); return; }
  if (demo()) { rememberEdit(item.id, 'Owner', discussion.overlay.owners[item.id]?.name, ownerId ? name : null); if (ownerId) discussion.overlay.owners[item.id] = { accountId: ownerId, name, by: discussion.me.displayName, at: new Date().toISOString() }; else delete discussion.overlay.owners[item.id]; render(); return; }
  applyOverlay((await invoke('own', { issueKey, commentId: item.id, ownerId: ownerId || null, ownerName: name })) as { overlay?: Overlay; error?: string });
}

// Marking your own comment Decided asks why it won and what was ruled out, in the same gesture; both are optional
// and go into the comment itself as "Because:" and "Not taken:", so they survive without the app.
function whyForm(item: Stated): HTMLElement {
  const form = el('div', 'compose');
  const reason = el('input'); reason.placeholder = 'Why it won · optional';
  const notTaken = el('input'); notTaken.placeholder = 'What was ruled out · optional';
  const save = el('button', 'button primary', 'Mark as Decided'); save.type = 'button';
  const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', () => form.remove());
  save.addEventListener('click', async () => {
    const error = await markMine(item, 'decided', reason.value, notTaken.value);
    if (error) form.append(el('span', 'error', error));
  });
  const actionsRow = el('div', 'compose-actions'); actionsRow.append(save, cancel);
  form.append(label('Why did this win?', 'small'), reason, notTaken, actionsRow);
  return form;
}

// Anchors: what a decision rests on (a path, config key, flag, endpoint). A later comment naming one is the evidence.
const decisionHits = (item: Stated): AnchorHit[] => decisionAnchorHits(item, discussion?.overlay.anchors?.[item.id]?.items ?? [], discussion?.comments ?? [], discussion?.anchorsElsewhere?.[item.id] ?? [], discussion?.overlay.stillHolds?.[item.id]) as AnchorHit[];
function anchorHitBox(item: Stated, hits: AnchorHit[], states: States): HTMLElement {
  const box = el('div', 'anchor-hit');
  const last = hits[hits.length - 1]!;
  const line = el('p', 'small');
  line.append(lozenge('Anchor changed', 'warn'), ' '); // the same word My focus uses for this rule
  if (last.key) line.append(issueLink(last.key), ' · '); // a hit on another issue names it, as My focus does; a link never breaks at its hyphen
  line.append(last.pr?.url ? externalAnchor('row-link', last.pr.label, last.pr.url) : last.pr?.label ?? `${last.by}'s comment`);
  line.append(` ${anchorVerb(last)} ${last.anchors.join(', ')} · ${when(last.at)}${hits.length > 1 ? ` · ${hits.length - 1} earlier` : ''}`); // as My focus says it
  const holds = el('button', 'button write', 'Still holds'); holds.type = 'button';
  const evidence = `${last.key ? `${last.key} · ` : ''}${last.pr?.label ?? `${last.by}'s comment`} ${anchorVerb(last)} ${last.anchors.join(', ')}`;
  holds.addEventListener('click', () => void stillHolds(item.id, last.at, evidence, last.pr?.url ?? null));
  const breaks = el('button', 'link', 'Doesn’t hold'); breaks.type = 'button';
  breaks.addEventListener('click', () => { breaks.disabled = true; box.append(replaceForm({ issueKey, decidedId: item.id }, { evidence, url: last.pr?.url ?? null, upTo: last.at }, () => { breaks.disabled = false; breaks.focus(); }, { item, states })); });
  box.append(line, holds, breaks);
  return box;
}
// Doesn't hold: write what was decided instead (posted as a comment), or pick a decision already written down.
// `pickFrom` is the issue page's own thread; My focus has none, so it offers only the typed decision.
interface ReplaceTarget { issueKey: string; decidedId: string }
interface DoesntHoldChange { evidence: string; url: string | null; upTo: string }
function replaceForm(target: ReplaceTarget, change: DoesntHoldChange, close: () => void, pickFrom: { item: Stated; states: States } | null = null): HTMLElement {
  const form = el('div', 'replace-form');
  const id = `replace-${target.issueKey}-${target.decidedId}`;
  const label = el('label', 'small', 'What was decided instead?'); label.htmlFor = id;
  const text = el('textarea'); text.id = id; text.rows = 2; text.value = 'Decided: ';
  const hint = el('p', 'small muted', 'Posts as a Jira comment. The old decision then shows as replaced.');
  const error = el('p', 'error');
  const post = el('button', 'button primary', 'Post and replace'); post.type = 'button';
  const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button';
  const pick = el('button', 'link', 'Already written down? Pick it'); pick.type = 'button';
  const done = (): void => { form.remove(); close(); };
  post.addEventListener('click', async () => {
    if (post.disabled) return;
    error.textContent = ''; post.disabled = true; post.textContent = 'Posting…';
    const message = await replaceDecision(target, text.value, change);
    if (!message) return; // posted: the form leaves with its row, so the button stays off
    post.disabled = false; post.textContent = 'Post and replace';
    error.textContent = message; text.focus();
  });
  cancel.addEventListener('click', done);
  if (pickFrom) pick.addEventListener('click', () => form.replaceChildren(supersedeRow(pickFrom.item, pickFrom.states).editor!(done))); // the Superseded row's own editor
  const buttons = el('div', 'replace-actions'); buttons.append(post, cancel, ...(pickFrom ? [pick] : []));
  form.append(label, text, hint, error, buttons);
  queueMicrotask(() => { text.focus(); text.setSelectionRange(text.value.length, text.value.length); });
  return form;
}
// Returns an error line, or null once the old decision is replaced.
async function replaceDecision(target: ReplaceTarget, text: string, change: DoesntHoldChange): Promise<string | null> {
  const decision = decisionInstead(text);
  if (!decision) return NO_DECISION_INSTEAD;
  const onThisIssue = Boolean(discussion) && target.issueKey === issueKey;
  if (demo()) {
    if (onThisIssue) replaceInDemo(target.decidedId, decision, change);
    leaveChangedRows(target); render();
    if (!onThisIssue) flash('Posted. The new decision is on', false, issueLink(target.issueKey));
    return null;
  }
  const result = (await invoke('replaceDecision', { issueKey: target.issueKey, decidedId: target.decidedId, text, ...change })) as { overlay?: Overlay; error?: string };
  if (result.error) return result.error;
  leaveChangedRows(target);
  if (onThisIssue) { await reload(); return null; } // the new decision is a new comment: read the thread again so its card shows
  render();
  flash('Posted. The new decision is on', false, issueLink(target.issueKey)); // My focus: the row left, so say where it went
  return null;
}
// The demo has no Jira: the new decision joins the thread as the server would post it, watching what the old one watched.
function replaceInDemo(decidedId: string, decision: string, change: DoesntHoldChange): void {
  const d = discussion!;
  const at = new Date().toISOString();
  const replaced = d.comments.find((c) => c.id === decidedId);
  const replacedLine = replaced ? decisionLine(ownState(replaced.markdown).text) : '';
  const newId = `c${d.comments.length + 1}`;
  d.comments.push({ id: newId, author: d.me.displayName, authorId: d.me.accountId, created: at, markdown: `**Decided:** ${decision}\n\n${replacesLead(replacedLine, change.evidence, change.url)}${change.url ?? ''}` });
  const o = d.overlay, by = d.me.displayName;
  rememberEdit(decidedId, 'Superseded', o.supersededBy?.[decidedId]?.key, issueKey);
  (o.supersededBy ??= {})[decidedId] = { key: issueKey, commentId: newId, by, at, doesntHold: change };
  const anchors = o.anchors?.[decidedId];
  if (anchors?.items.length) (o.anchors ??= {})[newId] = { items: [...anchors.items], by, at };
  if (o.owners[decidedId]) o.owners[newId] = { ...o.owners[decidedId]!, by, at };
  if (o.touches[decidedId]) o.touches[newId] = { ...o.touches[decidedId]!, by, at };
}
// A replaced decision's Anchor changed rows leave My focus: the old decision is out of every list now.
function leaveChangedRows(target: ReplaceTarget): void {
  if (!changed) return;
  const decision = `${target.issueKey}:${target.decidedId}`;
  for (const item of changed.items) if (item.decision === decision) changed.cleared[item.id] = { at: new Date().toISOString(), reason: 'Doesn’t hold' };
}
async function stillHolds(decidedId: string, upTo: string, evidence: string, url: string | null): Promise<void> {
  if (!discussion) return;
  if (demo()) {
    const held = (discussion.overlay.stillHolds ??= {});
    const { history = [], ...before } = held[decidedId] ?? ({} as Partial<HeldAnswer> & { history?: HeldAnswer[] });
    held[decidedId] = { upTo, by: discussion.me.displayName, at: new Date().toISOString(), evidence, url, history: before.at ? [...history, before as HeldAnswer].slice(-9) : history };
    try { sessionStorage.setItem(DEMO_HELD_KEY, JSON.stringify({ decision: `${issueKey}:${decidedId}`, upTo })); } catch { /* storage blocked */ }
    render(); return;
  }
  applyOverlay((await invoke('stillHolds', { issueKey, decidedId, upTo, evidence, url })) as { overlay?: Overlay; error?: string });
}
// A decision's trail: decided, then each change to what it rests on and the answer given. Shown once there is an answer, so a
// fresh decision stays one line; a long trail keeps Decided and the last two changes with their answers.
function decisionTrail(item: Stated & { supersededBy?: Replacement }): HTMLElement | null {
  const held = discussion?.overlay.stillHolds?.[item.id];
  const replaced = item.supersededBy; // only a superseded item: a replacement deleted since leaves the decision live
  if (!held && !replaced) return null;
  type Step = { name: string; state: 'done' | 'now'; detail: string; href?: string | null };
  const steps: Step[] = [{ name: 'Decided', state: 'done', detail: `${item.author} · ${atTime(item.created)}` }];
  for (const answer of held ? [...(held.history ?? []), held] : []) { // every answer answers a change; answers saved before trails kept only its time
    steps.push({ name: 'Anchor changed', state: 'done', detail: `${answer.evidence || 'a change to what it rests on'} · ${atTime(answer.upTo)}`, href: answer.url });
    steps.push({ name: 'Still holds', state: 'done', detail: `${answer.by} · ${atTime(answer.at)}${answer.reason ? ` · ${answer.reason}` : ''}` });
  }
  if (replaced) { // the end of the trail: replaced, after the change that broke it when there was one
    const broke = replaced.doesntHold;
    if (broke?.evidence) steps.push({ name: 'Anchor changed', state: 'done', detail: `${broke.evidence}${broke.upTo ? ` · ${atTime(broke.upTo)}` : ''}`, href: broke.url });
    steps.push({ name: broke ? 'Doesn’t hold' : 'Superseded', state: 'done', detail: `replaced by ${replaced.key === issueKey ? 'a later decision here' : replaced.key} · ${replaced.by} · ${atTime(replaced.at)}` });
  } else if (decisionHits(item).length) steps.push({ name: 'Anchor changed', state: 'now', detail: 'answer above' }); // the open hit's box holds the action
  let tail = steps.slice(1); // after Decided, steps come in pairs (a change, then its answer): fold whole pairs so an answer never loses its change
  while (tail.length > 4) tail = tail.slice(2);
  const shown = [steps[0]!, ...tail];
  const hiddenChanges = (steps.length - shown.length) / 2;
  const list = el('ol', 'trail'); list.setAttribute('aria-label', 'What happened to this decision');
  shown.forEach((step, i) => {
    if (i === 1 && shown.length < steps.length) list.append(el('li', 'step gap', `${hiddenChanges} earlier ${hiddenChanges === 1 ? 'change' : 'changes'}`));
    const li = el('li', `step ${step.state}`); if (step.state === 'now') li.setAttribute('aria-current', 'step');
    const detail = el('span', 'detail');
    if (step.href) detail.append(externalAnchor('row-link', step.detail, step.href)); else detail.textContent = step.detail;
    li.append(el('span', 'dot'), el('span', 'name', step.name), detail);
    list.append(li);
  });
  return list;
}
function anchorsRow(item: Stated): RowSpec {
  const items = discussion?.overlay.anchors?.[item.id]?.items ?? [];
  let value: HTMLElement | null = null;
  if (items.length) { value = el('span', 'row-chips'); for (const a of items) value.append(el('code', 'chip', a)); }
  return { tag: 'Anchors', value, empty: 'none', editor: (close) => {
    const input = el('input'); input.placeholder = 'MAX_RETRIES, services/payouts/retry/*'; input.value = items.join(', '); input.setAttribute('aria-label', 'Anchors, comma separated');
    return editor(input, () => saveAnchors(item.id, input.value.split(',').map((a) => a.trim()).filter(Boolean)), close);
  } };
}
async function saveAnchors(decidedId: string, items: string[]): Promise<void> {
  if (!discussion) return;
  if (demo()) { const anchors = (discussion.overlay.anchors ??= {}); rememberEdit(decidedId, 'Anchors', anchors[decidedId]?.items ?? [], items); if (items.length) anchors[decidedId] = { items, by: discussion.me.displayName, at: new Date().toISOString() }; else delete anchors[decidedId]; render(); return; }
  applyOverlay((await invoke('anchors', { issueKey, decidedId, items })) as { overlay?: Overlay; error?: string });
}
// Superseded by: another Decided, here or on another issue, replaces this one. The old one folds and leaves the lists.
function supersedeRow(item: Stated, states: States): RowSpec {
  return { tag: 'Superseded', value: null, empty: 'no', editor: (close) => {
    const wrap = el('div', 'row-editor-fields');
    const here = el('select', 'pick'); here.setAttribute('aria-label', 'A later decision on this issue');
    here.append(new Option('A later decision here…', ''), ...states.decided.filter((d) => d.id !== item.id && Date.parse(d.created) > Date.parse(item.created)).map((d) => new Option(firstLine(decisionLine(d.text)).slice(0, 60), d.id)));
    const other = el('input'); other.placeholder = 'or an issue key, like PAY-520'; other.setAttribute('aria-label', 'Issue key of the replacing decision');
    wrap.append(here, other);
    return editor(wrap, () => supersede(item.id, here.value ? issueKey : other.value.trim().toUpperCase(), here.value || null), close);
  } };
}
async function supersede(decidedId: string, byKey: string, byCommentId: string | null): Promise<void> {
  if (!discussion) return;
  if (byKey && !/^[A-Z][A-Z0-9_]{1,9}-\d{1,6}$/.test(byKey)) { flash('Use an issue key, like PAY-520', true); return; }
  if (demo()) { const map = (discussion.overlay.supersededBy ??= {}); rememberEdit(decidedId, 'Superseded', map[decidedId]?.key, byKey || null); if (byKey) map[decidedId] = { key: byKey, commentId: byCommentId, by: discussion.me.displayName, at: new Date().toISOString() }; else delete map[decidedId]; render(); return; }
  applyOverlay((await invoke('supersede', { issueKey, decidedId, byKey, byCommentId })) as { overlay?: Overlay; error?: string });
}
const SUPERSEDED_LINE_MAX = 140; // fits the sample's longest decision whole; longer ones end at a word
function supersededCard(item: NonNullable<States['superseded']>[number]): HTMLElement {
  const card = el('details', 'card card-superseded');
  const summary = el('summary', 'small');
  // A replacement on this same issue never names the issue as its own superseder.
  const byThisIssue = item.supersededBy.key === issueKey;
  summary.append(lozenge('Superseded', 'neutral'), ...(byThisIssue ? [' by a later decision here'] : [' by ', el('b', 'key', item.supersededBy.key)]), ` · ${when(item.supersededBy.at)} · ${cutAtWord(firstLine(decisionLine(item.text)), SUPERSEDED_LINE_MAX)}`);
  const restore = el('button', 'link', 'Undo'); restore.type = 'button'; restore.addEventListener('click', () => void supersede(item.id, '', null));
  card.append(summary, el('p', 'original-text', item.text));
  const trail = decisionTrail(item);
  if (trail) card.append(trail);
  const edits = editsOf(item.id);
  if (edits.length) { const list = el('ol', 'history-list'); for (const h of edits) list.append(el('li', 'small', historyLine(h))); card.append(el('p', 'label', `History · ${edits.length}`), list); }
  card.append(restore);
  return card;
}
// Carry this forward: the decision as its title, then its rows (why, not taken, owner, answers, affects, source),
// and the original wording folded under them.
function decidedCard(item: Stated & { settles: Stated | null }, states: States): HTMLElement {
  const card = el('article', 'card card-decided');
  card.append(controlHead(item));
  card.append(el('h3', 'card-title', firstLine(decisionLine(item.text))));
  const hits = decisionHits(item);
  if (hits.length) card.append(anchorHitBox(item, hits, states));
  const [why, ...clauses] = clauseRows(item);
  card.append(foldedRows([why!]));
  // Everything past Why folds; the fold stays open across repaints so an editor inside it survives a save.
  const details = el('details', 'original decision-details'); details.open = detailsOpen.has(item.id);
  details.addEventListener('toggle', () => { if (details.open) detailsOpen.add(item.id); else detailsOpen.delete(item.id); });
  details.append(el('summary', undefined, 'Details'));
  const trail = decisionTrail(item);
  if (trail) details.append(trail);
  details.append(foldedRows([...clauses, ownerRow(item), answersRow(item, states), affectsRow(item), anchorsRow(item), sourceRow(item), supersedeRow(item, states), historyRow(item.id)]), el('p', 'original-text', item.text));
  card.append(details);
  return card;
}
const detailsOpen = new Set<string>(); // decision cards whose Details fold is open

// Still unresolved: an open question with its owner and, as a possible answer, the later decision or Next that fits it.
// The open questions still counted: those a later decision likely answers wait apart until linked or dismissed.
const likelyOf = (states: States): Record<string, Stated> => likelyAnswers(states) as Record<string, Stated>;
const stillOpenOf = (states: States): Stated[] => { const likely = likelyOf(states); return states.open.filter((q) => !likely[q.id]); };
// Likely answered: one click links the decision as the answer; Not this puts the question back among the open ones.
function likelyCard(item: Stated, answer: Stated): HTMLElement {
  const card = el('article', 'card card-open card-likely');
  card.append(controlHead(item));
  card.append(el('h3', 'card-title', firstLine(item.text)));
  const value = el('span');
  const link = el('button', 'link', 'Link'); link.type = 'button';
  link.addEventListener('click', () => void settle(answer.id, item.id));
  const not = el('button', 'link', 'Not this'); not.type = 'button';
  not.addEventListener('click', () => void notAnswer(item.id, answer.id));
  value.append(quoteBy({ ...answer, text: withoutReason(answer.text) }), ' · ', link, ' · ', not);
  card.append(foldedRows([{ tag: 'Likely answered by', value, empty: '' }]));
  return card;
}
function openCard(item: Stated, states: States): HTMLElement {
  const card = el('article', 'card card-open');
  card.append(controlHead(item));
  card.append(el('h3', 'card-title', firstLine(item.text)));
  card.append(el('p', 'small', item.taggedBy ? `Tagged by ${item.taggedBy}` : `${item.author} asked`));
  const next = (suggestAnswers(states) as Record<string, Stated>)[item.id] ?? null;
  let answer: HTMLElement | null = null;
  if (next) {
    answer = el('span');
    const link = el('button', 'link', 'Link as answer'); link.type = 'button';
    link.addEventListener('click', () => void settle(next.id, item.id));
    answer.append(quoteBy({ ...next, text: withoutReason(next.text) }), ' · ', link); // the decision, without its Because and Not taken
  }
  const answers: RowSpec | null = next || states.decided.length ? { tag: 'Answers', value: answer, empty: 'none', editor: states.decided.length ? (close) => {
    const pick = el('select', 'pick');
    pick.append(new Option('Pick…', ''));
    for (const decided of states.decided) pick.append(new Option(firstLine(decisionLine(decided.text)), decided.id));
    return editor(pick, () => { if (pick.value) return settle(pick.value, item.id); }, close);
  } : undefined } : null;
  card.append(foldedRows([ownerRow(item), answers]));
  return card;
}

// `cleared`: every issue it names is Done, so it reads as history, without the red of a live blocker.
function blockedCard(item: Stated, cleared = false): HTMLElement {
  const card = el('article', 'card card-blocked');
  const head = el('div', 'card-head'); head.append(cleared ? lozenge('Was blocked', 'neutral') : lozenge('Blocked', 'blocked'), el('span', 'date', byline(item)));
  card.append(head);
  // "Blocked: on PAY-398, we need the keys" reads as "We need the keys", with PAY-398 as the chip below.
  const stripped = firstLine(item.text.replace(/^on\s+[A-Z][A-Z0-9_]+-\d+,?\s*/i, ''));
  card.append(el('h3', 'card-title', stripped || firstLine(item.text)));
  const keys = keysIn(item.text);
  const who = el('div', 'who');
  if (keys.length) { const r = related.get(keys[0]); who.append(el('span', 'chip', r ? `${keys[0]} · ${r.status}` : keys[0])); }
  card.append(who);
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
    row.append((() => { const m = el('span', 'tl-mark', '✓'); m.setAttribute('aria-hidden', 'true'); return m; })(), el('p', 'tl-text', firstLine(item.text)), el('p', 'small', `Reported by ${item.author}`));
    list.append(row);
  }
  if (states.next) {
    const blockers = blockersHere(states);
    const row = el('li', 'tl tl-next');
    row.append(el('span', 'tl-mark', '◷'), el('p', 'tl-text', `Next: ${firstLine(states.next.text).replace(/\.$/, '')}`));
    const owner = decisionOwner(states.next)?.name ?? (ownerInText(states.next.text) as string | null) ?? states.next.author; // the pick, then the comment's own words, then who typed it
    row.append(el('p', 'small', blockers.length ? `Blocked by ${blockers.map((b) => b.key).join(', ')} · ${owner}` : `${owner} owns it`));
    list.append(row);
  }
  card.append(list);
  return card;
}

// Every issue this discussion names, with the stated comment that first names it.
function mentionedKeys(states: States): { key: string; by: Stated }[] {
  const seen = new Map<string, Stated>();
  const stated: Stated[] = [...(states.next ? [states.next] : []), ...states.blocked, ...states.decided, ...states.open, ...states.done, ...states.concluded];
  for (const item of stated) for (const key of keysIn(item.text)) if (!seen.has(key)) seen.set(key, item);
  return [...seen].map(([key, by]) => ({ key, by }));
}

// Affected work: one row per issue Jira links to this one or a stated comment names, and per linked page. The relation
// word comes from Jira's link type, read from this issue's side: "is blocked by X" means X blocks this issue.
// The state line comes from the decision that picked the issue, if one did; it is silent otherwise.
const BLOCKS = /^blocks$/i;
const relationWord = (link: string | null): string => (link && BLOCKING.test(link) ? 'Blocks' : link && BLOCKS.test(link) ? 'Blocked by' : 'Named');
const textarea = (value: string, placeholder: string, rows = 3): HTMLTextAreaElement => { const t = el('textarea'); t.value = value; t.placeholder = placeholder; t.rows = rows; return t; };
// The two answers to a decision newer than the issue's last update: confirm it unaffected with a reason, or ask its
// owner on the issue itself. Opened from "not yet confirmed"; the decision is quoted only in here.
function reviewActions(issue: Related, decision: Stated): HTMLElement {
  const box = el('div', 'compose review');
  box.append(el('q', 'stale-quote', firstLine(decisionLine(decision.text))));
  const decider = decisionOwner(decision)?.name ?? decision.author;
  const owner = issue.owner ?? decider;
  const form = el('div', 'compose');
  form.hidden = true;
  const note = el('p', 'small');
  const cancel = (): void => { form.hidden = true; form.replaceChildren(); };
  const buttons = (primary: HTMLButtonElement): HTMLElement => { const r = el('div', 'compose-actions'); const c = el('button', 'link', 'Cancel'); c.type = 'button'; c.addEventListener('click', cancel); r.append(primary, c); return r; };
  const confirm = el('button', 'button write', 'Still holds');
  confirm.type = 'button';
  confirm.addEventListener('click', () => {
    const reason = textarea('', `Why ${issue.key} still holds, in one line`, 2);
    const save = el('button', 'button write', 'Save'); save.type = 'button';
    save.addEventListener('click', () => void confirmUnaffected(issue.key, decision.id, reason.value.trim()));
    form.replaceChildren(reason, buttons(save));
    form.hidden = false;
  });
  const ask = el('button', 'link', `Ask ${owner}`);
  ask.type = 'button';
  ask.addEventListener('click', () => {
    const message = textarea(`Does ${issue.key} change after this decision on ${issueKey}?`, 'Your question, in your words');   // the server adds the real mentions
    const post = el('button', 'button write', `Post on ${issue.key}`); post.type = 'button';
    post.addEventListener('click', () => { void askOwner(issue.key, decision.id, issue.ownerId, note, owner, message.value); cancel(); });
    form.replaceChildren(message, buttons(post));
    form.hidden = false;
  });
  const row = el('div', 'stale-actions'); row.append(confirm, ask);
  box.append(row, form, note);
  return box;
}

function relatedRow(issue: Related, states: States): HTMLElement {
  const row = el('div', 'related-row');
  const head = el('p', 'related-head');
  head.append(issueLink(issue.key), lozenge(issue.status, issue.category ?? 'neutral'));
  if (issue.summary) head.append(el('span', 'related-summary', issue.summary));
  const state = el('p', 'small related-state', issue.owner ?? 'unassigned');
  row.append(head, el('span', 'small related-relation', relationWord(issue.link)), state);
  const decision = discussion ? (decisionFor(states, discussion.overlay, issue.key) as Stated | null) : null;
  if (!decision) return row;
  const review = discussion?.overlay.reviews?.[issue.key];
  if (review?.sourceId === decision.id) {
    const done = el('span', 'reviewed', `still holds · ${review.by} · ${when(review.at)}`);
    if (review.reason) done.title = review.reason;
    state.append(' · ', done);
  } else if (needsReview(decision, issue, review, issueKey)) {
    const pending = el('button', 'link', 'not yet confirmed'); pending.type = 'button';
    let open: HTMLElement | null = null;
    pending.addEventListener('click', () => { if (open) { open.remove(); open = null; } else { open = reviewActions(issue, decision); row.append(open); } });
    state.append(' · ', pending);
  }
  return row;
}
function pageRow(page: LinkedPage): HTMLElement {
  const row = el('div', 'related-row');
  const head = el('p', 'related-head');
  head.append(externalAnchor('key page-key', page.title, page.url));
  row.append(head, el('span', 'small related-relation', 'Page'));
  return row;
}
// Only issues Jira returned are listed: a named key Jira does not know (a typo, a hash that looks like a key) is dropped.
function relatedCard(states: States): HTMLElement {
  const card = el('aside', 'side');
  card.append(el('h3', 'side-title', 'Affected work'));
  for (const issue of related.values()) card.append(relatedRow(issue, states));
  for (const page of pages) card.append(pageRow(page));
  return card;
}
// How to start, folded to one line under the possible next step; the example opens on request.
function howTo(): HTMLElement {
  const strip = el('details', 'howto');
  strip.append(el('summary', 'small', 'Start a comment with Decided:, Next:, Open: or Blocked: · Show example'));
  const ex = el('p', 'howto-example');
  ex.append(el('b', undefined, 'Decided:'), document.createTextNode(' hold refunds 7 days. '), el('b', undefined, 'Because:'), document.createTextNode(' chargebacks land inside the hold. '), el('b', undefined, 'Not taken:'), document.createTextNode(' a 3-day hold.'));
  strip.append(ex, el('p', 'small', 'Changes the spec? Add Spec said: and the old words, and the spec page lists it. Or pick Mark as… in the Original thread tab.'));
  return strip;
}

// Nothing marked yet: most real threads arrive like this. The latest word from each person, with the issues it names,
// is still worth reading; Mark as sits in the Original thread tab.
let guessSkip = 0; // how many latest comments the person has passed over with "Pick another"
// Not inferred: the latest comment, shown as a possible next step, unconfirmed until the person confirms it.
function possibleNext(): HTMLElement | null {
  // Only comments that read as an action: not a question, and not already a stated Done, Decided, Open or Blocked.
  const comments = [...(discussion?.comments ?? [])].reverse().filter((x) => guessable(x.markdown));
  const c = comments[guessSkip % Math.max(1, comments.length)];
  if (!c) return null;
  const card = el('section', 'hero hero-guess');
  const left = el('div', 'hero-main');
  left.append(el('p', 'label', 'Possible next step · unconfirmed'), el('h2', 'hero-title', firstLine(c.markdown.replace(/\*\*/g, ''))));
  const meta = el('p', 'hero-meta'); meta.append(avatar(c.author), document.createTextNode(`${c.author} · ${when(c.created)}`)); left.append(meta);
  const row = el('div', 'compose-actions');
  const yes = el('button', 'button write', 'Confirm next step'); yes.type = 'button'; yes.addEventListener('click', () => void markByDrop(c.id, 'next'));
  row.append(yes);
  if (comments.length > 1) { const other = el('button', 'link', 'Pick another'); other.type = 'button'; other.addEventListener('click', () => { guessSkip += 1; render(); }); row.append(other); }
  left.append(row);
  card.append(left);
  return card;
}
function unlabelled(states: States): HTMLElement[] {
  const latest = new Map<string, Comment>();
  for (const c of discussion?.comments ?? []) latest.set(c.author, c);
  const people = [...latest.values()].sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  const parts: HTMLElement[] = [...(states.total && states.unmarked === states.total ? [howTo()] : []), section('Latest from each person', people.length)];
  for (const c of people) {
    const item: Stated = { ...c, state: null, text: c.markdown.replace(/\*\*/g, ''), taggedBy: null };
    const card = el('article', 'card card-plain');
    const head = el('div', 'card-head');
    head.append(avatar(c.author), el('b', undefined, c.author), el('span', 'date', when(c.created)));
    card.append(head, el('p', 'card-text', firstLine(item.text)));
    const chip = decisionChip(item); if (chip) card.append(chip);
    const keys = keysIn(item.text).filter((k) => related.has(k));
    if (keys.length) card.append(el('p', 'small', `Names ${keys.join(', ')}`));
    parts.push(card);
  }
  return parts;
}

let dragging: string | null = null; // the comment id being dragged onto a state
function dragSource(node: HTMLElement, payload: string): void {
  node.draggable = true;
  node.addEventListener('dragstart', (e) => { dragging = payload; node.classList.add('dragging'); e.dataTransfer?.setData('text/plain', payload); document.body.classList.add('dragging-comment'); });
  node.addEventListener('dragend', () => { dragging = null; node.classList.remove('dragging'); document.body.classList.remove('dragging-comment'); });
}
function dropTarget(node: HTMLElement, onDrop: (payload: string) => void): void {
  node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('over'); });
  node.addEventListener('dragleave', () => node.classList.remove('over'));
  node.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); node.classList.remove('over'); if (dragging !== null) onDrop(dragging); });
}
// ---- Drag to mark: drop a comment from the thread onto a state; your own gets Mark as, anyone else's gets Tag as.
async function markByDrop(commentId: string, state: State): Promise<void> {
  if (!discussion) return;
  const c = discussion.comments.find((x) => x.id === commentId);
  if (!c) return;
  const mine = c.authorId === discussion.me.accountId;
  if (mine) { const states = statesOf(discussion.comments, discussion.overlay, issueKey) as States; const item = [...states.decided, ...states.open, ...states.blocked, ...states.done, ...(states.nextAll ?? []), ...states.concluded].find((x) => x.id === commentId) ?? { ...c, state: null, text: c.markdown, taggedBy: null }; const error = await markMine(item, state); if (error) flash(error, true); return; }
  if (demo()) { rememberEdit(commentId, 'Tag', discussion.overlay.tags[commentId]?.label, state); discussion.overlay.tags[commentId] = { label: state, by: discussion.me.displayName, at: new Date().toISOString() }; render(); return; }
  applyOverlay((await invoke('tag', { issueKey, commentId, label: state })) as { overlay?: Overlay; error?: string });
}
function dropBar(): HTMLElement {
  const bar = el('div', 'dropbar');
  bar.append(el('span', 'small', 'Drag a comment onto a state:'));
  for (const state of ALL_STATES) {
    const t = el('span', `drop lozenge lz-${state}`, STATE_WORDS[state]); t.setAttribute('aria-label', `Drop a comment here to mark it ${STATE_WORDS[state]}`);
    dropTarget(t, (p) => void markByDrop(p, state));
    bar.append(t);
  }
  return bar;
}

// A Blocked whose named issues are all Done is shown apart and not counted as unresolved.
const blockerDone = (item: Stated): boolean => blockerCleared(item.text, (k: string) => related.get(k)?.category === 'done', issueKey);
// The hero's "1 open question" and the Still unresolved section already count what is open; the title carries no badge.
function header(states: States): HTMLElement[] {
  const title = el('h1', 'title');
  title.append(el('span', undefined, discussion?.summary ?? issueKey));
  const context = el('button', `tab${inOrder ? '' : ' on'}`, 'Summary');
  const thread = el('button', `tab${inOrder ? ' on' : ''}`);
  thread.append(document.createTextNode('Original thread '), el('span', 'count', String(states.total)));
  context.type = thread.type = 'button';
  context.addEventListener('click', () => { inOrder = false; render(); });
  thread.addEventListener('click', () => { inOrder = true; render(); });
  const bar = el('div', 'tabbar');
  bar.append(context, thread);
  return [title, bar];
}

// An unmarked comment worded like a decision gets a quiet chip; nothing is marked until the person presses it.
function decisionChip(item: Stated): HTMLElement | null {
  if (item.state || !looksLikeDecision(item.markdown)) return null;
  const chip = el('button', 'link decision-chip small', 'Looks like a decision · Mark'); chip.type = 'button';
  chip.setAttribute('aria-label', 'Looks like a decision. Mark it Decided');
  chip.addEventListener('click', () => void markByDrop(item.id, 'decided'));
  return chip;
}
function orderedList(states: States): HTMLElement {
  const settledOpens = [...states.decided, ...(states.next ? [states.next] : [])].map((d) => d.settles).filter((o): o is Stated => Boolean(o));
  const stated = new Map<string, Stated>([...states.open, ...settledOpens, ...states.blocked, ...states.decided, ...states.done, ...(states.nextAll ?? (states.next ? [states.next] : []))].map((item) => [item.id, item]));
  const settled = new Set(settledOpens.map((o) => o.id));
  const wrap = el('section', 'ordered');
  const head = el('div', 'section-head');
  head.append(el('h2', undefined, 'Original thread'), el('span', 'small', `${states.total} comments · oldest first`));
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
    const chip = decisionChip(item); if (chip) body.append(chip);
    row.append(el('span', 'ordered-date', when(c.created)), body, actions(item));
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
// What the admin sees about Design changed: off, waiting for the first run, a rejected token, or a capped run.
function figmaStatusLine(s: ChannelSettings): string {
  if (!s.figma) return 'Figma not connected · Design changed is off.';
  const last = s.figmaLast;
  if (!last) return 'Figma connected · first check tomorrow morning.';
  if (last.error && !last.checked) return `Figma check failed: ${last.error}. Check the token and its scopes.`;
  const capped = last.files > last.checked ? ` · read ${last.checked} of ${last.files} linked files` : '';
  return `Figma connected · last checked ${new Date(last.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${capped}.`;
}
interface FigmaLastCheck { at: string; checked: number; files: number; error: string | null }
interface ChannelSettings { figma?: boolean; figmaLast?: FigmaLastCheck | null; priceInterest?: { interested: number; notInterested: number }; slack: boolean; teams: boolean; signing: boolean; inbound: string | null; slackUserId: string | null; linked?: string | null; suggested?: { slackUserId: string; from: string } | null }
const field = (placeholder: string, type = 'url'): HTMLInputElement => { const i = el('input'); i.type = type; i.placeholder = placeholder; i.autocomplete = 'off'; return i; };
// A label above the field, so its name stays once someone types.
const labelled = (text: string, input: HTMLInputElement): HTMLLabelElement => { const l = el('label', 'field'); l.append(el('span', 'small', text), input); return l; };
const linkButton = (text: string, onClick: () => void): HTMLButtonElement => { const b = el('button', 'link', text); b.type = 'button'; b.addEventListener('click', onClick); return b; };
// A settings call that throws says so on its status line: "Not saved · …" or "Could not load · …".
const failedOn = (line: HTMLElement, lead: string) => (e: Error): void => { line.className = 'small error'; line.textContent = `${lead} · ${e.message}`; };
function channelsAdmin(): HTMLElement {
  const block = el('div', 'card slack settings');
  const status = el('p', 'small', demo() ? 'Slack connected · Teams connected.' : 'Checking…');
  status.setAttribute('aria-live', 'polite');
  const slack = field('Slack incoming webhook · https://hooks.slack.com/services/…');
  const teams = field('Teams workflow webhook · https://….webhook.office.com/…');
  const signing = field('Slack signing secret', 'password');
  const inbound = el('p', 'small muted', '');
  const priceLine = el('p', 'small muted', '');
  const show = (s: ChannelSettings): void => {
    status.className = 'small';
    status.textContent = `${s.slack ? 'Slack connected' : 'Slack not connected'} · ${s.teams ? 'Teams connected' : 'Teams not connected'} · ${s.signing ? 'signing secret set' : 'no signing secret'}.`;
    inbound.textContent = s.inbound ? `Request URL for /decided: ${s.inbound}` : '';
    figmaStatus.textContent = figmaStatusLine(s);
    priceLine.textContent = s.priceInterest ? `Price test, alerts across all projects · ${s.priceInterest.interested} interested · ${s.priceInterest.notInterested} not interested · one count per person` : '';
  };
  const refresh = async (): Promise<void> => { if (!demo()) show((await invoke('channelSettings')) as ChannelSettings); };
  const save = el('button', 'button primary', 'Save'); save.type = 'button';
  save.addEventListener('click', async () => {
    if (demo()) { status.textContent = 'Saved.'; return; }
    const payload: Record<string, unknown> = { siteUrl };
    if (slack.value.trim()) payload.slackUrl = slack.value.trim();
    if (teams.value.trim()) payload.teamsUrl = teams.value.trim();
    if (signing.value.trim()) payload.signingSecret = signing.value.trim();
    if (Object.keys(payload).length === 1) { status.className = 'small'; status.textContent = 'Nothing to save · paste a webhook or secret first.'; return; }
    const r = (await invoke('channelSet', payload).catch((e: Error) => { failedOn(status, 'Not saved')(e); return null; })) as { error?: string; delivered?: { slack?: boolean; teams?: boolean } } | null;
    if (!r) return;
    if (r.error) { status.textContent = r.error; return; }
    const failed = Object.entries(r.delivered ?? {}).filter(([, ok]) => !ok).map(([k]) => k);
    if (failed.length) { status.textContent = `${failed.map((k) => k[0]!.toUpperCase() + k.slice(1)).join(' and ')} test failed · check the URL`; return; }
    slack.value = teams.value = signing.value = '';
    await refresh().catch(failedOn(status, 'Could not load'));
  });
  // Design changed reads Figma with this token; it needs file_content:read and file_versions:read.
  const figma = field('Figma personal access token', 'password');
  const figmaStatus = el('p', 'small', demo() ? 'Figma connected · checked each morning.' : '');
  const figmaSave = el('button', 'button write', 'Save Figma token'); figmaSave.type = 'button'; // one primary per screen: Save
  figmaSave.addEventListener('click', async () => {
    if (demo()) { figmaStatus.textContent = 'Figma connected · checked each morning.'; return; }
    const r = (await invoke('figmaTokenSet', { token: figma.value }).catch((e: Error) => { failedOn(figmaStatus, 'Not saved')(e); return null; })) as { error?: string; figma?: boolean } | null;
    if (!r) return;
    figmaStatus.className = 'small';
    figmaStatus.textContent = r.error ?? (r.figma ? 'Figma connected · checked each morning.' : 'Figma not connected.');
    figma.value = '';
  });
  // Destructive, so it sits apart from Save, looks like a danger button and asks first.
  const disconnect = el('button', 'button subtle-danger', 'Disconnect Slack and Teams'); disconnect.type = 'button';
  disconnect.addEventListener('click', () => {
    const ask = el('span', 'confirm');
    ask.append(el('span', 'small', 'Remove both webhooks and the signing secret?'));
    const yes = el('button', 'button subtle-danger', 'Disconnect'); yes.type = 'button';
    const no = linkButton('Cancel', () => { ask.replaceWith(disconnect); disconnect.focus(); });
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      const r = demo() ? {} : ((await invoke('channelSet', { slackUrl: '', teamsUrl: '', signingSecret: '' }).catch((e: Error) => ({ error: e.message }))) as { error?: string });
      disconnectNote.className = r.error ? 'small error' : 'small';
      disconnectNote.textContent = r.error ? `Not disconnected · ${r.error}` : demo() ? 'Disconnected Slack and Teams · demo, nothing was removed.' : 'Disconnected Slack and Teams.';
      if (!r.error && !demo()) await refresh().catch(() => undefined); // the status line above catches up
      ask.replaceWith(disconnect); disconnect.focus();
    });
    ask.append(yes, no); disconnect.replaceWith(ask); yes.focus();
  });
  const disconnectNote = el('p', 'small', ''); disconnectNote.setAttribute('role', 'status');
  const row = el('div', 'row settings-actions'); row.append(save);
  const figmaRow = el('div', 'row'); figmaRow.append(figmaSave);
  const dangerRow = el('div', 'row settings-danger'); dangerRow.append(disconnect);
  // Who gets told, and where, before any field.
  const who = el('div', 'settings-who');
  who.append(el('p', undefined, 'A decision’s owner gets one Jira @mention when what it rests on changes, until they press Still holds.'),
    el('p', 'small muted', 'Slack and Teams get one line when a decision is recorded or answered, and the stuck work list when it changes.'));
  block.append(who, el('h2', 'settings-head', 'Channels'), status, labelled('Slack incoming webhook', slack), labelled('Teams workflow webhook', teams), labelled('Slack signing secret', signing), row, inbound,
    el('h2', 'settings-head', 'Figma'), figmaStatus, labelled('Figma personal access token', figma), figmaRow, priceLine, dangerRow, disconnectNote);
  void refresh().catch(failedOn(status, 'Could not load'));
  return block;
}
function channelsMine(): HTMLElement {
  const block = el('div', 'card slack');
  block.append(el('p', 'label', 'Channels'));
  const status = el('p', 'small', demo() ? 'Linked to Slack · paymentsteam.slack.com' : 'Checking…');
  status.setAttribute('aria-live', 'polite');
  const code = field('Slack code', 'text'); code.title = 'Run /decided in Slack to get a code';
  const found = el('p', 'small'); found.hidden = true;
  // Linked shows Unlink me; not linked shows the code field and Link.
  const setLinked = (linked: boolean): void => { for (const n of [code, link]) n.style.display = linked ? 'none' : ''; unlink.style.display = linked ? '' : 'none'; }; // .link sets display, so hidden alone would lose
  const show = (s: ChannelSettings): void => {
    status.className = 'small';
    status.textContent = s.slackUserId ? (s.linked ?? 'Linked to Slack') : 'Not linked';
    setLinked(Boolean(s.slackUserId));
    found.replaceChildren(); found.hidden = !s.suggested;
    if (s.suggested) {
      const use = el('button', 'link', 'Use it'); use.type = 'button';
      const id = s.suggested.slackUserId;
      use.addEventListener('click', () => { void (async () => { const r = (await invoke('pairSlack', { slackUserId: id })) as { error?: string }; if (r.error) status.textContent = r.error; await refresh().catch(failedOn(status, 'Could not load')); })().catch(failedOn(status, 'Not saved')); });
      found.append(document.createTextNode(`Found your Slack link from ${s.suggested.from} · `), use);
    }
  };
  const refresh = async (): Promise<void> => { if (!demo()) show((await invoke('channelSettings')) as ChannelSettings); };
  const link = linkButton('Link', () => void (async () => {
    if (demo()) { status.textContent = 'Linked.'; setLinked(true); return; }
    if (!code.value.trim()) return;
    const r = (await invoke('pairSlack', { slackUserId: code.value.trim() })) as { error?: string; replayed?: string };
    if (r.error) { status.textContent = r.error; return; }
    code.value = '';
    await refresh().catch(failedOn(status, 'Could not load'));
    if (r.replayed) status.textContent = `${r.replayed} ${status.textContent}`;
  })().catch(failedOn(status, 'Not saved')));
  const unlink = linkButton('Unlink me', () => void (async () => { if (demo()) { status.textContent = 'Not linked'; setLinked(false); return; } await invoke('pairSlack', { slackUserId: '' }); await refresh().catch(failedOn(status, 'Could not load')); })().catch(failedOn(status, 'Not saved')));
  setLinked(demo()); // the demo opens linked; live opens on Link until the settings answer
  const row = el('div', 'row'); row.append(link, unlink);
  block.append(status, found, code, row, el('p', 'small muted', decidedUsage(issueKey || `${team?.projects[0] ?? 'KEY'}-1`)));
  void refresh().catch(failedOn(status, 'Could not load'));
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
  for (const f of flags.slice(-3).reverse()) {
    const v = flagView(f);
    const item = el('div', 'policy-item');
    const pageLink = (text: string): HTMLAnchorElement => externalAnchor('key page-key', text, `${siteUrl}/wiki/pages/viewpage.action?pageId=${f.pageId}`);
    if (v.state === 'cancelled') {
      item.append(el('p', 'small muted', `“${v.pageTitle}” v${f.version} · cancelled`));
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
    if (f.confirmedBy) item.append(el('p', 'small', `Still holds · ${f.confirmedBy} · ${when(f.confirmedAt ?? f.at)}`));
    else if (f.changedBy) item.append(el('p', 'small', `Something changes · decided by ${f.changedBy} · ${when(f.changedAt ?? f.at)}`));
    else {
      const row = el('div', 'card-actions'); row.style.opacity = '1';
      const form = el('div', 'compose'); form.style.display = 'none'; // the class sets display, so hidden alone would lose
      const text = textarea('', 'What changes on this issue, in one line', 2);
      const save = el('button', 'button primary', 'Record as Decided'); save.type = 'button';
      const policyNote = el('p', 'small error');
      save.addEventListener('click', () => void policyChanges(f, text.value.trim(), policyNote));
      const cancel = el('button', 'link', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', () => { form.style.display = 'none'; });
      const actionsRow = el('div', 'compose-actions'); actionsRow.append(save, cancel);
      form.append(text, policyNote, actionsRow);
      const complies = linkButton('Still holds', () => void policyComplies(f)); complies.className = 'button write'; complies.title = 'Records it on the issue and the page';
      const changes = linkButton('Something changes', () => { form.style.display = ''; text.focus(); }); changes.title = 'Writes a Decided comment in your name';
      row.append(complies, changes);
      if (v.state === 'scheduled') row.append(el('span', 'small', `Confirm before ${onDate(f.effectiveDate!)}`));
      item.append(row, form);
    }
    card.append(item);
  }
  return card;
}

// Every action repaints the panel; the control that had focus gets it back, or the field a step asked for.
let pendingFocus: string | null = null;
const focusSig = (x: Element): string => `${x.tagName}|${x.className}|${(x as HTMLInputElement).placeholder ?? ''}`;
function render(): void {
  const active = document.activeElement;
  const mark = active && active !== document.body && panel.contains(active) ? { sig: focusSig(active), text: active.textContent ?? '', n: [...panel.querySelectorAll('*')].filter((x) => focusSig(x) === focusSig(active)).indexOf(active), home: [...panel.querySelectorAll(FOCUS_HOME)].indexOf(active.closest(FOCUS_HOME) as Element) } : null;
  paint();
  const wanted = pendingFocus ? panel.querySelector<HTMLElement>(pendingFocus) : null;
  pendingFocus = null;
  reachable();
  applyCursor();
  if (wanted) { wanted.focus({ preventScroll: true }); return; }
  if (!mark || (document.activeElement && document.activeElement !== document.body)) return;
  const same = [...panel.querySelectorAll<HTMLElement>('*')].filter((x) => focusSig(x) === mark.sig);
  const control = same.find((x) => (x.textContent ?? '') === mark.text && mark.text) ?? same[mark.n] ?? same[same.length - 1];
  if (control) { control.focus({ preventScroll: true }); if (document.activeElement === control) return; } // a control inside a closed fold cannot take focus
  // The control went with the render (Mark as, Got it): land on the card it sat in, else the nearest one left.
  const homes = [...panel.querySelectorAll<HTMLElement>(FOCUS_HOME)];
  const home = homes[Math.min(Math.max(mark.home, 0), homes.length - 1)];
  if (!home) return;
  if (!home.hasAttribute('tabindex')) home.tabIndex = -1;
  home.focus({ preventScroll: true });
}
const FOCUS_HOME = 'section.hero, article.card, .section-head, .prd, .title';
// Cards take Tab and name themselves; status and error lines announce when their text changes.
function reachable(): void {
  for (const card of panel.querySelectorAll<HTMLElement>('article.card')) {
    card.tabIndex = 0;
    const kind = card.querySelector('.lozenge, select.pick')?.getAttribute('aria-label') ?? card.querySelector('.lozenge')?.textContent ?? '';
    card.setAttribute('aria-label', `${kind ? `${kind} · ` : ''}${card.querySelector('.card-title, .card-text')?.textContent ?? ''}`.slice(0, 160));
  }
  for (const line of panel.querySelectorAll<HTMLElement>('.error')) line.setAttribute('aria-live', 'polite');
  // Every list row and card is a stop for j and k.
  for (const row of panel.querySelectorAll<HTMLElement>('section.hero, article.card, .ordered-row, .related-row, .changed-row, .waiting-row, .register-row')) row.classList.add('kbd-row');
}
function paint(): void {
  if (!discussion) return;
  const states = statesOf(discussion.comments, discussion.overlay, issueKey) as States;
  const parts: HTMLElement[] = [...header(states), ...kbdSheet()];

  if (focusOnly) {
    panel.classList.add('focus-page');
    // One order at every width (focusOrder); Team, the register and Channels fold unless this person saved team projects.
    const sections: Record<string, () => HTMLElement | null> = { changed: changedSection, reviews: reviewsSection, team: teamSection, list: listSection };
    const order = focusOrder({ teamSaved: Boolean(team?.saved) }) as string[];
    const build = (keys: string[]): HTMLElement[] => keys.map((k) => sections[k]!()).filter((x): x is HTMLElement => Boolean(x));
    // Only Changed under you is open; the rest keeps its order inside the fold.
    const folded = order.filter((k) => k !== 'changed');
    const more = el('details', 'more focus-more'); more.open = focusMoreOpen;
    more.addEventListener('toggle', () => { focusMoreOpen = more.open; });
    more.append(el('summary', undefined, 'Your list, reviews and team'), ...build(folded), registerSection(), channelsMine());
    const open = build(['changed']);
    if (!open.length && changed) open.push(section('Changed under you'), el('p', 'small muted', 'Nothing changed under your work.'));
    panel.replaceChildren(el('p', 'crumbs', 'Flora'), el('h1', 'title', 'My focus'), ...kbdSheet(), ...open, more);
    // Last visit's rows may already be cleared, so their actions wait for the fresh read.
    if (focusUpdating) for (const b of panel.querySelectorAll<HTMLButtonElement>('.changed-row button')) b.disabled = true;
    return;
  }
  if (inOrder) {
    parts.push(orderedList(states));
  } else if (states.total === 0) {
    parts.push(el('p', 'muted', 'Flora shows what the Jira work changed since a spec was approved, and tells a decision’s owner once when what it rests on changes.'));
    const seed = el('button', 'button write', 'Create sample issue');
    seed.type = 'button';
    // The seed runs in steps that each fit Forge's time limit; the panel asks for the next until it is done. A step that
    // fails or times out is asked again, since each step resumes from what is already in Jira.
    seed.addEventListener('click', async () => {
      if (demo()) { flash('Demo · in Jira this creates a sample issue and its spec page in this project'); return; }
      seed.disabled = true;
      seed.textContent = 'Creating…';
      type SeedResult = { key?: string; dependent?: string; unmarked?: string; page?: { url?: string | null; error?: string } | null; error?: string; more?: boolean; progress?: { done: number; total: number } };
      let result: SeedResult = {};
      for (let step = 0, fails = 0; step < 30; step += 1) {
        try { result = (await invoke('seedSample', { projectKey })) as SeedResult; } catch (e) { const message = (e as Error).message ?? ''; result = { error: /time(d)?[\s-]?out/i.test(message) ? 'Flora took too long' : message || 'Flora could not create the sample' }; }
        if (result.error) {
          fails += 1;
          if (fails < 3) { seed.textContent = 'Still creating… trying again'; continue; }
          seed.textContent = `${result.error} · press to resume`; seed.disabled = false; return;
        }
        fails = 0;
        if (!result.more) break;
        if (result.progress) seed.textContent = `Creating… ${result.progress.done} of ${result.progress.total}`;
      }
      if (result.more || !result.key) { seed.textContent = 'Not finished · press to resume'; seed.disabled = false; return; }
      seed.replaceWith(sampleLine(result as FinishedSample, (result as { reused?: boolean }).reused ? 'This project already has a sample:' : 'Created'));
    });
    parts.push(seed);
    // A sample made earlier stays findable: after a reload, or from another empty issue in the project.
    if (!demo()) void (invoke('finishedSample', { projectKey }) as Promise<FinishedSample | null>).then((made) => { if (made?.key && seed.isConnected && !seed.disabled) seed.replaceWith(sampleLine(made, 'This project already has a sample:')); }).catch(() => {});
  } else {
    // A Decided decision leads, with its reason and option not taken; the Next sits directly under it.
    // With no decision the Next leads. A concluded or done issue keeps its closing card first.
    const concluded = states.concluded[states.concluded.length - 1];
    if (concluded) parts.push(concludedCard(concluded));
    else if (discussion.status?.category === 'done') parts.push(concludeForm());
    // states.decided is thread order (oldest first); only the newest leads, older ones go under the Next.
    const [newestDecided, ...earlierDecided] = [...states.decided].reverse();
    if (newestDecided) { const decisions = el('div', 'decisions'); decisions.append(section('Carry this forward'), decidedCard(newestDecided, states)); parts.push(decisions); }
    const isDone = discussion.status?.category === 'done';
    if (states.next && !concluded && !isDone) parts.push(hero(states.next, states));
    else if (!states.next && !concluded && !isDone) { const g = possibleNext(); if (g) parts.push(g); }
    if (earlierDecided.length) { const earlier = el('div', 'decisions-earlier'); earlier.append(section('Earlier decisions', earlierDecided.length), ...earlierDecided.map((item) => decidedCard(item, states))); parts.push(earlier); }
    const flags = discussion.policyFlags ?? [];
    const main = el('div', 'main');
    if (discussion.ledger?.differs) main.append(el('p', 'small warn-note', 'The edit history saved on this issue differs from Flora’s record. Showing Flora’s record.'));
    if (states.superseded?.length) main.append(...states.superseded.map(supersededCard));
    const stillBlocked = states.blocked.filter((b) => !blockerDone(b));
    const cleared = states.blocked.filter(blockerDone);
    const stillOpen = stillOpenOf(states);
    const likely = likelyOf(states);
    const unresolved = [...stillOpen, ...stillBlocked];
    if (unresolved.length) { const head = section('Still unresolved', unresolved.length); head.id = 'unresolved'; main.append(head, ...stillOpen.map((item) => openCard(item, states)), ...stillBlocked.map((item) => blockedCard(item))); }
    const likelyOpen = states.open.filter((q) => likely[q.id]);
    if (likelyOpen.length) main.append(section('Likely answered', likelyOpen.length), ...likelyOpen.map((q) => likelyCard(q, likely[q.id]!)));
    if (cleared.length) main.append(section('Blocker cleared', cleared.length), ...cleared.map((item) => blockedCard(item, true)));
    if (!states.decided.length && !unresolved.length && !likelyOpen.length && !cleared.length) main.append(...unlabelled(states));
    parts.push(main);
    // Everything else stays one click away, folded: the page change, affected work, delivery.
    const more = el('details', 'more'); more.open = moreOpen;
    more.addEventListener('toggle', () => { moreOpen = more.open; saveView(); });
    more.append(el('summary', undefined, 'More on this issue'));
    if (flags.length) more.append(policyCard(flags));
    if (related.size || pages.length) more.append(relatedCard(states));
    if (states.done.length || states.next) more.append(deliveryCard(states));
    parts.push(more);
  }

  if (states.total || inOrder) { // an empty issue has no thread to count or read
    const foot = el('div', 'foot');
    foot.append(el('span', 'small', `${states.total} original comment${states.total === 1 ? '' : 's'}${states.unmarked ? ` · ${states.unmarked} without a label` : ''}`));
    const all = el('button', 'link', inOrder ? '← Back to summary' : 'Read the thread →');
    all.type = 'button';
    all.addEventListener('click', () => { inOrder = !inOrder; render(); });
    foot.append(all);
    parts.push(foot);
  }
  const y = window.scrollY;
  panel.replaceChildren(...parts);
  window.scrollTo(0, y);
}

// Last resort: a promise nobody caught still tells the person, instead of a click that did nothing.
window.addEventListener('unhandledrejection', (event) => { event.preventDefault(); flash('Something went wrong · reload and try again', true); });
load().catch((error: Error) => panel.replaceChildren(el('p', 'error', 'Couldn’t load · reload to retry'), el('p', 'small', error.message)));
