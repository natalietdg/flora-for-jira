// Round 16 · D: on a Confluence PRD, what changed in the Jira work it names since its approved version.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dueAfterScheduledVersion, issueChanges, issueKeysOnPage, jqlQueriesOnPage, pageText, prdBaseline, prdLine, withScheduledSlips, withSpecSaid } from '../src/prd.js';
import { clauseOf, decisionsCsv, withoutClause, withoutClauses } from '../src/states.js';
import { comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
vi.mock('@forge/resolver', () => ({ default: class { constructor() { this.defs = {}; } define(n, f) { this.defs[n] = f; } getDefinitions() { return this.defs; } } }));
const { handler, prdState, prdTitle } = await import('../src/index.js');

const MACRO = (key) => `<ac:structured-macro ac:name="jira" ac:schema-version="1"><ac:parameter ac:name="server">System Jira</ac:parameter><ac:parameter ac:name="key">${key}</ac:parameter></ac:structured-macro>`;
const categories = { 1: 'new', 3: 'indeterminate', 10001: 'done' }; // status ids: To Do, In Progress, Done
const categoryOf = (name) => categories[name] ?? 'indeterminate';

describe('issueKeysOnPage', () => {
  it('reads Jira macros and /browse links, once each, in page order', () => {
    expect(issueKeysOnPage(`<p>See <a href="https://x.atlassian.net/browse/KAN-7">KAN-7</a></p>${MACRO('KAN-2')}${MACRO('KAN-7')}`)).toEqual(['KAN-7', 'KAN-2']);
  });
  it('is empty for a page that names no issue', () => { expect(issueKeysOnPage('<p>No work here</p>')).toEqual([]); });
});

describe('prdBaseline', () => {
  const page = { version: 9, versionAt: '2026-11-25T00:00:00.000Z' };
  it('counts from the newest Policy Approvals receipt: the approved version', () => {
    expect(prdBaseline({ page, receipts: [{ version: 5, mergedAt: '2026-11-10T00:00:00.000Z' }, { version: 7, mergedAt: '2026-11-20T00:00:00.000Z' }] })).toEqual({ version: 7, at: '2026-11-20T00:00:00.000Z', approved: true });
  });
  it('without Policy Approvals, counts from the page version', () => {
    expect(prdBaseline({ page, receipts: [] })).toEqual({ version: 9, at: '2026-11-25T00:00:00.000Z', approved: false });
  });
  it('a later Still holds moves the count forward and names who said so', () => {
    expect(prdBaseline({ page, receipts: [], stillHolds: { at: '2026-11-26T00:00:00.000Z', by: 'Mei' } })).toMatchObject({ at: '2026-11-26T00:00:00.000Z', heldBy: 'Mei' });
  });
});

describe('issueChanges', () => {
  const since = '2026-11-20T00:00:00.000Z';
  const base = { key: 'KAN-1', summary: 'Retry budget', created: '2026-11-01T00:00:00.000Z', decisions: [], changelog: [] };
  it('a decision recorded after the baseline counts; one before it does not', () => {
    const out = issueChanges({ ...base, decisions: [{ text: 'max 3 retries', at: '2026-11-21T00:00:00.000Z', by: 'Mei' }, { text: 'old', at: '2026-11-02T00:00:00.000Z', by: 'Mei' }] }, since, categoryOf);
    expect(out).toEqual([{ kind: 'decision', key: 'KAN-1', text: 'max 3 retries', at: '2026-11-21T00:00:00.000Z', by: 'Mei', commentId: null }]);
  });
  it('a new issue and an edited description are scope changes', () => {
    expect(issueChanges({ ...base, created: '2026-11-22T00:00:00.000Z', createdBy: 'Dana' }, since, categoryOf).map((c) => [c.kind, c.text])).toEqual([['scope', 'Added: Retry budget']]);
    expect(issueChanges({ ...base, changelog: [{ created: '2026-11-23T00:00:00.000Z', author: 'Arjun', items: [{ field: 'description' }] }] }, since, categoryOf).map((c) => [c.kind, c.text])).toEqual([['scope', 'Description edited']]);
  });
  it('only backward moves are slips: a later due date, another sprint, a reopened issue', () => {
    const at = '2026-11-24T00:00:00.000Z';
    const out = issueChanges({ ...base, changelog: [{ created: at, author: 'Arjun', items: [
      { field: 'duedate', from: '2026-12-01', to: '2026-12-15' },
      { field: 'duedate', from: '2026-12-15', to: '2026-12-10' }, // earlier: not a slip
      { field: 'Sprint', from: '14', to: '15', fromString: 'Sprint 14', toString: 'Sprint 15' },
      { field: 'Sprint', from: '15', to: '14', fromString: 'Sprint 15', toString: 'Sprint 14' }, // earlier: not a slip
      { field: 'status', from: '10001', to: '3', fromString: 'Done', toString: 'In Progress' },
      { field: 'status', from: '1', to: '3', fromString: 'To Do', toString: 'In Progress' }, // forward: not a slip
    ] }] }, since, categoryOf);
    expect(out.map((c) => c.text)).toEqual(['Due date moved from 1 Dec 2026 to 15 Dec 2026', 'Moved from Sprint 14 to Sprint 15', 'Reopened from Done to In Progress']);
  });
});

describe('round 16 QA · times from Jira (+0800) and Confluence (Z) compare as instants', () => {
  it('an issue created before the approval, in +0800, is not a change after it', () => {
    // Live: v6 approved 12:18Z; KAN-11 created 15:45 +0800 = 07:45Z, earlier. As text "2026-11-15T15:45" sorts after.
    const out = issueChanges({ key: 'KAN-11', summary: 'Billing', created: '2026-11-15T15:45:00.000+0800', decisions: [], changelog: [] }, '2026-11-15T12:18:27.000Z', categoryOf);
    expect(out).toEqual([]);
  });
  it('one created after it, in +0800, is', () => {
    expect(issueChanges({ key: 'KAN-12', summary: 'Legal', created: '2026-11-15T21:00:00.000+0800', decisions: [], changelog: [] }, '2026-11-15T12:18:27.000Z', categoryOf)).toHaveLength(1);
  });
});

describe('round 16 QA · Flora majors', () => {
  const since = '2026-11-20T00:00:00.000Z';
  it('an issue added since the baseline is one row, not also its own edits and moves', () => {
    const out = issueChanges({ key: 'KAN-9', summary: 'New work', created: '2026-11-21T00:00:00.000Z', decisions: [], changelog: [{ created: '2026-11-22T00:00:00.000Z', author: 'Dana', items: [{ field: 'summary' }, { field: 'description' }, { field: 'status', from: '10001', to: '3' }] }] }, since, categoryOf);
    expect(out.map((c) => c.text)).toEqual(['Added: New work']);
  });
  it('a status is read by id: a same-named status in another project does not decide it', () => {
    const byId = (id) => ({ 10001: 'done', 3: 'indeterminate', 20: 'indeterminate' })[id];
    const out = issueChanges({ key: 'KAN-1', summary: 'x', created: '2026-11-01T00:00:00.000Z', decisions: [], changelog: [{ created: '2026-11-22T00:00:00.000Z', author: 'A', items: [{ field: 'status', from: '20', to: '3', fromString: 'Done', toString: 'In Progress' }] }] }, since, byId);
    expect(out).toEqual([]); // "Done" here is project B's in-progress status: no move back
  });
});

describe('prdLine', () => {
  const c = (kind, at) => ({ kind, key: 'KAN-1', text: kind, at, by: 'Mei' });
  it('says the counts after the baseline, decisions first', () => {
    const line = prdLine({ version: 7, approved: true }, [c('slip', '2026-11-24'), c('decision', '2026-11-21'), c('scope', '2026-11-22'), c('decision', '2026-11-23')]);
    expect(line.title).toBe('Since v7 was approved: 2 decisions, 1 scope change, 1 slip');
    expect(line.shown.map((x) => x.kind)).toEqual(['decision', 'decision', 'scope', 'slip']);
  });
  it('lists five, then says how many more', () => {
    const line = prdLine({ version: 3, approved: false }, Array.from({ length: 8 }, (_, i) => c('scope', `2026-11-2${i}`)));
    expect(line.title).toBe('Since v3: 8 scope changes');
    expect([line.shown.length, line.more]).toEqual([5, 3]);
  });
  it('says nothing changed, and who confirmed it when someone did', () => {
    expect(prdLine({ version: 7, approved: true, heldBy: 'Mei' }, []).title).toBe('Since Mei said it still holds: nothing changed');
  });
});

describe('prdState and the byline title, against fake Jira and Confluence', () => {
  beforeEach(() => {
    resetFake();
    jira.statuses = [{ id: '10001', name: 'Done', statusCategory: { key: 'done' } }, { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } }, { id: '20', name: 'Done', statusCategory: { key: 'indeterminate' } }];
    jira.pages['42'] = { version: 8, versionAt: '2026-11-25T00:00:00.000Z', storage: `<p>Scope</p>${MACRO('KAN-1')}`, properties: { 'policy-review-receipts': { receipts: [{ version: 7, mergedAt: '2026-11-20T00:00:00.000Z' }] } } };
    jira.issues['KAN-1'] = { key: 'KAN-1', fields: { summary: 'Retry budget', created: '2026-11-01T00:00:00.000Z', creator: { displayName: 'Dana' } }, changelog: { histories: [{ created: '2026-11-24T00:00:00.000Z', author: { displayName: 'Arjun' }, items: [{ field: 'status', from: '10001', to: '3', fromString: 'Done', toString: 'In Progress' }] }] } };
    jira.comments['KAN-1'] = [comment('c1', 'mei', 'Mei', 21, '**Decided:** max 3 retries')];
  });
  it('reads the page, the issue it names, its decisions and history', async () => {
    const state = await prdState('42');
    expect(state.title).toBe('Since v7 was approved: 1 decision, 1 slip');
    expect(state.shown.map((x) => [x.kind, x.text])).toEqual([['decision', 'Max 3 retries'], ['slip', 'Reopened from Done to In Progress']]);
    expect(state.shown[0].commentId).toBe('c1'); // Why this opens the exact decision comment
  });
  it('only someone who can edit the page can say it still holds; it keeps who and when', async () => {
    jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.pages['42'].ops = ['read'];
    expect((await handler.prdStillHolds({ context: { extension: { content: { id: '42' } } } })).error).toBe('Only someone who can edit this page can confirm it still holds.');
    jira.pages['42'].ops = ['read', 'update'];
    const state = await handler.prdStillHolds({ context: { extension: { content: { id: '42' } } } });
    expect(state.title).toBe('Since Mei said it still holds: nothing changed');
  });
  it('a key quoted in a code block is not work the page names', () => {
    expect(issueKeysOnPage(`${MACRO('KAN-1')}<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[curl /browse/KAN-99]]></ac:plain-text-body></ac:structured-macro>`)).toEqual(['KAN-1']);
  });
  it('names a newer approved version waiting for its date, and keeps who confirmed it', async () => {
    jira.issues['KAN-1'].properties = { 'policy-review-flags': { flags: [{ pageId: '42', state: 'scheduled', version: 8, effectiveDate: '2027-01-01' }] } };
    expect((await prdState('42')).next).toEqual({ version: 8, effectiveDate: '2027-01-01' });
    jira.me = { accountId: 'mei', displayName: 'Mei' };
    await handler.prdStillHolds({ context: { extension: { content: { id: '42' } } } });
    await handler.prdStillHolds({ context: { extension: { content: { id: '42' } } } });
    expect((await prdState('42')).held).toMatchObject({ by: 'Mei', earlier: 1 });
  });
  it('the byline shows the line; a page with no issues keeps its plain title', async () => {
    expect(await prdTitle({ extension: { content: { id: '42' } } })).toEqual({ title: 'Since v7 was approved: 1 decision, 1 slip' });
    jira.pages['43'] = { version: 1, versionAt: '2026-11-25T00:00:00.000Z', storage: '<p>Nothing</p>' };
    expect(await prdTitle({ extension: { content: { id: '43' } } })).toEqual({});
  });
});

describe('round 16 QA · Flora minors', () => {
  it('reads the query of a Jira macro that lists issues by JQL', () => {
    expect(jqlQueriesOnPage('<ac:structured-macro ac:name="jira"><ac:parameter ac:name="jqlQuery">project = KAN AND labels = &quot;prd&quot;</ac:parameter></ac:structured-macro>')).toEqual(['project = KAN AND labels = "prd"']);
  });
  it('a sprint carry-over is not a slip (round 19, Ben); a move to a later sprint is', () => {
    const sprintMove = (fromString, toString, to) => issueChanges({ key: 'KAN-1', summary: 'x', created: '2026-11-01T00:00:00.000Z', decisions: [], changelog: [{ created: '2026-11-22T00:00:00.000Z', author: 'A', items: [{ field: 'Sprint', from: '14', to, fromString, toString }] }] }, '2026-11-20T00:00:00.000Z', categoryOf);
    expect(sprintMove('Sprint 14', 'Sprint 14, Sprint 15', '14, 15')).toEqual([]);
    expect(sprintMove('Sprint 14', 'Sprint 15', '15')[0]).toMatchObject({ kind: 'slip', text: 'Moved from Sprint 14 to Sprint 15' });
  });
});

describe('slips against an approved version waiting for its date (round 17, Hui Min)', () => {
  const next = { version: 7, effectiveDate: '2027-01-01' };
  it('open work due after the date is a slip, naming both dates', () => {
    expect(dueAfterScheduledVersion({ key: 'KAN-11', due: '2027-01-15', done: false }, next)).toBe('Due 15 Jan 2027, after v7 takes effect 1 Jan 2027');
  });
  it('work due on or before the date, done work, undated work, or no scheduled version: no slip', () => {
    expect(dueAfterScheduledVersion({ key: 'A-1', due: '2027-01-01', done: false }, next)).toBeNull();
    expect(dueAfterScheduledVersion({ key: 'A-2', due: '2027-02-01', done: true }, next)).toBeNull();
    expect(dueAfterScheduledVersion({ key: 'A-3', due: null, done: false }, next)).toBeNull();
    expect(dueAfterScheduledVersion({ key: 'A-4', due: '2027-02-01', done: false }, null)).toBeNull();
  });
  it('one issue gives one row: the date joins its own due-date slip when there is one', () => {
    const moved = { kind: 'slip', key: 'KAN-11', text: 'Due date moved from 15 Dec 2026 to 15 Jan 2027', at: '2026-11-27T01:00:00.000Z', by: 'Natalie' };
    const out = withScheduledSlips([moved], [{ key: 'KAN-11', due: '2027-01-15', done: false }, { key: 'KAN-12', due: '2027-03-01', done: false }], next);
    expect(out.map((c) => [c.key, c.text])).toEqual([
      ['KAN-11', 'Due date moved from 15 Dec 2026 to 15 Jan 2027 · after v7 takes effect 1 Jan 2027'], // round 21: one date format, the new due date said once
      ['KAN-12', 'Due 1 Mar 2027, after v7 takes effect 1 Jan 2027'],
    ]);
    expect(prdLine({ version: 6, approved: true }, out).title).toBe('Since v6 was approved: 2 slips');
  });
});

describe('scope-story row: a decision names the spec text it overrides (round 19)', () => {
  const decision = (text) => ({ kind: 'decision', key: 'KAN-12', text, at: '2026-11-21T00:00:00.000Z', by: 'Mei', commentId: 'c9' });
  const approvedText = pageText('<table><tr><td>Pilot: <strong>100-user</strong>&nbsp;pilot.</td></tr></table>');
  it('matches the approved version, through tags, bold and a non-breaking space, ignoring case and quotes', () => {
    const [row] = withSpecSaid([decision('500-user pilot. Spec said: \u201c100-User Pilot\u201d')], { approvedText, approvedVersion: 6, liveText: '' });
    expect(row).toMatchObject({ specSaid: '100-User Pilot', text: '500-user pilot · spec v6 said "100-User Pilot"' });
  });
  it('found only on the live page says so; found nowhere keeps the claim and names who made it', () => {
    expect(withSpecSaid([decision('500-user pilot. Spec said: 100-user pilot')], { approvedText: '', approvedVersion: 6, liveText: approvedText })[0].text).toBe('500-user pilot · page says "100-user pilot"');
    expect(withSpecSaid([decision('500-user pilot. Spec said: 100 user pilot')], { approvedText, approvedVersion: 6, liveText: approvedText })[0].text).toBe('500-user pilot · Mei says the spec said "100 user pilot" · not found on this page');
  });
  it('a decision without the clause, or a slip, is left alone', () => {
    const plain = decision('max 3 retries. Because: partner limit');
    expect(withSpecSaid([plain], { approvedText, approvedVersion: 6 })).toEqual([plain]);
  });
  it('sorts first among decisions and is counted in the title', () => {
    const rows = withSpecSaid([decision('max 3 retries'), { ...decision('500-user pilot. Spec said: 100-user pilot'), at: '2026-11-01T00:00:00.000Z' }], { approvedText, approvedVersion: 6 });
    const line = prdLine({ version: 6, approved: true }, rows);
    expect(line.title).toBe('Since v6 was approved: 2 decisions (1 against the spec)');
    expect(line.shown[0].specSaid).toBe('100-user pilot');
  });
  it('the clause ends at Because, is read by the register, and goes in its own CSV column', () => {
    const text = 'Decided: 500-user pilot. Spec said: 100-user pilot. Because: legal cleared it';
    expect(clauseOf(text, 'spec said')).toBe('100-user pilot');
    expect(clauseOf(text, 'because')).toBe('legal cleared it');
    expect(withoutClauses(text)).toBe('Decided: 500-user pilot.');
    expect(decisionsCsv([{ key: 'KAN-12', text: '500-user pilot', specSaid: '100-user pilot' }]).split('\r\n')[0]).toContain('Not taken,Spec said,Settles');
  });
  it('prdState reads the approved version of the page, not the live one', async () => {
    resetFake();
    jira.pages['42'] = { version: 8, versionAt: '2026-11-25T00:00:00.000Z', storage: `<p>Pilot: 500 users</p>${MACRO('KAN-12')}`, versions: { 7: `<p>Pilot: 100-user pilot</p>${MACRO('KAN-12')}` }, properties: { 'policy-review-receipts': { receipts: [{ version: 7, mergedAt: '2026-11-20T00:00:00.000Z' }] } } };
    jira.issues['KAN-12'] = { key: 'KAN-12', fields: { summary: 'Pilot', created: '2026-11-01T00:00:00.000Z', creator: { displayName: 'Dana' } }, changelog: { histories: [] } };
    jira.comments['KAN-12'] = [comment('c9', 'mei', 'Mei', 21, '**Decided:** 500-user pilot. **Spec said:** 100-user pilot')];
    const state = await prdState('42');
    expect(state.title).toBe('Since v7 was approved: 1 decision against the spec');
    expect(state.shown[0].text).toBe('500-user pilot · spec v7 said "100-user pilot"');
  });
});

describe('round 20 · Spec said and slips, as the personas found them', () => {
  const approvedText = pageText('<p>Pilot: 100-user pilot.</p><p>Version 1.0</p>');
  const decision = (text, extra = {}) => ({ kind: 'decision', key: 'KAN-12', text, at: '2026-11-21T00:00:00.000Z', by: 'Mei', ...extra });
  it('a bold label reads like a plain one, with no ** left in the decision or the clause', () => {
    const text = 'Decided: 50-user pilot. **Spec said:** 100-user pilot. **Because:** legal capped it.';
    expect(clauseOf(text, 'spec said')).toBe('100-user pilot');
    expect(clauseOf(text, 'because')).toBe('legal capped it');
    expect(withoutClauses(text)).toBe('Decided: 50-user pilot.');
  });
  it('"spec said:" inside a sentence is prose, not a clause', () => {
    expect(clauseOf('keep what the spec said: 100 users', 'spec said')).toBe('');
    expect(withSpecSaid([decision('keep what the spec said: 100 users')], { approvedText, approvedVersion: 6 })[0].specSaid).toBeUndefined();
  });
  it('a clause on its own line is read (the issue passes it as spec)', () => {
    expect(clauseOf('500-user pilot.\nSpec said: 100-user pilot', 'spec said')).toBe('100-user pilot');
    expect(withSpecSaid([decision('500-user pilot.', { spec: '100-user pilot' })], { approvedText, approvedVersion: 6 })[0].text).toBe('500-user pilot · spec v6 said "100-user pilot"');
  });
  it('words not on the page, or too short to be a sentence, are shown but not counted', () => {
    const rows = withSpecSaid([decision('50 users. Spec said: 200-user pilot'), decision('x. Spec said: 1')], { approvedText, approvedVersion: 6 });
    expect(rows.map((r) => r.specFound)).toEqual([false, false]);
    expect(prdLine({ version: 6, approved: true }, rows).title).toBe('Since v6 was approved: 2 decisions');
  });
  it('Spec said before Because keeps the space between them', () => {
    expect(withSpecSaid([decision('50-user pilot. Spec said: 100-user pilot. Because: legal capped it')], { approvedText, approvedVersion: 6 })[0].text).toBe('50-user pilot. Because: legal capped it · spec v6 said "100-user pilot"');
  });
  it('carry-over is read from sprint ids, so a comma in a sprint name is still a move', () => {
    const move = issueChanges({ key: 'KAN-1', summary: 'x', created: '2026-11-01T00:00:00.000Z', decisions: [], changelog: [{ created: '2026-11-22T00:00:00.000Z', author: 'A', items: [{ field: 'Sprint', from: '1', to: '2', fromString: 'Sprint 1', toString: 'Sprint 2, Payments' }] }] }, '2026-11-20T00:00:00.000Z', categoryOf);
    expect(move).toMatchObject([{ kind: 'slip', text: 'Moved from Sprint 1 to Sprint 2, Payments' }]);
  });
  it('an issue added since the baseline and due after the scheduled version is one row', () => {
    const added = [{ kind: 'scope', key: 'KAN-11', text: 'Added: Retry report', at: '2026-11-22T00:00:00.000Z', by: 'Dana' }];
    const out = withScheduledSlips(added, [{ key: 'KAN-11', due: '2027-01-15', done: false }], { version: 7, effectiveDate: '2027-01-01' });
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe('Added: Retry report · Due 15 Jan 2027, after v7 takes effect 1 Jan 2027');
  });
});

describe('round 21 · PRD line (Hui Min, Aisha, Rahul, Rashid)', () => {
  const cat = () => 'indeterminate';
  it('an added issue due after the scheduled version counts as a slip too', () => {
    const issue = { key: 'PAY-450', summary: 'Refund API', created: '2026-12-01T00:00:00Z', due: '2027-02-01', done: false };
    const changes = withScheduledSlips(issueChanges(issue, '2026-11-01T00:00:00Z', cat), [issue], { version: 8, effectiveDate: '2027-01-01' });
    expect(prdLine({ version: 7, approved: true }, changes).title).toBe('Since v7 was approved: 1 scope change, 1 slip');
  });
  it('a bold label keeps its space', () => {
    expect(withoutClause('start at 10%. **Not taken:**1%.', 'because')).toBe('start at 10%. Not taken: 1%.');
  });
  it('a claim too short to match says so instead of "not found"', () => {
    const [c] = withSpecSaid([{ kind: 'decision', text: 'ship in 5 days. Spec said: 3 days', by: 'Mei' }], { liveText: 'we ship in 3 days' });
    expect(c.text).toMatch(/too short to check against the page$/);
  });
  it('Still holds keeps a decision against the spec made after the approval', () => {
    const base = prdBaseline({ receipts: [{ version: 7, mergedAt: '2026-11-01T00:00:00Z' }], page: {}, stillHolds: { at: '2026-11-20T00:00:00Z', by: 'Mei' } });
    const issue = { key: 'PAY-412', created: '2026-10-01T00:00:00Z', decisions: [{ text: 'retry 5 times', at: '2026-11-10T00:00:00Z', by: 'Mei', spec: '3 retries per webhook' }, { text: 'plain', at: '2026-11-10T00:00:00Z', by: 'Mei' }] };
    expect(issueChanges(issue, base.at, cat, base.approvedAt).map((c) => c.text)).toEqual(['retry 5 times']);
  });
  it('after Still holds, a decision against the spec from before it still differs but is not a change since', () => {
    const base = prdBaseline({ receipts: [{ version: 7, mergedAt: '2026-11-01T00:00:00Z' }], page: {}, stillHolds: { at: '2026-11-20T00:00:00Z', by: 'Mei' } });
    const old = { kind: 'decision', key: 'PAY-412', text: 'x', at: '2026-11-10T00:00:00Z', by: 'Mei', specFound: true };
    const only = prdLine(base, [old]);
    expect(only).toMatchObject({ title: 'Since Mei said it still holds: nothing changed · 1 decision still differs from the spec', counts: [], against: 0, stillDiffers: 1 });
    expect(only.shown).toHaveLength(1); // the row stays
    const later = { kind: 'scope', key: 'PAY-440', text: 'Added: y', at: '2026-11-22T00:00:00Z', by: 'Dana' };
    const both = prdLine(base, [old, later, { ...old, at: '2026-11-21T00:00:00Z' }]);
    expect(both.title).toBe('Since Mei said it still holds: 1 decision against the spec, 1 scope change · 1 decision still differs from the spec');
    expect(prdLine({ version: 7, approved: true, at: '2026-11-01T00:00:00Z' }, [old]).title).toBe('Since v7 was approved: 1 decision against the spec'); // no Still holds: it counts
  });
});
