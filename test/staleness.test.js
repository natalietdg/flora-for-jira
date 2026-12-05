import { describe, expect, it } from 'vitest';
import { anchorHits, anchorMatches, answersOf, changedList, historyLine, prOf, quietFollowup, registerCover, registerFileName, rootBlockers, statesOf } from '../src/states.js';

const c = (id, markdown, created, author = 'Mei') => ({ id, author, authorId: author, created, markdown });

describe('answersOf', () => {
  it('lists each Decided or Done, typed or tagged, with its date and text; plain comments are not answers', () => {
    const comments = [c('a', '**Done:** shipped', '2026-11-05T00:00:00Z'), c('b', 'just chatting', '2026-11-09T00:00:00Z'), c('d', 'we go with 3', '2026-11-07T00:00:00Z')];
    expect(answersOf(comments, { tags: { d: { label: 'decided', by: 'Sam' } }, settles: {} }).map((a) => a.at)).toEqual(['2026-11-07T00:00:00Z', '2026-11-05T00:00:00Z']);
    expect(answersOf([c('b', 'just chatting', '2026-11-09T00:00:00Z')], null)).toEqual([]);
  });
});

describe('superseded decisions', () => {
  it('leave the decided list and keep what replaced them', () => {
    const s = statesOf([c('a', '**Decided:** one budget', '2026-11-04T00:00:00Z'), c('b', '**Decided:** split budgets', '2026-11-08T00:00:00Z')], { tags: {}, settles: {}, supersededBy: { a: { key: 'PAY-412', commentId: 'b', by: 'Mei', at: '2026-11-08T01:00:00Z' } } });
    expect(s.decided.map((d) => d.id)).toEqual(['b']);
    expect(s.superseded.map((d) => [d.id, d.supersededBy.key])).toEqual([['a', 'PAY-412']]);
  });
});

describe('anchors', () => {
  const decision = { id: 'd', created: '2026-11-04T00:00:00Z' };
  const thread = [
    c('d', '**Decided:** max 3 retries, MAX_RETRIES stays 3', '2026-11-04T00:00:00Z'),
    c('x', 'Before: MAX_RETRIES was 2', '2026-11-03T00:00:00Z'),
    c('y', 'Hotfix https://github.com/acme/payouts/pull/231 sets MAX_RETRIES=5', '2026-11-15T00:00:00Z', 'Arjun'),
    c('z', 'Touched services/payouts/retry/client.ts in PR #240', '2026-11-16T00:00:00Z', 'Sam'),
  ];
  it('matches exact text and * globs, case as written', () => {
    expect(anchorMatches('MAX_RETRIES', 'set MAX_RETRIES=5')).toBe(true);
    expect(anchorMatches('MAX_RETRIES', 'max retries')).toBe(false);
    expect(anchorMatches('MAX_RETRIES', 'MAX_RETRIES_WEBHOOK=2')).toBe(false);
    expect(anchorMatches('retry', 'retrying the queue')).toBe(false);
    expect(anchorMatches('services/payouts/retry/*', 'in services/payouts/retry/client.ts')).toBe(true);
  });
  it('reads a PR or commit named in the comment as the evidence', () => {
    expect(prOf('see https://github.com/a/b/pull/231.')).toEqual({ label: 'PR #231', url: 'https://github.com/a/b/pull/231' });
    expect(prOf('PR #240 merged')).toEqual({ label: 'PR #240', url: null });
    expect(prOf('no reference')).toBeNull();
    expect(prOf('fixed in #44')).toBeNull();
  });
  it('flags only comments after the decision, and Still holds clears up to its date', () => {
    const hits = anchorHits(decision, ['MAX_RETRIES', 'services/payouts/retry/*'], thread);
    expect(hits.map((h) => [h.commentId, h.anchors, h.pr?.label])).toEqual([['y', ['MAX_RETRIES'], 'PR #231'], ['z', ['services/payouts/retry/*'], 'PR #240']]);
    expect(anchorHits(decision, ['MAX_RETRIES', 'services/payouts/retry/*'], thread, { upTo: '2026-11-15T00:00:00Z' }).map((h) => h.commentId)).toEqual(['z']);
    expect(anchorHits(decision, [], thread)).toEqual([]);
  });
});

describe('changedList', () => {
  const item = (id, kind, at) => ({ id, kind, at });
  it('orders by kind then age, shows five, counts the rest, and drops cleared items', () => {
    const items = [item('f', 'followup', '2026-10-01'), item('p', 'page', '2026-11-01'), item('a2', 'anchor', '2026-11-10'), item('a1', 'anchor', '2026-11-02'), item('r', 'review', '2026-11-12'), item('f2', 'followup', '2026-10-02'), item('x', 'review', '2026-11-13')];
    const { shown, more } = changedList(items, { x: '2026-11-18' });
    expect(shown.map((i) => i.id)).toEqual(['a1', 'a2', 'r', 'p', 'f']); // round 31: Anchor changed leads
    expect(more).toBe(1);
  });
});

describe('rootBlockers', () => {
  it('collapses a chain into its root and lists the issues it holds, nearest first', () => {
    const rows = [{ key: 'PAY-433', blockedBy: ['PAY-412'] }, { key: 'PAY-418', blockedBy: ['PAY-412'] }, { key: 'PAY-412', blockedBy: ['PAY-431'] }, { key: 'RISK-77', blockedBy: [] }, { key: 'LEDG-203', blockedBy: ['RISK-77'] }];
    expect(rootBlockers(rows)).toEqual([{ key: 'PAY-431', holding: ['PAY-412', 'PAY-433', 'PAY-418'] }]);
    expect(rootBlockers(rows, 1).map((r) => r.key)).toEqual(['PAY-431', 'RISK-77']);
  });
  it('survives a loop', () => {
    expect(rootBlockers([{ key: 'A-1', blockedBy: ['B-1'] }, { key: 'B-1', blockedBy: ['A-1'] }])).toEqual([]);
  });
});

describe('quietFollowup', () => {
  const now = Date.parse('2026-11-18T00:00:00Z');
  const next = { created: '2026-10-20T00:00:00Z' };
  it('counts an Incident or Bug, or a Task linked to an incident, quiet for 14 days', () => {
    expect(quietFollowup({ type: 'Incident', next, comments: [], now })).toEqual({ quietDays: 29 });
    expect(quietFollowup({ type: 'Task', linkedIncident: true, next, comments: [], now })).not.toBeNull();
    expect(quietFollowup({ type: 'Task', linkedIncident: false, next, comments: [], now })).toBeNull();
    expect(quietFollowup({ type: 'Story', next, comments: [], now })).toBeNull();
  });
  it('ignores bot and app comments when measuring silence; a person breaks it', () => {
    expect(quietFollowup({ type: 'Bug', next, comments: [c('b', 'automated reminder', '2026-11-17T00:00:00Z', 'bot')].map((x) => ({ ...x, authorType: 'app' })), now })).not.toBeNull();
    expect(quietFollowup({ type: 'Bug', next, comments: [c('p', 'on it', '2026-11-17T00:00:00Z')], now })).toBeNull();
  });
});

describe('register file and history', () => {
  it('names the period in the file and states range, time, who, rows and hash on the cover line', () => {
    expect(registerFileName({ from: '2026-07-01', to: '2026-09-30', today: '2026-11-18' })).toBe('flora-decisions_2026-07-01_to_2026-09-30.csv');
    expect(registerFileName({ today: '2026-11-18' })).toBe('flora-decisions_start_to_2026-11-18.csv');
    expect(registerCover({ from: '2026-07-01', to: '2026-09-30', generatedAt: '2026-11-18T08:00:00Z', by: 'Mei', rows: 1, sha256: 'abc' }))
      .toBe('# Flora decision register · range 2026-07-01 to 2026-09-30 · generated 2026-11-18T08:00:00Z · by Mei · 1 row · sha256 of the rows below abc');
  });
  it('writes one line per edit with who, when, old and new', () => {
    expect(historyLine({ field: 'Source', by: 'Mei', at: '2026-11-18T08:00:00Z', old: 'https://a', new: 'https://b' })).toBe('Source · Mei · 2026-11-18 08:00 · https://a → https://b');
    expect(historyLine({ field: 'Affects', by: 'Mei', at: '2026-11-18T08:00:00Z', old: [], new: ['PAY-431'] })).toBe('Affects · Mei · 2026-11-18 08:00 · none → PAY-431');
  });
});

describe('anchor hits only when the value changes (2026-12-05)', () => {
  const later = (markdown) => [c('k', markdown, '2026-12-01T00:00:00Z', 'Priya')];
  const decided = (text) => ({ id: 'd', created: '2026-11-04T00:00:00Z', text });
  it('a comment setting the value the decision already states is no hit', () => {
    expect(anchorHits(decided('Max 6 retries, then dead-letter'), ['MAX_RETRIES'], later('PR #237 sets MAX_RETRIES=6'))).toEqual([]);
    expect(anchorHits(decided('MAX_RETRIES=6 for payouts'), ['MAX_RETRIES'], later('PR #237 sets MAX_RETRIES to 6'))).toEqual([]);
    expect(anchorHits(decided('Retry 6 times'), ['MAX_RETRIES'], later('MAX_RETRIES = 6 in prod'))).toEqual([]);
  });
  it('a comment setting a different value is a hit', () => {
    expect(anchorHits(decided('Max 3 retries'), ['MAX_RETRIES'], later('PR #237 sets MAX_RETRIES=6')).map((h) => h.anchors)).toEqual([['MAX_RETRIES']]);
  });
  it('no value on either side keeps the hit', () => {
    expect(anchorHits(decided('Max 6 retries'), ['MAX_RETRIES'], later('PR #237 raises MAX_RETRIES'))).toHaveLength(1);
    expect(anchorHits(decided('Keep retries bounded'), ['MAX_RETRIES'], later('PR #237 sets MAX_RETRIES=6'))).toHaveLength(1);
  });
  it('the option not taken is not a value the decision states (live: KAN-33)', () => {
    expect(anchorHits(decided('max 3 retries, exponential backoff starting at 2s. Not taken: 5 retries, and a separate webhook budget.'), ['MAX_RETRIES'], later('PR #238 sets MAX_RETRIES=3'))).toEqual([]);
    expect(anchorHits(decided('max 3 retries. Not taken: 5 retries.'), ['MAX_RETRIES'], later('PR #239 sets MAX_RETRIES=5'))).toHaveLength(1);
  });
  it('a decision naming two values for the anchor keeps the hit', () => {
    expect(anchorHits(decided('Raise retries from 3 to 6'), ['MAX_RETRIES'], later('MAX_RETRIES=3'))).toHaveLength(1);
  });
});
