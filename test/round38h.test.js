// Round 38h: the backfill never ends on a failed or partial project list and skips a deleted project, a deleted answer
// reopens its question, the design check skips restricted comments, a dead claim has one taker, and an anchor alert
// never names an issue its reader can't browse.
import { describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, requestJira, resetFake, secrets, store } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, onIssueEvent, backfillAnchored, checkDesigns, getIssueStates } = await import('../src/index.js');
const { statesOf } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const original = requestJira.getMockImplementation();
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body });
// Answers matching requests with `reply`, the rest as the fake Jira does, for the length of `run`.
async function withJira(match, reply, run) {
  requestJira.mockImplementation(async (p, init = {}) => (match(String(p), init) ? reply(String(p), init) : original(p, init)));
  try { return await run(); } finally { requestJira.mockImplementation(original); }
}
const needsRefresh = (key) => ({ key, properties: { 'flora-states': { decided: 1 } } }); // indexed before floraAnchored

describe('backfill (findings 1 and 2)', () => {
  it('B1: a failed project list saves nothing, so the next morning starts over', async () => {
    resetFake(); jira.projects = ['KAN'];
    jira.search = () => [needsRefresh('KAN-1')];
    jira.comments['KAN-1'] = [comment('c1', 'a', 'A', 1, '**Decided:** x')];
    const first = await withJira((p) => p.startsWith('/rest/api/3/project/search'), () => respond(429, {}), () => backfillAnchored());
    expect(first).toMatchObject({ done: false, error: 'Jira 429 listing projects' });
    expect(plain['backfill:floraAnchored']).toBeUndefined();
    expect(await backfillAnchored()).toMatchObject({ refreshed: 1, done: true });
    expect(jira.properties['KAN-1/flora-states']).toHaveProperty('anchored');
  });

  it('B1: a project list that fails on page 2 is not saved as the whole list', async () => {
    resetFake();
    jira.search = () => [];
    const page = (p) => {
      if (/startAt=0&/.test(p)) return respond(200, { values: Array.from({ length: 50 }, (_, i) => ({ key: `P${i}` })), isLast: false });
      return respond(503, {});
    };
    const r = await withJira((p) => p.startsWith('/rest/api/3/project/search'), page, () => backfillAnchored());
    expect(r).toMatchObject({ done: false, error: 'Jira 503 listing projects' });
    expect(plain['backfill:floraAnchored']).toBeUndefined();
  });

  it('B2: a deleted project in the saved list is skipped, and the rest finish the same morning', async () => {
    resetFake();
    plain['backfill:floraAnchored'] = { projects: ['GONE', 'KAN'], at: 0, afterKey: null };
    jira.comments['KAN-1'] = [comment('c1', 'a', 'A', 1, '**Decided:** x')];
    jira.search = (q) => (/"KAN"/.test(q) ? [needsRefresh('KAN-1')] : []);
    const gone = (p) => p.includes('/search/jql') && decodeURIComponent(p).includes('"GONE"');
    const r = await withJira(gone, () => respond(400, { errorMessages: ["The value 'GONE' does not exist for the field 'project'."] }), () => backfillAnchored());
    expect(r).toEqual({ refreshed: 1, done: true });
    expect(plain['backfill:floraAnchored']).toMatchObject({ done: true });
  });

  it('B2: a throttled search still stops the run at the same cursor, to retry tomorrow', async () => {
    resetFake();
    plain['backfill:floraAnchored'] = { projects: ['KAN'], at: 0, afterKey: null };
    jira.busySearch = true; // not in resetFake: cleared below
    try { expect(await backfillAnchored()).toMatchObject({ done: false, error: 'Jira 429' }); } finally { jira.busySearch = false; }
    expect(plain['backfill:floraAnchored']).toEqual({ projects: ['KAN'], at: 0, afterKey: null });
  });
});

describe('a deleted answer (finding 3)', () => {
  it('D1: a question whose Decided comment was deleted is Open again, in the index and for Rovo', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.comments['KAN-8'] = [comment('q1', 'bob', 'Bob', 1, '**Open:** do we retry 3 or 5 times?'), comment('d1', 'mei', 'Mei', 2, '**Decided:** 3 retries')];
    await call('settle', { issueKey: 'KAN-8', decidedId: 'd1', openId: 'q1' });
    expect(jira.properties['KAN-8/flora-states']).toMatchObject({ open: 0, decided: 1 });
    jira.comments['KAN-8'] = jira.comments['KAN-8'].filter((c) => c.id !== 'd1'); // deleted in Jira
    await onIssueEvent({ eventType: 'avi:jira:deleted:comment', issue: { key: 'KAN-8' }, comment: { id: 'd1' } });
    expect(jira.properties['KAN-8/flora-states']).toMatchObject({ open: 1, decided: 0 });
    expect((await getIssueStates({ issueKey: 'KAN-8' })).open.map((o) => o.id)).toEqual(['q1']);
  });

  it('a decision replaced by a comment later deleted on the same issue is live again; one replaced from another issue stays replaced', () => {
    const comments = [{ id: 'd1', markdown: '**Decided:** 3 retries' }];
    const overlay = (key) => ({ tags: {}, settles: {}, supersededBy: { d1: { key, commentId: 'd2' } } });
    expect(statesOf(comments, overlay('KAN-8'), 'KAN-8').decided.map((d) => d.id)).toEqual(['d1']);
    expect(statesOf(comments, overlay('PAY-2'), 'KAN-8').superseded.map((d) => d.id)).toEqual(['d1']);
    expect(statesOf([...comments, { id: 'd2', markdown: '**Decided:** 5 retries' }], overlay('KAN-8'), 'KAN-8').superseded.map((d) => d.id)).toEqual(['d1']);
  });

  it('Rovo shows the decision whose same-issue replacement was deleted', async () => {
    resetFake();
    jira.comments['KAN-8'] = [comment('d1', 'mei', 'Mei', 2, '**Decided:** 3 retries')];
    jira.properties['KAN-8/petal-overlay'] = { supersededBy: { d1: { key: 'KAN-8', commentId: 'd2', by: 'Mei', at: T(3) } } };
    expect((await getIssueStates({ issueKey: 'KAN-8' })).decided.map((d) => d.id)).toEqual(['d1']);
  });
});

describe('the design check (finding 4)', () => {
  it('R1: a Figma link in a restricted comment is never read as the app', async () => {
    resetFake(); secrets.figma = 'tok';
    const restricted = { ...comment('c9', 'bob', 'Bob', 7, 'Board-only mock https://www.figma.com/design/AbC123/Secret-Merger?node-id=1-2'), visibility: { type: 'role', value: 'Administrators' } };
    jira.search = () => [{ key: 'KAN-5', fields: { summary: 's', description: null, comment: { comments: [restricted] } } }];
    expect(await checkDesigns(T(8))).toMatchObject({ checked: 0, files: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(Object.keys(plain).filter((k) => k.startsWith('design:'))).toEqual([]);
  });
});

// The second caller's delete of the dead claim waits until the first caller has claimed: the jitter that let both in.
function lateSecondDelete(key) {
  const { set, delete: del } = store;
  let claimed = () => {}, deletes = 0, sets = 0;
  const firstClaim = new Promise((r) => { claimed = r; });
  store.set = async (k, v, o) => { await set(k, v, o); if (k === key) { sets += 1; claimed(); } };
  store.delete = async (k) => { if (k === key && ++deletes === 2) await firstClaim; return del(k); };
  return { claims: () => sets, restore: () => { store.set = set; store.delete = del; } };
}

describe('a dead claim has one taker (finding 5)', () => {
  it('S3: two presses on an expired seed claim seed one sample', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; jira.keepPosts = true; jira.spaces = { recent: ['S1'], writable: ['S1'] };
    plain['seedClaim:KAN'] = { at: Date.now() - 31000 }; // a step that died past Forge's 25 s
    const race = lateSecondDelete('seedClaim:KAN');
    try {
      const a = call('seedSample', { projectKey: 'KAN' });
      await new Promise((r) => setTimeout(r, 0));
      await Promise.all([a, call('seedSample', { projectKey: 'KAN' })]);
      expect(race.claims()).toBe(1);
    } finally { race.restore(); }
    const summaries = Object.values(jira.issues).map((i) => i.fields.summary);
    expect(new Set(summaries).size).toBe(summaries.length);
    expect(Object.keys(plain).filter((k) => k.startsWith('seedClaim:KAN:after:'))).toEqual([]); // takeover keys cleaned up
  }, 60000);

  it('S3: two saves on an expired overlay lock take turns and both keep their pick', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.comments['KAN-1'] = [comment('c1', 'bob', 'Bob', 1, 'retry three times'), comment('c2', 'bob', 'Bob', 2, 'cap at five')];
    plain['overlayLock:KAN-1'] = { at: Date.now() - 31000 }; // a save that died past Forge's 25 s
    const race = lateSecondDelete('overlayLock:KAN-1');
    try {
      await Promise.all([call('tag', { issueKey: 'KAN-1', commentId: 'c1', label: 'Decided' }), call('tag', { issueKey: 'KAN-1', commentId: 'c2', label: 'Decided' })]);
    } finally { race.restore(); }
    // Each save reads the overlay then writes it; under one lock no second read starts before the first write.
    let reading = 0, overlapped = 0;
    for (const line of jira.calls) {
      if (line === 'GET /rest/api/3/issue/KAN-1/properties/petal-overlay') { reading += 1; overlapped = Math.max(overlapped, reading); }
      if (line === 'saved KAN-1/petal-overlay') reading -= 1;
    }
    expect(overlapped).toBe(1);
    expect(Object.keys(jira.properties['KAN-1/petal-overlay'].tags).sort()).toEqual(['c1', 'c2']);
    expect(Object.keys(plain).filter((k) => k.startsWith('overlayLock:'))).toEqual([]);
  });
});

describe('an anchor alert from another issue (finding 6)', () => {
  const decided = comment('c1', 'arjun', 'Arjun', 4, '**Decided:** max 3 retries, shared budget');
  const overlay = { tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } } };
  const textOf = (body) => body.content.flatMap((p) => p.content ?? []).map((n) => n.text ?? '').join('');
  const setUp = () => {
    resetFake();
    jira.comments['PAY-412'] = [decided];
    jira.comments['PAY-430'] = [comment('c9', 'bob', 'Bob', 7, 'PR #236 sets MAX_RETRIES=4 for webhooks')];
    jira.issues['PAY-430'] = { key: 'PAY-430', id: '10430', fields: { summary: 'Webhooks', security: { id: '10000', name: 'Board only' } } }; // only a security level asks Jira
    jira.properties['PAY-412/petal-overlay'] = overlay;
    jira.search = (jql) => (/floraAnchored > 0/.test(jql) ? [{ key: 'PAY-412', properties: { 'petal-overlay': overlay } }] : []);
  };
  const fire = () => onIssueEvent({ eventType: 'avi:jira:commented:issue', issue: { key: 'PAY-430', id: '10430' }, comment: { id: 'c9' } });

  it('leaves out the issue, commenter and PR when the owner may not browse that issue', async () => {
    setUp(); jira.cannotBrowse = ['mei'];
    await fire();
    expect(jira.posts.map((p) => p.key)).toEqual(['PAY-412']);
    const text = textOf(jira.posts[0].body);
    expect(text).toContain('another issue changed MAX_RETRIES');
    expect(text).not.toMatch(/PAY-430|Bob|PR #236/);
    const check = requestJira.mock.calls.find(([p]) => p === '/rest/api/3/permissions/check');
    expect(JSON.parse(check[1].body)).toEqual({ accountId: 'mei', projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], issues: [10430] }] });
  });

  it('leaves them out too when the permission check fails', async () => {
    setUp();
    await withJira((p) => p === '/rest/api/3/permissions/check', () => respond(403, {}), fire);
    expect(textOf(jira.posts[0].body)).not.toMatch(/PAY-430|Bob|PR #236/);
  });

  it('names them when the owner may browse it', async () => {
    setUp();
    await fire();
    expect(textOf(jira.posts[0].body)).toContain('PAY-430 · PR #236 changed MAX_RETRIES');
  });
});
