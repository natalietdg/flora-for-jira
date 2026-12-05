import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const change = { evidence: 'PR #237 sets MAX_RETRIES', url: 'https://github.com/acme/payouts/pull/237', upTo: '2026-12-04T03:10:00.000Z' };

beforeEach(() => { resetFake(); jira.keepPosts = true; jira.me = { accountId: 'nat', displayName: 'Natalie' }; jira.issues['KAN-23'] = { key: 'KAN-23', fields: { summary: 'Retry failed payouts automatically', issuelinks: [] } }; });

describe('round 35 · Doesn\'t hold posts the new decision and replaces the old one', () => {
  it('posts "Decided:" as a comment, then marks the old decision replaced by it, with the change that broke it', async () => {
    const { overlay, error } = await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries, PR #237 measured fewer stuck payouts', ...change });
    expect(error).toBeUndefined();
    expect(jira.posts).toHaveLength(1);
    expect(jira.posts[0].key).toBe('KAN-23');
    expect(jira.posts[0].body.content[0].content[0]).toMatchObject({ text: 'Decided:', marks: [{ type: 'strong' }] });
    expect(jira.posts[0].body.content[0].content[1].text).toBe(' 6 retries, PR #237 measured fewer stuck payouts');
    expect(overlay.supersededBy.c5).toMatchObject({ key: 'KAN-23', by: 'Natalie', doesntHold: change });
    expect(overlay.supersededBy.c5.commentId).toBeTruthy();
  });
  it('refuses an empty decision and posts nothing', async () => {
    const { error } = await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided:   ', ...change });
    expect(error).toMatch(/what was decided instead/);
    expect(jira.posts).toHaveLength(0);
  });
  it('drops a non-https link from the change', async () => {
    const { overlay } = await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries', ...change, url: 'javascript:alert(1)' });
    expect(overlay.supersededBy.c5.doesntHold.url).toBeNull();
  });
});
