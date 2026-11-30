// Round 23 (Flora): what the server tells Rovo, Slack and the digest; the PRD line's links; the glance lozenge.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';
import { readFileSync } from 'node:fs';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, getIssueStates, getMyFocus, prdState, recordDecision } = await import('../src/index.js');
const { issueKeysOnPage } = await import('../src/prd.js');
const { focusOnDay, glanceStatus, localDay } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });

describe('team projects are saved only when the saver can browse them (bug 1)', () => {
  it('refuses a project hidden from the saver, so the digest never reads it as the app', async () => {
    jira.hiddenProjects = ['SEC'];
    const out = await call('teamBlocked', { projects: ['PAY', 'SEC'], save: true });
    expect(out.error).toBe("Not saved · you can't browse SEC in Jira");
    expect(plain['teamProjects:mei']).toBeUndefined();
  });
  it('saves projects the saver can browse', async () => {
    await call('teamBlocked', { projects: ['PAY'], save: true });
    expect(plain['teamProjects:mei']).toEqual(['PAY']);
  });
});

describe('a Rovo decision with a source posts a clean channel line (bug 2)', () => {
  it('leaves the source link out of the Slack and Teams text', async () => {
    secrets.channels = { slackUrl: 'https://hooks.slack.com/x', teamsUrl: 'https://a.webhook.office.com/x', siteUrl: 'https://x.atlassian.net' };
    jira.issues['PAY-412'] = { key: 'PAY-412', fields: { summary: 'Retry' } };
    await recordDecision({ issueKey: 'PAY-412', decision: 'max 3 retries', sourceUrl: 'https://acme.slack.com/archives/C1/p1793786700000100' });
    const bodies = fetch.mock.calls.map(([, init]) => init.body);
    expect(bodies).toHaveLength(2);
    for (const body of bodies) { expect(body).not.toContain('acme.slack.com'); expect(body).not.toContain('source'); expect(body).toContain('max 3 retries'); }
    expect(jira.properties['PAY-412/petal-overlay'].sources).toMatchObject({ p1: { url: 'https://acme.slack.com/archives/C1/p1793786700000100' } }); // kept on the issue
  });
});

describe('Rovo reads My focus as the page does on a new day (bug 3)', () => {
  const chip = (key, text) => ({ ref: `${key}|open:c1`, issueKey: key, kind: 'Open question', text, who: 'Mei', lz: 'open' });
  const old = { date: '2026-11-20', expanded: false, lanes: { today: [chip('PAY-1', 'old today')], tomorrow: [chip('PAY-2', 'was tomorrow')], later: [chip('PAY-3', 'later')] } };
  it('an old day is not set today, and both old lanes wait in carriedOver', () => {
    expect(focusOnDay(old, '2026-11-30')).toEqual({ todaySet: false, lanes: { today: [], tomorrow: [], later: old.lanes.later }, carriedOver: [...old.lanes.today, ...old.lanes.tomorrow] });
  });
  it('rolls Tomorrow into Today on its own when the person asked not to be asked', () => {
    expect(focusOnDay({ ...old, askDaily: false }, '2026-11-30')).toMatchObject({ todaySet: true, lanes: { today: [...old.lanes.today, ...old.lanes.tomorrow], tomorrow: [] } });
  });
  it('reads the day in the person\'s time zone', () => {
    const at = new Date('2026-11-29T20:00:00.000Z');
    expect([localDay('Asia/Kuala_Lumpur', at), localDay('UTC', at), localDay(null, at)]).toEqual(['2026-11-30', '2026-11-29', '2026-11-29']);
  });
  it('get-my-focus says todaySet false for a lane set on an earlier day', async () => {
    plain['focus:mei'] = old;
    const focus = await getMyFocus();
    expect([focus.todaySet, focus.today, focus.tomorrow]).toEqual([false, [], []]);
    expect(focus.carriedOver).toEqual(['PAY-1: Open question · old today', 'PAY-2: Open question · was tomorrow']);
  });
});

describe('get-issue-states names the owner and the person who recorded it (bug 4)', () => {
  it('a Slack decision is recorded by the person, and a picked Next owner is returned', async () => {
    jira.comments['PAY-412'] = [
      comment('c1', 'app', 'Flora', 4, '**Decided:** max 3 retries\nRecorded from Slack by Arjun.', 'app'),
      comment('c2', 'mei', 'Mei', 5, '**Next:** roll the flag to 10%'),
    ];
    jira.properties['PAY-412/petal-overlay'] = { owners: { c2: { accountId: 'dana', name: 'Dana', by: 'Mei', at: '2026-11-05T10:00:00.000Z' } } };
    const s = await getIssueStates({ issueKey: 'PAY-412' });
    expect([s.decided[0].author, s.decided[0].recordedBy]).toEqual(['Flora', 'Arjun']);
    expect(s.next.owner).toBe('Dana');
  });
});

describe('the PRD line reads only this site\'s issues (bug 7)', () => {
  const page = '<p><a href="https://vendor.atlassian.net/browse/PAY-12">theirs</a> <a href="https://x.atlassian.net/browse/PAY-13">ours</a> <a href="/browse/PAY-14">relative</a></p>';
  it('drops a /browse link to another site and keeps this site\'s and relative links', () => {
    expect(issueKeysOnPage(page, 'x.atlassian.net')).toEqual(['PAY-13', 'PAY-14']);
  });
  it('prdState takes the site from the page\'s base link', async () => {
    jira.pages['42'] = { version: 1, versionAt: '2026-11-01T00:00:00.000Z', storage: page, base: 'https://x.atlassian.net/wiki' };
    expect((await prdState('42')).keys).toEqual(['PAY-13', 'PAY-14']);
  });
});

describe('the glance lozenge never clips a key (bug 8)', () => {
  it('a long key stands alone, two blockers are counted', () => {
    expect(glanceStatus({ blockers: ['PLATFORM-1234'] }).value.label).toBe('PLATFORM-1234');
    expect(glanceStatus({ blockers: ['PLATFORM-1234', 'PAY-1'] }).value.label).toBe('Waits on 2 issues');
    expect(glanceStatus({ blockers: ['KAN-8'] }).value.label).toBe('Waits on KAN-8');
  });
});

describe('PRD decision rows start with a capital, as the panel does (polish 14)', () => {
  it('capitalises the decision text', async () => {
    jira.pages['42'] = { version: 1, versionAt: '2026-11-01T00:00:00.000Z', storage: '<a href="/browse/KAN-1">KAN-1</a>' };
    jira.issues['KAN-1'] = { key: 'KAN-1', fields: { summary: 'Retry', created: '2026-10-01T00:00:00.000Z' } };
    jira.comments['KAN-1'] = [comment('c1', 'mei', 'Mei', 21, '**Decided:** one shared retry budget')];
    expect((await prdState('42')).shown[0].text).toBe('One shared retry budget');
  });
});

describe('record-decision does not promise a Rovo confirm on MCP (polish 17)', () => {
  it('asks the calling agent to confirm', () => {
    const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
    expect(manifest).not.toContain('Rovo asks the user to confirm');
    expect(manifest).toMatch(/calling agent should confirm/);
  });
});
