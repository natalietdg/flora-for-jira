// Round 10: the morning digest posts each project's stuck line and root row to the paired webhooks.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { morningDigest } = await import('../src/index.js');
const { digestText } = await import('../src/states.js');

beforeEach(resetFake);

describe('morning digest', () => {
  const NOW = Date.parse('2026-11-20T09:00:00.000Z');
  it('one line per project and its root row, the same words as the team view', () => {
    const rows = [{ project: 'PAY', key: 'PAY-412', since: '2026-11-10T09:00:00.000Z' }, { project: 'PAY', key: 'PAY-433', since: '2026-11-12T09:00:00.000Z' }];
    const roots = [{ key: 'PAY-431', holding: ['PAY-412', 'PAY-433'], owner: 'Arjun', role: 'reviewer', status: 'In review', since: '2026-11-06T09:00:00.000Z' }];
    expect(digestText({ rows, roots, now: NOW })).toBe('Stuck this morning\nPAY · 2 blocked · median stuck 9 days · top root PAY-431\nPAY-431 · Arjun, as reviewer · in review 14 days · holding PAY-412, PAY-433');
    expect(digestText({ rows: [], roots: [], now: NOW })).toBeNull();
  });
  const blockedBy = (key, blocker) => ({ key, fields: { summary: key, assignee: { displayName: 'Mei' }, project: { key: 'PAY' }, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: blocker, fields: { status: { statusCategory: { key: 'indeterminate' } } } } }] }, changelog: { histories: [] } });
  it('posts the stuck lines for the saved team projects to the paired webhooks, once a day', async () => {
    plain['teamProjects:mei'] = ['PAY'];
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    jira.search = (jql) => (/project in \(PAY\)/.test(jql) ? [blockedBy('PAY-412', 'PAY-431'), blockedBy('PAY-433', 'PAY-431')] : []);
    jira.issues['PAY-431'] = { key: 'PAY-431', fields: { summary: 'Webhook retries', status: { name: 'In review' }, assignee: { displayName: 'Arjun', accountId: 'arjun' }, created: '2026-11-01T09:00:00.000Z' }, changelog: { histories: [] } };
    await morningDigest();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://hooks.slack.com/services/T/B/x');
    const text = JSON.parse(init.body).text;
    expect(text).toContain('PAY · 2 blocked');
    expect(text).toContain('top root PAY-431');
    expect(text).toContain('PAY-431 · Arjun · in review');
    await morningDigest();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('posts nothing when nothing is stuck, or nobody saved team projects', async () => {
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    await morningDigest();
    plain['teamProjects:mei'] = ['PAY'];
    await morningDigest();
    expect(fetch).not.toHaveBeenCalled();
  });
});
