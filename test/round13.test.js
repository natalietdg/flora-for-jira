// Round 13: findings from the live dev site on 2026-11-22. Each block was written before its fix and run red first.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const states = await import('../src/states.js');
const { adfToMarkdown } = await import('../src/adf.js');
const { sampleComments, SAMPLE_DESCRIPTION } = await import('../src/sample.js');

const call = (functionKey, payload = {}, context = {}) => handler({ call: { functionKey, payload }, context });
const NAT = { accountId: 'nat', displayName: 'Natalie' };
const blockedBy = (key, summary = 'Webhook retries') => ({ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key, fields: { summary, status: { name: 'To Do', statusCategory: { key: 'new' } } } } });

beforeEach(() => { resetFake(); jira.me = NAT; });

const kan15 = () => sampleComments('KAN-14').map((c, i) => ({ id: `c${i}`, author: c.author, authorId: c.author.toLowerCase(), created: c.at, markdown: c.text }));
const idOf = (thread, start) => thread.find((c) => c.markdown.startsWith(start)).id;
const seed = async () => {
  jira.keepPosts = true;
  let result = { more: true };
  for (let n = 0; n < 10 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN' });
  return result;
};

// 1 · KAN-15: Next says "Mei owns it", Owner says "not set".
describe('the owner a Next names in its own words', () => {
  it('reads "X owns it" and "owner: X", and nothing else', () => {
    expect(states.ownerInText('roll the flag to 10% in production once KAN-14 is merged, Mei owns it.')).toBe('Mei');
    expect(states.ownerInText('send the numbers, owner: Dana Lee.')).toBe('Dana Lee');
    expect(states.ownerInText('Mei to own it later, maybe')).toBeNull();
    expect(states.ownerInText('it owns itself')).toBeNull();
  });
  it('the seed saves the Next owner it names', async () => {
    const result = await seed();
    const thread = jira.comments[result.key].map((c) => ({ id: c.id, text: adfToMarkdown(c.body) }));
    const nextId = thread.find((c) => c.text.startsWith('**Next:**')).id;
    expect(jira.properties[`${result.key}/petal-overlay`].owners[nextId]).toMatchObject({ accountId: null, name: 'Mei' });
  });
});

// 2 · "Start production at 10%" is Decided while "Should prod start at 10% or 1%?" still counts as open.
describe('a question a decision clearly answers reads as likely answered', () => {
  const kan15States = (overlay = {}) => {
    const thread = kan15();
    const settles = { [idOf(thread, '**Decided:** max 3')]: idOf(thread, '**Open:** do webhook') };
    return { thread, s: states.statesOf(thread, { tags: {}, settles, ...overlay }) };
  };
  it('offers "start production at 10%" as likely, and leaves the partner question open', () => {
    const { thread, s } = kan15States();
    const likely = states.likelyAnswers(s);
    expect(Object.entries(likely).map(([q, c]) => `${q} → ${c.id}`)).toEqual([`${idOf(thread, '**Open:** should prod start')} → ${idOf(thread, '**Decided:** start production')}`]);
    expect(states.openCount(s)).toBe(1);
  });
  it('a dismissed suggestion counts as open again; a link settles it', () => {
    const { thread } = kan15States();
    const q = idOf(thread, '**Open:** should prod start');
    const d = idOf(thread, '**Decided:** start production');
    const { s } = kan15States({ notAnswers: { [q]: { id: d } } });
    expect(states.likelyAnswers(s)).toEqual({});
    expect(states.openCount(s)).toBe(2);
  });
  it('the glance count leaves it out, and Not this is saved on the issue', async () => {
    jira.comments['KAN-15'] = kan15().map((c) => comment(c.id, 'nat', 'Natalie', 4, c.markdown));
    jira.comments['KAN-15'].forEach((c, i) => { c.created = sampleComments()[i].at; });
    jira.issues['KAN-15'] = { key: 'KAN-15', fields: { summary: 'Retry', issuelinks: [] }, properties: {} };
    await call('discussion', { issueKey: 'KAN-15' });
    jira.issues['KAN-15'].properties = { 'flora-states': jira.properties['KAN-15/flora-states'] };
    expect((await call('glanceView', { issueKey: 'KAN-15' })).open).toBe(1); // nothing linked: webhook and 10%-or-1% read as likely answered, the partner question stays
    const thread = kan15();
    const q = idOf(thread, '**Open:** should prod start');
    const { overlay } = await call('notAnswer', { issueKey: 'KAN-15', openId: q, candidateId: idOf(thread, '**Decided:** start production') });
    expect(overlay.notAnswers[q]).toMatchObject({ id: idOf(thread, '**Decided:** start production'), by: 'Natalie' });
  });
});

// 3 · KAN-15's Waiting on showed PAY-398 first and KAN-14 later, "To Do 0 days" against My focus's "waiting 8 days".
describe('Waiting on: both blockers at once, aged like My focus', () => {
  const setUp = () => {
    jira.comments['KAN-15'] = [
      comment('c8', 'nat', 'Natalie', 5, '**Blocked:** on PAY-398, we need the idempotency keys before any retry is safe.'),
      comment('c39', 'nat', 'Natalie', 14, '**Next:** roll the flag to 10% in production once KAN-14 is merged, Mei owns it.'),
    ];
    const fields = { summary: 'Retry failed payouts automatically', issuelinks: [blockedBy('KAN-14')], status: { name: 'To Do', statusCategory: { key: 'new' } } };
    const changelog = { histories: [{ created: T(3), author: { displayName: 'Natalie' }, items: [{ field: 'Link', toString: 'This issue is blocked by KAN-14' }] }] };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields, changelog, properties: {} };
    jira.search = (jql) => (/statusCategory != Done/.test(jql) ? [{ key: 'KAN-15', fields, changelog, properties: {} }] : []);
  };
  it('the panel read returns both blockers and the same since My focus shows', async () => {
    setUp();
    const d = await call('discussion', { issueKey: 'KAN-15' });
    expect(d.blockers.map((b) => b.key)).toEqual(['KAN-14', 'PAY-398']);
    const { across } = await call('myFocus');
    expect(d.blockedSince).toBe(T(3));
    expect(across.find((r) => r.kind === 'Waiting').since).toBe(d.blockedSince);
  });
  it('a Blocked comment naming a Done linked issue blocks nothing', async () => {
    jira.comments['KAN-15'] = [comment('c8', 'nat', 'Natalie', 5, '**Blocked:** on KAN-3, keys first.')];
    const done = { name: 'Done', statusCategory: { key: 'done' } };
    jira.issues['KAN-3'] = { key: 'KAN-3', fields: { summary: 'Keys', status: done } };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields: { summary: 'Retry', issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'KAN-3', fields: { summary: 'Keys', status: done } } }] }, properties: {} };
    expect((await call('discussion', { issueKey: 'KAN-15' })).blockers).toEqual([]);
  });
  it('the shared rule: the first blocker link, else the Blocked comment naming a blocker, else the Next', () => {
    const blockers = [{ key: 'KAN-14' }, { key: 'PAY-398' }];
    const blocked = [{ text: 'on PAY-398, keys', created: T(5) }];
    const next = { created: T(14) };
    expect(states.blockedSince({ blockers, linkLog: [{ key: 'KAN-14', at: T(3) }, { key: 'KAN-2', at: T(1) }], blocked, next })).toBe(T(3));
    expect(states.blockedSince({ blockers, linkLog: [], blocked, next })).toBe(T(5));
    expect(states.blockedSince({ blockers: [{ key: 'KAN-14' }], linkLog: [], blocked: [], next })).toBe(T(14));
  });
});

// 4 · Low: one decision listed twice in Changed under you; "Not taken: 5"; the old panel name in the sample.
describe('Changed under you names one decision once', () => {
  const review = { id: 'review:KAN-15:c5:KAN-14', kind: 'review', key: 'KAN-14', decision: 'KAN-15:c5', text: 'KAN-15 decided: max 3 retries', evidence: 'Natalie · 2026-11-21', url: null, at: '2026-11-21T10:00:00.000Z', clear: { action: 'review' } };
  const anchor = { id: 'anchor:KAN-15:c5:c40', kind: 'anchor', key: 'KAN-15', decision: 'KAN-15:c5', text: 'max 3 retries', evidence: 'PR #236 changed MAX_RETRIES', url: null, at: '2026-11-21T11:00:00.000Z', clear: { action: 'stillHolds' } };
  it('a review and an anchor change on the same decision are one row naming both issues', () => {
    const { shown } = states.changedList([review, anchor]);
    expect(shown.map((r) => `${r.keys.join(', ')} · ${r.kinds.join(' + ')} · ${r.text} · ${r.evidence}`)).toEqual(['KAN-14, KAN-15 · review + anchor · max 3 retries · Natalie · 2026-11-21 · PR #236 changed MAX_RETRIES']);
    expect(shown[0].members.map((m) => m.id)).toEqual([review.id, anchor.id]);
  });
  it('My focus tags both rows with their decision', async () => {
    const d = comment('c5', 'nat', 'Natalie', 4, '**Decided:** max 3 retries');
    jira.comments['KAN-15'] = [d, comment('c40', 'nat', 'Natalie', 6, 'PR #236 raises MAX_RETRIES to 4')];
    jira.comments['KAN-14'] = [comment('c1', 'nat', 'Natalie', 2, 'plain')];
    const overlay = { touches: { c5: { keys: ['KAN-14'] } }, anchors: { c5: { items: ['MAX_RETRIES'] } } };
    const issue = (key, props = {}) => ({ key, fields: { summary: key, issuelinks: [] }, properties: props });
    jira.search = (jql) => (/floraTouches/.test(jql) ? [issue('KAN-15', { 'petal-overlay': overlay })] : /statusCategory != Done/.test(jql) ? [issue('KAN-14'), issue('KAN-15', { 'petal-overlay': overlay })] : []);
    const { changed } = await call('myFocus');
    expect(changed.items.map((i) => `${i.kind}:${i.decision}`).sort()).toEqual(['anchor:KAN-15:c5', 'review:KAN-15:c5']);
  });
  it('the sample says "5 retries" and names the panel Flora', () => {
    expect(sampleComments()[5].text).toContain('Not taken: 5 retries, and a separate webhook budget.');
    const description = JSON.stringify(SAMPLE_DESCRIPTION);
    expect(description).toContain('Open the Flora panel');
    expect(description).not.toContain('Discussion as states');
  });
});

// 6 · The listing needs a price; none is decided, so the docs carry a marked placeholder.
describe('price placeholder', () => {
  it('SUBMISSION.md and README carry "Price: TBD (Natalie)"', () => {
    for (const file of ['SUBMISSION.md', 'README.md']) expect(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).toContain('Price: TBD (Natalie)');
  });
});
