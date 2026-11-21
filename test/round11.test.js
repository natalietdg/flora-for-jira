// Round 11: findings from the live dev site on 2026-11-21. Each block was written before its fix and run red first.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, adf, comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, backfillAnchored, getMyFocus } = await import('../src/index.js');
const states = await import('../src/states.js');
const { adfToMarkdown } = await import('../src/adf.js');
const { appendLedger } = await import('../src/ledger.js');
const channels = await import('../src/channels.js');

const call = (functionKey, payload = {}, context = {}) => handler({ call: { functionKey, payload }, context });
const NAT = { accountId: 'nat', displayName: 'Natalie' };
const blockedBy = (key, category = 'new') => ({ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key, fields: { status: { statusCategory: { key: category } } } } });

beforeEach(() => { resetFake(); jira.me = NAT; });

// 1 · High: floraAnchored > 0 found nothing, so "Anchor changed" never showed and no @mention ever posted.
describe('the sample seed shows an anchor change', () => {
  it('posts a comment naming the decision\'s anchor after the anchor is saved, so the trigger and the panel both see it', async () => {
    jira.keepPosts = true;
    const { key, error } = await call('seedSample', { projectKey: 'KAN' });
    expect(error).toBeUndefined();
    const overlay = jira.properties[`${key}/petal-overlay`];
    const [decidedId, { items }] = Object.entries(overlay.anchors)[0];
    expect(items).toContain('MAX_RETRIES');
    const savedAt = jira.calls.indexOf(`saved ${key}/petal-overlay`);
    const later = jira.calls.slice(savedAt).filter((c) => c === `POST /rest/api/3/issue/${key}/comment`);
    expect(later.length).toBeGreaterThan(0);
    const thread = jira.comments[key].map((c) => ({ id: c.id, author: c.author.displayName, authorId: c.author.accountId, created: c.created, markdown: adfToMarkdown(c.body) }));
    const decided = thread.find((c) => c.id === decidedId);
    const hits = states.anchorHits(decided, items, thread.slice(-later.length));
    expect(hits.map((h) => h.anchors)).toEqual([['MAX_RETRIES']]);
    expect(jira.properties[`${key}/flora-states`].anchored).toBe(1);
  });

  it('the backfill refreshes an issue whose index says 0 anchored while its overlay has anchors, and leaves a true 0 alone', async () => {
    jira.projects = ['KAN'];
    jira.comments['KAN-9'] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** max 3 retries')];
    jira.comments['KAN-10'] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** one client')];
    jira.search = (jql) => (/floraDecided > 0/.test(jql) ? [
      { key: 'KAN-9', properties: { 'petal-overlay': { anchors: { c1: { items: ['MAX_RETRIES'] } } }, 'flora-states': { decided: 1, anchored: 0 } } },
      { key: 'KAN-10', properties: { 'petal-overlay': {}, 'flora-states': { decided: 1, anchored: 0 } } },
    ] : []);
    await backfillAnchored();
    expect(jira.properties['KAN-9/flora-states']?.anchored).toBe(1);
    expect(jira.calls).not.toContain('read comments KAN-10');
  });
});

// 2 · My focus showed KAN-13 for v5 and v6 of the same page, seven rows about one page.
describe('page changes: one row per issue per page, latest version only', () => {
  const flag = (version, over = {}) => ({ pageId: '77', pageTitle: 'Runbook Fee policy', version, proposalId: `prop-${version}`, at: `2026-11-1${version}T10:00:00.000Z`, ...over });
  it('keeps the newest version of each page', () => {
    expect(states.latestPageFlags([flag(5), flag(6), flag(3, { pageId: '88' })]).map((f) => `${f.pageId}:v${f.version}`)).toEqual(['77:v6', '88:v3']);
  });
  it('a cancelled newer version leaves the published older one standing', () => {
    expect(states.latestPageFlags([flag(5), flag(6, { state: 'cancelled' })]).map((f) => f.version)).toEqual([5]);
  });
});

// 3 · Your list said KAN-9 was blocked "on PAY-398"; the panel and Team said blocked by KAN-8.
describe('one blocker line on every surface', () => {
  it('says the direct blocker, and the root when the chain goes further', () => {
    expect(states.blockerText(['KAN-8'], null)).toBe('blocked by KAN-8');
    expect(states.blockerText(['KAN-8'], 'KAN-8')).toBe('blocked by KAN-8');
    expect(states.blockerText(['KAN-8', 'KAN-5'], 'PAY-398')).toBe('blocked by KAN-8, KAN-5 · root PAY-398');
    const by = new Map([['KAN-9', ['KAN-8']], ['KAN-8', ['KAN-3']], ['KAN-3', []]]);
    expect(states.rootOf('KAN-9', by)).toBe('KAN-3');
    expect(states.rootOf('KAN-3', by)).toBeNull();
    expect(states.rootOf('A', new Map([['A', ['B']], ['B', ['A']]]))).toBeNull(); // a loop has no root, and stops
  });

  const myIssues = () => {
    jira.comments['KAN-9'] = [
      comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on PAY-398, we need the idempotency keys before any retry is safe.'),
      comment('c2', 'nat', 'Natalie', 14, '**Next:** roll the flag to 10% once KAN-8 is merged'),
    ];
    const issue = (key, links) => ({ key, fields: { summary: key === 'KAN-9' ? 'Retry failed payouts automatically' : 'Webhook retries', issuelinks: links, status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: {} });
    jira.search = () => [issue('KAN-9', [blockedBy('KAN-8')]), issue('KAN-8', [blockedBy('KAN-3')])];
  };
  it('Your list leads with the Jira link, as the panel and Team do, with the root', async () => {
    myIssues();
    const { yourList } = await getMyFocus();
    const kan9 = yourList.find((l) => l.startsWith('KAN-9'));
    expect(kan9).toMatch(/^KAN-9: Blocked by KAN-8 · root KAN-3 · roll the flag/);
    expect(yourList.find((l) => l.startsWith('KAN-8'))).toMatch(/^KAN-8: Blocked by KAN-3 · Webhook retries/);
  });
  it('Team says the same words for the same issue', async () => {
    jira.search = () => [
      { key: 'KAN-9', fields: { summary: 'Retry', project: { key: 'KAN' }, issuelinks: [blockedBy('KAN-8')] } },
      { key: 'KAN-8', fields: { summary: 'Webhook retries', project: { key: 'KAN' }, issuelinks: [blockedBy('KAN-3')] } },
    ];
    const { rows } = await call('teamBlocked', { projects: ['KAN'], save: true });
    expect(rows.find((r) => r.key === 'KAN-9').why).toBe('blocked by KAN-8 · root KAN-3');
    expect(rows.find((r) => r.key === 'KAN-8').why).toBe('blocked by KAN-3');
  });
});

// 4 · "Decision register · 8" over "chain verified · 0 records", and the actor column said "Petal for Jira".
describe('the register counts what it shows and names the person', () => {
  const app = (id, day, text) => ({ id, author: { accountId: 'app-1', displayName: 'Petal for Jira', accountType: 'app' }, created: T(day), body: { version: 1, type: 'doc', content: text.split('\n\n').map((p) => adf(p).content[0]) } });
  it('a decision the app posted from Slack is credited to the person who recorded it', async () => {
    jira.comments['KAN-9'] = [comment('c1', 'nat', 'Natalie', 4, '**Decided:** max 3 retries'), app('c5', 14, '**Decided:** ship Friday. Because: the fix landed.\n\nRecorded from Slack by Dana.')];
    jira.search = () => [{ key: 'KAN-9', fields: { summary: 'Retry', project: { key: 'KAN' }, issuetype: { name: 'Task' } }, properties: { 'petal-overlay': { owners: { c5: { accountId: 'dana', name: 'Dana', by: 'Dana (Slack)' } } } } }];
    await appendLedger('KAN-9', [{ commentId: 'c1', field: 'Owner', old: null, new: 'Natalie', by: 'Natalie', at: T(5) }]);
    const { rows, chain } = await call('decisionRegister', { projects: ['KAN'] });
    const slack = rows.find((r) => r.text.startsWith('ship Friday'));
    expect([slack.who, slack.recordedBy]).toEqual(['Dana', 'Dana']);
    expect(slack.because).toBe('the fix landed'); // stops at the paragraph break, before "Recorded from Slack by Dana"
    expect(rows.map((r) => r.who)).not.toContain('Petal for Jira');
    expect(states.chainLine(chain, rows)).toBe('Edit history chain verified · 2 decisions · 1 edit');
    expect(states.chainLine(chain, [slack])).toBe('Edit history chain verified · 1 decision · 0 edits');
  });
  it('a Slack decision\'s Not taken stops at its paragraph, not at the end of the comment', async () => {
    jira.comments['KAN-9'] = [app('c5', 14, '**Decided:** ship Friday. Not taken: wait for Monday.\n\nRecorded from Slack by Dana.')];
    jira.search = () => [{ key: 'KAN-9', fields: { summary: 'Retry', project: { key: 'KAN' }, issuetype: { name: 'Task' } }, properties: {} }];
    const { rows: [row] } = await call('decisionRegister', { projects: ['KAN'] });
    expect([row.text, row.notTaken]).toEqual(['ship Friday', 'wait for Monday']);
  });
});

// 5 · The glance label was cut to "N…", the next step sat in a red lozenge, and the glance opened the whole panel.
describe('the issue glance', () => {
  it('keeps the lozenge short and never red', () => {
    const cases = [
      [{ next: 'roll the flag to 10% in production once KAN-8 is merged, Mei owns it', blockers: ['KAN-8'] }, { label: 'Blocked by KAN-8', type: 'inprogress' }],
      [{ next: '', blockers: ['KAN-8', 'KAN-5'] }, { label: 'Blocked by KAN-8 +1', type: 'inprogress' }],
      [{ next: 'ship it', blockers: [] }, { label: 'Ready', type: 'inprogress' }],
      [{ next: '', blockers: [] }, { label: 'Not set', type: 'default' }],
    ];
    for (const [input, value] of cases) expect(states.glanceStatus(input)).toEqual({ type: 'lozenge', value });
    expect(states.glanceStatus({ next: '', blockers: ['ABCDEFGHIJ-123456'] }).value.label.length).toBeLessThanOrEqual(20);
  });
  it('the glance view is the next step and what it waits on, from one read', async () => {
    jira.issues['KAN-9'] = { key: 'KAN-9', fields: { issuelinks: [{ ...blockedBy('KAN-8'), inwardIssue: { key: 'KAN-8', fields: { summary: 'Webhook retries', status: { name: 'To Do', statusCategory: { key: 'new' } } } } }] }, properties: { 'flora-states': { next: 'roll the flag to 10%', open: 1, decided: 3 } } };
    expect(await call('glanceView', { issueKey: 'KAN-9' })).toEqual({ next: 'Roll the flag to 10%.', blockers: [{ key: 'KAN-8', summary: 'Webhook retries', status: 'To Do' }], open: 1, decided: 3 });
    expect(jira.calls.filter((c) => c.startsWith('GET'))).toHaveLength(1);
  });
});

// 6 · "Linked as U0SHARE03" and "unassigned · ·".
describe('plain labels', () => {
  it('a root with no status reads without empty separators', () => {
    expect(states.rootText({ owner: 'unassigned', status: '', since: null, holding: ['KAN-7', 'KAN-6'] })).toBe('unassigned · holding KAN-7, KAN-6');
  });
  it('a Slack link names the workspace when Slack told us, else just Slack, never the member ID', async () => {
    const code = await channels.issuePairCode('U0SHARE03', { issueKey: 'KAN-9', text: 'ship', teamDomain: 'acme' });
    await channels.pairSlack({ accountId: 'nat', name: 'Natalie', slackUserId: code });
    expect((await channels.channelSettings('nat')).linked).toBe('Linked to Slack · acme.slack.com');
    await channels.pairSlack({ accountId: 'sam', name: 'Sam', slackUserId: 'U0SAMSAM1' });
    expect((await channels.channelSettings('sam')).linked).toBe('Linked to Slack');
    expect((await channels.channelSettings('lee')).linked).toBeNull();
  });
});

// 7 · "Reading the discussion…" took 10 to 18 s: the panel's reads ran in two waves.
describe('the discussion loads in one wave', () => {
  it('starts the policy flags and the ledger before the comments come back', async () => {
    jira.comments['KAN-9'] = [comment('c1', 'nat', 'Natalie', 4, '**Next:** ship it')];
    await call('discussion', { issueKey: 'KAN-9' });
    const flags = jira.calls.indexOf('GET /rest/api/3/issue/KAN-9/properties/policy-review-flags');
    expect(flags).toBeGreaterThanOrEqual(0);
    expect(flags).toBeLessThan(jira.calls.indexOf('read comments KAN-9'));
  });
});

// The panel's decision cards read Because and Not taken with their own patterns, which ran on into "Recorded from Slack by".
describe('one clause reader for the register and the panel', () => {
  const slack = 'ship Friday. Because: the fix landed. Not taken: wait for Monday.\n\nRecorded from Slack by Dana.';
  it('reads each clause up to the next clause or the paragraph break', () => {
    expect([states.clauseOf(slack, 'because'), states.clauseOf(slack, 'not taken'), states.clauseOf('ship it', 'because')]).toEqual(['the fix landed', 'wait for Monday', '']);
  });
  it('leaves the decision and the paragraphs after it when the clauses are taken out', () => {
    expect(states.withoutClauses(slack)).toBe('ship Friday.\n\nRecorded from Slack by Dana.');
  });
});
