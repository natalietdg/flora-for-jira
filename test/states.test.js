import { describe, expect, it } from 'vitest';
import { decisionFor, latestDecision, needsReview, ownState, statesOf, stripLine } from '../src/states.js';
import { adfToMarkdown, labelParagraph } from '../src/adf.js';

const c = (id, markdown, author = 'Mei') => ({ id, author, authorId: author, created: '2026-11-04T09:00:00.000Z', markdown });

describe('ownState', () => {
  it('reads the bold label a comment opens with, in any of its spellings', () => {
    expect(ownState('**Decided:** max 3 retries')).toEqual({ state: 'decided', text: 'max 3 retries' });
    expect(ownState('**Open question** do webhooks share the budget?')).toEqual({ state: 'open', text: 'do webhooks share the budget?' });
    expect(ownState('**Blocker:** PAY-398')).toEqual({ state: 'blocked', text: 'PAY-398' });
  });
  it('leaves an unlabelled comment alone', () => {
    expect(ownState('Proposing we cap at 5 retries')).toEqual({ state: null, text: 'Proposing we cap at 5 retries' });
    expect(ownState('Not **decided** yet')).toEqual({ state: null, text: 'Not **decided** yet' });
  });
});

describe('statesOf', () => {
  const comments = [
    c('1', 'Proposing we cap at 5 retries, thoughts?'),
    c('2', '**Open:** do webhook retries share this budget?', 'Dana'),
    c('3', '**Decided:** going with 3, exponential backoff'),
    c('4', '**Blocked:** on PAY-398', 'Sam'),
    c('5', '**Next:** ship behind flag payout-retry'),
    c('6', 'When do we roll prod?', 'Sam'),
  ];

  it('groups by state, keeps one Next, and counts the unmarked', () => {
    const s = statesOf(comments);
    expect(s.open.map((x) => x.id)).toEqual(['2']);
    expect(s.blocked.map((x) => x.id)).toEqual(['4']);
    expect(s.decided.map((x) => x.id)).toEqual(['3']);
    expect(s.next?.id).toBe('5');
    expect(s.unmarked).toBe(2);
    expect(stripLine(s)).toBe('1 decided · 1 open · 1 blocked · Next: ship behind flag payout-retry');
  });

  it('lets a reviewer tag fill in, never override, an author label', () => {
    const overlay = { tags: { 6: { label: 'open', by: 'Arjun', at: 'x' }, 3: { label: 'done', by: 'Arjun', at: 'x' } }, settles: {} };
    const s = statesOf(comments, overlay);
    expect(s.open.map((x) => [x.id, x.taggedBy])).toEqual([['2', null], ['6', 'Arjun']]);
    expect(s.decided.map((x) => x.id)).toEqual(['3']);
  });

  it('an explicit pick moves the open question under its decision', () => {
    const s = statesOf(comments, { tags: {}, settles: { 3: '2' } });
    expect(s.open).toEqual([]);
    expect(s.decided[0].settles?.id).toBe('2');
  });

  it('says so when nothing is marked', () => {
    expect(stripLine(statesOf([c('1', 'hi'), c('2', 'there')]))).toBe('2 comments, none marked yet');
  });
});

describe('adf', () => {
  const doc = { version: 1, type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Decided:', marks: [{ type: 'strong' }] }, { type: 'text', text: ' max 3 retries' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'backoff' }] }] }] },
  ] };
  it('keeps bold as ** so the label parser sees it', () => {
    expect(adfToMarkdown(doc)).toBe('**Decided:** max 3 retries\n\n- backoff');
  });
  it('prepends a label paragraph, replacing one that is already there', () => {
    const plain = { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'going with 3' }] }] };
    expect(adfToMarkdown(labelParagraph('Decided', plain))).toBe('**Decided:** going with 3');
    expect(adfToMarkdown(labelParagraph('Done', labelParagraph('Decided', plain)))).toBe('**Done:** going with 3');
  });
});

describe('stale dependents', () => {
  const decision = { id: 'd1', created: '2026-11-04T10:00:00.000Z' };
  it('needs review when the decision is newer than the dependent\'s last update', () => {
    expect(needsReview(decision, { updated: '2026-11-03T00:00:00.000Z' }, undefined)).toBe(true);
    expect(needsReview(decision, { updated: '2026-11-06T00:00:00.000Z' }, undefined)).toBe(false);
  });
  it('is cleared by a confirmation for that decision, not an older one', () => {
    expect(needsReview(decision, { updated: '2026-11-03T00:00:00.000Z' }, { sourceId: 'd1' })).toBe(false);
    expect(needsReview(decision, { updated: '2026-11-03T00:00:00.000Z' }, { sourceId: 'd0' })).toBe(true);
  });
  it('never flags without a decision or an update time', () => {
    expect(needsReview(null, { updated: '2026-11-03T00:00:00.000Z' }, undefined)).toBe(false);
    expect(needsReview(decision, { updated: null }, undefined)).toBe(false);
    expect(latestDecision({ decided: [] })).toBeNull();
  });
});

describe('decisionFor', () => {
  it('uses the latest decision that picked the issue, never the newest decision on the thread', () => {
    const states = statesOf([c('d1', '**Decided:** retry budget is 3'), c('d2', '**Decided:** start production at 10%')]);
    const overlay = { touches: { d1: { keys: ['PAY-431'] } } };
    expect(decisionFor(states, overlay, 'PAY-431').id).toBe('d1');
    expect(decisionFor(states, overlay, 'PAY-398')).toBeNull();
    expect(decisionFor(states, {}, 'PAY-431')).toBeNull();
  });
  it('returns the later decision when two pick the same issue', () => {
    const states = statesOf([c('d1', '**Decided:** a'), c('d2', '**Decided:** b')]);
    expect(decisionFor(states, { touches: { d1: { keys: ['X-1'] }, d2: { keys: ['X-1'] } } }, 'X-1').id).toBe('d2');
  });
});
