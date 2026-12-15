// My focus took about 15 s on the dev site ("Reading the discussion…"). Each Jira call here takes 40 ms of real time,
// so wall time over 40 ms is the number of waves of calls the page waits through. Before round 12: 23 calls in about
// ten waves. After: the same 23 calls in about five. Round 13: the full read in 3 waves (4 before, by the @n stamps),
// and the first paint in 3 waves on 8 comment reads and 15 calls.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';
import { sampleComments } from '../src/sample.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
// Fake timers: each 40 ms wait ends in order whatever else the machine is running, so the wave count never flakes (AUDIT #23).
const call = async (functionKey, payload = {}) => {
  let done = false;
  const result = handler({ call: { functionKey, payload }, context: {} }).finally(() => { done = true; });
  while (!done) await vi.advanceTimersByTimeAsync(1);
  return result;
};

const DELAY = 40;
// The wave each call started in, from the fake's @n stamp: steadier than wall time when other test files run beside it.
const wavesOf = (calls) => 1 + Math.max(...calls.map((c) => Number(/@(\d+)$/.exec(c)?.[1] ?? 0)));
const ISSUES = 16; // the dev site: KAN-1 to KAN-16, seven of them forty-comment samples
afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  resetFake();
  jira.me = { accountId: 'nat', displayName: 'Natalie' };
  const thread = sampleComments('KAN-14');
  // Even rows are not sample issues, so each counts; odd rows are copies of the sample thread.
  const issues = Array.from({ length: ISSUES }, (_, i) => {
    const key = `KAN-${i + 1}`;
    jira.comments[key] = i % 2 ? thread.map((c, n) => comment(`c${n}`, 'nat', 'Natalie', 4, c.text)) : [comment('c1', 'nat', 'Natalie', 4, 'plain note')];
    return { id: String(10000 + i), key, fields: { summary: i % 2 ? 'Retry failed payouts automatically' : `Ledger export ${i}`, issuelinks: [], issuetype: { name: 'Task' }, status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: {} };
  });
  jira.search = () => issues;
  jira.delayMs = DELAY;
});

describe('My focus loads in a few waves', () => {
  it('counts the calls and the waves', async () => {
    await call('myFocus');
    const waves = wavesOf(jira.calls);
    const reads = jira.calls.filter((c) => c.startsWith('GET')).length;
    if (process.env.WAVES) console.log(jira.calls.join('\n')); // each call with the wave it started in
    console.log(`myFocus · ${reads} GET calls · ${jira.calls.filter((c) => c.startsWith('read comments')).length} comment reads · ~${waves} waves`);
    expect(waves).toBeLessThanOrEqual(4);
  });
  // Round 13: still 10 to 12 s live. The first call reads only the issues the page shows first and says how many wait;
  // the page paints, then asks for the rest.
  it('the first paint reads the first rows only, in fewer waves', async () => {
    const first = await call('myFocus', { first: true });
    const waves = wavesOf(jira.calls);
    const reads = jira.calls.filter((c) => c.startsWith('read comments')).length;
    if (process.env.WAVES) console.log(jira.calls.join('\n'));
    console.log(`myFocus first paint · ${jira.calls.filter((c) => c.startsWith('GET')).length} GET calls · ${reads} comment reads · ~${waves} waves · ${first.pending} issues after paint`);
    const OLDER_SAMPLE_COPIES = 7; // 8 sample copies, only the newest kept (round 39)
    expect(first.pending).toBe(ISSUES - OLDER_SAMPLE_COPIES - 8); // the same issues are yours and watched here: each counts once
    expect(reads).toBeLessThanOrEqual(8);
    expect(waves).toBeLessThanOrEqual(3);
  });
});
