// Round 37 walkthrough part 2 (real site, 2026-12-05): Flora 6 dead spec link, Flora 2 card with no reason, internal words.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commentBody, sampleComments } from '../src/sample.js';
import { adfToMarkdown } from '../src/adf.js';
import { clauseOf, statesOf, withoutClauses } from '../src/states.js';

const main = readFileSync(new URL('../static/panel/src/main.ts', import.meta.url), 'utf8');

describe('Flora 6 · links out of the panel open through the router, not a raw target=_blank', () => {
  it('only issueAnchor and externalAnchor set target=_blank on a link, and both open through the router', () => {
    const raw = main.split('\n').filter((line) => /\ba\.target = '_blank'/.test(line));
    expect(raw).toHaveLength(2);
    const helper = main.slice(main.indexOf('function externalAnchor('), main.indexOf('function externalAnchor(') + 600);
    expect(helper).toContain('router.open(url)');
    expect(helper).toContain('e.preventDefault()');
  });
  it('the sample line\'s spec page link uses it', () => {
    expect(main).toContain("externalAnchor('row-link', 'the sample spec page ↗', made.page.url)");
  });
});

describe('Flora 2 · the sample decision carries its reason in the clause the card reads', () => {
  const asJira = sampleComments().map((c, i) => ({ id: String(i), author: c.author, authorId: c.author, created: c.at, markdown: adfToMarkdown(commentBody(c.text)) }));
  const first = statesOf(asJira).decided[0];
  it('Because reads back, so the card shows Why instead of "Add why"', () => {
    expect(clauseOf(first.text, 'because')).toBe('the partner allows 10 requests a second per key, and finance reports on one retry budget');
    expect(clauseOf(first.text, 'not taken')).toBe('5 retries, and a separate webhook budget');
  });
  it('the card title keeps only the decision', () => {
    expect(withoutClauses(first.text)).toBe('max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget.');
  });
});

describe('internal words · the issue panel says Summary and "without a label"', () => {
  it('the tab and the way back say Summary', () => {
    expect(main).toContain("`tab${inOrder ? '' : ' on'}`, 'Summary')");
    expect(main).toContain("'← Back to summary'");
    expect(main).not.toMatch(/'Working context'|Back to working context/);
  });
  it('the footer drops the count at 0 and never says unmarked', () => {
    expect(main).toContain('${states.unmarked ? ` · ${states.unmarked} without a label` : \'\'}');
    expect(main).not.toContain('${states.unmarked} unmarked');
  });
  it('the Doesn\'t hold hint does not say marked', () => {
    expect(main).toContain("'Posts as a Jira comment. The old decision then shows as replaced.'");
  });
});
