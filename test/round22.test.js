// Rounds 21 and 22 (Flora): Spec said parsing, the /decided usage line, and anchor hits on other issues in the panel.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const { clauseOf, decidedUsage, decisionAnchorHits, projectAnchorHits, withoutClauses } = await import('../src/states.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'mei', displayName: 'Mei' }; });

describe('Spec said (round 21, Daniel and Jun)', () => {
  it('starts a clause after a middot', () => {
    expect(clauseOf('max 3 retries · Spec said: 5 retries per call', 'spec said')).toBe('5 retries per call');
  });
  it('ends at a single line break, so the next line stays out of it', () => {
    const text = 'max 3 retries. Spec said: 5 retries per call\nRecorded from Slack by Mei.';
    expect(clauseOf(text, 'spec said')).toBe('5 retries per call');
    expect(withoutClauses(text)).toBe('max 3 retries.\nRecorded from Slack by Mei.');
  });
  it('Because still runs across a single line break', () => {
    expect(clauseOf('max 3. Because: the partner\nallows 10 a second.', 'because')).toBe('the partner\nallows 10 a second');
  });
});

describe('the /decided usage names Spec said everywhere (round 21, Aisha)', () => {
  it('one line for Slack and the Channels footer', () => {
    expect(decidedUsage('PAY-412')).toBe('/decided PAY-412 what was decided. Because: why. Not taken: the other option. Spec said: the old words it replaces.');
  });
});

describe('the panel sees anchor hits on other issues (round 22, bug 2)', () => {
  const decision = { id: 'c4', issueKey: 'PAY-412', created: '2026-11-04T10:05:00.000Z' };
  const thread = [{ id: 'c10', author: 'Priya', created: '2026-11-15T22:40:00.000Z', markdown: 'PR #231 sets MAX_RETRIES=5' }];
  const elsewhere = [{ key: 'INC-88', commentId: 'i1', anchors: ['MAX_RETRIES'], pr: { label: 'PR #236', url: null }, by: 'Priya', at: '2026-11-17T03:10:00.000Z' }];

  it('merges thread and other-issue hits, oldest first, so the latest is the one My focus shows', () => {
    const hits = decisionAnchorHits(decision, ['MAX_RETRIES'], thread, elsewhere);
    expect(hits.map((h) => h.key ?? h.commentId)).toEqual(['c10', 'INC-88']);
  });
  it('a Still holds up to the latest hit clears both, here and in the project-wide rule My focus uses', () => {
    const holds = { upTo: '2026-11-17T03:10:00.000Z' };
    expect(decisionAnchorHits(decision, ['MAX_RETRIES'], thread, elsewhere, holds)).toEqual([]);
    const issues = [{ key: 'INC-88', comments: [{ id: 'i1', author: 'Priya', created: holds.upTo, markdown: 'PR #236 raises MAX_RETRIES' }] }];
    expect(projectAnchorHits(decision, ['MAX_RETRIES'], issues, holds)).toEqual([]);
    expect(projectAnchorHits(decision, ['MAX_RETRIES'], issues, { upTo: '2026-11-15T22:40:00.000Z' })).toHaveLength(1); // the old upTo left it
  });
  it('an other-issue hit for an anchor since removed no longer counts', () => {
    expect(decisionAnchorHits(decision, ['retry/*'], [], elsewhere)).toEqual([]);
  });
  it('anchorsElsewhere returns each decision\'s hits on other issues in the project', async () => {
    jira.comments['PAY-412'] = [comment('c4', 'arjun', 'Arjun', 4, '**Decided:** max 3 retries')];
    jira.properties['PAY-412/petal-overlay'] = { anchors: { c4: { items: ['MAX_RETRIES'], by: 'Arjun', at: '2026-11-04T10:13:00.000Z' } } };
    jira.comments['INC-88'] = [comment('i1', 'priya', 'Priya', 17, 'Hotfix PR #236 raises MAX_RETRIES to 4')];
    jira.search = (jql) => (/comment ~ "MAX_RETRIES"/.test(jql) ? [{ key: 'INC-88' }, { key: 'PAY-412' }] : []);
    const { hits } = await call('anchorsElsewhere', { issueKey: 'PAY-412' });
    expect(Object.keys(hits)).toEqual(['c4']);
    expect(hits.c4).toMatchObject([{ key: 'INC-88', commentId: 'i1', anchors: ['MAX_RETRIES'], pr: { label: 'PR #236' } }]);
  });
});
