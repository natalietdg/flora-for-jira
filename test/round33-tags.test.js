import { describe, expect, it } from 'vitest';
import { commentBody, sampleComments, SAMPLE_FOLLOWUP_TAGGED, SAMPLE_NEXT_OWNER } from '../src/sample.js';
import { adfToMarkdown } from '../src/adf.js';

const me = { accountId: 'acc-nat', displayName: 'Natalie' };
const nodes = (doc) => doc.content[0].content;

describe('round 33 · the sample tags the installer', () => {
  it('the Next "Mei owns it" becomes a real @mention of the installer and keeps its label', () => {
    const next = sampleComments('KAN-21').find((c) => c.text.includes(`${SAMPLE_NEXT_OWNER} owns it`));
    const doc = commentBody(next.text, { name: SAMPLE_NEXT_OWNER, ...me });
    expect(nodes(doc)[0]).toEqual({ type: 'text', text: 'Next:', marks: [{ type: 'strong' }] });
    expect(nodes(doc).find((n) => n.type === 'mention')).toEqual({ type: 'mention', attrs: { id: 'acc-nat', text: '@Natalie' } });
    expect(adfToMarkdown(doc)).toMatch(/^\*\*Next:\*\* roll the flag .* @Natalie owns it\.$/);
  });
  it('the PR #236 follow-up asks the decision owner by @mention', () => {
    const doc = commentBody(SAMPLE_FOLLOWUP_TAGGED, { name: '{owner}', ...me });
    expect(adfToMarkdown(doc)).toBe('PR #236 raises MAX_RETRIES to 4 on the webhook path. @Natalie, does the shared budget of 3 still hold?');
  });
  it('a comment with no tag is unchanged', () => {
    expect(commentBody('**Decided:** max 3', null)).toEqual(commentBody('**Decided:** max 3'));
    expect(nodes(commentBody('plain line'))).toEqual([{ type: 'text', text: 'plain line' }]);
  });
});
