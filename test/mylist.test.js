import { describe, expect, it } from 'vitest';
import { blockerCleared, guessable, myList, sortTeam } from '../src/states.js';

const across = (issueKey, kind, since, waitingOn = null) => ({ issueKey, summary: issueKey, kind, text: `${kind} on ${issueKey}`, who: 'Mei', since, waitingOn });
const wait = (key, kind, since) => ({ key, summary: key, kind, line: `${kind} on ${key}`, by: kind === 'link' ? null : 'Arjun', since });

describe('myList', () => {
  it('ranks stuck, then yours to do, then open questions, then decisions to link, oldest first in each', () => {
    const rows = myList(
      [across('A-1', 'Open question', '2026-11-01T00:00:00Z'), across('B-1', 'Next', '2026-11-05T00:00:00Z'), across('C-1', 'Waiting', '2026-11-09T00:00:00Z', 'blocked by Z-9')],
      [wait('D-1', 'slack', '2026-11-01T00:00:00Z'), wait('E-1', 'owner', '2026-11-02T00:00:00Z'), wait('F-1', 'blocker', '2026-11-10T00:00:00Z'), wait('G-1', 'link', '2026-11-03T00:00:00Z')],
    );
    expect(rows.map((r) => r.key)).toEqual(['G-1', 'C-1', 'F-1', 'E-1', 'B-1', 'A-1', 'D-1']);
    expect(rows.find((r) => r.key === 'C-1').label).toBe('Blocked by Z-9');
    expect(rows.find((r) => r.key === 'G-1').who).toBe('Jira link');
  });
  it('shows each issue once, as its highest-ranked item, counting the rest', () => {
    const rows = myList([across('A-1', 'Open question', '2026-11-01T00:00:00Z'), across('A-1', 'Waiting', '2026-11-09T00:00:00Z', 'blocked by Z-9')], [wait('A-1', 'owner', '2026-11-02T00:00:00Z')]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 'A-1', label: 'Blocked by Z-9', more: 2 });
    expect(rows[0].others.map((o) => o.label)).toEqual(['Yours to do', 'Open question']);
  });
  it('makes only the first row red, and only when it is stuck', () => {
    expect(myList([across('A-1', 'Blocked', '2026-11-01T00:00:00Z'), across('B-1', 'Blocked', '2026-11-02T00:00:00Z')]).map((r) => r.red)).toEqual([true, false]);
    expect(myList([across('A-1', 'Next', '2026-11-01T00:00:00Z')])[0].red).toBe(false);
  });
  it('puts an undated row last in its group', () => {
    expect(myList([], [wait('A-1', 'link', null), wait('B-1', 'blocker', '2026-11-05T00:00:00Z')]).map((r) => r.key)).toEqual(['B-1', 'A-1']);
  });
});

describe('sortTeam', () => {
  it('puts the oldest stuck first and undated rows last', () => {
    const rows = [{ key: 'A', since: '2026-11-10T00:00:00Z' }, { key: 'B', since: null }, { key: 'C', since: '2026-11-04T00:00:00Z' }];
    expect(sortTeam(rows).map((r) => r.key)).toEqual(['C', 'A', 'B']);
  });
});

describe('guessable', () => {
  it('offers a plain action', () => {
    expect(guessable('roll the flag to 10% in production, after PAY-431 lands.')).toBe(true);
  });
  it('skips stated, questions and status reports, as before', () => {
    expect(guessable('**Done:** shipped')).toBe(false);
    expect(guessable('When do we roll to production?')).toBe(false);
    expect(guessable('PR #209 merged, flag on in staging.')).toBe(false);
  });
  it('skips blocker-like comments', () => {
    expect(guessable('on PAY-398, we need the idempotency keys first.')).toBe(false);
    expect(guessable('We are blocked until legal replies.')).toBe(false);
    expect(guessable('We need the keys in review first, then retry.')).toBe(false);
  });
  it('skips decision-like comments', () => {
    expect(guessable('one shared retry budget. Because: the partner allows 10 a second. Not taken: 5 retries.')).toBe(false);
    expect(guessable('Agreed, 3 retries it is.')).toBe(false);
    expect(guessable('We decided to start at 10%.')).toBe(false);
    expect(guessable("Let's go with the shared budget.")).toBe(false);
    expect(guessable('We’ll go with option B.')).toBe(false);
  });
});

describe('blockerCleared', () => {
  const done = (k) => ['PAY-398', 'PAY-1'].includes(k);
  it('clears a Blocked when every issue it names is Done', () => {
    expect(blockerCleared('on PAY-398, we need the keys first.', done)).toBe(true);
    expect(blockerCleared('PAY-398 and PAY-1 first', done)).toBe(true);
  });
  it('keeps it when any named issue is open, or none is named', () => {
    expect(blockerCleared('PAY-398 and PAY-431 first', done)).toBe(false);
    expect(blockerCleared('waiting on legal', done)).toBe(false);
  });
  it('ignores the issue the comment sits on', () => {
    expect(blockerCleared('PAY-412 waits on PAY-398', done, 'PAY-412')).toBe(true);
    expect(blockerCleared('PAY-398 only', done, 'PAY-398')).toBe(false);
  });
});
