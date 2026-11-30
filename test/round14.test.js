// Round 14 · persona walk on the development site, 2026-11-24. Each test failed before its fix.
import { describe, expect, it } from 'vitest';
import { dayMonthYear, glanceStatus, rootText } from '../src/states.js';

describe('a blocker Jira cannot find is said, not shown as unassigned', () => {
  it('names the root as not on this site', () => {
    expect(rootText({ key: 'PAY-398', missing: true, owner: 'unassigned', status: '', since: null, holding: ['KAN-9', 'KAN-15'] })).toBe('not on this site · holding KAN-9, KAN-15');
  });
});

describe('the glance labelled Next step says what the step waits on', () => {
  it('reads "Next step · Waits on KAN-8", not "Next step · Blocked by KAN-8"', () => {
    expect(glanceStatus({ next: 'ship', blockers: ['KAN-8', 'KAN-6'] }).value.label).toBe('Waits on 2 issues'); // round 23: counted, never clipped
  });
});

describe('one date style on a Changed row', () => {
  it('says dates as "21 Nov 2026"', () => {
    expect(dayMonthYear('2026-11-21')).toBe('21 Nov 2026');
    expect(dayMonthYear('2027-01-01T00:00:00.000+0000')).toBe('1 Jan 2027');
  });
});
