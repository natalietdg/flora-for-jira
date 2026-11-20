// Round 10: when a comment changes what a decision rests on, the owner hears it as a Jira @mention, once.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { onIssueEvent } = await import('../src/index.js');
const { anchorAlerts, anchorHits, isFloraAlert } = await import('../src/states.js');
const decided = comment('c1', 'arjun', 'Arjun', 4, '**Decided:** max 3 retries, shared budget');
const overlayWith = (owner) => ({ tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: owner ? { c1: { accountId: owner, name: owner } } : {} });
const mentionsOf = (body) => JSON.stringify(body).match(/"type":"mention","attrs":\{"id":"([^"]+)"/g)?.map((m) => /"id":"([^"]+)"/.exec(m)[1]) ?? [];
const textOf = (body) => body.content.flatMap((p) => p.content ?? []).map((n) => n.text ?? '').join('');

beforeEach(resetFake);

describe('anchorAlerts (pure)', () => {
  const watched = [{ issueKey: 'PAY-412', decision: { id: 'c1', created: T(4), text: 'max 3 retries' }, anchors: ['MAX_RETRIES'], stillHolds: null, ownerId: 'mei' }];
  const c = (over) => ({ id: 'c9', issueKey: 'PAY-412', authorId: 'bob', author: 'Bob', authorType: 'atlassian', created: T(6), markdown: 'PR #231 sets MAX_RETRIES=5', ...over });
  it('names the owner, the anchor and the PR for a new comment that changes an anchor', () => {
    expect(anchorAlerts(watched, c())).toEqual([{ issueKey: 'PAY-412', decidedId: 'c1', ownerId: 'mei', anchors: ['MAX_RETRIES'], pr: { label: 'PR #231', url: null }, by: 'Bob', commentId: 'c9', from: 'PAY-412' }]);
  });
  it('never alerts the person who made the change, an unowned decision, an app comment or an older comment', () => {
    expect(anchorAlerts(watched, c({ authorId: 'mei' }))).toEqual([]);
    expect(anchorAlerts([{ ...watched[0], ownerId: null }], c())).toEqual([]);
    expect(anchorAlerts(watched, c({ authorType: 'app' }))).toEqual([]);
    expect(anchorAlerts(watched, c({ created: T(3) }))).toEqual([]);
  });
  it("Flora's own alert comment is never evidence of an anchor change", () => {
    const alert = { id: 'c10', authorType: 'app', created: T(7), markdown: 'Anchor changed · PR #231 changed MAX_RETRIES' };
    expect(isFloraAlert(alert)).toBe(true);
    expect(anchorHits(watched[0].decision, ['MAX_RETRIES'], [alert])).toEqual([]);
  });
});

describe('mention on detection (onIssueEvent)', () => {
  const seed = (owner, change = comment('c2', 'bob', 'Bob', 6, 'PR #231 sets MAX_RETRIES=5')) => {
    jira.comments['PAY-412'] = [decided, change];
    jira.properties['PAY-412/petal-overlay'] = overlayWith(owner);
  };
  const event = (key = 'PAY-412', id = 'c2') => ({ issue: { key }, comment: { id } });
  it('posts one comment on the issue that @mentions the decision owner', async () => {
    seed('mei');
    await onIssueEvent(event());
    expect(jira.posts).toHaveLength(1);
    expect(jira.posts[0].key).toBe('PAY-412');
    expect(mentionsOf(jira.posts[0].body)).toEqual(['mei']);
    expect(textOf(jira.posts[0].body)).toMatch(/^Anchor changed · .*PR #231 changed MAX_RETRIES/);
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
    jira.properties['PAY-412/petal-overlay'] = overlayWith('mei');
    jira.search = (jql) => (/floraDecided > 0/.test(jql) ? [{ key: 'PAY-412', properties: { 'petal-overlay': overlayWith('mei') } }] : []);
    await onIssueEvent(event('PAY-430', 'c9'));
    expect(jira.posts.map((p) => p.key)).toEqual(['PAY-412']);
    expect(mentionsOf(jira.posts[0].body)).toEqual(['mei']);
    expect(textOf(jira.posts[0].body)).toContain('PAY-430 · PR #236 changed MAX_RETRIES');
  });
});
