// Round 27 regression (Flora): askOwner never posts twice; a throttled history is "unread", not "nothing changed";
// a failed project search says so; a failed /myself still shows the thread; comments past the cap keep the newest.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, requestJira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, prdState } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });

describe('askOwner and a failed /myself', () => {
  it('posts nothing when it cannot read who is asking, so a retry never doubles the comment', async () => {
    const decided = comment('c1', 'sam', 'Sam', 5, '**Decided:** ship it');
    jira.comments['PAY-1'] = [decided];
    jira.me = null;
    const impl = requestJira.getMockImplementation();
    requestJira.mockImplementation(async (path, init = {}) => (/comment\/c1$/.test(path) ? { ok: true, status: 200, json: async () => decided } : impl(path, init)));
    for (let i = 0; i < 2; i += 1) await call('askOwner', { issueKey: 'PAY-1', dependentKey: 'PAY-2', sourceId: 'c1', ownerId: null, message: 'ok?' }).catch(() => {});
    requestJira.mockImplementation(impl);
    expect(jira.posts.filter((p) => p.key === 'PAY-2')).toHaveLength(0);
  });
});

describe('PRD on a throttled history', () => {
  it('counts the issue as unread instead of saying nothing changed', async () => {
    jira.pages['1'] = { version: 3, versionAt: '2026-11-01T00:00:00.000Z', storage: '<a href="/browse/PAY-1">x</a>' };
    jira.issues['PAY-1'] = { key: 'PAY-1', fields: { summary: 's', created: '2026-01-01T00:00:00.000+0000', status: { id: '1' } }, changelog: { histories: [{ created: '2026-11-10T00:00:00.000Z', author: { displayName: 'A' }, items: [{ field: 'summary' }] }] } };
    expect((await prdState('1')).read).toBe(1);
    jira.failChangelog = true;
    const busy = await prdState('1');
    expect(busy.read).toBe(0);
    expect(busy.keys).toEqual(['PAY-1']);
  });
});

describe('Team view when the project search fails', () => {
  it('says Jira did not answer instead of showing no projects', async () => {
    jira.busySearch = true;
    const out = await call('teamBlocked', {});
    expect(out.error).toMatch(/didn't answer/);
  });
});

describe('the issue panel when /myself fails', () => {
  it('still shows the thread', async () => {
    jira.comments['PAY-1'] = [comment('c1', 'sam', 'Sam', 5, '**Next:** send the numbers')];
    jira.me = null;
    const out = await call('discussion', { issueKey: 'PAY-1' });
    expect(out.comments).toHaveLength(1);
  });
});
