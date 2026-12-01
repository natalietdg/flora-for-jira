// Round 28 regression (Flora): the register names an issue it couldn't read; a comment deleted mid-read loses no other;
// a slip line folds the scheduled version only when it ends on today's due date.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, requestJira, resetFake } from './fake-forge.js';
import { withScheduledSlips } from '../src/prd.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });

describe('the decision register when one issue does not read', () => {
  it('names the issue instead of looking complete', async () => {
    jira.projects = [{ key: 'PAY', name: 'Payments' }];
    jira.comments['PAY-1'] = [comment('c1', 'sam', 'Sam', 5, '**Decided:** ship it')];
    jira.comments['PAY-2'] = [comment('c2', 'sam', 'Sam', 5, '**Decided:** hold it')];
    jira.search = () => [{ key: 'PAY-1', fields: { summary: 'a', project: { key: 'PAY' } } }, { key: 'PAY-2', fields: { summary: 'b', project: { key: 'PAY' } } }];
    jira.failComments = ['PAY-2'];
    const out = await call('decisionRegister', { projects: ['PAY'] });
    expect(out.rows.map((r) => r.key)).toEqual(['PAY-1']);
    expect(out.error).toMatch(/Could not read PAY-2/);
  });
});

describe('a comment deleted between two pages of the read', () => {
  it('reads again from the start, so no other comment is skipped', async () => {
    const all = Array.from({ length: 150 }, (_, i) => comment(`c${i + 1}`, 'sam', 'Sam', i + 1, i === 49 ? '**Decided:** keep c50' : `note ${i + 1}`));
    let list = [...all];
    const impl = requestJira.getMockImplementation();
    requestJira.mockImplementation(async (path, init = {}) => {
      const m = /issue\/PAY-1\/comment\?orderBy=-created&startAt=(\d+)&maxResults=(\d+)/.exec(path);
      if (!m) return impl(path, init);
      const [start, size] = [Number(m[1]), Number(m[2])];
      const page = [...list].reverse().slice(start, start + size);
      const total = list.length;
      if (start === 0 && list.length === 150) list = list.filter((c) => c.id !== 'c120'); // deleted right after page one
      return { ok: true, status: 200, json: async () => ({ comments: page, total }) };
    });
    const out = await call('discussion', { issueKey: 'PAY-1' });
    requestJira.mockImplementation(impl);
    const ids = out.comments.map((c) => c.id);
    expect(ids).toContain('c50');
    expect(ids).not.toContain('c120');
    expect(ids).toHaveLength(149);
  });
});

describe('a scheduled slip after the due date moved back earlier', () => {
  it('stands on its own line instead of folding into the old move', () => {
    const moves = [{ kind: 'slip', key: 'KAN-11', text: 'Due date moved from 1 Dec 2026 to 20 Dec 2026', at: 'x', by: 'A' }];
    const out = withScheduledSlips(moves, [{ key: 'KAN-11', due: '2026-12-15', done: false }], { version: 4, effectiveDate: '2026-12-10' });
    expect(out[0].text).not.toMatch(/20 Dec 2026 · after v4/);
    expect(out.map((c) => c.text).join(' | ')).toMatch(/15 Dec 2026/);
  });
});
