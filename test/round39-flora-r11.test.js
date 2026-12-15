// Round 39 (Flora round-11 review): restricted decisions stay in their audience, the digest skips secured issues,
// clears from one row or two tabs all land, page footers say "decided" once, erasure reaches every place, the dead
// planner resolvers are gone, and a sample uses an issue type the project has.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, fetch, jira, plain, requestConfluence, resetFake, secrets } from './fake-forge.js';

const reportPersonalData = vi.fn(async () => []);
vi.mock('@forge/api', async () => ({ ...(await import('./fake-forge.js')).forgeApi, privacy: { reportPersonalData: (a) => reportPersonalData(a) } }));
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, morningDigest, slackEvents, reportPersonalData: weeklyReport } = await import('../src/index.js');
const { rememberPerson } = await import('../src/privacy.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const SECURITY = { type: 'role', value: 'Security' };
const SECRET = 'fire vendor Acme over the breach';

beforeEach(() => {
  resetFake(); reportPersonalData.mockReset(); reportPersonalData.mockResolvedValue([]);
  jira.me = { accountId: 'mei', displayName: 'Mei' };
  jira.comments['PAY-412'] = [
    comment('c1', 'arjun', 'Arjun', 3, '**Decided:** keep one retry budget'),
    { ...comment('c9', 'mei', 'Mei', 4, `**Decided:** ${SECRET}`), visibility: SECURITY },
  ];
  jira.issues['PAY-412'] = { key: 'PAY-412', id: '10412', fields: { summary: 'S', issuelinks: [], project: { key: 'PAY' } } };
  jira.issues['OPS-9'] = { key: 'OPS-9', id: '109', fields: { summary: 'Dep', issuelinks: [], project: { key: 'OPS' } } };
  jira.pages['555'] = { title: 'Vendor page', storage: '<p>x</p>', version: 1 };
});
const footerPosts = () => requestConfluence.mock.calls.filter(([p, i]) => p === '/wiki/api/v2/footer-comments' && i?.method === 'POST');

describe('1 · a restricted decision never leaves its audience', () => {
  it('askOwner points to a restricted decision without quoting it', async () => {
    expect(await call('askOwner', { issueKey: 'PAY-412', dependentKey: 'OPS-9', sourceId: 'c9', ownerId: 'arjun', message: '' })).toEqual({ ok: true });
    const post = JSON.stringify(jira.posts.find((p) => p.key === 'OPS-9').body);
    expect(post).not.toContain('fire vendor Acme');
    expect(post).toContain('The decision is in a restricted comment on PAY-412.');
  });
  it('askOwner still quotes a public decision', async () => {
    await call('askOwner', { issueKey: 'PAY-412', dependentKey: 'OPS-9', sourceId: 'c1', ownerId: 'arjun', message: '' });
    expect(JSON.stringify(jira.posts.find((p) => p.key === 'OPS-9').body)).toContain('keep one retry budget');
  });
  it('replaceDecision names no restricted text and keeps the old audience', async () => {
    await call('replaceDecision', { issueKey: 'PAY-412', decidedId: 'c9', text: 'Decided: keep Acme on probation' });
    const post = jira.posts.find((p) => p.key === 'PAY-412');
    expect(JSON.stringify(post.body)).not.toContain('fire vendor Acme');
    expect(JSON.stringify(post.body)).toContain('Replaces: a restricted decision');
    expect(post.visibility).toEqual(SECURITY);
  });
  it('replaceDecision on a public decision posts publicly with its words', async () => {
    await call('replaceDecision', { issueKey: 'PAY-412', decidedId: 'c1', text: 'Decided: two budgets' });
    const post = jira.posts.find((p) => p.key === 'PAY-412');
    expect(JSON.stringify(post.body)).toContain('Replaces: keep one retry budget');
    expect(post.visibility).toBeUndefined();
  });
  it('touch on a restricted decision tells no page and says why', async () => {
    const out = await call('touch', { issueKey: 'PAY-412', decidedId: 'c9', keys: [], pages: [{ id: '555', title: 'Vendor page' }] });
    expect(footerPosts()).toEqual([]);
    expect(jira.pages['555'].properties?.['petal-decisions']).toBeUndefined();
    expect(out.note).toBe('Saved · the page was not told, since only some people can see this decision');
    expect(out.overlay.touches.c9.pages).toEqual([{ id: '555', title: 'Vendor page' }]); // the pick itself is saved
  });
  it('markOwn keeps a restricted comment restricted, labelling and unlabelling', async () => {
    jira.comments['PAY-412'][1] = { ...comment('c9', 'mei', 'Mei', 4, SECRET), visibility: SECURITY };
    await call('markOwn', { issueKey: 'PAY-412', commentId: 'c9', label: 'Decided' });
    await call('markOwn', { issueKey: 'PAY-412', commentId: 'c9', label: '' });
    expect(jira.commentPuts.map((p) => p.visibility)).toEqual([SECURITY, SECURITY]);
    expect(jira.comments['PAY-412'][1].visibility).toEqual(SECURITY);
  });
});

describe('2 · the morning digest names no issue under a security level', () => {
  it('a secured stuck issue and a secured root stay out; the public row still counts', async () => {
    plain['teamProjects:mei'] = ['PAY'];
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    const blockedBy = (key, blocker, sec) => ({ key, fields: { summary: key, ...(sec ? { security: { name: 'Legal only' } } : {}), assignee: { displayName: 'Mei' }, project: { key: 'PAY' }, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: blocker, fields: { status: { statusCategory: { key: 'indeterminate' } } } } }] }, changelog: { histories: [] } });
    jira.search = (jql) => (/project in \(PAY\)/.test(jql) ? [blockedBy('PAY-412', 'PAY-500', true), blockedBy('PAY-433', 'PAY-431', false)] : []);
    jira.issues['PAY-431'] = { key: 'PAY-431', fields: { summary: 'Acme lawsuit hold', security: { name: 'Legal only' }, status: { name: 'Legal review' }, assignee: { displayName: 'Arjun', accountId: 'arjun' }, created: '2026-11-01T09:00:00.000Z' }, changelog: { histories: [] } };
    jira.issues['PAY-500'] = { key: 'PAY-500', fields: { summary: 'Secret root', status: { name: 'To Do' }, assignee: { displayName: 'Dana', accountId: 'dana' }, created: '2026-11-01T09:00:00.000Z' }, changelog: { histories: [] } };
    await morningDigest();
    const text = JSON.parse(fetch.mock.calls[0][1].body).text;
    expect(text).toContain('PAY · 1 blocked');
    for (const hidden of ['PAY-412', 'PAY-500', 'Dana', 'PAY-431', 'Arjun', 'Legal review']) expect(text).not.toContain(hidden);
  });
});

describe('3 · clears all land and the record stays small', () => {
  it('one call clears every item of a grouped row', async () => {
    const out = await call('clearChanged', { entries: [{ id: 'design:PAY-1:F1', reason: 'Still matches' }, { id: 'design:PAY-2:F1', reason: 'Still matches' }] });
    expect(Object.keys(out.cleared).sort()).toEqual(['design:PAY-1:F1', 'design:PAY-2:F1']);
    expect(Object.keys(plain['changedCleared:mei']).sort()).toEqual(['design:PAY-1:F1', 'design:PAY-2:F1']);
  });
  it('two tabs clearing at once both land', async () => {
    await Promise.all([
      call('clearChanged', { entries: [{ id: 'followup:PAY-1:n1', reason: 'Done elsewhere' }] }),
      call('clearChanged', { entries: [{ id: 'followup:PAY-2:n1', reason: 'Done elsewhere' }] }),
    ]);
    expect(Object.keys(plain['changedCleared:mei']).sort()).toEqual(['followup:PAY-1:n1', 'followup:PAY-2:n1']);
  });
  it('keeps the newest 500 clears, under the storage limit', async () => {
    plain['changedCleared:mei'] = Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`followup:PAY-${i}:n1`, { at: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(), reason: 'x'.repeat(200) }]));
    await call('clearChanged', { entries: [{ id: 'followup:NEW-1:n1', reason: 'y'.repeat(200) }] });
    const kept = plain['changedCleared:mei'];
    expect(Object.keys(kept)).toHaveLength(500);
    expect(kept['followup:NEW-1:n1']).toBeDefined();
    expect(kept['followup:PAY-699:n1']).toBeDefined();
    expect(kept['followup:PAY-0:n1']).toBeUndefined();
    expect(new TextEncoder().encode(JSON.stringify(kept)).length).toBeLessThan(240 * 1024);
  });
  it('an empty reason is still refused', async () => {
    expect(await call('clearChanged', { entries: [{ id: 'a', reason: ' ' }] })).toEqual({ error: 'Say why, in one line' });
  });
});

describe('4 · the page footer says "decided" once', () => {
  it('footer and petal-decisions use the decision line', async () => {
    await call('touch', { issueKey: 'PAY-412', decidedId: 'c1', keys: [], pages: [{ id: '555', title: 'Vendor page' }] });
    const footer = footerPosts()[0][1].body;
    expect(footer).toContain('PAY-412</a> decided: “keep one retry budget”');
    expect(footer).not.toMatch(/Decided:/);
    expect(jira.pages['555'].properties['petal-decisions'].decisions[0].text).toBe('keep one retry budget');
  });
});

describe('5 · the docs say what the panel leads with', () => {
  const root = new URL('..', import.meta.url).pathname;
  it('README, SMOKE and the panel header put Carry this forward before the Next card', () => {
    const readme = readFileSync(`${root}README.md`, 'utf8');
    expect(readme).toContain('The panel leads with Carry this forward (the Decided cards), then the Next card');
    expect(readme.indexOf('- **Carry this forward.**')).toBeLessThan(readme.indexOf('- **Next.** The latest Next'));
    expect(readFileSync(`${root}SMOKE.md`, 'utf8')).toContain('Decided cards under Carry this forward, then the Next hero');
    expect(readFileSync(`${root}static/panel/src/main.ts`, 'utf8').split('\n')[0]).toContain('what to carry forward on top, then the next move');
  });
});

describe('6 · erasure reaches every place', () => {
  const signed = (text) => {
    const body = new URLSearchParams({ user_id: 'UMEI', text, team_domain: 'acme', channel_id: 'C1' }).toString();
    const ts = Math.floor(Date.now() / 1000);
    return { body, headers: { 'X-Slack-Request-Timestamp': [String(ts)], 'X-Slack-Signature': [`v0=${createHmac('sha256', 'shh').update(`v0:${ts}:${body}`).digest('hex')}`] } };
  };
  it('a closed account: the "Recorded from Slack by" line on its /decided comment becomes Former user', async () => {
    secrets.channels = { signingSecret: 'shh', siteUrl: 'https://acme.atlassian.net' };
    plain['slack:user:UMEI'] = { accountId: 'mei', name: 'Mei' };
    jira.keepPosts = true;
    await slackEvents(signed('PAY-412 ship Friday'), {});
    const posted = () => JSON.stringify(jira.comments['PAY-412'].at(-1).body);
    expect(posted()).toContain('Recorded from Slack by Mei.');
    reportPersonalData.mockResolvedValue([{ accountId: 'mei', status: 'closed' }]);
    await weeklyReport();
    expect(posted()).toContain('Recorded from Slack by Former user.');
    expect(posted()).not.toContain('by Mei');
    expect(plain['person:mei']).toBeUndefined();
  });
  it('a person named on more than 500 issues: the first issue is still erased', async () => {
    const jun = { accountId: 'jun', name: 'Jun' };
    for (let i = 1; i <= 501; i += 1) await rememberPerson(jun, { issueKey: `PAY-${i}` });
    jira.properties['PAY-1/petal-overlay'] = { owners: { c1: { accountId: 'jun', name: 'Jun', by: 'Mei', at: 'x' } } };
    reportPersonalData.mockResolvedValue([{ accountId: 'jun', status: 'closed' }]);
    await weeklyReport();
    expect(jira.properties['PAY-1/petal-overlay'].owners.c1).toEqual({ name: 'Former user', by: 'Mei', at: 'x' });
    expect(Object.keys(plain).filter((k) => k.includes('jun'))).toEqual([]);
  }, 60000);
});

describe('7 · dead planner resolvers and the sample issue type', () => {
  it('focus and waitingOn are gone; discussion and myFocus read no focus record', async () => {
    plain['focus:mei'] = { lanes: { today: [{ ref: 'x' }], tomorrow: [], later: [] } };
    await expect(call('focus', { focus: {} })).rejects.toThrow();
    await expect(call('waitingOn')).rejects.toThrow();
    const discussion = await call('discussion', { issueKey: 'PAY-412' });
    expect(discussion.focus).toBeUndefined();
    const mine = await call('myFocus', { first: true });
    expect(mine.focus).toBeUndefined();
    expect(mine.candidates).toBeUndefined();
  });
  it('the sample uses a type the project has, never a subtask', async () => {
    jira.issueTypes = [{ id: '7', name: 'Sub-task', subtask: true }, { id: '8', name: 'Story', subtask: false }];
    jira.projects = ['PAY'];
    await call('seedSample', { projectKey: 'PAY' });
    expect(jira.issues['PAY-1'].fields.issuetype).toEqual({ id: '8' });
  });
  it('a project with only subtask types gets a plain error', async () => {
    jira.issueTypes = [{ id: '7', name: 'Sub-task', subtask: true }];
    expect(await call('seedSample', { projectKey: 'PAY' })).toEqual({ error: 'PAY has no issue type a sample can use · add one, like Task, and try again' });
  });
});
