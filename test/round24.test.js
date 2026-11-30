// Round 24 (Flora): a typo never clears saved Team projects; PRD links on another host stay out; owners are people.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, plain, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const { issueKeysOnPage } = await import('../src/prd.js');
const { withPeople } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });

describe('1 · a typo in the Team box keeps the saved projects', () => {
  it('refuses an issue key by name and keeps PAY saved', async () => {
    await call('teamBlocked', { projects: ['PAY'], save: true });
    const out = await call('teamBlocked', { projects: ['PAY-12'], save: true });
    expect(out.error).toBe('Not saved · PAY-12 is not a project key');
    expect(plain['teamProjects:mei']).toEqual(['PAY']);
  });
  it('a busy Jira saves nothing unchecked and keeps the saved set', async () => {
    await call('teamBlocked', { projects: ['PAY'], save: true });
    jira.busyProjects = ['SEC'];
    expect((await call('teamBlocked', { projects: ['SEC'], save: true })).error).toBe("Not saved · Jira didn't answer for SEC. Try again in a minute.");
    expect(plain['teamProjects:mei']).toEqual(['PAY']);
  });
  it('accepts a key with an underscore', async () => {
    await call('teamBlocked', { projects: ['MY_PROJ'], save: true });
    expect(plain['teamProjects:mei']).toEqual(['MY_PROJ']);
  });
  it('an empty box still clears the saved set', async () => {
    await call('teamBlocked', { projects: ['PAY'], save: true });
    await call('teamBlocked', { projects: [], save: true });
    expect(plain['teamProjects:mei']).toBeUndefined();
  });
});

describe('6 · PRD links on another host stay out; this site with :443 stays in', () => {
  it('reads hosts on protocol-relative links and ignores the default port', () => {
    const page = '<a href="//vendor.atlassian.net/browse/VEN-1">x</a> <a href="https://site.atlassian.net:443/browse/PAY-2">y</a>';
    expect(issueKeysOnPage(page, 'site.atlassian.net')).toEqual(['PAY-2']);
  });
});

describe('5 · an app-recorded decision names a person as owner', () => {
  it('falls back to who recorded it, never the app', () => {
    const c = { id: 'c1', text: 'Decision: ship Friday', markdown: 'Decision: ship Friday\n\nRecorded from Slack by Arjun', author: 'Flora', authorType: 'app' };
    const out = withPeople({ open: [], blocked: [], decided: [c], superseded: [], done: [], next: null }, {});
    expect(out.decided[0].owner).not.toBe('Flora');
  });
  it('an app decision with no recorder line has no owner, not "Flora"', () => {
    const c = { id: 'c2', text: 'Decision: ship Friday', markdown: 'Decision: ship Friday', author: 'Flora', authorType: 'app' };
    expect(withPeople({ open: [], blocked: [], decided: [c], superseded: [], done: [], next: null }, {}).decided[0].owner).toBeNull();
  });
});
