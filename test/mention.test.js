// Round 10: when a comment changes what a decision rests on, the owner hears it as a Jira @mention, once.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { onIssueEvent } = await import('../src/index.js');
const { alertKey, anchorAlerts, anchorEvidence, anchorHits, isFloraAlert } = await import('../src/states.js');
const decided = comment('c1', 'arjun', 'Arjun', 4, '**Decided:** max 3 retries, shared budget');
const overlayWith = (owner) => ({ tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: owner ? { c1: { accountId: owner, name: owner } } : {} });
const mentionsOf = (body) => JSON.stringify(body).match(/"type":"mention","attrs":\{"id":"([^"]+)"/g)?.map((m) => /"id":"([^"]+)"/.exec(m)[1]) ?? [];
const textOf = (body) => body.content.flatMap((p) => p.content ?? []).map((n) => n.text ?? '').join('');

beforeEach(resetFake);

describe('anchorAlerts (pure)', () => {
  const watched = [{ issueKey: 'PAY-412', decision: { id: 'c1', created: T(4), text: 'max 3 retries' }, anchors: ['MAX_RETRIES'], stillHolds: null, ownerId: 'mei' }];
  const c = (over) => ({ id: 'c9', issueKey: 'PAY-412', authorId: 'bob', author: 'Bob', authorType: 'atlassian', created: T(6), markdown: 'PR #231 sets MAX_RETRIES=5', ...over });
  it('names the owner, the anchor and the PR for a new comment that changes an anchor', () => {
    expect(anchorAlerts(watched, c())).toEqual([{ issueKey: 'PAY-412', decidedId: 'c1', ownerId: 'mei', anchors: ['MAX_RETRIES'], pr: { label: 'PR #231', url: null }, by: 'Bob', commentId: 'c9', from: 'PAY-412', holdsUpTo: null }]);
  });
  it('never alerts the person who made the change, an unowned decision, an app comment or an older comment', () => {
    expect(anchorAlerts(watched, c({ authorId: 'mei' }))).toEqual([]);
    expect(anchorAlerts([{ ...watched[0], ownerId: null }], c())).toEqual([]);
    expect(anchorAlerts(watched, c({ authorType: 'app' }))).toEqual([]);
    expect(anchorAlerts(watched, c({ created: T(3) }))).toEqual([]);
  });
  it("Flora's own alert comment is never evidence of an anchor change", () => {
    const alert = { id: 'c10', authorType: 'app', created: T(7), markdown: '@Mei · recheck “Max 3 retries” · PR #231 changed MAX_RETRIES. Press Still holds…' };
    expect(isFloraAlert(alert)).toBe(true);
    expect(anchorHits(watched[0].decision, ['MAX_RETRIES'], [alert])).toEqual([]);
  });
});

describe('round 10 UX: one mention until the owner acts, honest verbs, the action first', () => {
  it('the claim is the decision and its Still holds date, not the comment', () => {
    const a = { issueKey: 'PAY-412', decidedId: 'c1', from: 'PAY-430', commentId: 'c9', holdsUpTo: null };
    expect(alertKey(a)).toBe('alert:PAY-412:c1:open');
    expect(alertKey({ ...a, commentId: 'c10', from: 'PAY-412' })).toBe('alert:PAY-412:c1:open');
    expect(alertKey({ ...a, holdsUpTo: '2026-11-09T10:00:00.000Z' })).toBe('alert:PAY-412:c1:2026-11-09T10:00:00.000Z');
  });
  it('says changed only with a PR or commit reference, named otherwise', () => {
    expect(anchorEvidence({ anchors: ['MAX_RETRIES'], pr: { label: 'PR #236', url: null }, by: 'Bob' })).toBe('PR #236 changed MAX_RETRIES');
    expect(anchorEvidence({ anchors: ['MAX_RETRIES', 'retry/*'], pr: null, by: 'Bob' })).toBe("Bob's comment named MAX_RETRIES, retry/*");
  });
  it('the alert leads with the owner and the action inside the first 80 characters', async () => {
    jira.comments['PAY-412'] = [comment('c1', 'arjun', 'Arjun', 4, '**Decided:** one shared retry budget: max 3 retries with exponential backoff, and webhook retries share it'), comment('c2', 'bob', 'Bob', 6, 'We bumped MAX_RETRIES in the config')];
    jira.properties['PAY-412/petal-overlay'] = overlayWith('mei');
    await onIssueEvent({ issue: { key: 'PAY-412' }, comment: { id: 'c2' } });
    const [first, lead] = jira.posts[0].body.content[0].content;
    expect(first).toEqual({ type: 'mention', attrs: { id: 'mei' } });
    expect(lead.text).toMatch(/^ · recheck “.+” · Bob's comment named MAX_RETRIES\.$/);
    expect(`@Mei${lead.text}`.length).toBeLessThanOrEqual(80);
  });
  it('lifecycle: 15 matching comments over 5 days mention once; after Still holds a new hit mentions once more', async () => {
    jira.comments['PAY-412'] = [decided];
    jira.properties['PAY-412/petal-overlay'] = overlayWith('mei');
    for (let n = 0; n < 15; n += 1) {
      const id = `h${n}`;
      jira.comments['PAY-412'].push({ ...comment(id, 'bob', 'Bob', 5 + Math.floor(n / 3), `PR #${300 + n} touches MAX_RETRIES again`), created: `2026-11-${String(5 + Math.floor(n / 3)).padStart(2, '0')}T1${n % 3}:00:00.000+0000` });
      await onIssueEvent({ issue: { key: 'PAY-412' }, comment: { id } });
    }
    expect(jira.posts).toHaveLength(1);
    jira.properties['PAY-412/petal-overlay'] = { ...overlayWith('mei'), stillHolds: { c1: { upTo: '2026-11-09T12:00:00.000+0000', by: 'Mei' } } };
    jira.comments['PAY-412'].push(comment('h15', 'bob', 'Bob', 10, 'PR #400 sets MAX_RETRIES=2'));
    await onIssueEvent({ issue: { key: 'PAY-412' }, comment: { id: 'h15' } });
    jira.comments['PAY-412'].push(comment('h16', 'bob', 'Bob', 11, 'PR #401 sets MAX_RETRIES=1'));
    await onIssueEvent({ issue: { key: 'PAY-412' }, comment: { id: 'h16' } });
    expect(jira.posts).toHaveLength(2);
  });
});

describe('mention on detection (onIssueEvent)', () => {
  const seed = (owner, change = comment('c2', 'bob', 'Bob', 6, 'PR #231 sets MAX_RETRIES=5')) => {
    jira.comments['PAY-412'] = [decided, change];
    jira.properties['PAY-412/petal-overlay'] = overlayWith(owner);
  };
  const event = (key = 'PAY-412', id = 'c2') => ({ issue: { key, id: `1${key.split('-')[1]}` }, comment: { id } }); // Jira's event carries the issue id
  it('posts one comment on the issue that @mentions the decision owner', async () => {
    seed('mei');
    await onIssueEvent(event());
    expect(jira.posts).toHaveLength(1);
    expect(jira.posts[0].key).toBe('PAY-412');
    expect(mentionsOf(jira.posts[0].body)).toEqual(['mei']);
    expect(textOf(jira.posts[0].body)).toMatch(/^ · recheck “max 3 retries.*” · PR #231 changed MAX_RETRIES\./);
  });
  it('posts once when the same comment fires two events at the same moment', async () => {
    seed('mei');
    await Promise.all([onIssueEvent(event()), onIssueEvent(event()), onIssueEvent(event())]);
    expect(jira.posts).toHaveLength(1);
  });
  it('mentions the decision author when no owner is set, and nobody when the author made the change', async () => {
    seed(null);
    await onIssueEvent(event());
    expect(mentionsOf(jira.posts[0].body)).toEqual(['arjun']);
    jira.posts = []; for (const k of Object.keys(plain)) delete plain[k];
    seed('bob');
    await onIssueEvent(event());
    expect(jira.posts).toEqual([]);
  });
  it('an issue edit with no new comment posts nothing', async () => {
    seed('mei');
    await onIssueEvent({ issue: { key: 'PAY-412' } });
    expect(jira.posts).toEqual([]);
  });
  it('a comment on another issue in the project that changes the anchor mentions the owner on the decision issue', async () => {
    jira.comments['PAY-412'] = [decided];
    jira.comments['PAY-430'] = [comment('c9', 'bob', 'Bob', 7, 'PR #236 sets MAX_RETRIES=4 for webhooks')];
    jira.issues['PAY-430'] = { key: 'PAY-430', id: '10430', fields: { summary: 'Webhooks' } };
    jira.properties['PAY-412/petal-overlay'] = overlayWith('mei');
    jira.search = (jql) => (/floraAnchored > 0/.test(jql) ? [{ key: 'PAY-412', properties: { 'petal-overlay': overlayWith('mei') } }] : []);
    await onIssueEvent(event('PAY-430', 'c9'));
    expect(jira.posts.map((p) => p.key)).toEqual(['PAY-412']);
    expect(mentionsOf(jira.posts[0].body)).toEqual(['mei']);
    expect(textOf(jira.posts[0].body)).toContain('PAY-430 · PR #236 changed MAX_RETRIES');
  });
});

describe('round 10 UX: the project-wide anchor check says when it was capped', () => {
  it('searches only anchored issues, and records "checked N of M" when more exist than it reads', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    jira.comments['PAY-430'] = [comment('c9', 'bob', 'Bob', 7, 'nothing to see')];
    const seen = [];
    jira.search = (jql) => { seen.push(jql); return Array.from({ length: 25 }, (_, i) => ({ key: `PAY-${500 + i}`, properties: {} })); };
    jira.more = true; jira.count = 63;
    await onIssueEvent({ issue: { key: 'PAY-430' }, comment: { id: 'c9' } });
    expect(seen.every((q) => /floraAnchored > 0/.test(q) && !/floraDecided/.test(q))).toBe(true);
    expect(plain['anchorScan:PAY']).toMatchObject({ checked: 50, total: 63 });
    expect(warn.mock.calls.flat().join(' ')).toContain('anchor check on PAY read 50 of 63 anchored issues');
    warn.mockRestore();
  });
});
