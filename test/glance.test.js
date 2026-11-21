// Round 10: the issue glance carries the hero line, so the next step shows without opening the panel.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { glanceStatusOf } = await import('../src/index.js');
const { glanceStatus } = await import('../src/states.js');

beforeEach(resetFake);

describe('issue glance', () => {
  it('the lozenge says what the next step waits on, in a few words; round 11 moved the step itself into the glance view', () => {
    expect(glanceStatus({ next: 'roll the flag to 10% once PAY-431 merges', blockers: ['PAY-431'] })).toEqual({ type: 'lozenge', value: { label: 'Blocked by PAY-431', type: 'inprogress' } });
    expect(glanceStatus({ next: 'ship it.', blockers: [] })).toEqual({ type: 'lozenge', value: { label: 'Ready', type: 'inprogress' } });
    expect(glanceStatus({ next: '', blockers: [] }).value).toEqual({ label: 'Not set', type: 'default' });
  });
  it('the glance handler reads the index and the unfinished "is blocked by" links in one call', async () => {
    jira.issues['PAY-412'] = { key: 'PAY-412', fields: { issuelinks: [
      { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'PAY-431', fields: { status: { statusCategory: { key: 'indeterminate' } } } } },
      { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'PAY-400', fields: { status: { statusCategory: { key: 'done' } } } } },
    ] }, properties: { 'flora-states': { next: 'roll the flag to 10%' } } };
    expect(await glanceStatusOf({ extension: { issue: { key: 'PAY-412' } } })).toEqual({ status: { type: 'lozenge', value: { label: 'Blocked by PAY-431', type: 'inprogress' } } });
  });
});
