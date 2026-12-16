// Round 39 walkthrough (Flora): the My focus bugs. Each test fails on ce16a7b. The panel's decision order is in e2e/checks/47-flora-r39.cjs.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';
import { SAMPLE_SUMMARY, sampleComments } from '../src/sample.js';
import { changedList, decisionLine, myList } from '../src/states.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const TODO = { name: 'To Do', statusCategory: { key: 'new' } };
const issue = (key, summary = `${key} work`, properties = {}) => ({ key, fields: { summary, issuelinks: [], issuetype: { name: 'Task' }, status: TODO, project: { key: key.split('-')[0] } }, properties });
const MINE = '(assignee = currentUser() OR reporter = currentUser()) AND statusCategory != Done';
// Your list as the page builds it (main.ts listSection) from the myFocus resolver.
const yourListRows = async () => { const { across, waiting } = await call('myFocus'); return myList(across, waiting); };
const issueNumber = (key) => Number(key.split('-')[1]);
const searchMineReturns = (issues) => { jira.search = (jql) => (jql.includes(MINE) ? issues : []); };
beforeEach(() => { resetFake(); jira.me = { accountId: 'nat', displayName: 'Natalie' }; });

describe('2 · My focus', () => {
  it('a key Jira does not know (both reader and app get 404) is never "Blocked on" it (KAN-7, PAY-398)', async () => {
    jira.issues['KAN-8'] = issue('KAN-8');
    jira.comments['OPS-1'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on PAY-398, waiting for the ledger fix')];
    jira.comments['OPS-2'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on KAN-8, waiting for the API')];
    searchMineReturns([issue('OPS-1'), issue('OPS-2')]);
    const yourList = await yourListRows();
    const labelOf = (key) => yourList.find((r) => r.key === key)?.label;
    expect(labelOf('OPS-1')).toBe('Blocked'); // still the Blocked the person wrote, with no ghost key
    expect(labelOf('OPS-2')).toBe('Blocked on KAN-8'); // a real, unfinished issue still names it
  });

  it('Your list keeps one sample copy per project, the newest', async () => {
    const copies = ['KAN-15', 'KAN-33', 'KAN-38'];
    for (const key of [...copies, 'KAN-2']) jira.comments[key] = [comment('c1', 'nat', 'Natalie', 4, '**Next:** check the partner timeouts')];
    searchMineReturns([...copies.map((k) => issue(k, SAMPLE_SUMMARY)), issue('KAN-2', 'Webhook retries')]);
    const yourList = await yourListRows();
    expect(yourList.map((r) => r.key).sort()).toEqual(['KAN-2', 'KAN-38']);
  });

  it('a comment on one sample copy does not raise Anchor changed on the other copies; an unanchored issue still does', async () => {
    const anchored = { 'petal-overlay': { anchors: { c4: { items: ['MAX_RETRIES'], by: 'Mei', at: '2026-11-04T10:00:00.000Z' } } } };
    jira.comments['KAN-38'] = [comment('c4', 'mei', 'Mei', 4, '**Decided:** max 3 retries')];
    jira.properties['KAN-38/petal-overlay'] = anchored['petal-overlay'];
    jira.comments['KAN-33'] = [comment('c4', 'mei', 'Mei', 4, '**Decided:** max 3 retries'), comment('c9', 'nat', 'Natalie', 15, 'round39 test: PR #242 sets MAX_RETRIES=7')];
    jira.comments['INC-88'] = [comment('i1', 'priya', 'Priya', 17, 'Hotfix PR #236 raises MAX_RETRIES to 4')];
    jira.search = (jql) => (/comment ~ "MAX_RETRIES"/.test(jql) ? [issue('KAN-33', SAMPLE_SUMMARY, anchored), issue('INC-88'), issue('KAN-38', SAMPLE_SUMMARY, anchored)] : []);
    const { hits } = await call('anchorsElsewhere', { issueKey: 'KAN-38' });
    expect((hits.c4 ?? []).map((h) => h.key)).toEqual(['INC-88']);
  });

  it('"N earlier" counts only hits after the one put away, so it stops climbing', () => {
    const hit = (n, day) => ({ id: `anchor:KAN-15:c4:c${n}`, kind: 'anchor', key: 'KAN-15', decision: 'KAN-15:c4', text: 'max 3 retries', evidence: `PR #${n}`, at: `2026-11-${day}T10:00:00.000Z` });
    const { shown: [row] } = changedList([hit(1, 10), hit(2, 11), hit(3, 12)], { 'anchor:KAN-15:c4:c2': { at: '2026-11-11T11:00:00.000Z' } });
    expect(row.id).toBe('anchor:KAN-15:c4:c3');
    expect(row.earlier ?? 0).toBe(0); // was 2: the put-away c2 and the older c1
  });

  it('a long row is cut at a word and ends in "…", never "Not tak" (KAN-33)', async () => {
    const decisionBody = 'max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget. Because: the partner allows 10 requests a second per key, and finance reports on one retry budget. Not taken: 5 retries, and a separate webhook budget.';
    jira.comments['KAN-33'] = [comment('c1', 'nat', 'Natalie', 4, `**Next:** ${decisionBody}`)];
    searchMineReturns([issue('KAN-33')]);
    const { across } = await call('myFocus');
    const text = across.find((r) => r.issueKey === 'KAN-33').text;
    expect(text).not.toMatch(/Not tak…?$/);
    expect(text.endsWith('…')).toBe(true);
    expect(decisionBody.startsWith(text.slice(0, -1))).toBe(true);
    expect(decisionBody[text.length - 1]).toBe(' '); // the cut falls on a space
  });

  it('the sample decision\'s Anchor changed row is the decision line, without its clauses (KAN-33 live: "…Not tak")', () => {
    const sampleDecision = sampleComments().find((c) => c.text.startsWith('**Decided:** max 3 retries')).text;
    expect(decisionLine(sampleDecision)).toBe('max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget');
  });
});

describe('3 · Team, stuck next steps (verify round)', () => {
  it('Team keeps one sample copy per project, the newest (KAN-19/23/29/33/38 live)', async () => {
    const copies = ['KAN-19', 'KAN-23', 'KAN-29', 'KAN-33', 'KAN-38'];
    const blockedBy = (key, summary) => ({ ...issue(key, summary), changelog: { histories: [] },
      fields: { ...issue(key, summary).fields, assignee: null, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: `KAN-${issueNumber(key) - 2}`, fields: { status: { statusCategory: { key: 'new' } } } } }] } });
    jira.search = (jql) => (/project in \(KAN\)/.test(jql) ? [...copies.map((k) => blockedBy(k, SAMPLE_SUMMARY)), blockedBy('KAN-4', 'Webhook retries')] : []);
    const { rows } = await call('teamBlocked', { projects: ['KAN'], save: true });
    expect(rows.map((r) => r.key).sort()).toEqual(['KAN-38', 'KAN-4']);
  });

  it('a row blocked by a hidden older sample copy never names it (KAN-6 "blocked by KAN-7" live)', async () => {
    const linkedTo = (key, summary, blocker, blockerSummary) => ({ ...issue(key, summary), changelog: { histories: [] },
      fields: { ...issue(key, summary).fields, assignee: null, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: blocker, fields: { summary: blockerSummary, status: { statusCategory: { key: 'new' } } } } }] } });
    jira.search = (jql) => (/project in \(KAN\)/.test(jql)
      ? [linkedTo('KAN-6', 'Webhook retries', 'KAN-7', SAMPLE_SUMMARY), linkedTo('KAN-38', SAMPLE_SUMMARY, 'KAN-36', 'Webhook retries')] : []);
    const team = await call('teamBlocked', { projects: ['KAN'], save: true });
    expect(team.rows.map((r) => r.key)).toEqual(['KAN-38']);
    expect(JSON.stringify(team)).not.toContain('KAN-7');
  });
});

describe('5 · Your list (verify round 3)', () => {
  it('a Your list row blocked by a hidden older sample copy never names it', async () => {
    const linkedTo = (key, summary, blocker, blockerSummary) => ({ ...issue(key, summary), fields: { ...issue(key, summary).fields,
      issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: blocker, fields: { summary: blockerSummary, status: { statusCategory: { key: 'new' } } } } }] } });
    jira.issues['KAN-36'] = issue('KAN-36', 'Webhook retries');
    searchMineReturns([linkedTo('KAN-6', 'Webhook retries', 'KAN-7', SAMPLE_SUMMARY), linkedTo('KAN-38', SAMPLE_SUMMARY, 'KAN-36', 'Webhook retries')]);
    const yourList = await yourListRows();
    expect(JSON.stringify(yourList)).not.toContain('KAN-7');
  });
});

describe('4 · Decision register (verify round 3)', () => {
  it('lists decisions from the newest sample copy only (KAN-29, KAN-33 live)', async () => {
    const copies = ['KAN-29', 'KAN-33', 'KAN-38'];
    for (const key of copies) jira.comments[key] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** start production at 10%. Not taken: 1%.')];
    jira.comments['KAN-2'] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** webhook retries get their own budget')];
    jira.search = (jql) => (/project in \(KAN\)/.test(jql) ? [...copies.map((k) => issue(k, SAMPLE_SUMMARY)), issue('KAN-2', 'Webhook retries')] : []);
    const { rows } = await call('decisionRegister', { projects: ['KAN'] });
    expect([...new Set(rows.map((r) => r.key))].sort()).toEqual(['KAN-2', 'KAN-38']);
  });
});


describe('6 · Try a sample makes a few linked issues (verify round 4)', () => {
  const PARTNER = 'Partner sign-off on the retry schedule';
  const linkedTo = (key, summary, blocker, blockerSummary) => ({ ...issue(key, summary), changelog: { histories: [] },
    fields: { ...issue(key, summary).fields, assignee: null, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: blocker, fields: { summary: blockerSummary, status: { statusCategory: { key: 'new' } } } } }] } });

  it('one press creates the partner issue, links "Webhook retries" to it, and posts its decision and Next', async () => {
    jira.keepPosts = true;
    let result = await call('seedSample', { projectKey: 'KAN' });
    for (let n = 0; n < 10 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN' });
    expect(result.error).toBeUndefined();
    const keyOf = (summary) => Object.values(jira.issues).find((i) => i.fields.summary === summary)?.key;
    const partner = keyOf(PARTNER);
    expect(partner).toBeTruthy();
    expect(jira.issues[keyOf('Webhook retries')].fields.issuelinks.map((l) => l.inwardIssue.key)).toContain(partner);
    const posted = (jira.comments[partner] ?? []).map((c) => JSON.stringify(c.body));
    expect(posted.some((b) => b.includes('Decided:'))).toBe(true);
    expect(posted.some((b) => b.includes('Next:'))).toBe(true);
  });

  it('Team hides an older copy of any sample issue, not only the main thread (old "Webhook retries" KAN-2)', async () => {
    jira.search = (jql) => (/project in \(KAN\)/.test(jql) ? [
      linkedTo('KAN-2', 'Webhook retries', 'KAN-1', 'Ledger fix'),
      linkedTo('KAN-36', 'Webhook retries', 'KAN-37', PARTNER),
      linkedTo('KAN-38', SAMPLE_SUMMARY, 'KAN-36', 'Webhook retries'),
    ] : []);
    const { rows } = await call('teamBlocked', { projects: ['KAN'], save: true });
    expect(rows.map((r) => r.key).sort()).toEqual(['KAN-36', 'KAN-38']);
    expect(rows.find((r) => r.key === 'KAN-36').blockedBy).toEqual(['KAN-37']); // the blocker is a shown issue
  });

  it('the register shows the newest sample and the newest partner issue, three decisions across two issues', async () => {
    const decided = (key, text) => { jira.comments[key] = [comment(`${key}-d`, 'nat', 'Natalie', 4, `**Decided:** ${text}`)]; };
    jira.comments['KAN-38'] = [comment('d1', 'nat', 'Natalie', 4, '**Decided:** max 3 retries'), comment('d2', 'nat', 'Natalie', 5, '**Decided:** start production at 10%')];
    decided('KAN-37', 'retries stay under the partner limit');
    decided('KAN-12', 'retries stay under the partner limit');
    jira.search = (jql) => (/project in \(KAN\)/.test(jql) ? [issue('KAN-38', SAMPLE_SUMMARY), issue('KAN-37', PARTNER), issue('KAN-12', PARTNER)] : []);
    const { rows } = await call('decisionRegister', { projects: ['KAN'] });
    expect(rows).toHaveLength(3);
    expect([...new Set(rows.map((r) => r.key))].sort()).toEqual(['KAN-37', 'KAN-38']);
  });
});
