// Round 38e: one decision-text rule on every surface, the @mention quote that ownerMentions finds again, and one byline.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, onIssueEvent, prdState } = await import('../src/index.js');
const { ALERT_MARK, MENTION_QUOTE_CHARS, decisionLine, ownerMentions, statesOf, waitingOn } = await import('../src/states.js');
const { prdLine } = await import('../src/prd.js');
const { sampleWaiting } = await import('../src/sample.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const MEI = { accountId: 'mei', displayName: 'Mei' };
const textOf = (body) => body.content.flatMap((p) => p.content ?? []).map((n) => n.text ?? '').join('');
beforeEach(() => { resetFake(); jira.me = MEI; });

describe('decisionLine: the same decision reads the same everywhere', () => {
  const decidedText = (markdown, overlay) => statesOf([{ id: 'c1', author: 'Mei', created: T(4), markdown }], overlay).decided[0].text;
  it.each([
    ['clauses on the same line', '**Decided:** max 3 retries. Because: limit. Not taken: 5.', 'max 3 retries'],
    ['decision on the next line', '**Decided:**\nmax 3 retries\nBecause: limit.', 'max 3 retries'],
    ['decision in its own paragraph', '**Decided:**\n\nmax 3 retries.\n\n**Because:** limit.', 'max 3 retries'],
    ['only clauses: keeps its first line', '**Decided:** Because: the partner limit. Not taken: 5 retries.', 'Because: the partner limit. Not taken: 5 retries'],
    ['bold clause first', '**Decided:** **Because:** limit.\n\nmax 3', 'max 3'],
    ['Because on line one', '**Decided:** Because: limit.\nmax 3 retries', 'Because: limit'],
    ['Decided typed twice', '**Decided:** Decided: max 3 retries.', 'max 3 retries'],
    ['Replaces paragraph', '**Decided:** 2 retries\n\nReplaces: max 3 retries · after PR #4 http://x', '2 retries'],
    ['an ellipsis keeps its dots', '**Decided:** go with v2...', 'go with v2...'],
    ['only Spec said: keeps its first line', '**Decided:** Spec said: up to 5 times.', 'Spec said: up to 5 times'],
    ['Decision as the label', '**Decision:** use Stripe', 'use Stripe'],
    ['bold inside the decision', '**Decided:** use **Stripe** for payouts.', 'use Stripe for payouts'],
  ])('%s', (_, markdown, expected) => {
    expect(decisionLine(decidedText(markdown))).toBe(expected);
    expect(decisionLine(markdown)).toBe(expected); // the whole comment reads the same as its text
  });
  it.each([
    ['tagged, typed "Decided:" in prose', 'Decided: use Stripe for payouts', 'use Stripe for payouts'],
    ['tagged, plain prose', 'Let us use Stripe for payouts', 'Let us use Stripe for payouts'],
  ])('%s', (_, markdown, expected) => {
    const overlay = { tags: { c1: { label: 'decided', by: 'Raj', reason: 'cheaper' } }, settles: {} };
    expect(decisionLine(decidedText(markdown, overlay))).toBe(expected);
  });
  it('a decision written only as clauses never reads empty', () => {
    expect(decisionLine('Because: the partner limit.')).not.toBe('');
  });
});

describe('the PRD row uses the same rule as the card (findings 3, 4, 5)', () => {
  const MACRO = (key) => `<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">${key}</ac:parameter></ac:structured-macro>`;
  it.each([
    ['**Decided:** Decided: ship on Friday.', 'Ship on Friday'],
    ['**Decided:** use **Stripe** for payouts.', 'Use Stripe for payouts'],
    ['**Decided:** Because: the partner limit. Not taken: 5 retries.', 'Because: the partner limit. Not taken: 5 retries'],
    ['**Decided:** go with v2...', 'Go with v2...'],
  ])('%s', async (markdown, expected) => {
    jira.pages['42'] = { version: 1, versionAt: '2026-11-01T00:00:00.000Z', storage: `<p>Spec</p>${MACRO('KAN-3')}` };
    jira.issues['KAN-3'] = { key: 'KAN-3', fields: { summary: 'Payouts', created: '2026-11-01T00:00:00.000Z', creator: { displayName: 'Dana' } }, changelog: { histories: [] } };
    jira.comments['KAN-3'] = [comment('c1', 'mei', 'Mei', 4, markdown)];
    const state = await prdState('42');
    expect(state.shown.find((c) => c.kind === 'decision').text).toBe(expected);
  });
});

describe('ownerMentions', () => {
  it('an empty quote matches nothing', () => {
    const alerts = [{ authorType: 'app', markdown: `@Mei${ALERT_MARK}max 3 retries” · PR #1 changed X.`, created: T(5) }];
    expect(ownerMentions('', alerts)).toBeNull();
  });
});

describe('the @mention quote keeps what ownerMentions looks for (finding 1)', () => {
  const DECISION = 'max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget';
  const overlay = { tags: {}, settles: {}, anchors: { c1: { items: ['MAX_RETRIES'] } }, owners: { c1: { accountId: 'mei', name: 'Mei' } } };
  const anchored = (key) => ({ key, fields: { summary: key, issuelinks: [], status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: { 'petal-overlay': overlay } });

  it('a cross-issue alert keeps at least 12 characters and My focus counts it on the other-issue row (finding 2)', async () => {
    jira.comments['KAN-3'] = [comment('c1', 'nat', 'Natalie', 4, `**Decided:** ${DECISION}`)];
    jira.comments['KAN-15'] = [comment('c9', 'bob', 'Bob', 7, 'KAN-15 · PR #236 changed MAX_RETRIES')];
    jira.issues['KAN-15'] = { key: 'KAN-15', id: '10015', fields: { summary: 'KAN-15', issuelinks: [] } }; // no security level: named
    jira.properties['KAN-3/petal-overlay'] = overlay;
    jira.search = (jql) => (/floraAnchored > 0/.test(jql) ? [anchored('KAN-3')] : /comment ~ "MAX_RETRIES"/.test(jql) ? [{ key: 'KAN-15' }] : /statusCategory != Done/.test(jql) ? [anchored('KAN-3')] : []);
    await onIssueEvent({ issue: { key: 'KAN-15', id: '10015' }, comment: { id: 'c9' } }); // Jira's event carries the issue id
    expect(jira.posts.map((p) => p.key)).toEqual(['KAN-3']);
    const lead = textOf(jira.posts[0].body);
    const quote = lead.slice(ALERT_MARK.length).split('”')[0];
    expect(quote.replace(/…$/, '').length).toBeGreaterThanOrEqual(MENTION_QUOTE_CHARS);
    expect(lead).toMatch(/^ · recheck “max 3 retri.*” · KAN-15 · PR #236 changed MAX_RETRIES\./);

    // The alert joins the decision's thread, as Flora (an app) posted it.
    jira.comments['KAN-3'].push({ id: 'a1', author: { accountId: 'flora', displayName: 'Flora', accountType: 'app' }, created: T(8), body: jira.posts[0].body });
    const { changed } = await call('myFocus');
    const row = changed.items.find((i) => i.kind === 'anchor' && i.evidence.startsWith('KAN-15 · '));
    expect(row).toMatchObject({ key: 'KAN-3', text: DECISION, evidence: 'KAN-15 · PR #236 changed MAX_RETRIES', mention: { who: 'Mei', times: 1 } });
  });
});

describe('Your list: a Slack decision row reads the decision only (finding 9)', () => {
  it('drops its clauses, like every other surface', () => {
    const issue = { key: 'PAY-420', summary: 'Sandbox', category: 'indeterminate', ownerId: 'x', links: [], linkLog: [],
      comments: [
        { id: 'q1', author: 'Arjun', authorId: 'arjun', created: T(2), markdown: '**Open:** separate sandbox client?' },
        { id: 'd1', author: 'Flora', authorId: 'app', authorType: 'app', created: T(3), markdown: '**Decided:** sandbox goes through the same client. Not taken: a separate sandbox client.\nRecorded from Slack by Mei.' },
      ],
      overlay: { tags: {}, settles: {}, sources: { d1: { url: 'https://slack.example/x' } }, owners: { d1: { accountId: 'mei', name: 'Mei' } } } };
    expect(waitingOn('mei', [issue]).find((r) => r.kind === 'slack').line).toBe('Decided: sandbox goes through the same client');
    expect(sampleWaiting().find((r) => r.kind === 'slack').line).toBe('Decided: sandbox goes through the same client');
  });
});

describe('the PRD byline reads like the popup chip (finding 10)', () => {
  const decision = (specFound, at = '2026-11-05T00:00:00Z') => ({ kind: 'decision', specFound, at });
  const base = { version: 7, approved: true, at: '2026-11-01T00:00:00Z' };
  it.each([
    [[decision(true)], 'Since v7 was approved: 1 decision against the spec'],
    [[decision(true), decision(true)], 'Since v7 was approved: 2 decisions against the spec'],
    [[decision(true), decision(false)], 'Since v7 was approved: 2 decisions (1 against the spec)'],
    [[decision(true), { kind: 'scope', at: '2026-11-06T00:00:00Z' }], 'Since v7 was approved: 1 decision against the spec, 1 scope change'],
  ])('%#', (changes, title) => {
    expect(prdLine(base, changes).title).toBe(title);
  });
});
