// Round 31 (Flora): QA bugs 1–6 and 11–14, persona findings H2, M2, M4, L1 and L3. Each test fails on 38a8abe.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { comment, jira, resetFake, secrets } from './fake-forge.js';
import { labelParagraph } from '../src/adf.js';
import { editedText, issueChanges, prdLine } from '../src/prd.js';
import { notTakenOptions, stateIndex, statesOf } from '../src/states.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, getIssueStates, onIssueEvent, slackEvents } = await import('../src/index.js');
const { issuePairCode, pairSlack, pairedAccount } = await import('../src/channels.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const TODO = { name: 'To Do', statusCategory: { key: 'new' } };
const DONE = { name: 'Done', statusCategory: { key: 'done' } };
const issue = (key, status = TODO, extra = {}) => ({ key, fields: { summary: `${key} work`, issuelinks: [], issuetype: { name: 'Task' }, status, project: { key: key.split('-')[0] }, ...extra }, properties: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'nat', displayName: 'Natalie' }; });

describe('QA 1 · Waiting on you past the first 8 issues', () => {
  it('the first read says watched issues wait, so the page asks for the rest', async () => {
    const owned = [issue('OPS-1'), issue('OPS-2')];
    const watched = Array.from({ length: 10 }, (_, i) => issue(`OPS-${i + 3}`)); // OPS-11 is the ninth issue the watch search returns
    for (const i of [...owned, ...watched]) jira.comments[i.key] = [comment('c1', 'sam', 'Sam', 4, 'plain note')];
    const mention = { ...comment('n1', 'sam', 'Sam', 5, '**Next:** Natalie checks the retry cap'), body: { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Next:', marks: [{ type: 'strong' }] }, { type: 'text', text: ' ' }, { type: 'mention', attrs: { id: 'nat', text: '@Natalie' } }, { type: 'text', text: ' checks the retry cap' }] }] } };
    jira.comments['OPS-11'] = [mention];
    jira.search = (jql) => (/watcher/.test(jql) ? [...owned, ...watched] : /assignee/.test(jql) ? owned : []);
    const first = await call('myFocus', { first: true });
    expect(first.waiting.map((r) => r.key)).not.toContain('OPS-11');
    expect(first.pending).toBeGreaterThan(0);
    const full = await call('myFocus');
    expect(full.waiting.map((r) => r.key)).toContain('OPS-11');
  });
});

describe('QA 2 · a Blocked comment naming SHA-256 or UTF-8', () => {
  it('names no blocker Jira does not know', async () => {
    jira.issues['PAY-5'] = issue('PAY-5');
    jira.comments['PAY-5'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** the SHA-256 of the UTF-8 payload differs from the vendor')];
    const d = await call('discussion', { issueKey: 'PAY-5' });
    expect(d.blockers).toEqual([]);
    jira.issues['PAY-5'].properties = { 'flora-states': jira.properties['PAY-5/flora-states'] };
    expect((await call('glanceView', { issueKey: 'PAY-5' })).blockers).toEqual([]);
    expect(jira.properties['PAY-5/flora-states'].blockedOn).toEqual([]);
  });
});

describe('QA 3 · Team view reads every Blocked comment', () => {
  it('keeps an issue blocked by an earlier comment when the latest names a Done issue', async () => {
    jira.issues['PAY-7'] = issue('PAY-7');
    jira.issues['PAY-8'] = issue('PAY-8', DONE);
    jira.comments['PAY-2'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on PAY-7, the ledger export'), comment('c2', 'nat', 'Natalie', 6, '**Blocked:** on PAY-8 too')];
    jira.search = () => [issue('PAY-2')];
    const { rows } = await call('teamBlocked', { projects: ['PAY'], save: true });
    expect(rows.map((r) => r.key)).toEqual(['PAY-2']);
    expect(rows[0].blockedBy).toEqual(['PAY-7']);
  });
});

describe('QA 4 · two picks saved at once', () => {
  it('keeps both tags and records both edits', async () => {
    jira.comments['PAY-9'] = [comment('c1', 'sam', 'Sam', 4, 'one budget'), comment('c2', 'sam', 'Sam', 5, 'ship Friday')];
    await Promise.all([call('tag', { issueKey: 'PAY-9', commentId: 'c1', label: 'Decided' }), call('tag', { issueKey: 'PAY-9', commentId: 'c2', label: 'Next' })]);
    expect(Object.keys(jira.properties['PAY-9/petal-overlay'].tags).sort()).toEqual(['c1', 'c2']);
  });
});

describe('QA 5 · a wrong pairing code', () => {
  it('leaves the existing Slack link in place', async () => {
    const code = await issuePairCode('U0FIRST');
    await pairSlack({ accountId: 'nat', name: 'Natalie', slackUserId: code });
    expect((await pairSlack({ accountId: 'nat', name: 'Natalie', slackUserId: 'ZZZZZZ' })).error).toMatch(/unknown/);
    expect(await pairedAccount('U0FIRST')).toEqual({ accountId: 'nat', name: 'Natalie' });
  });
});

describe('QA 6 · Rovo sees whether a blocker is Done', () => {
  it('marks a Blocked whose blockers are all Done as cleared', async () => {
    jira.issues['PAY-8'] = issue('PAY-8', DONE);
    jira.comments['PAY-3'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on PAY-8')];
    const { blocked } = await getIssueStates({ issueKey: 'PAY-3' });
    expect(blocked[0].cleared).toBe(true);
    expect(blocked[0].blockers).toEqual([{ key: 'PAY-8', status: 'Done', done: true }]);
  });
});

describe('QA 11 · /decided with an underscore project key', () => {
  it('reads MY_PROJ-12 as an issue key, not a usage error', async () => {
    secrets.channels = { signingSecret: 'test-signing-secret' };
    const body = 'command=%2Fdecided&user_id=U0NEW&text=MY_PROJ-12+ship+Friday';
    const ts = Math.floor(Date.now() / 1000);
    const res = await slackEvents({ body, headers: { 'X-Slack-Request-Timestamp': [String(ts)], 'X-Slack-Signature': [`v0=${createHmac('sha256', 'test-signing-secret').update(`v0:${ts}:${body}`).digest('hex')}`] } });
    expect(JSON.stringify(res.body)).not.toMatch(/Usage/);
    expect(JSON.stringify(res.body)).toMatch(/MY_PROJ-12/);
  });
});

describe('QA 12 · floraBlocked counts live blockers only', () => {
  it('a Blocked whose named issues are all Done is not counted', () => {
    const s = statesOf([{ id: 'a', author: 'Nat', created: '2026-11-04T10:00:00.000Z', markdown: '**Blocked:** on PAY-8' }]);
    const index = stateIndex(s, null, { isDone: (k) => k === 'PAY-8' });
    expect(index.blocked).toBe(0);
    expect(index.blockedOn).toEqual([]);
  });
});

describe('QA 13 · writing the label into a comment', () => {
  it('keeps the author\'s own bold opener and leaves one space', () => {
    const doc = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Note:', marks: [{ type: 'strong' }] }, { type: 'text', text: ' we ship Friday' }] }] };
    const out = labelParagraph('Decided', doc).content[0].content.map((n) => n.text).join('');
    expect(out).toBe('Decided: Note: we ship Friday');
    const labelled = { ...doc, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Next:', marks: [{ type: 'strong' }] }, { type: 'text', text: ' we ship Friday' }] }] };
    expect(labelParagraph('Decided', labelled).content[0].content.map((n) => n.text).join('')).toBe('Decided: we ship Friday');
  });
});

describe('QA 14 · Not taken with a number', () => {
  it('keeps "1,000" whole', () => {
    expect(notTakenOptions('a 1,000 req/s cap, and a queue')).toEqual(['a 1,000 req/s cap', 'a queue']);
  });
});

describe('personas H2 · a description edit on the spec line', () => {
  const since = '2026-11-20T00:00:00.000Z';
  const edit = (fromString, toString) => issueChanges({ key: 'PAY-440', summary: 'Retry report', created: '2026-11-01T00:00:00.000Z', decisions: [], changelog: [{ created: '2026-11-23T00:00:00.000Z', author: 'Siew Ling', items: [{ field: 'description', fromString, toString }] }] }, since, () => 'new');
  it('names the words that changed', () => {
    expect(edit('we use teh shared budget', 'we use the shared budget')[0].text).toBe('Description edited: "teh" → "the"');
    expect(editedText('Title', 'Retry report', 'Retry report for finance').text).toBe('Title edited: added "for finance"');
  });
  it('a typo fix is shown but not counted as a scope change', () => {
    const line = prdLine({ version: 7, approved: true }, edit('we use teh shared budget', 'we use the shared budget'));
    expect(line.title).toBe('Since v7 was approved: nothing changed');
    expect(line.shown).toHaveLength(1);
    const big = prdLine({ version: 7, approved: true }, edit('retry three times', 'retry five times with a separate webhook budget and alerts'));
    expect(big.title).toBe('Since v7 was approved: 1 scope change');
  });
  it('an edit row opens the issue history, not just the issue', () => {
    expect(edit('a', 'b')[0].history).toBe(true);
  });
});

describe('personas M2 · a spec page over more issues than are read', () => {
  it('says which part the line counts', () => {
    const line = prdLine({ version: 7, approved: true }, [{ kind: 'decision', key: 'PAY-1', text: 'x', at: '2026-11-23T00:00:00.000Z', by: 'Mei' }], { capped: { read: 20, named: 34 } });
    expect(line.title).toBe('Since v7 was approved in the first 20 of 34 issues: 1 decision');
  });
});

describe('personas M4 · QA asks "decided since my test plan"', () => {
  it('the index carries the latest decision date for floraDecidedAt', () => {
    const s = statesOf([{ id: 'a', author: 'Mei', created: '2026-11-21T10:00:00.000Z', markdown: '**Decided:** one budget' }]);
    expect(stateIndex(s).latestDecidedAt).toBe('2026-11-21T10:00:00.000Z');
  });
});

describe('personas L1 · a QA reopen on the spec line', () => {
  it('reads Reopened, still counted as a slip', () => {
    const categoryOf = (id) => ({ 3: 'indeterminate', 10: 'done' })[id];
    const out = issueChanges({ key: 'PAY-9', summary: 'x', created: '2026-11-01T00:00:00.000Z', decisions: [], changelog: [{ created: '2026-11-23T00:00:00.000Z', author: 'Kavitha', items: [{ field: 'status', from: '10', to: '3', fromString: 'Done', toString: 'In Progress' }] }] }, '2026-11-20T00:00:00.000Z', categoryOf);
    expect(out[0]).toMatchObject({ kind: 'slip', label: 'Reopened', text: 'Reopened from Done to In Progress' });
    expect(prdLine({ version: 7, approved: true }, out).title).toBe('Since v7 was approved: 1 slip');
  });
});

describe('personas L3 · comments on issues nobody uses Flora on', () => {
  it('the app writes no property for an issue with no states', async () => {
    jira.comments['OPS-3'] = [comment('c1', 'sam', 'Sam', 4, 'just chatting')];
    await onIssueEvent({ issue: { key: 'OPS-3' }, comment: { id: 'c1' } });
    expect(jira.properties['OPS-3/flora-states']).toBeUndefined();
  });
});
