import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, resetFake } from './fake-forge.js';
import { adfToMarkdown } from '../src/adf.js';
import { clauseOf, ownState, statesOf } from '../src/states.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const change = { evidence: 'PR #237 sets MAX_RETRIES', url: 'https://github.com/acme/payouts/pull/237', upTo: '2026-11-04T09:30:00.000Z' };
const adf = (t) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const decided = (t) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Decided:', marks: [{ type: 'strong' }] }, { type: 'text', text: ` ${t}` }] }] });
const pick = { by: 'Natalie', at: '2026-11-04T08:01:00.000Z' };

beforeEach(() => {
  resetFake(); jira.keepPosts = true; jira.me = { accountId: 'nat', displayName: 'Natalie' };
  jira.issues['KAN-23'] = { key: 'KAN-23', fields: { summary: 'Retry failed payouts', issuelinks: [] } };
  jira.comments['KAN-23'] = [
    { id: 'c5', author: { accountId: 'nat', displayName: 'Natalie', accountType: 'atlassian' }, created: '2026-11-04T08:00:00.000Z', body: decided('max 3 retries. Because: the partner allows 10 a second.') },
    { id: 'c6', author: { accountId: 'mei', displayName: 'Mei', accountType: 'atlassian' }, created: '2026-11-04T08:30:00.000Z', body: adf('PR #237 sets MAX_RETRIES=6') },
  ];
  jira.properties['KAN-23/petal-overlay'] = { tags: {}, settles: {}, reviews: {}, sources: {}, stillHolds: {}, supersededBy: {}, history: {},
    owners: { c5: { accountId: 'nat', name: 'Natalie', ...pick } }, touches: { c5: { keys: ['KAN-24'], pages: [], ...pick } }, anchors: { c5: { items: ['MAX_RETRIES'], ...pick } } };
});

describe('round 37 · Doesn\'t hold keeps the new decision watched and says what it replaces', () => {
  it('the new decision inherits the old one\'s anchors, owner and affects, with a history entry each', async () => {
    const { overlay, error } = await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries', ...change });
    expect(error).toBeUndefined();
    const newId = overlay.supersededBy.c5.commentId;
    expect(newId).toBe('p1');
    expect(overlay.anchors[newId]).toMatchObject({ items: ['MAX_RETRIES'], by: 'Natalie' });
    expect(overlay.owners[newId]).toMatchObject({ accountId: 'nat', name: 'Natalie' });
    expect(overlay.touches[newId]).toMatchObject({ keys: ['KAN-24'] });
    expect(overlay.history[newId].map((h) => h.field)).toEqual(['Anchors', 'Owner', 'Affects']);
    // Saved in the same write as the supersede, and the index still counts the issue as anchored.
    expect(jira.properties['KAN-23/petal-overlay'].anchors[newId].items).toEqual(['MAX_RETRIES']);
    expect(jira.properties['KAN-23/flora-states']).toMatchObject({ decided: 1, anchored: 1 });
  });

  it('inherits nothing when the old decision watched nothing', async () => {
    jira.properties['KAN-23/petal-overlay'] = { tags: {}, settles: {}, supersededBy: {}, history: {} };
    const { overlay } = await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries', ...change });
    const newId = overlay.supersededBy.c5.commentId;
    expect(overlay.anchors[newId]).toBeUndefined();
    expect(overlay.owners[newId]).toBeUndefined();
    expect(overlay.history[newId]).toBeUndefined();
  });

  it('the posted comment says what it replaces and links the change', async () => {
    await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries', ...change });
    const [first, second] = jira.posts[0].body.content;
    expect(first.content[0]).toMatchObject({ text: 'Decided:', marks: [{ type: 'strong' }] });
    expect(first.content[1].text).toBe(' 6 retries');
    expect(second.content[0].text).toBe('Replaces: max 3 retries · after PR #237 sets MAX_RETRIES ');
    expect(second.content[1]).toMatchObject({ text: change.url, marks: [{ type: 'link', attrs: { href: change.url } }] });
  });

  it('a non-https change gets no link, and no change says only what it replaces', async () => {
    await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries', ...change, url: 'javascript:alert(1)' });
    expect(jira.posts[0].body.content[1].content).toEqual([{ type: 'text', text: 'Replaces: max 3 retries · after PR #237 sets MAX_RETRIES' }]);
    await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 7 retries', evidence: '', url: null, upTo: null });
    expect(jira.posts[1].body.content[1].content[0].text).toBe('Replaces: max 3 retries');
  });

  it('Flora reads the posted comment as one Decided whose text is only the new decision', async () => {
    await call('replaceDecision', { issueKey: 'KAN-23', decidedId: 'c5', text: 'Decided: 6 retries. Because: PR #237 measured fewer stuck payouts', ...change });
    const markdown = adfToMarkdown(jira.posts[0].body);
    expect(markdown).toContain('Replaces: max 3 retries');
    expect(ownState(markdown)).toEqual({ state: 'decided', text: '6 retries. Because: PR #237 measured fewer stuck payouts' });
    expect(clauseOf(ownState(markdown).text, 'because')).toBe('PR #237 measured fewer stuck payouts');
    const d = await call('discussion', { issueKey: 'KAN-23' });
    const states = statesOf(d.comments, d.overlay);
    expect(states.decided.map((x) => [x.id, x.text])).toEqual([['p1', '6 retries. Because: PR #237 measured fewer stuck payouts']]);
    expect(states.superseded.map((x) => x.id)).toEqual(['c5']);
  });

  it('a "Replaces:" paragraph only drops from a Decided, never from other states', () => {
    expect(ownState('**Next:** ship it\n\nReplaces: the old plan').text).toBe('ship it\n\nReplaces: the old plan');
  });
});
