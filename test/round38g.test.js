// Round 38g: a full overlay still saves and always removes, the digest posts before a long backfill, restricted comments
// stay out of shared output, deleted comments refresh the index, refused writes say so, and one sample per project.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, requestJira, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, onIssueEvent, backfillAnchored, morningDigest, getIssueStates } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const original = requestJira.getMockImplementation();
const slackTexts = () => fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body ?? '{}')).text ?? '').filter(Boolean);
const id = (n) => `1${String(n).padStart(4, '0')}`;
const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
const ledgerCount = (issueKey) => Object.keys(plain).filter((k) => k.startsWith(`ledger:${issueKey}:r:`)).length;

describe('a full overlay', () => {
  // Like Jira, each read hands back a copy, so a refused edit never changes what was stored.
  beforeEach(() => { requestJira.mockImplementation(async (p, init = {}) => {
    const res = await original(p, init);
    if (init.method || !/properties\/petal-overlay/.test(String(p)) || !res.ok) return res;
    const body = structuredClone(await res.json());
    return { ...res, json: async () => body };
  }); });
  afterEach(() => { requestJira.mockImplementation(original); });
  it('drops the oldest mirrored edits to keep saving, and a removal always saves', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei Lin' };
    jira.comments['KAN-1'] = Array.from({ length: 300 }, (_, i) => comment(id(i), 'bob', 'Bob', 1 + (i % 27), `comment ${i}`));
    let saved = 0, error = null;
    for (; saved < 300; saved += 1) {
      const r = await call('tag', { issueKey: 'KAN-1', commentId: id(saved), label: 'Decided', reason: 'because the partner caps retries at three' });
      if (r.error) { error = r.error; break; }
    }
    const overlay = () => jira.properties['KAN-1/petal-overlay'];
    expect(saved).toBeGreaterThan(144); // full at 144 while every mirrored edit was kept
    expect(bytes(overlay())).toBeLessThanOrEqual(32768);
    expect(overlay().history[id(0)]).toBeUndefined(); // the oldest edits left the mirror first
    expect(overlay().history[id(saved - 1)]).toHaveLength(1);
    expect(ledgerCount('KAN-1')).toBe(saved); // the ledger keeps every edit the mirror dropped
    if (error) expect(error).toBe('Not saved · KAN-1 picks are full (32 KB)'); // tags alone can still fill it
    const untag = await call('tag', { issueKey: 'KAN-1', commentId: id(0), label: '' });
    expect(untag.error).toBeUndefined();
    expect(overlay().tags[id(0)]).toBeUndefined();
    expect(ledgerCount('KAN-1')).toBe(saved + 1);
  }, 120000);

  it('clearing anchors saves on an overlay at the cap', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei Lin' };
    jira.comments['KAN-2'] = [comment('d1', 'bob', 'Bob', 3, '**Decided:** 3 retries')];
    // At the cap: one anchored decision and a mirror padded with old edits on other comments.
    const history = {};
    for (let i = 0; bytes({ anchors: { d1: { items: ['MAX_RETRIES'] } }, history }) < 32600; i += 1) history[`old${i}`] = [{ field: 'Tag', old: null, new: 'Decided', by: 'Mei Lin', at: `2026-10-01T00:00:${String(i % 60).padStart(2, '0')}.000Z` }];
    jira.properties['KAN-2/petal-overlay'] = { anchors: { d1: { items: ['MAX_RETRIES'], by: 'Mei Lin', at: T(3) } }, history };
    const clear = await call('anchors', { issueKey: 'KAN-2', decidedId: 'd1', items: [] });
    expect(clear.error).toBeUndefined();
    expect(jira.properties['KAN-2/petal-overlay'].anchors.d1).toBeUndefined();
    expect(jira.properties['KAN-2/petal-overlay'].history.d1.at(-1)).toMatchObject({ field: 'Anchors', new: [] });
    expect(bytes(jira.properties['KAN-2/petal-overlay'])).toBeLessThanOrEqual(32768);
  });
});

describe('morning run', () => {
  const issues = (n) => Array.from({ length: n }, (_, i) => ({ key: `PAY-${i + 1}`, properties: { 'flora-states': { decided: 1 } } }));
  const search = (all) => (q) => {
    if (!/floraDecided > 0/.test(q)) return [];
    const after = Number(/key > "PAY-(\d+)"/.exec(q)?.[1] ?? 0);
    return all.filter((i) => Number(i.key.split('-')[1]) > after).slice(0, Number(/maxResults=(\d+)/.exec(q)?.[1] ?? 100));
  };
  const commentReads = () => jira.calls.filter((c) => c.startsWith('read comments PAY-'));

  it('the backfill stops at its time budget, keeps its cursor, and the next run resumes without repeating an issue', async () => {
    resetFake(); jira.projects = ['PAY']; jira.search = search(issues(20)); jira.latency = 100;
    const first = await backfillAnchored(undefined, { budgetMs: 1000, now: () => jira.clock });
    expect(first).toMatchObject({ done: false, stopped: true });
    expect(first.refreshed).toBeGreaterThan(0);
    expect(first.refreshed).toBeLessThan(20);
    expect(plain['backfill:floraAnchored']).toEqual({ projects: ['PAY'], at: 0, afterKey: `PAY-${first.refreshed}` });
    let total = first.refreshed;
    for (let run = 0; run < 20 && !plain['backfill:floraAnchored'].done; run += 1) total += (await backfillAnchored(undefined, { budgetMs: 1000, now: () => jira.clock })).refreshed;
    expect(total).toBe(20);
    expect(plain['backfill:floraAnchored'].done).toBe(true);
    expect(new Set(commentReads()).size).toBe(commentReads().length); // no issue read twice
  });

  it('posts the digest before the backfill starts', async () => {
    resetFake();
    plain['teamProjects:mei'] = ['PAY'];
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    jira.projects = ['PAY'];
    let postedBeforeBackfill = null;
    const backfill = search(issues(5));
    jira.search = (q) => {
      if (/floraDecided > 0/.test(q)) { postedBeforeBackfill ??= fetch.mock.calls.length > 0; return backfill(q); }
      return /project in \(PAY\)/.test(q) ? [{ key: 'PAY-90', fields: { summary: 'Payouts', assignee: { displayName: 'Mei' }, project: { key: 'PAY' }, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'PAY-91', fields: { status: { statusCategory: { key: 'indeterminate' } } } } }] }, changelog: { histories: [] } }] : [];
    };
    jira.issues['PAY-91'] = { key: 'PAY-91', fields: { summary: 'Keys', status: { name: 'In progress' }, assignee: { displayName: 'Arjun', accountId: 'arjun' }, created: T(1) }, changelog: { histories: [] } };
    expect(await morningDigest()).toEqual({ posted: true });
    expect(postedBeforeBackfill).toBe(true);
    expect(plain['backfill:floraAnchored']).toMatchObject({ done: true });
  });

  it('gives the digest function the scheduled trigger maximum of 900 s', () => {
    expect(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')).toMatch(/- key: morningDigest\n\s+handler: index\.morningDigest\n\s+timeoutSeconds: 900\n/);
  });
});

describe('restricted comments', () => {
  const restricted = (c) => ({ ...c, visibility: { type: 'role', value: 'Administrators' } });

  it('never set off a public anchor alert; a public comment still does', async () => {
    resetFake();
    jira.comments['KAN-5'] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** 3 retries'), restricted(comment('c9', 'bob', 'Bob', 7, 'Security fix for MAX_RETRIES abuse, PR #240'))];
    jira.properties['KAN-5/petal-overlay'] = { anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } } };
    await onIssueEvent({ issue: { key: 'KAN-5' }, comment: { id: 'c9' } });
    expect(jira.posts).toHaveLength(0);
    jira.comments['KAN-5'].push(comment('c10', 'bob', 'Bob', 8, 'PR #241 changed MAX_RETRIES'));
    await onIssueEvent({ issue: { key: 'KAN-5' }, comment: { id: 'c10' } });
    expect(jira.posts).toHaveLength(1);
  });

  it('a restricted decision is never quoted in an alert', async () => {
    resetFake();
    jira.comments['KAN-6'] = [restricted(comment('c1', 'nat', 'Natalie', 4, '**Decided:** waive fees for Acme')), comment('c9', 'bob', 'Bob', 7, 'PR #240 changed FEE_WAIVER')];
    jira.properties['KAN-6/petal-overlay'] = { anchors: { c1: { items: ['FEE_WAIVER'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } } };
    await onIssueEvent({ issue: { key: 'KAN-6' }, comment: { id: 'c9' } });
    expect(jira.posts).toHaveLength(0);
  });

  it('stay out of the shared index', async () => {
    resetFake();
    jira.comments['KAN-7'] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** 3 retries'), restricted(comment('c2', 'nat', 'Natalie', 5, '**Decided:** waive fees for Acme'))];
    await onIssueEvent({ issue: { key: 'KAN-7' }, comment: { id: 'c2' } });
    expect(jira.properties['KAN-7/flora-states']).toMatchObject({ decided: 1, latestDecided: '3 retries' });
  });

  it('stay out of the Slack digest', async () => {
    resetFake();
    plain['teamProjects:mei'] = ['PAY'];
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    jira.search = (q) => (/project in \(PAY\)/.test(q) ? [{ key: 'PAY-1', fields: { summary: 'Payouts', assignee: { displayName: 'Mei' }, project: { key: 'PAY' }, issuelinks: [] }, changelog: { histories: [] } }] : []);
    jira.comments['PAY-1'] = [restricted(comment('c1', 'nat', 'Natalie', 4, '**Blocked:** legal review of the Acme breach'))];
    expect(await morningDigest()).toEqual({ posted: false, reason: 'nothing stuck' });
    expect(slackTexts().join(' ')).not.toContain('Acme');
  });

  it('marking your own restricted comment posts nothing to Slack', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    secrets.channels = { slackUrl: 'https://hooks.slack.com/x', siteUrl: 'https://x.atlassian.net' };
    jira.comments['KAN-8'] = [restricted(comment('c1', 'mei', 'Mei', 4, 'Waive fees for Acme'))];
    requestJira.mockImplementation(async (p, init = {}) => (init.method === 'PUT' && /comment\/c1$/.test(String(p)) ? { ok: true, status: 200, json: async () => ({}) } : original(p, init)));
    expect(await call('markOwn', { issueKey: 'KAN-8', commentId: 'c1', label: 'Decided' })).toEqual({ ok: true });
    requestJira.mockImplementation(original);
    expect(slackTexts()).toHaveLength(0);
  });
});

describe('deleted comment', () => {
  it('is subscribed in the manifest', () => {
    expect(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')).toMatch(/function: onIssueEvent\n\s+events:\n(\s+- avi:jira:[\w:]+\n)*\s+- avi:jira:deleted:comment\n/);
  });
  it('re-reads the thread and clears the Next it held, from a payload with no comment body', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.issues['KAN-9'] = { key: 'KAN-9', fields: { issuelinks: [] } };
    jira.comments['KAN-9'] = [comment('c1', 'mei', 'Mei', 4, '**Next:** ship the retry flag')];
    await onIssueEvent({ issue: { key: 'KAN-9' }, comment: { id: 'c1' } });
    expect(jira.properties['KAN-9/flora-states'].next).toBe('ship the retry flag');
    jira.comments['KAN-9'] = [];
    await onIssueEvent({ eventType: 'avi:jira:deleted:comment', issue: { key: 'KAN-9' }, comment: { id: 'c1' } });
    expect(jira.properties['KAN-9/flora-states'].next).toBe('');
    expect(jira.posts).toHaveLength(0);
  });
});

describe('refused writes', () => {
  const flagged = () => { jira.properties['KAN-4/policy-review-flags'] = { flags: [{ pageId: '77', version: 3, pageTitle: 'Refund policy', state: 'published', at: T(3) }] }; };
  const refuse = (pattern) => requestJira.mockImplementation(async (p, init = {}) => (init.method && pattern.test(String(p)) ? { ok: false, status: 403, json: async () => ({ errorMessages: ['no'] }) } : original(p, init)));
  const setup = () => { resetFake(); jira.me = { accountId: 'v', displayName: 'Viewer' }; secrets.channels = { slackUrl: 'https://hooks.slack.com/x', siteUrl: 'https://x.atlassian.net' }; flagged(); };

  it('Still holds on a page change says Jira refused, and tells no channel', async () => {
    setup(); refuse(/\/comment$|properties\/policy-review-flags/);
    const out = await call('policyComplies', { issueKey: 'KAN-4', pageId: '77', version: 3 });
    requestJira.mockImplementation(original);
    expect(out).toEqual({ error: 'Jira 403 saving the confirmation on KAN-4' });
    expect(slackTexts()).toHaveLength(0);
  });
  it('Still holds whose comment is refused says so, and tells no channel', async () => {
    setup(); refuse(/\/comment$/);
    const out = await call('policyComplies', { issueKey: 'KAN-4', pageId: '77', version: 3 });
    requestJira.mockImplementation(original);
    expect(out.error).toBe('Jira 403 posting the confirmation on KAN-4');
    expect(slackTexts()).toHaveLength(0);
  });
  it('Something changes whose flag save is refused says so, and tells no channel', async () => {
    setup(); refuse(/properties\/policy-review-flags/);
    const out = await call('policyChanges', { issueKey: 'KAN-4', pageId: '77', version: 3, text: 'Refunds take 10 days' });
    requestJira.mockImplementation(original);
    expect(out).toEqual({ error: 'Posted the decision, but Jira 403 refused saving the page flag on KAN-4' });
    expect(slackTexts()).toHaveLength(0);
  });
  it('Mark as on a deleted comment says Jira could not read it', async () => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    expect(await call('markOwn', { issueKey: 'KAN-6', commentId: 'gone', label: 'Decided' })).toEqual({ error: 'Jira 404 reading the comment' });
  });
  it('Rovo asked about an issue Jira does not show gets a plain answer', async () => {
    resetFake();
    requestJira.mockImplementation(async (p, init = {}) => (String(p).includes('NOPE-1') ? { ok: false, status: 404, json: async () => ({}) } : original(p, init)));
    const out = await getIssueStates({ issueKey: 'NOPE-1' });
    requestJira.mockImplementation(original);
    expect(out).toEqual({ error: "No issue NOPE-1, or you can't see it" });
  });
});

describe('page change date', () => {
  const run = async (timeZone) => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei', timeZone };
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T17:30:00.000Z')); // 9 Dec 01:30 in Kuala Lumpur
    const flags = [{ state: 'scheduled', pageId: '77', pageTitle: 'Refund policy', version: 4, effectiveDate: '2026-12-09', at: T(20) }];
    jira.search = (q) => (/currentUser/.test(q) && !/watcher/.test(q) ? [{ key: 'KAN-7', fields: { summary: 's', issuelinks: [], issuetype: { name: 'Task' } }, properties: { 'policy-review-flags': { flags } } }] : []);
    try { return (await call('myFocus', {})).changed.items.filter((i) => i.kind === 'page').map((i) => i.text); } finally { vi.useRealTimers(); }
  };
  it('reads today in the person\'s time zone', async () => {
    expect(await run('Asia/Kuala_Lumpur')).toEqual(['“Refund policy” is now version 4']);
    expect(await run('America/Los_Angeles')).toEqual(['“Refund policy” version 4 publishes on 9 Dec 2026']);
  });
});

describe('sample seeding', () => {
  const fresh = () => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; jira.keepPosts = true; jira.spaces = { recent: ['S1'], writable: ['S1'] }; };
  const seedUntilDone = async () => { let r = { more: true }; for (let n = 0; r.more && n < 20; n += 1) r = await call('seedSample', { projectKey: 'KAN' }); return r; };

  it('two presses at once make one sample, and both end on it', async () => {
    fresh();
    const [a, b] = await Promise.all([seedUntilDone(), seedUntilDone()]);
    expect(Object.keys(jira.issues)).toHaveLength(5); // dependent, blocker, partner, sample, unmarked
    expect(Object.keys(jira.pages)).toHaveLength(1);
    expect(a.key).toBe(b.key);
    expect(plain['seedClaim:KAN']).toBeUndefined();
  }, 60000);

  it('a step that fails lets go of the project, so pressing again works', async () => {
    fresh();
    requestJira.mockImplementation(async (p, init = {}) => {
      if (init.method === 'POST' && /^\/rest\/api\/3\/issue$/.test(String(p)) && !jira.failedOnce) { jira.failedOnce = true; return { ok: false, status: 500, json: async () => ({}) }; }
      return original(p, init);
    });
    const failed = await call('seedSample', { projectKey: 'KAN' });
    requestJira.mockImplementation(original);
    expect(failed.error).toMatch(/^Jira 500 creating/);
    expect(plain['seedClaim:KAN']).toBeUndefined();
    expect((await seedUntilDone()).key).toBeTruthy();
  }, 60000);
});
