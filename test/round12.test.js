// Round 12: findings from the live dev site on 2026-11-21. Each block was written before its fix and run red first.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, getMyFocus } = await import('../src/index.js');
const states = await import('../src/states.js');
const { adfToMarkdown } = await import('../src/adf.js');
const { sampleComments } = await import('../src/sample.js');

const call = (functionKey, payload = {}, context = {}) => handler({ call: { functionKey, payload }, context });
const NAT = { accountId: 'nat', displayName: 'Natalie' };
const blockedBy = (key, summary = 'Webhook retries') => ({ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key, fields: { summary, status: { name: 'To Do', statusCategory: { key: 'new' } } } } });

beforeEach(() => { resetFake(); jira.me = NAT; });

// The real KAN-15 thread: the sample's forty comments as the seed posts them, blocked by KAN-14.
const kan15 = () => sampleComments('KAN-14').map((c, i) => ({ id: `c${i}`, author: c.author, authorId: c.author.toLowerCase(), created: c.at, markdown: c.text }));
const idOf = (thread, start) => thread.find((c) => c.markdown.startsWith(start)).id;

// 1 · High: both open questions on KAN-15 offered the same answer, "Roll the flag to 10%…".
describe('each suggested answer fits its question', () => {
  it('on the KAN-15 thread, "10% or 1%?" is offered "start production at 10%" and the partner-reference question nothing', () => {
    const thread = kan15();
    const settles = { [idOf(thread, '**Decided:** max 3')]: idOf(thread, '**Open:** do webhook') };
    const s = states.statesOf(thread, { tags: {}, settles });
    const offered = states.suggestAnswers(s);
    const line = (start) => offered[idOf(thread, start)]?.markdown ?? null;
    expect(line('**Open:** should prod start')).toBe('**Decided:** start production at 10%. Not taken: 1%.');
    expect(line('**Open:** does the retry report')).toBeNull();
    expect(new Set(Object.values(offered).map((c) => c.id)).size).toBe(Object.keys(offered).length); // one answer per question
  });
  it('the seed saves each decision with the question it answers', async () => {
    jira.keepPosts = true;
    let result = { more: true };
    for (let n = 0; n < 10 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN' });
    const thread = jira.comments[result.key].map((c) => ({ id: c.id, text: adfToMarkdown(c.body) }));
    const text = (id) => thread.find((c) => c.id === id).text;
    const pairs = Object.entries(jira.properties[`${result.key}/petal-overlay`].settles).map(([d, o]) => `${text(d).slice(0, 30)} → ${text(o).slice(0, 30)}`);
    expect(pairs.sort()).toEqual(['**Decided:** max 3 retries, ex → **Open:** do webhook retries s', '**Decided:** start production  → **Open:** should prod start at']);
  });
});

// 2 · Medium: KAN-12 and KAN-13 said "Runtime Fee policy is now version 7" while v7 is scheduled for 1 Jan 2027.
describe('a scheduled page version is not "now"', () => {
  const flag = (over = {}) => ({ state: 'scheduled', pageId: '77', pageTitle: 'Runtime Fee policy', version: 7, effectiveDate: '2027-01-01', proposalId: 'prop-7', mergedBy: 'Natalie', at: '2026-11-20T10:00:00.000Z', ...over });
  it('reads "version 7 publishes on 1 Jan 2027" until the date, and "is now version 7" from it', () => {
    expect(states.pageChangeText(flag(), '2026-11-21')).toBe('“Runtime Fee policy” version 7 publishes on 1 Jan 2027');
    expect(states.pageChangeText(flag(), '2027-01-01')).toBe('“Runtime Fee policy” is now version 7');
    expect(states.pageChangeText(flag({ state: 'published', effectiveDate: null }), '2026-11-21')).toBe('“Runtime Fee policy” is now version 7');
  });
  it('Changed under you uses it', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-21T12:00:00.000Z'), toFake: ['Date'] });
    jira.search = (jql) => (/assignee = currentUser\(\) OR reporter = currentUser\(\)\) AND statusCategory != Done/.test(jql) ? [{ key: 'KAN-12', fields: { summary: 'Fee', issuelinks: [] }, properties: { 'policy-review-flags': { flags: [flag()] } } }] : []);
    const { changed } = await call('myFocus');
    vi.useRealTimers();
    expect(changed.items.find((i) => i.kind === 'page').text).toBe('“Runtime Fee policy” version 7 publishes on 1 Jan 2027');
  });
});

// 3 · KAN-12 and KAN-13 had the same Changed row twice; KAN-15 had two cards in Your list (see 4).
describe('rows saying the same thing about the same source group', () => {
  const page = (key) => ({ id: `page:${key}:77:7`, kind: 'page', key, text: '“Runtime Fee policy” version 7 publishes on 1 Jan 2027', evidence: 'Natalie · approved', url: null, at: '2026-11-20T10:00:00.000Z', clear: { action: 'policyComplies', issueKey: key, pageId: '77', version: 7 } });
  it('one row names both issues, and putting it away clears both', () => {
    const { shown, more } = states.changedList([page('KAN-12'), page('KAN-13'), { ...page('KAN-2'), text: 'other page' }]);
    expect(shown.map((i) => `${i.keys.join(', ')} · ${i.text}`)).toEqual(['KAN-12, KAN-13 · “Runtime Fee policy” version 7 publishes on 1 Jan 2027', 'KAN-2 · other page']);
    expect(shown[0].members.map((m) => m.id)).toEqual(['page:KAN-12:77:7', 'page:KAN-13:77:7']);
    expect(more).toBe(0);
    expect(states.changedList([page('KAN-12'), page('KAN-13')], { 'page:KAN-12:77:7': {} }).shown.map((i) => i.keys)).toEqual([['KAN-13']]);
  });
  it('separate issues with different blockers stay separate rows', () => {
    const across = ['KAN-2', 'KAN-4'].map((k, i) => ({ ref: `${k}|link:summary`, issueKey: k, summary: 'Webhook retries', kind: 'Waiting', waitingOn: `blocked by KAN-${3 + 2 * i}`, text: 'Webhook retries', who: 'Natalie', since: T(14), linked: true }));
    expect(states.myList(across).map((r) => `${r.key} ${r.label}`)).toEqual(['KAN-2 Blocked by KAN-3', 'KAN-4 Blocked by KAN-5']);
  });
});

// 4 · The KAN-15 glance said KAN-14 only; the panel and My focus also said PAY-398, as a second card.
describe('one blocker list for the glance, the panel and My focus', () => {
  const setUp = () => {
    jira.comments['KAN-15'] = [
      comment('c8', 'nat', 'Natalie', 5, '**Blocked:** on PAY-398, we need the idempotency keys before any retry is safe.'),
      comment('c39', 'nat', 'Natalie', 14, '**Next:** roll the flag to 10% in production once KAN-14 is merged, Mei owns it.'),
    ];
    const fields = { summary: 'Retry failed payouts automatically', issuelinks: [blockedBy('KAN-14')], status: { name: 'To Do', statusCategory: { key: 'new' } } };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields, properties: {} };
    jira.issues['PAY-398'] = { key: 'PAY-398', fields: { summary: 'Idempotency keys', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } }; // a real issue: a key Jira 404s is not a blocker
    jira.search = (jql) => (/statusCategory != Done/.test(jql) ? [{ key: 'KAN-15', fields, properties: {} }] : []);
  };
  it('the shared rule: unfinished Jira links, then issues a live Blocked comment names that are not Done', () => {
    const links = [{ key: 'KAN-14', relation: 'is blocked by', category: 'new', summary: 'Webhook retries', status: 'To Do' }, { key: 'KAN-3', relation: 'is blocked by', category: 'done' }, { key: 'KAN-9', relation: 'blocks', category: 'new' }];
    const blocked = [{ text: 'on PAY-398 and KAN-15, we need the keys' }, { text: 'on PAY-1, done already' }];
    expect(states.issueBlockers({ self: 'KAN-15', links, blocked, isDone: (k) => k === 'PAY-1' }).map((b) => `${b.key}:${b.via}`)).toEqual(['KAN-14:link', 'PAY-398:comment']);
  });
  it('the glance, My focus and Rovo name KAN-14 and PAY-398, as one item', async () => {
    setUp();
    await call('discussion', { issueKey: 'KAN-15' }); // the panel's read writes the index the glance reads
    jira.issues['KAN-15'].properties = { 'flora-states': jira.properties['KAN-15/flora-states'] };
    expect((await call('glanceView', { issueKey: 'KAN-15' })).blockers.map((b) => b.key)).toEqual(['KAN-14', 'PAY-398']);
    const { across } = await call('myFocus');
    expect(across.map((r) => `${r.kind}: ${r.waitingOn ?? r.text}`)).toEqual(['Waiting: blocked by KAN-14, PAY-398']);
    expect((await getMyFocus()).yourList).toEqual(['KAN-15: Blocked by KAN-14, PAY-398 · roll the flag to 10% in production once KAN-14 is merged, Mei owns it.']);
  });
});

// 5 · "Not taken" read "5 · and a separate webhook budget".
describe('Not taken splits into options', () => {
  it('drops the joining "and" or "or"', () => {
    expect(states.notTakenOptions('5, and a separate webhook budget')).toEqual(['5', 'a separate webhook budget']);
    expect(states.notTakenOptions('5 retries, a separate webhook budget, or no budget')).toEqual(['5 retries', 'a separate webhook budget', 'no budget']);
    expect(states.notTakenOptions('1%')).toEqual(['1%']);
  });
});
