// Round 26 regression (Flora): a failed /myself never saves under a shared key; an issue never blocks itself; a picked
// owner moves the row; the scheduled-version note sits on the latest due-date move; decision labels are stripped.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, plain, resetFake, T } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, prdState } = await import('../src/index.js');
const { waitingOn } = await import('../src/states.js');
const { issueChanges, withScheduledSlips } = await import('../src/prd.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });
const overlay = () => ({ tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} });
const issue = (key, extra = {}) => ({ key, summary: key, category: 'indeterminate', ownerId: null, links: [], linkLog: [], comments: [], overlay: overlay(), ...extra });

describe('B4 · a failed /myself saves nothing', () => {
  it('focus and Team saves write no "undefined" key', async () => {
    jira.me = null;
    await call('focus', { focus: { date: '2026-12-01', lanes: { today: [{ ref: 'KAN-1|next:x', text: 'plan' }], tomorrow: [], later: [] } } }).catch(() => {});
    await call('teamBlocked', { projects: ['PAY'], save: true }).catch(() => {});
    expect(Object.keys(plain).filter((k) => k.includes('undefined'))).toEqual([]);
  });
});

describe('B1 · a Blocked comment naming its own issue', () => {
  it('is not "your issue blocks this"', () => {
    const own = issue('KAN-5', { ownerId: 'mei', comments: [{ id: 'b', author: 'Sam', created: T(4), markdown: '**Blocked:** KAN-5 cannot ship until the vendor replies' }] });
    expect(waitingOn('mei', [own]).filter((r) => r.kind === 'blocker')).toEqual([]);
  });
});

describe('B2 · a picked owner replaces the mention', () => {
  it('owner Dana: the row is Dana\'s, not Mei\'s', () => {
    const i = issue('KAN-7', { overlay: { ...overlay(), owners: { n1: { accountId: 'dana', name: 'Dana', at: T(5) } } }, comments: [{ id: 'n1', author: 'Sam', created: T(4), markdown: '**Next:** @Mei to send the rate numbers', mentions: ['mei'] }] });
    expect(waitingOn('mei', [i])).toEqual([]);
    expect(waitingOn('dana', [i])).toHaveLength(1);
  });
});

describe('B3 · two due-date moves', () => {
  it('the scheduled-version note goes on the move that made it late', () => {
    const moved = { key: 'PAY-1', summary: 's', created: '2026-01-01T00:00:00.000Z', decisions: [], changelog: [
      { created: '2026-11-02T00:00:00.000Z', author: 'A', items: [{ field: 'duedate', from: '2026-12-10', to: '2026-12-20' }] },
      { created: '2026-11-03T00:00:00.000Z', author: 'A', items: [{ field: 'duedate', from: '2026-12-20', to: '2027-01-15' }] }] };
    const out = withScheduledSlips(issueChanges(moved, '2026-11-01T00:00:00.000Z', () => 'new'), [{ key: 'PAY-1', due: '2027-01-15', done: false }], { version: 8, effectiveDate: '2026-12-25' });
    expect(out.map((c) => c.text)).toEqual(['Due date moved from 10 Dec 2026 to 20 Dec 2026', 'Due date moved from 20 Dec 2026 to 15 Jan 2027 · after v8 takes effect 25 Dec 2026']);
  });
});

describe('B5 · decision labels', () => {
  it('"Decision:" and "Decide:" are stripped from PRD rows', async () => {
    jira.pages['1'] = { version: 3, versionAt: '2026-11-01T00:00:00.000Z', storage: '<a href="/browse/PAY-1">x</a>' };
    jira.issues['PAY-1'] = { key: 'PAY-1', fields: { summary: 's', created: '2026-01-01T00:00:00.000+0000', status: { id: '1' } } };
    jira.comments['PAY-1'] = [comment('c1', 'sam', 'Sam', 5, '**Decision:** ship behind a flag'), comment('c2', 'sam', 'Sam', 6, '**Decide:** keep v1 API')];
    const texts = (await prdState('1')).shown.map((c) => c.text);
    expect(texts.some((t) => /^Decisions?:|^Decide:/i.test(t))).toBe(false);
  });
});
