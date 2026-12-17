import { describe, it, expect, vi, beforeEach } from 'vitest';
import { comment, jira, resetFake, requestConfluence, secrets, fetch } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });

const SECRET = 'settle the Acme lawsuit for 2M';
const slackText = () => fetch.mock.calls.map(([, init]) => String(init?.body ?? '')).join('\n');
const footers = () => requestConfluence.mock.calls.filter(([p, i]) => p === '/wiki/api/v2/footer-comments' && i?.method === 'POST').map(([, i]) => i.body).join('\n');

// A public comment on an issue under a security level: only Legal can browse LEG-7.
beforeEach(() => {
  resetFake();
  jira.me = { accountId: 'mei', displayName: 'Mei' };
  jira.comments['LEG-7'] = [comment('c1', 'mei', 'Mei', 3, `**Decided:** ${SECRET}`), comment('c2', 'mei', 'Mei', 4, `Plain words: ${SECRET}`)];
  jira.issues['LEG-7'] = { key: 'LEG-7', id: '107', fields: { summary: 'Acme suit', security: { name: 'Legal only' }, issuelinks: [], project: { key: 'LEG' } } };
  jira.issues['OPS-9'] = { key: 'OPS-9', id: '109', fields: { summary: 'Dep', issuelinks: [], project: { key: 'OPS' } } };
  jira.pages['555'] = { title: 'Vendor page', storage: '<p>x</p>', version: 1 };
  secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
});

describe('a decision on a secured issue stays on it', () => {
  it('askOwner points to it without quoting', async () => {
    await call('askOwner', { issueKey: 'LEG-7', dependentKey: 'OPS-9', sourceId: 'c1', ownerId: 'arjun', message: '' });
    const post = JSON.stringify(jira.posts.find((p) => p.key === 'OPS-9')?.body);
    expect(post).not.toContain(SECRET);
    expect(post).toContain('The decision is on LEG-7, which only some people can see.');
  });

  it('touch tells no page and says why', async () => {
    const out = await call('touch', { issueKey: 'LEG-7', decidedId: 'c1', keys: [], pages: [{ id: '555', title: 'Vendor page' }] });
    expect(footers()).not.toContain(SECRET);
    expect(JSON.stringify(jira.pages['555'].properties ?? {})).not.toContain(SECRET);
    expect(out.note).toBe('Saved · the page was not told, since only some people can see this decision');
  });

  it('markOwn posts nothing to Slack', async () => {
    const out = await call('markOwn', { issueKey: 'LEG-7', commentId: 'c2', label: 'Decided' });
    expect(out.error).toBeUndefined();
    expect(slackText()).not.toContain(SECRET);
  });

  it('conclude posts nothing to Slack', async () => {
    const out = await call('conclude', { issueKey: 'LEG-7', what: SECRET });
    expect(out).toEqual({ ok: true });
    expect(slackText()).not.toContain(SECRET);
  });

  it('an unsecured issue is still quoted and announced', async () => {
    jira.issues['LEG-7'].fields.security = null;
    await call('askOwner', { issueKey: 'LEG-7', dependentKey: 'OPS-9', sourceId: 'c1', ownerId: 'arjun', message: '' });
    await call('conclude', { issueKey: 'LEG-7', what: SECRET });
    expect(JSON.stringify(jira.posts.find((p) => p.key === 'OPS-9')?.body)).toContain(SECRET);
    expect(slackText()).toContain(SECRET);
  });
});

describe('the other paths that copy words out of a secured issue', () => {
  beforeEach(() => {
    jira.pages['555'].version = 3;
    jira.properties['LEG-7/policy-review-flags'] = { flags: [{ pageId: '555', version: 3, pageTitle: 'Vendor page', state: 'published', at: '2026-12-01T00:00:00Z' }] };
  });

  it('Something changes keeps the words off the page and out of Slack', async () => {
    const out = await call('policyChanges', { issueKey: 'LEG-7', pageId: '555', version: 3, text: SECRET });
    expect(out.error).toBeUndefined();
    expect(footers()).not.toContain(SECRET);
    expect(slackText()).not.toContain(SECRET);
  });

  it('Rovo records the decision without announcing it', async () => {
    const { recordDecision } = await import('../src/index.js');
    const out = await recordDecision({ inputs: { issueKey: 'LEG-7', decision: SECRET } }, {});
    expect(out.message).toBe('Recorded on LEG-7 as Decided');
    expect(slackText()).not.toContain(SECRET);
  });

  it('Still holds on a secured dependent leaves its reason out of Slack', async () => {
    jira.issues['OPS-9'].fields.security = { name: 'Ops only' };
    await call('review', { issueKey: 'LEG-7', dependentKey: 'OPS-9', sourceId: 'c1', reason: SECRET });
    expect(slackText()).toContain('says it still holds');
    expect(slackText()).not.toContain(SECRET);
  });
});
