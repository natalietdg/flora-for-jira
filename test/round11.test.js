// Round 11: findings from the live dev site on 2026-11-21. Each block was written before its fix and run red first.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { T, adf, comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, backfillAnchored, getMyFocus } = await import('../src/index.js');
const states = await import('../src/states.js');
const { adfToMarkdown } = await import('../src/adf.js');
const { appendLedger } = await import('../src/ledger.js');
const channels = await import('../src/channels.js');
const { commentBody, sampleComments, sampleUnmarked, SAMPLE_SUMMARY } = await import('../src/sample.js');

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
    jira.issues['PAY-398'] = { key: 'PAY-398', fields: { summary: 'Idempotency keys', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } }; // a real issue: a key Jira 404s is not a blocker
  };
  it('Your list leads with the Jira link, as the panel and Team do, with the root', async () => {
    myIssues();
    const { yourList } = await getMyFocus();
    const kan9 = yourList.find((l) => l.startsWith('KAN-9'));
    expect(kan9).toMatch(/^KAN-9: Blocked by KAN-8, PAY-398 · root KAN-3 · roll the flag/); // round 12: the comment-named blocker joins the link's row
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
      [{ next: 'roll the flag to 10% in production once KAN-8 is merged, Mei owns it', blockers: ['KAN-8'] }, { label: 'Waits on KAN-8', type: 'inprogress' }],
      [{ next: '', blockers: ['KAN-8', 'KAN-5'] }, { label: 'Waits on 2 issues', type: 'inprogress' }], // round 23: a key is never clipped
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
    await channels.pairSlack({ accountId: 'sam', name: 'Sam', slackUserId: await channels.issuePairCode('U0SAMSAM1', null) });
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

// A chip placed in Today keeps the text it had when placed: KAN-9's said "once PAY-431 is merged" after the thread moved on.
describe('placed focus items follow the live list', () => {
  const live = [{ ref: 'KAN-9|next:c2', issueKey: 'KAN-9', kind: 'Waiting', waitingOn: 'blocked by KAN-8', text: 'roll the flag to 10% once KAN-8 is merged', who: 'Natalie' }];
  const stale = { ref: 'KAN-9|next:c1', issueKey: 'KAN-9', kind: 'Next', text: 'roll the flag to 10% once PAY-431 is merged', who: 'Natalie', lz: 'next' };
  const focus = (items) => ({ date: '2026-11-21', expanded: true, lanes: { today: items, tomorrow: [], later: [] } });
  it('a placed Next takes its issue\'s live next step and blocker line; anything else stays as placed', () => {
    const other = { ref: 'KAN-3|open:c9', issueKey: 'KAN-3', kind: 'Open question', text: 'which budget?', who: 'Sam', lz: 'open' };
    expect(states.refreshLanes(focus([stale, other]), live).lanes.today).toEqual([
      { ref: 'KAN-9|next:c2', issueKey: 'KAN-9', kind: 'Blocked by KAN-8', text: 'roll the flag to 10% once KAN-8 is merged', who: 'Natalie', lz: 'blocked' },
      other,
    ]);
  });
  it('Rovo\'s "what is my focus today" reads the refreshed lane', async () => {
    jira.comments['KAN-9'] = [comment('c1', 'nat', 'Natalie', 4, '**Next:** roll the flag to 10% once PAY-431 is merged'), comment('c2', 'nat', 'Natalie', 14, '**Next:** roll the flag to 10% once KAN-8 is merged')];
    jira.search = () => [{ key: 'KAN-9', fields: { summary: 'Retry', issuelinks: [blockedBy('KAN-8')], status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: {} }];
    await (await import('./fake-forge.js')).store.set('focus:nat', { ...focus([stale]), date: new Date().toISOString().slice(0, 10) }); // set today (UTC: no time zone in the fake)
    expect((await getMyFocus()).today).toEqual(['KAN-9: Blocked by KAN-8 · roll the flag to 10% once KAN-8 is merged']);
  });
});

// "Create sample issue" timed out at Forge's 25 s limit and left KAN-14 and KAN-15 half made.
describe('the sample seed fits the time limit and finishes a partial sample', () => {
  const LIMIT = 20000; // well inside Forge's 25 s
  const seedUntilDone = async () => {
    const calls = [];
    for (let n = 0; n < 20; n += 1) {
      const start = jira.clock;
      const result = await call('seedSample', { projectKey: 'KAN' });
      calls.push(jira.clock - start);
      if (result.error) throw new Error(result.error);
      if (!result.more) return { result, calls };
    }
    throw new Error('seed never finished');
  };
  const thread = (key) => jira.comments[key].map((c) => adfToMarkdown(c.body));
  beforeEach(() => { jira.keepPosts = true; jira.latency = 500; vi.spyOn(Date, 'now').mockImplementation(() => Date.parse('2026-11-21T12:00:00.000Z') + jira.clock); });
  afterEach(() => vi.restoreAllMocks());

  it('builds the sample in steps that each stay well under 25 s, and the result is whole', async () => {
    const { result, calls } = await seedUntilDone();
    expect(Math.max(...calls)).toBeLessThan(LIMIT);
    expect(thread(result.key)).toHaveLength(41);
    expect(Object.values(jira.properties[`${result.key}/petal-overlay`].anchors)[0].items).toEqual(['MAX_RETRIES']);
    expect(thread(result.unmarked)).toHaveLength(sampleUnmarked().length);
    expect(jira.created).toBe(4); // dependent, Idempotency keys (Done), sample, unmarked
  });

  it('finishes a sample a timed-out seed left behind, with no duplicate issues or comments', async () => {
    const posted = sampleComments('KAN-14').slice(0, 12);
    jira.issues['KAN-14'] = { key: 'KAN-14', fields: { summary: 'Webhook retries', issuelinks: [] } };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields: { summary: SAMPLE_SUMMARY, issuelinks: [] } };
    jira.comments['KAN-15'] = posted.map((c, i) => ({ id: `old${i}`, author: { ...NAT, accountType: 'atlassian' }, created: c.at, body: commentBody(c.text) }));
    jira.created = 15;
    jira.search = (jql) => (jql.includes(SAMPLE_SUMMARY) ? [{ key: 'KAN-15', fields: jira.issues['KAN-15'].fields, properties: {} }] : []);
    const { result } = await seedUntilDone();
    expect([result.key, result.dependent]).toEqual(['KAN-15', 'KAN-14']);
    expect(thread('KAN-15').slice(0, 40)).toEqual(sampleComments('KAN-14').map((c) => adfToMarkdown(commentBody(c.text))));
    expect(thread('KAN-15')).toHaveLength(41);
    expect(jira.issues['KAN-15'].fields.issuelinks.map((l) => l.inwardIssue.key)).toEqual(['KAN-14']);
    expect(Object.values(jira.issues).filter((i) => i.fields.summary === SAMPLE_SUMMARY)).toHaveLength(1);
  });
});
describe('a seed cut off after its picks were saved', () => {
  afterEach(() => vi.restoreAllMocks());
  it('is finished too, and a finished sample is left alone', async () => {
    jira.keepPosts = true;
    jira.issues['KAN-14'] = { key: 'KAN-14', fields: { summary: 'Webhook retries', issuelinks: [] } };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields: { summary: SAMPLE_SUMMARY, issuelinks: [] } };
    jira.comments['KAN-15'] = sampleComments('KAN-14').map((c, i) => ({ id: `old${i}`, author: { ...NAT, accountType: 'atlassian' }, created: c.at, body: commentBody(c.text) }));
    jira.properties['KAN-15/petal-overlay'] = { anchors: { old5: { items: ['MAX_RETRIES'] } } };
    jira.created = 15;
    jira.search = (jql) => (jql.includes(SAMPLE_SUMMARY) ? [{ key: 'KAN-15', fields: jira.issues['KAN-15'].fields, properties: { 'petal-overlay': jira.properties['KAN-15/petal-overlay'] } }] : []);
    let result = { more: true };
    for (let n = 0; n < 5 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN' });
    expect([result.key, jira.comments['KAN-15'].length, jira.created]).toEqual(['KAN-15', 41, 16]); // only the unmarked sample is new
    result = await call('seedSample', { projectKey: 'KAN' });
    expect(result.key).not.toBe('KAN-15'); // the next press makes a new sample
  });
});

// Live: KAN-15 showed two ANCHOR CHANGED rows for one decision, and Your list mixed "BLOCKED BY KAN-3" with "BLOCKED · on PAY-398, …".
describe('one row per decision, one blocked label style', () => {
  it('folds a decision\'s anchor hits into its latest, counting the earlier ones', () => {
    const hit = (id, evidence, at) => ({ id, kind: 'anchor', key: 'KAN-15', text: 'max 3 retries', evidence, url: null, at, clear: { action: 'stillHolds' } });
    const page = { id: 'page:KAN-15:77:6', kind: 'page', key: 'KAN-15', text: 'v6', evidence: '', url: null, at: '2026-11-10T00:00:00Z', clear: {} };
    const { shown, more } = states.changedList([hit('anchor:KAN-15:c5:c38', 'PR #231 changed MAX_RETRIES', '2026-11-20T00:00:00Z'), hit('anchor:KAN-15:c5:KAN-3:c2', 'KAN-3 · PR #236 changed MAX_RETRIES', '2026-11-21T00:00:00Z'), page]);
    expect(shown.map((i) => `${i.kind}:${i.evidence}`)).toEqual(['anchor:KAN-3 · PR #236 changed MAX_RETRIES · 1 earlier', 'page:']);
    expect(more).toBe(0);
    expect(states.changedList([hit('anchor:KAN-15:c5:c38', 'x', '2026-11-20T00:00:00Z'), hit('anchor:KAN-15:c5:c40', 'y', '2026-11-21T00:00:00Z')], { 'anchor:KAN-15:c5:c40': { reason: 'fine' } }).shown).toEqual([]); // put away is the whole decision
  });
  it('a Blocked comment that names an issue reads "Blocked on PAY-398", its wording without the repeated "on PAY-398,"', () => {
    const row = (text) => states.myList([{ ref: 'KAN-7|blocked:c9', issueKey: 'KAN-7', summary: 'Retry', kind: 'Blocked', text, who: 'Natalie', since: '2026-11-14T00:00:00Z' }])[0];
    expect([row('on PAY-398, we need the idempotency keys before any retry is safe.').label, row('on PAY-398, we need the idempotency keys before any retry is safe.').text]).toEqual(['Blocked on PAY-398', 'We need the idempotency keys before any retry is safe.']);
    expect([row('waiting on legal sign-off').label, row('waiting on legal sign-off').text]).toEqual(['Blocked', 'waiting on legal sign-off']);
    expect(row('on KAN-7 and PAY-398: keys first').label).toBe('Blocked on PAY-398'); // its own key is not a blocker
  });
});
