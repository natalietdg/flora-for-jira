import { describe, expect, it } from 'vitest';
import { anchorHits, anchorMatches, answeredAt, changedList, prOf, statesOf } from '../src/states.js';

const c = (id, markdown, created, author = 'Mei') => ({ id, author, authorId: author, created, markdown });

describe('answeredAt', () => {
  it('is the newest Decided or Done, typed or tagged, and ignores plain comments', () => {
    const comments = [c('a', '**Done:** shipped', '2026-11-05T00:00:00Z'), c('b', 'just chatting', '2026-11-09T00:00:00Z'), c('d', 'we go with 3', '2026-11-07T00:00:00Z')];
    expect(answeredAt(comments, { tags: { d: { label: 'decided', by: 'Sam' } }, settles: {} })).toBe('2026-11-07T00:00:00Z');
    expect(answeredAt([c('b', 'just chatting', '2026-11-09T00:00:00Z')], null)).toBeNull();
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
    expect(anchorMatches('services/payouts/retry/*', 'in services/payouts/retry/client.ts')).toBe(true);
  });
  it('reads a PR or commit named in the comment as the evidence', () => {
    expect(prOf('see https://github.com/a/b/pull/231.')).toEqual({ label: 'PR #231', url: 'https://github.com/a/b/pull/231' });
    expect(prOf('PR #240 merged')).toEqual({ label: 'PR #240', url: null });
    expect(prOf('no reference')).toBeNull();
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
    expect(shown.map((i) => i.id)).toEqual(['r', 'a1', 'a2', 'p', 'f']);
    expect(more).toBe(1);
  });
});
