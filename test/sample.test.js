import { describe, expect, it } from 'vitest';
import { commentBody, sampleComments, sampleConcluded, sampleWaiting } from '../src/sample.js';
import { adfToMarkdown } from '../src/adf.js';
import { concludedParts, statesOf } from '../src/states.js';

describe('the sample issue', () => {
  const comments = sampleComments();

  it('is forty comments, mostly unmarked, in time order', () => {
    expect(comments).toHaveLength(40);
    const times = comments.map((c) => Date.parse(c.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('round-trips through ADF and reads as states the demo can open on', () => {
    const asJira = comments.map((c, i) => ({ id: String(i), author: c.author, authorId: c.author, created: c.at, markdown: adfToMarkdown(commentBody(c.text)) }));
    const states = statesOf(asJira);
    expect([states.decided.length, states.open.length, states.blocked.length, states.next.text]).toEqual([2, 3, 1, 'roll the flag to 10% in production after PAY-431 lands, Mei owns it.']);
    expect(states.done).toHaveLength(3);
    expect(states.unmarked).toBe(30);
  });

  it('carries one Waiting-on-you row of each kind, oldest first', () => {
    const rows = sampleWaiting();
    expect(rows.map((r) => r.kind).sort()).toEqual(['blocker', 'link', 'owner', 'slack']);
    expect(rows.map((r) => Date.parse(r.since))).toEqual([...rows.map((r) => Date.parse(r.since))].sort((a, b) => a - b));
  });

  it('has a Concluded comment the panel reads as what, result and impact', () => {
    const body = commentBody(`**Concluded:** ${sampleConcluded().line}`); // the comment the conclude resolver writes
    for (const line of ['Result: 0 double payouts in 300 staging retries.', 'Impact: PAY-412 can retry safely; finance gets one key per payout to reconcile on.']) body.content.push({ type: 'paragraph', content: [{ type: 'text', text: line }] });
    const s = statesOf([{ id: '1', author: 'Sam', authorId: 'sam', created: sampleConcluded().at, markdown: adfToMarkdown(body) }]);
    const parts = concludedParts(s.concluded[0].text);
    expect(parts.what).toBe(sampleConcluded().line);
    expect(parts.result).toBe('0 double payouts in 300 staging retries');
    expect(parts.impact).toMatch(/^PAY-412 can retry safely/);
  });
});

// The demo is a judge's first look: its rows must agree with the demo thread, where Mei owns PAY-412 and Arjun owns PAY-431.
describe('demo data agrees with itself', () => {
  it('every row that says an issue of yours blocks someone names PAY-412, the issue Mei owns', async () => {
    const { sampleWaiting } = await import('../src/sample.js');
    for (const r of sampleWaiting().filter((x) => x.kind === 'blocker' || x.kind === 'link')) expect(r.line).toContain('PAY-412');
  });
  it('no row calls PAY-431 Mei\'s', async () => {
    const { sampleWaiting } = await import('../src/sample.js');
    for (const r of sampleWaiting()) expect(/PAY-431, which is yours/.test(r.line)).toBe(false);
  });
});
