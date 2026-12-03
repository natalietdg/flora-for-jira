import { describe, expect, it } from 'vitest';
import { decisionsCsv, filterDecisions, looksLikeDecision, stateIndex, stateOf, statesOf } from '../src/states.js';

const c = (id, markdown) => ({ id, author: 'Mei', authorId: 'mei', created: '2026-11-04T09:00:00.000Z', markdown });

describe('stateOf with an own tag', () => {
  it('reads the tag as the state and its Because and Not taken as if written after the text', () => {
    const overlay = { tags: { c1: { label: 'decided', by: 'Mei', at: 'x', reason: 'partner limit', notTaken: '5 retries' } } };
    expect(stateOf(c('c1', 'max 3 retries'), overlay)).toMatchObject({ state: 'decided', text: 'max 3 retries Because: partner limit. Not taken: 5 retries.', taggedBy: 'Mei' });
  });
  it('lets a typed label win over a tag', () => {
    expect(stateOf(c('c1', '**Next:** ship it'), { tags: { c1: { label: 'open', by: 'Mei' } } }).state).toBe('next');
  });
});

describe('looksLikeDecision', () => {
  it('flags unmarked decision wording only', () => {
    expect(looksLikeDecision('We agreed in standup to keep one client.')).toBe(true);
    expect(looksLikeDecision("Let's go with the shared budget.")).toBe(true);
    expect(looksLikeDecision('**Decided:** we agreed already')).toBe(false);
    expect(looksLikeDecision('Add the timeout to the client config.')).toBe(false);
  });
});

describe('decision register', () => {
  const rows = [
    { key: 'PAY-1', project: 'PAY', text: 'a, "quoted"', who: 'Mei', at: '2026-11-04T10:00:00Z', because: 'x', notTaken: '', settles: '', source: '' },
    { key: 'RISK-2', project: 'RISK', text: 'b', who: 'Lena', at: '2026-11-08T10:00:00Z', because: '', notTaken: 'y', settles: 'q?', source: 'https://s' },
  ];
  it('filters by project and an inclusive date range', () => {
    expect(filterDecisions(rows, { project: 'PAY' }).map((r) => r.key)).toEqual(['PAY-1']);
    expect(filterDecisions(rows, { from: '2026-11-05' }).map((r) => r.key)).toEqual(['RISK-2']);
    expect(filterDecisions(rows, { to: '2026-11-04' }).map((r) => r.key)).toEqual(['PAY-1']);
    expect(filterDecisions(rows, {})).toHaveLength(2);
  });
  it('writes CSV with a header and quoted cells where needed', () => {
    const lines = decisionsCsv(rows).split('\r\n');
    expect(lines[0]).toBe('Issue,Issue type,Project,Decision,Who,Recorded by,When,Because,Not taken,Spec said,Settles,Source,Edit history');
    expect(lines[1]).toBe('PAY-1,,PAY,"a, ""quoted""",Mei,Mei,2026-11-04T10:00:00Z,x,,,,,');
    expect(lines).toHaveLength(3);
  });
});

describe('stateIndex', () => {
  it('counts states and keeps the latest Decided and Next short', () => {
    const s = statesOf([c('a', '**Decided:** one budget'), c('b', '**Open:** which queue?'), c('d', '**Next:** ship it\nmore')]);
    expect(stateIndex(s, { touches: { a: { keys: ['PAY-431', 'PAY-440'] } } })).toEqual({ decided: 1, open: 1, blocked: 0, blockedOn: [], next: 'ship it', latestDecided: 'one budget', latestDecidedAt: s.decided[0].created, touches: ['PAY-431', 'PAY-440'], anchored: 0 });
    expect(stateIndex(s, { anchors: { a: { items: ['MAX_RETRIES'] }, gone: { items: ['X'] } } }).anchored).toBe(1); // only live decisions count
  });
});
