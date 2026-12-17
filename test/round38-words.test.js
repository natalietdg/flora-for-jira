// Round 38b: the channel line for a Still holds uses the panel's verb, so a reader never sees two names for one act.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetch, jira, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => {
  resetFake();
  jira.me = { accountId: 'priya', displayName: 'Priya' };
  secrets.channels = { slackUrl: 'https://hooks.slack.com/x', siteUrl: 'https://x.atlassian.net' };
});

describe('Still holds on a Needs review row', () => {
  it('says whose issue still holds after which decision, not "unaffected"', async () => {
    await call('review', { issueKey: 'PAY-512', dependentKey: 'PAY-431', sourceId: 'c4', reason: '' });
    const bodies = fetch.mock.calls.map(([, init]) => String(init.body));
    expect(bodies.join('\n')).toContain('Priya says it still holds after the decision on PAY-512');
    expect(bodies.join('\n')).not.toMatch(/unaffected/i);
  });
});
