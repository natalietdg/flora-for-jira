// Round 25 regression (Flora): a saved Team set whose search fails is shown as saved; underscore keys work everywhere; other Jiras stay out.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, plain, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const { issueKeysOnPage } = await import('../src/prd.js');
const { waitingOn } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });

describe('F1 · a save that went through is never shown as refused', () => {
  it('RISK is saved while search is busy: the answer is not marked notSaved and names RISK', async () => {
    await call('teamBlocked', { projects: ['PAY'], save: true });
    jira.busySearch = true;
    const out = await call('teamBlocked', { projects: ['RISK'], save: true });
    expect(plain['teamProjects:mei']).toEqual(['RISK']);
    expect(out.notSaved).toBeUndefined();
    expect(out.projects).toEqual(['RISK']);
    expect(out.error).toMatch(/RISK/);
  });
  it('a refused save is marked notSaved so the panel keeps the old rows', async () => {
    await call('teamBlocked', { projects: ['PAY'], save: true });
    jira.busyProjects = ['SEC'];
    expect((await call('teamBlocked', { projects: ['SEC'], save: true })).notSaved).toBe(true);
    expect(plain['teamProjects:mei']).toEqual(['PAY']);
  });
});

describe('F3 · underscore project keys work outside the Team box', () => {
  it('a Blocked comment naming MY_PROJ-9 waits on its owner, and clears once MY_PROJ-9 is Done', () => {
    const overlay = () => ({ tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} });
    const issue = (key, extra = {}) => ({ key, summary: key, category: 'indeterminate', ownerId: null, links: [], linkLog: [], comments: [], overlay: overlay(), ...extra });
    const blocked = issue('AB-1', { comments: [{ id: 'b1', author: 'Sam', authorId: 'Sam', created: '2026-11-04T09:00:00.000Z', markdown: '**Blocked:** on MY_PROJ-9, we need the keys' }] });
    expect(waitingOn('mei', [blocked, issue('MY_PROJ-9', { ownerId: 'mei' })]).map((r) => r.kind)).toEqual(['blocker']);
    expect(waitingOn('mei', [blocked, issue('MY_PROJ-9', { ownerId: 'mei', category: 'done' })])).toEqual([]);
  });
  it('the PRD line finds MY_PROJ-12 in a link and a macro', () => {
    const macro = '<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">MY_PROJ-3</ac:parameter></ac:structured-macro>';
    expect(issueKeysOnPage(`<a href="/browse/MY_PROJ-12">x</a>${macro}`)).toEqual(['MY_PROJ-12', 'MY_PROJ-3']);
  });
});

describe('F4 · a link from another Jira with a path before /browse stays out', () => {
  it('jira.vendor.com/jira/browse/PAY-9 is not this site\'s PAY-9; this site with a path stays in', () => {
    const page = '<a href="https://jira.vendor.com/jira/browse/PAY-9">x</a> <a href="https://site.atlassian.net/jira/browse/PAY-2">y</a> <a href="/browse/PAY-3">z</a>';
    expect(issueKeysOnPage(page, 'site.atlassian.net')).toEqual(['PAY-2', 'PAY-3']);
  });
  it('a redirect or a comma never runs one URL into the next', () => {
    expect(issueKeysOnPage('<a href="https://other.com/redirect?to=https://site.atlassian.net/browse/PAY-9">x</a>', 'site.atlassian.net')).toEqual(['PAY-9']);
    expect(issueKeysOnPage('<a href="https://site.atlassian.net/redirect?to=https://other.com/browse/PAY-10">x</a>', 'site.atlassian.net')).toEqual([]);
    expect(issueKeysOnPage('https://other.com/wiki/x,/browse/PAY-7', 'site.atlassian.net')).toEqual(['PAY-7']);
  });
});
