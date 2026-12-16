// Round 38i: a decision replaced by a restricted comment stays replaced in the index and alerts, a lock holder past the
// old 10 s keeps its lock and its write, and a cross-issue alert names the issue unless a security level hides it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, plain, requestJira, resetFake, store } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, onIssueEvent } = await import('../src/index.js');
const { statesOf } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const original = requestJira.getMockImplementation();
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body });
const restricted = (c) => ({ ...c, visibility: { type: 'role', value: 'Administrators' } });
const textOf = (body) => body.content.flatMap((p) => p.content ?? []).map((n) => n.text ?? '').join('');
const until = async (cond) => { for (let i = 0; i < 2000 && !cond(); i += 1) await new Promise((r) => setTimeout(r, 2)); };
afterEach(() => { requestJira.mockImplementation(original); vi.restoreAllMocks(); });

describe('a restricted replacement (finding 1)', () => {
  it('P1: the replaced decision stays out of the index, and a change to its anchor alerts nobody', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.comments['PAY-412'] = [comment('c1', 'arjun', 'Arjun', 4, '**Decided:** max 3 retries'), restricted(comment('c2', 'arjun', 'Arjun', 5, '**Decided:** max 5 retries, board only')), comment('c3', 'bob', 'Bob', 7, 'PR #240 sets MAX_RETRIES=8')];
    jira.properties['PAY-412/petal-overlay'] = { tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } }, supersededBy: { c1: { key: 'PAY-412', commentId: 'c2', by: 'Mei', at: '2026-11-05T11:00:00.000Z' } } };
    await onIssueEvent({ issue: { key: 'PAY-412', id: '10412' }, comment: { id: 'c3' }, eventType: 'avi:jira:commented:issue' });
    const index = jira.properties['PAY-412/flora-states'];
    expect(index?.decided ?? 0).toBe(0);
    expect(index?.latestDecided ?? '').not.toMatch(/3 retries/);
    expect(jira.posts).toEqual([]);
  });

  it('a question answered by a restricted comment stays answered; lists still hold public comments only', () => {
    const comments = [{ id: 'q1', markdown: '**Open:** 3 or 5 retries?' }];
    const overlay = { tags: {}, settles: { d1: 'q1' } };
    expect(statesOf(comments, overlay, 'PAY-1', new Set(['q1', 'd1'])).open).toEqual([]);
    expect(statesOf(comments, overlay, 'PAY-1', new Set(['q1'])).open.map((o) => o.id)).toEqual(['q1']); // deleted: open again
    expect(statesOf(comments, overlay, 'PAY-1').open.map((o) => o.id)).toEqual(['q1']); // no ids given: the list is the thread
  });
});

describe('the overlay lock (finding 3)', () => {
  const setUp = () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.comments['PAY-412'] = ['a', 'b', 'c'].map((id) => comment(id, 'arjun', 'Arjun', 4, `note ${id}`));
  };
  // Holds every overlay write until the test lets it through.
  const gateWrites = () => {
    const gates = [];
    requestJira.mockImplementation(async (path, init = {}) => {
      if (init.method === 'PUT' && String(path).includes('/properties/petal-overlay')) await new Promise((r) => gates.push(r));
      return original(path, init);
    });
    return gates;
  };
  const clock = () => { let offset = 0; const realNow = Date.now.bind(Date); vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset); return (ms) => { offset = ms; }; };

  it('P3: a holder 11 s in keeps its lock, so a second save waits and both tags are kept', async () => {
    setUp(); const gates = gateWrites(); const advance = clock();
    const A = call('tag', { issueKey: 'PAY-412', commentId: 'a', label: 'open' });
    await until(() => gates.length === 1); // A holds the lock, about to write
    advance(11000);
    const B = call('tag', { issueKey: 'PAY-412', commentId: 'b', label: 'open' });
    await new Promise((r) => setTimeout(r, 250));
    expect(gates.length).toBe(1); // B waits: no takeover before 30 s
    gates.shift()(); await A;
    await until(() => gates.length === 1); gates.shift()(); await B;
    const C = call('tag', { issueKey: 'PAY-412', commentId: 'c', label: 'open' });
    await until(() => gates.length === 1); gates.shift()(); await C;
    expect(Object.keys(jira.properties['PAY-412/petal-overlay'].tags).sort()).toEqual(['a', 'b', 'c']);
    expect(Object.keys(plain).filter((k) => k.startsWith('overlayLock'))).toEqual([]);
  }, 30000);

  it('a holder past 30 s that finishes late leaves the new holder\'s lock alone', async () => {
    setUp(); const gates = gateWrites(); const advance = clock();
    const A = call('tag', { issueKey: 'PAY-412', commentId: 'a', label: 'open' });
    await until(() => gates.length === 1);
    advance(31000);
    const B = call('tag', { issueKey: 'PAY-412', commentId: 'b', label: 'open' });
    await until(() => gates.length === 2); // B took the dead lock over
    const bLock = plain['overlayLock:PAY-412'];
    gates.shift()(); await A;
    expect(plain['overlayLock:PAY-412']).toEqual(bLock); // A's release did not free B's lock
    gates.shift()(); await B;
    expect(plain['overlayLock:PAY-412']).toBeUndefined();
  }, 30000);

  it('the takeover key expires by itself, so a takeover killed midway never blocks the lock for good', async () => {
    setUp();
    plain['overlayLock:PAY-412'] = { at: Date.now() - 31000 };
    const set = vi.spyOn(store, 'set');
    await call('tag', { issueKey: 'PAY-412', commentId: 'a', label: 'open' });
    const takeover = set.mock.calls.find(([k]) => k.startsWith('overlayLock:PAY-412:after:'));
    expect(takeover[2]).toEqual({ keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 60, unit: 'SECONDS' } });
    expect(Object.keys(jira.properties['PAY-412/petal-overlay'].tags)).toEqual(['a']);
  });
});

describe('a cross-issue alert without the permission check (finding 5)', () => {
  const decided = comment('c1', 'arjun', 'Arjun', 4, '**Decided:** max 3 retries, shared budget');
  const overlay = { tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } } };
  const setUp = (security) => {
    resetFake();
    jira.comments['PAY-412'] = [decided];
    jira.comments['PAY-430'] = [comment('c9', 'bob', 'Bob', 7, 'PR #236 sets MAX_RETRIES=4 for webhooks')];
    jira.issues['PAY-430'] = { key: 'PAY-430', id: '10430', fields: { summary: 'Webhooks', ...(security ? { security } : {}) } };
    jira.properties['PAY-412/petal-overlay'] = overlay;
    jira.search = (jql) => (/floraAnchored > 0/.test(jql) ? [{ key: 'PAY-412', properties: { 'petal-overlay': overlay } }] : []);
  };
  const fire = () => onIssueEvent({ eventType: 'avi:jira:commented:issue', issue: { key: 'PAY-430', id: '10430' }, comment: { id: 'c9' } });
  const forbidCheck = () => requestJira.mockImplementation(async (p, init = {}) => (p === '/rest/api/3/permissions/check' ? respond(403, {}) : original(p, init)));
  const BOARD = { id: '10000', name: 'Board only' };

  it('no security level: names the issue even when the permission check would answer 403', async () => {
    setUp(null); forbidCheck();
    await fire();
    expect(textOf(jira.posts[0].body)).toContain('PAY-430 · PR #236 changed MAX_RETRIES');
    expect(requestJira.mock.calls.some(([p]) => p === '/rest/api/3/permissions/check')).toBe(false);
    expect(requestJira.mock.calls.some(([p]) => p === '/rest/api/3/issue/PAY-430?fields=security')).toBe(true);
  });

  it('a security level and a 403: stays unnamed', async () => {
    setUp(BOARD); forbidCheck();
    await fire();
    const text = textOf(jira.posts[0].body);
    expect(text).toContain('another issue changed MAX_RETRIES');
    expect(text).not.toMatch(/PAY-430|Bob|PR #236/);
  });

  it('a security level the owner may browse: named', async () => {
    setUp(BOARD);
    await fire();
    expect(textOf(jira.posts[0].body)).toContain('PAY-430 · PR #236 changed MAX_RETRIES');
  });

  it('an issue the app cannot read: stays unnamed', async () => {
    setUp(null); delete jira.issues['PAY-430'];
    await fire();
    expect(textOf(jira.posts[0].body)).not.toMatch(/PAY-430|PR #236/);
  });
});
