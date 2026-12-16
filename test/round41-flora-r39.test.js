// Round 39 walkthrough (Flora): decision order on the panel and four My focus bugs. Each test fails without this fix (checked on ce16a7b).
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';
import { SAMPLE_SUMMARY } from '../src/sample.js';
import { changedList, myList } from '../src/states.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const main = readFileSync(new URL('../static/panel/src/main.ts', import.meta.url), 'utf8');
const bodyOf = (name) => { const at = main.indexOf(`function ${name}(`); return main.slice(at, main.indexOf('\nfunction ', at + 1)); };
const TODO = { name: 'To Do', statusCategory: { key: 'new' } };
const issue = (key, summary = `${key} work`, properties = {}) => ({ key, fields: { summary, issuelinks: [], issuetype: { name: 'Task' }, status: TODO, project: { key: key.split('-')[0] } }, properties });
const MINE = '(assignee = currentUser() OR reporter = currentUser()) AND statusCategory != Done';
// Your list as the page builds it (main.ts listSection) from the myFocus resolver.
const yourListRows = async () => { const { across, waiting } = await call('myFocus'); return myList(across, waiting); };
const searchMineReturns = (issues) => { jira.search = (jql) => (jql.includes(MINE) ? issues : []); };
beforeEach(() => { resetFake(); jira.me = { accountId: 'nat', displayName: 'Natalie' }; });

describe('1 · the panel leads with the newest decision, then the Next (KAN-33, KAN-38)', () => {
  const render = bodyOf('paint');
  it('only the newest decision sits above the Next; older ones go under it', () => {
    expect(render).toContain('[...states.decided].reverse()');
    const newestLeads = render.indexOf("section('Carry this forward'), decidedCard(newestDecided, states)");
    const nextCard = render.indexOf('parts.push(hero(states.next, states))');
    const earlier = render.indexOf("section('Earlier decisions'");
    expect(newestLeads).toBeGreaterThan(-1);
    expect(newestLeads).toBeLessThan(nextCard);
    expect(nextCard).toBeLessThan(earlier);
  });
  it('a decision replaced on the same issue never names that issue as its superseder', () => {
    const card = bodyOf('supersededCard');
    expect(card).toContain('item.supersededBy.key === issueKey');
    expect(card).toContain("' by a later decision here'");
  });
});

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
});
