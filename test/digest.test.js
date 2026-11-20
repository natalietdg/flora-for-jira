// Round 10: the morning digest posts each project's stuck line and root row to the paired webhooks.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { backfillAnchored, morningDigest } = await import('../src/index.js');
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
  it('a week: posts on Tuesday, stays quiet while nothing changes (weekend included), posts when a count changes, and recaps on Monday', async () => {
    plain['teamProjects:mei'] = ['PAY'];
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    let stuck = ['PAY-412', 'PAY-433'];
    jira.search = (jql) => (/project in \(PAY\)/.test(jql) ? stuck.map((k) => blockedBy(k, 'PAY-431')) : []);
    jira.issues['PAY-431'] = { key: 'PAY-431', fields: { summary: 'Webhook retries', status: { name: 'In review' }, assignee: { displayName: 'Arjun', accountId: 'arjun' }, created: '2026-11-01T09:00:00.000Z' }, changelog: { histories: [] } };
    vi.useFakeTimers({ toFake: ['Date'] });
    const posted = [];
    try {
      // Tue 17 to Mon 23 November 2026; the third issue joins on Thursday.
      for (const day of [17, 18, 19, 20, 21, 22, 23]) {
        vi.setSystemTime(new Date(`2026-11-${day}T09:00:00.000Z`));
        if (day === 19) stuck = ['PAY-412', 'PAY-433', 'PAY-418'];
        const before = fetch.mock.calls.length;
        await morningDigest();
        if (fetch.mock.calls.length > before) posted.push([day, JSON.parse(fetch.mock.calls.at(-1)[1].body).text.split('\n')[0]]);
      }
    } finally { vi.useRealTimers(); }
    expect(posted).toEqual([[17, 'Stuck this morning'], [19, 'Stuck this morning'], [23, 'Monday recap · nothing changed since Thu 19 Nov']]);
  });
  it('a failed webhook post keeps the old signature, so the next run posts the news again', async () => {
    plain['teamProjects:mei'] = ['PAY'];
    secrets.channels = { slackUrl: 'https://hooks.slack.com/services/T/B/x' };
    jira.search = (jql) => (/project in \(PAY\)/.test(jql) ? [blockedBy('PAY-412', 'PAY-431'), blockedBy('PAY-433', 'PAY-431')] : []);
    jira.issues['PAY-431'] = { key: 'PAY-431', fields: { summary: 'Webhook retries', status: { name: 'In review' }, assignee: { displayName: 'Arjun', accountId: 'arjun' }, created: '2026-11-01T09:00:00.000Z' }, changelog: { histories: [] } };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-17T09:00:00.000Z'));
      fetch.mockResolvedValueOnce({ ok: false });
      await morningDigest();
      expect(plain['digest:last']).toBeUndefined();
      vi.setSystemTime(new Date('2026-11-18T09:00:00.000Z'));
      await morningDigest();
    } finally { vi.useRealTimers(); }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body).text.split('\n')[0]).toBe('Stuck this morning');
    expect(plain['digest:last']?.hash).toBeTruthy();
  });
});

describe('floraAnchored backfill (daily trigger)', () => {
  // 80 issues in PAY and 40 in RISK with a decision; the even ones were indexed before floraAnchored existed.
  const make = (project, n) => Array.from({ length: n }, (_, i) => ({ key: `${project}-${i + 1}`, properties: { 'flora-states': i % 2 ? { decided: 1, anchored: 0 } : { decided: 1 } } }));
  const all = { PAY: make('PAY', 80), RISK: make('RISK', 40) };
  const searches = [];
  const num = (key) => Number(key.split('-')[1]);
  const search = (path) => {
    searches.push(path);
    const project = /project = "([A-Z]+)"/.exec(path)?.[1];
    const after = /key > "([A-Z]+-\d+)"/.exec(path)?.[1];
    const size = Number(/maxResults=(\d+)/.exec(path)?.[1] ?? 100);
    return /floraDecided > 0/.test(path) && all[project] ? all[project].filter((i) => !after || num(i.key) > num(after)).slice(0, size) : [];
  };
  it('refreshes the index of issues missing floraAnchored, 50 a run across projects, resumes from its cursor, and stops once done', async () => {
    jira.search = search; jira.projects = ['PAY', 'RISK'];
    const indexed = () => Object.entries(jira.properties).filter(([k]) => k.endsWith('/flora-states'));
    expect(await backfillAnchored()).toEqual({ refreshed: 25, done: false });
    expect(plain['backfill:floraAnchored']).toEqual({ projects: ['PAY', 'RISK'], at: 0, afterKey: 'PAY-50' });
    expect(await backfillAnchored()).toEqual({ refreshed: 25, done: false }); // PAY-51..80, then RISK-1..20
    expect(await backfillAnchored()).toEqual({ refreshed: 10, done: true });
    expect(indexed().length).toBe(60);
    expect(indexed().every(([, v]) => v.anchored === 0)).toBe(true);
    const before = searches.length;
    expect(await backfillAnchored()).toEqual({ refreshed: 0, done: true });
    expect(searches.length).toBe(before); // the done-marker stops it without a search
  });
  it('the daily trigger runs the backfill even when nobody saved team projects', async () => {
    jira.search = search; jira.projects = ['PAY', 'RISK'];
    await morningDigest();
    expect(plain['backfill:floraAnchored']).toMatchObject({ at: 0, afterKey: 'PAY-50' });
  });
});
