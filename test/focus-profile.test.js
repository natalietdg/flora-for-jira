// My focus took about 15 s on the dev site ("Reading the discussion…"). Each Jira call here takes 40 ms of real time,
// so wall time over 40 ms is the number of waves of calls the page waits through. Before round 12: 23 calls in about
// ten waves. After: the same 23 calls in about five.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';
import { sampleComments } from '../src/sample.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });

const DELAY = 40;
const ISSUES = 16; // the dev site: KAN-1 to KAN-16, seven of them forty-comment samples
beforeEach(() => {
  resetFake();
  jira.me = { accountId: 'nat', displayName: 'Natalie' };
  const thread = sampleComments('KAN-14');
  const issues = Array.from({ length: ISSUES }, (_, i) => {
    const key = `KAN-${i + 1}`;
    jira.comments[key] = i % 2 ? thread.map((c, n) => comment(`c${n}`, 'nat', 'Natalie', 4, c.text)) : [comment('c1', 'nat', 'Natalie', 4, 'plain note')];
    return { id: String(10000 + i), key, fields: { summary: i % 2 ? 'Retry failed payouts automatically' : 'Webhook retries', issuelinks: [], issuetype: { name: 'Task' }, status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: {} };
  });
  jira.search = () => issues;
  jira.delayMs = DELAY;
});

describe('My focus loads in a few waves', () => {
  it('counts the calls and the waves', async () => {
    const started = Date.now();
    await call('myFocus');
    const waves = Math.round((Date.now() - started) / DELAY);
    const reads = jira.calls.filter((c) => c.startsWith('GET')).length;
    if (process.env.WAVES) console.log(jira.calls.join('\n')); // each call with the wave it started in
    console.log(`myFocus · ${reads} GET calls · ${jira.calls.filter((c) => c.startsWith('read comments')).length} comment reads · ~${waves} waves`);
    expect(waves).toBeLessThanOrEqual(7);
  });
});
