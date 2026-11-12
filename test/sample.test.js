import { describe, expect, it } from 'vitest';
import { commentBody, sampleComments } from '../src/sample.js';
import { adfToMarkdown } from '../src/adf.js';
import { statesOf, stripLine } from '../src/states.js';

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
    expect(stripLine(states)).toBe('2 decided · 3 open · 1 blocked · Next: roll the flag to 10% in production once PAY-431 is merged, Mei owns it.');
    expect(states.done).toHaveLength(3);
    expect(states.unmarked).toBe(30);
  });
});
