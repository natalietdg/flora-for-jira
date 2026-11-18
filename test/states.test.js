import { describe, expect, it } from 'vitest';
import { concludedParts, decisionFor, latestDecision, needsReview, ownState, statesOf, stripLine, waitingOn } from '../src/states.js';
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
  it('is not cleared by an unrelated update: Jira\'s updated moves on any comment', () => {
    expect(needsReview(decision, { updated: '2026-11-06T00:00:00.000Z', answers: [] }, undefined, 'PAY-412')).toBe(true);
  });
  it('is cleared by a later Decided or Done that names the source decision, not by any later one', () => {
    expect(needsReview(decision, { answers: [{ at: '2026-11-05T00:00:00.000Z', text: '**Done:** checked against PAY-412, no change' }] }, undefined, 'PAY-412')).toBe(false);
    expect(needsReview(decision, { answers: [{ at: '2026-11-05T00:00:00.000Z', text: 'see https://x.atlassian.net/browse/PAY-412?focusedCommentId=d1' }] }, undefined, null)).toBe(false);
    expect(needsReview(decision, { answers: [{ at: '2026-11-05T00:00:00.000Z', text: '**Done:** shipped the retry client' }] }, undefined, 'PAY-412')).toBe(true);
    expect(needsReview(decision, { answers: [{ at: '2026-11-05T00:00:00.000Z', text: 'about PAY-4120' }] }, undefined, 'PAY-412')).toBe(true);
    expect(needsReview(decision, { answers: [{ at: '2026-11-03T00:00:00.000Z', text: 'PAY-412 checked' }] }, undefined, 'PAY-412')).toBe(true);
  });
  it('is cleared by an explicit review for that decision, not an older one', () => {
    expect(needsReview(decision, { answers: [] }, { sourceId: 'd1' })).toBe(false);
    expect(needsReview(decision, { answers: [] }, { sourceId: 'd0' })).toBe(true);
  });
  it('never flags without a decision or a dependent', () => {
    expect(needsReview(null, { answers: [] }, undefined)).toBe(false);
    expect(needsReview(decision, null, undefined)).toBe(false);
    expect(latestDecision({ decided: [] })).toBeNull();
  });
});

describe('concluded', () => {
  it('is a recognised state, and reads as what, result and impact', () => {
    const s = statesOf([c('1', '**Concluded:** keys on every payout call.\n\nResult: 0 double payouts in 300 retries.\n\nImpact: PAY-412 can retry safely.')]);
    expect(s.concluded).toHaveLength(1);
    expect(concludedParts(s.concluded[0].text)).toEqual({ what: 'keys on every payout call.', result: '0 double payouts in 300 retries', impact: 'PAY-412 can retry safely' });
    expect(concludedParts('keys shipped')).toEqual({ what: 'keys shipped', result: null, impact: null });
  });
});

describe('waitingOn', () => {
  const me = 'mei';
  const overlay = () => ({ tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} });
  const issue = (key, extra = {}) => ({ key, summary: key, category: 'indeterminate', ownerId: null, links: [], linkLog: [], comments: [], overlay: overlay(), ...extra });
  const m = (id, markdown, author, mentions = []) => ({ ...c(id, markdown, author), mentions });

  it('lists a Next or open question that names me as owner, by pick or by mention', () => {
    const picked = issue('A-1', { comments: [c('n1', '**Next:** roll the flag', 'Dana')], overlay: { ...overlay(), owners: { n1: { accountId: me, name: 'Mei', by: 'Dana', at: '2026-11-06T09:00:00.000Z' } } } });
    const mentioned = issue('A-2', { comments: [m('o1', '**Open:** @Mei, share the budget?', 'Sam', [me])] });
    const rows = waitingOn(me, [picked, mentioned]);
    expect(rows.map((r) => [r.key, r.kind, r.line, r.by])).toEqual([['A-2', 'owner', 'Open: @Mei, share the budget?', 'Sam'], ['A-1', 'owner', 'Next: roll the flag', 'Dana']]);
    expect(rows[1].since).toBe('2026-11-06T09:00:00.000Z');
  });

  it('lists a Blocked comment naming my issue, and clears it once that issue is Done', () => {
    const blocked = issue('AB-1', { comments: [c('b1', '**Blocked:** on AB-9, we need the keys', 'Sam')] });
    expect(waitingOn(me, [blocked, issue('AB-9', { ownerId: me })]).map((r) => [r.kind, r.line])).toEqual([['blocker', 'Blocked: on AB-9, we need the keys']]);
    expect(waitingOn(me, [blocked, issue('AB-9', { ownerId: me, category: 'done' })])).toEqual([]);
    expect(waitingOn(me, [blocked])).toEqual([]);
  });

  it('lists a Jira "is blocked by" link to my issue, from either end, once, with the link’s author and date', () => {
    const log = [{ key: 'A-9', by: 'Arjun', at: '2026-11-10T14:00:00.000Z' }];
    const blockedSide = issue('A-1', { links: [{ key: 'A-9', summary: 'Keys', relation: 'is blocked by', category: 'indeterminate' }], linkLog: log });
    const mySide = issue('A-9', { ownerId: me, links: [{ key: 'A-1', summary: 'A-1', relation: 'blocks', category: 'indeterminate' }] });
    const rows = waitingOn(me, [blockedSide, mySide]);
    expect(rows).toEqual([{ key: 'A-1', summary: 'A-1', kind: 'link', line: 'Blocked by A-9, which is yours', by: 'Arjun', since: '2026-11-10T14:00:00.000Z' }]);
    expect(waitingOn(me, [mySide]).map((r) => [r.key, r.by, r.since])).toEqual([['A-1', null, null]]);
  });

  it('lists a decision recorded from Slack in my name until it is linked to its question', () => {
    const base = { comments: [c('o1', '**Open:** which client?', 'Dana'), c('d1', '**Decided:** the same client', 'Flora')], overlay: { ...overlay(), owners: { d1: { accountId: me, name: 'Mei', by: 'Mei (Slack)', at: 'x' } }, sources: { d1: { url: 'https://x.slack.com/archives/C1', by: 'Mei', at: 'x' } } } };
    expect(waitingOn(me, [issue('A-1', base)]).map((r) => [r.kind, r.line, r.by])).toEqual([['slack', 'Decided: the same client', 'Mei']]);
    expect(waitingOn(me, [issue('A-1', { ...base, overlay: { ...base.overlay, settles: { d1: 'o1' } } })])).toEqual([]);
  });

  it('ranks oldest first, undated last, and never lists a Done issue', () => {
    const old = issue('A-1', { comments: [m('n1', '**Next:** a', 'Dana', [me])].map((x) => ({ ...x, created: '2026-11-01T00:00:00.000Z' })) });
    const young = issue('A-2', { comments: [m('n2', '**Next:** b', 'Dana', [me])].map((x) => ({ ...x, created: '2026-11-12T00:00:00.000Z' })) });
    const undated = issue('A-9', { ownerId: me, links: [{ key: 'A-3', summary: 'A-3', relation: 'blocks', category: 'new' }] });
    const done = issue('A-4', { category: 'done', comments: [m('n3', '**Next:** c', 'Dana', [me])] });
    expect(waitingOn(me, [undated, young, done, old]).map((r) => r.key)).toEqual(['A-1', 'A-2', 'A-3']);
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

describe('every marked Next is known to the thread list', () => {
  it('keeps the latest as the lead and lists the older ones too', () => {
    const c = (id, markdown) => ({ id, author: 'Mei', authorId: 'mei', created: `2026-11-1${id.slice(1)}T09:00:00.000Z`, markdown });
    const s = statesOf([c('n1', '**Next:** draft the runbook'), c('n2', '**Next:** roll the flag to 10%')]);
    expect(s.next.id).toBe('n2');
    expect(s.nextAll.map((x) => x.id)).toEqual(['n1', 'n2']);
  });
});

describe('unlabelParagraph', async () => {
  const { unlabelParagraph } = await import('../src/adf.js');
  it('removes the opening bold label and keeps the rest of the comment', () => {
    const doc = labelParagraph('Next', { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'roll the flag' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'second' }] }] });
    expect(adfToMarkdown(unlabelParagraph(doc))).toBe('roll the flag\n\nsecond');
  });
  it('leaves an unlabelled comment alone', () => {
    const doc = { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'plain' }] }] };
    expect(unlabelParagraph(doc)).toEqual(doc);
  });
});
