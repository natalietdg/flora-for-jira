import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });

beforeEach(() => { resetFake(); jira.me = { accountId: 'nat', displayName: 'Natalie' }; jira.issues['KAN-23'] = { key: 'KAN-23', fields: { summary: 'Retry failed payouts automatically', issuelinks: [] } }; });

describe('round 34 · a decision keeps its trail of Still holds answers', () => {
  it('a second answer keeps the first, with what each one answered and its link', async () => {
    await call('stillHolds', { issueKey: 'KAN-23', decidedId: 'c5', upTo: '2026-12-04T02:34:00.000Z', evidence: 'PR #236 changed MAX_RETRIES', url: 'https://github.com/acme/payouts/pull/236' });
    const { overlay } = await call('stillHolds', { issueKey: 'KAN-23', decidedId: 'c5', upTo: '2026-12-04T03:10:00.000Z', evidence: 'PR #237 changed MAX_RETRIES', url: null });
    const held = overlay.stillHolds.c5;
    expect(held).toMatchObject({ by: 'Natalie', evidence: 'PR #237 changed MAX_RETRIES', url: null });
    expect(held.history).toHaveLength(1);
    expect(held.history[0]).toMatchObject({ evidence: 'PR #236 changed MAX_RETRIES', url: 'https://github.com/acme/payouts/pull/236', upTo: '2026-12-04T02:34:00.000Z' });
    expect(held.history[0].history).toBeUndefined(); // stored flat, not nested
  });
  it('an answer saved before trails began becomes the first step; a non-https link is dropped', async () => {
    const { overlay: first } = await call('stillHolds', { issueKey: 'KAN-23', decidedId: 'c5', upTo: '2026-12-04T02:34:00.000Z' });
    expect(first.stillHolds.c5).toMatchObject({ evidence: '', history: [] });
    const { overlay } = await call('stillHolds', { issueKey: 'KAN-23', decidedId: 'c5', upTo: '2026-12-04T03:10:00.000Z', evidence: 'x', url: 'javascript:alert(1)' });
    expect(overlay.stillHolds.c5.url).toBeNull();
    expect(overlay.stillHolds.c5.history).toHaveLength(1);
  });
});
