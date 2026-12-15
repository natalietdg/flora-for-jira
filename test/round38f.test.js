// Round 38f: the Slack line after marking your own comment says the label once, and the alert quote never splits an emoji.
import { describe, expect, it, vi } from 'vitest';
import { comment, fetch, jira, requestJira, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, onIssueEvent } = await import('../src/index.js');
const { stateIndex, statesOf } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const original = requestJira.getMockImplementation();

describe('markOwn Slack line', () => {
  it.each([
    ['Decided', 'Max 3 retries. Because: partner limit.', 'Decided: Max 3 retries · by Mei'],
    ['Open', 'Do we retry?', 'Open: Do we retry? · by Mei'],
    ['Next', 'Roll to 10%', 'Next: Roll to 10% · by Mei'],
  ])('%s says its label once', async (label, text, line) => {
    resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' };
    secrets.channels = { slackUrl: 'https://hooks.slack.com/x', siteUrl: 'https://x.atlassian.net' };
    jira.comments['KAN-1'] = [comment('c1', 'mei', 'Mei', 4, text)];
    jira.issues['KAN-1'] = { key: 'KAN-1', id: '1', fields: { summary: 'Retries', issuelinks: [] } }; // readable and unsecured, so Slack may quote it
    requestJira.mockImplementation(async (p, init = {}) => (init.method === 'PUT' && /comment\/c1$/.test(String(p)) ? { ok: true, status: 200, json: async () => ({}) } : original(p, init)));
    await call('markOwn', { issueKey: 'KAN-1', commentId: 'c1', label });
    requestJira.mockImplementation(original);
    const sent = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body ?? '{}')).text ?? '').find((t) => t.includes('KAN-1'));
    expect(sent).toContain(` · ${line}`);
  });
});

describe('alert quote', () => {
  it('cuts by whole characters, never half an emoji', async () => {
    resetFake();
    jira.comments['KAN-3'] = [comment('c1', 'nat', 'Natalie', 4, `**Decided:** ${'🚀'.repeat(40)} launch`), comment('c9', 'bob', 'Bob', 7, 'PR #236 changed MAX_RETRIES')];
    jira.properties['KAN-3/petal-overlay'] = { tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } } };
    await onIssueEvent({ issue: { key: 'KAN-3' }, comment: { id: 'c9' } });
    const text = jira.posts[0].body.content[0].content[1].text;
    expect(text).toContain('🚀…');
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(text)).toBe(false);
  });
});

describe('stateIndex', () => {
  it('stores the latest decision by the shared rule, so JQL sees what the panel shows', () => {
    const states = statesOf([{ id: 'c1', author: 'Natalie', authorId: 'nat', created: '2026-11-04T09:00:00.000Z', markdown: '**Decided:** use **Stripe**. Because: cheaper.' }]);
    expect(stateIndex(states).latestDecided).toBe('use Stripe');
  });
});
