// Round 38d: a decision row reads the decision only, never its Because, Not taken or Spec said clause.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, prdState } = await import('../src/index.js');
const { sampleComments } = await import('../src/sample.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const NAT = { accountId: 'nat', displayName: 'Natalie' };
const CLAUSES = /Because|Not taken|Spec said/;
beforeEach(() => { resetFake(); jira.me = NAT; });

describe('the seeded spec page rows', () => {
  it('show the decision alone, as JUDGES step 2 quotes it', async () => {
    jira.keepPosts = true;
    jira.spaces = { recent: ['7'], writable: ['7'] };
    let made = { more: true };
    for (let n = 0; n < 10 && made.more; n += 1) made = await call('seedSample', { projectKey: 'KAN' });
    const pageId = Object.keys(jira.pages)[0];
    expect(pageId).toBeDefined();
    const state = await prdState(pageId);
    const decisions = state.shown.filter((c) => c.kind === 'decision');
    expect(decisions.map((c) => c.decision ?? c.text)).toEqual([
      'Max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget',
      'Start production at 10%',
    ]);
    expect(decisions[0]).toMatchObject({ specWhere: 'page says', specSaid: 'Failed payouts retry up to 5 times with backoff' });
    for (const c of decisions) expect(c.text).not.toMatch(CLAUSES);
  });
});

describe('Changed under you rows', () => {
  it('quote the decision alone on the Anchor changed and Needs review rows', async () => {
    const decided = sampleComments('KAN-14')[5].text; // the seed's first Decided, with all three clauses
    jira.comments['KAN-15'] = [comment('c5', 'nat', 'Natalie', 4, decided), comment('c40', 'bob', 'Bob', 6, 'PR #236 raises MAX_RETRIES to 4')];
    jira.comments['KAN-14'] = [comment('c1', 'nat', 'Natalie', 2, 'plain')];
    const overlay = { touches: { c5: { keys: ['KAN-14'] } }, anchors: { c5: { items: ['MAX_RETRIES'] } } };
    const issue = (key, props = {}) => ({ key, fields: { summary: key, issuelinks: [] }, properties: props });
    jira.search = (jql) => (/floraTouches/.test(jql) ? [issue('KAN-15', { 'petal-overlay': overlay })] : /statusCategory != Done/.test(jql) ? [issue('KAN-14'), issue('KAN-15', { 'petal-overlay': overlay })] : []);
    const { changed } = await call('myFocus');
    const text = Object.fromEntries(changed.items.map((i) => [i.kind, i.text]));
    expect(text.anchor).toBe('max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget');
    expect(text.review).toBe('KAN-15 decided: max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget');
  });
});
