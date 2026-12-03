// Round 9: each block is one finding from the persona run, written before its fix and run red first.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  anchorHits, anchorMatches, chainEntry, decisionsCsv, registerCover, focusOrder, holderOf, mirrorDiffers, projectAnchorHits, reviewRow, reviewWaitingSince,
  prReviewRows, rootBlockers, slackPermalink, statesOf, statusSince, stuckFor, teamOrder, teamSummary, verifyChain,
} from '../src/states.js';
import { SAMPLE_ANCHORS, commentBody, sampleComments } from '../src/sample.js';
import { adfToMarkdown } from '../src/adf.js';

const DAY = 86400000;
const NOW = Date.parse('2026-11-19T12:00:00.000Z');
const sha = (s) => createHash('sha256').update(s).digest('hex');

// Daniel and Ben: "Show 3" put RISK-77 and LEDG-203 inside the PAY-431 chain.
describe('teamOrder', () => {
  const rows = [
    { project: 'PAY', key: 'PAY-412', since: '2026-11-11T09:00:00.000Z', blockedBy: ['PAY-431'] },
    { project: 'PAY', key: 'PAY-433', since: '2026-11-05T08:00:00.000Z', blockedBy: ['PAY-412'] },
    { project: 'PAY', key: 'PAY-418', since: '2026-11-10T14:00:00.000Z', blockedBy: ['PAY-412'] },
    { project: 'RISK', key: 'RISK-77', since: '2026-11-08T10:00:00.000Z', blockedBy: [] },
    { project: 'LEDG', key: 'LEDG-203', since: '2026-11-09T09:00:00.000Z', blockedBy: ['RISK-77'] },
  ];
  const roots = rootBlockers(rows);
  const keys = (order) => order.map((x) => (x.type === 'root' ? `root:${x.root.key}` : x.chainOf ? `${x.row.key}<${x.chainOf}` : x.row.key));
  it('puts an unfolded chain directly under its root, and only the issues that root holds', () => {
    expect(keys(teamOrder(rows, roots, ['PAY-431']))).toEqual(['root:PAY-431', 'PAY-412<PAY-431', 'PAY-433<PAY-431', 'PAY-418<PAY-431', 'RISK-77', 'LEDG-203']);
  });
  it('keeps a folded chain out of the list', () => {
    expect(keys(teamOrder(rows, roots, []))).toEqual(['root:PAY-431', 'RISK-77', 'LEDG-203']);
  });
  it('is empty for no rows and survives a root whose held issue is not in the rows', () => {
    expect(teamOrder([], [], [])).toEqual([]);
    expect(keys(teamOrder(rows.slice(3), [{ key: 'X-1', holding: ['GONE-1', 'RISK-77'] }], ['X-1']))).toEqual(['root:X-1', 'RISK-77<X-1', 'LEDG-203']);
  });
});

// Daniel and Ben: "in review 15 days" was the issue's `updated`, reset by any comment or bot.
describe('statusSince and reviewWaitingSince', () => {
  const histories = [
    { created: '2026-11-01T09:00:00.000Z', items: [{ field: 'status', toString: 'In Progress' }] },
    { created: '2026-11-04T10:00:00.000Z', items: [{ field: 'status', toString: 'In review' }] },
    { created: '2026-11-06T10:00:00.000Z', items: [{ field: 'Reviewers', from: '', to: '[acc-mei]' }] },
    { created: '2026-11-18T10:00:00.000Z', items: [{ field: 'Comment', toString: 'bot ping' }] },
  ];
  it('reads when the issue entered its current status from the changelog, whatever the case', () => {
    expect(statusSince(histories, 'In Review')).toBe('2026-11-04T10:00:00.000Z');
    expect(statusSince(histories, 'Done')).toBeNull();
    expect(statusSince(undefined, 'In review')).toBeNull();
  });
  it('counts a review from the later of entering review and being named, never from the last update', () => {
    expect(reviewWaitingSince({ histories, status: 'In review', accountId: 'acc-mei', fieldNames: ['Reviewers'], created: '2026-10-30T00:00:00.000Z' })).toBe('2026-11-06T10:00:00.000Z');
    expect(reviewWaitingSince({ histories, status: 'In review', accountId: 'acc-sam', fieldNames: ['Reviewers'], created: '2026-10-30T00:00:00.000Z' })).toBe('2026-11-04T10:00:00.000Z');
  });
  it('falls back to the created date when the changelog says nothing', () => {
    expect(reviewWaitingSince({ histories: [], status: 'In review', accountId: 'acc-mei', fieldNames: ['Reviewers'], created: '2026-10-30T00:00:00.000Z' })).toBe('2026-10-30T00:00:00.000Z');
  });
});

// Jun and Daniel: the ticket and the root row named the assignee while the review lane named the reviewer.
describe('holderOf', () => {
  it('is the reviewer while the issue is in review, and says you when that is you', () => {
    expect(holderOf({ status: 'In review', assignee: { accountId: 'arjun', displayName: 'Arjun' }, reviewers: [{ accountId: 'mei', displayName: 'Mei' }], meId: 'mei' })).toEqual({ name: 'you', role: 'reviewer' });
    expect(holderOf({ status: 'Awaiting approval', assignee: null, reviewers: [{ accountId: 'sam', displayName: 'Sam' }, { accountId: 'dana', displayName: 'Dana' }], meId: 'mei' })).toEqual({ name: 'Sam and Dana', role: 'reviewer' });
  });
  it('is the assignee outside review, or when no reviewer is named', () => {
    expect(holderOf({ status: 'In progress', assignee: { accountId: 'arjun', displayName: 'Arjun' }, reviewers: [{ accountId: 'mei', displayName: 'Mei' }], meId: 'mei' })).toEqual({ name: 'Arjun', role: 'assignee' });
    expect(holderOf({ status: 'In review', assignee: null, reviewers: [], meId: 'mei' })).toEqual({ name: 'unassigned', role: 'assignee' });
  });
});

// Jun and Priyanka: your own In-review tickets showed under "Waiting on your review".
describe('reviewRow', () => {
  const fields = [{ id: 'customfield_1', name: 'Reviewers' }];
  const issue = (f) => ({ key: 'PAY-9', changelog: { histories: [] }, fields: { summary: 'S', status: { name: 'In review' }, created: '2026-11-01T00:00:00.000Z', updated: '2026-11-18T00:00:00.000Z', reporter: { accountId: 'mei', displayName: 'Mei' }, assignee: { accountId: 'mei' }, ...f } });
  it('leaves out your own ticket in review when the site has a Reviewer field and you are not in it', () => {
    expect(reviewRow(issue({}), fields, 'mei')).toBeNull();
  });
  it('lists an issue that names you, dated from the review, not from the last update', () => {
    const row = reviewRow(issue({ reporter: { accountId: 'arjun', displayName: 'Arjun' }, assignee: { accountId: 'arjun' }, customfield_1: [{ accountId: 'mei' }] }), fields, 'mei');
    expect(row).toMatchObject({ key: 'PAY-9', asker: 'Arjun', why: 'named in Reviewers', since: '2026-11-01T00:00:00.000Z' });
  });
  it('without such a field, an assigned review counts only when someone else reported it', () => {
    expect(reviewRow(issue({ reporter: { accountId: 'arjun', displayName: 'Arjun' } }), [], 'mei')).toMatchObject({ why: 'assigned · In review' });
    expect(reviewRow(issue({}), [], 'mei')).toBeNull();
    expect(reviewRow(issue({ status: { name: 'In progress' }, reporter: { accountId: 'arjun', displayName: 'Arjun' } }), [], 'mei')).toBeNull();
  });
});

// Wei Jie: `max_retries` in values.yaml was missed by the MAX_RETRIES anchor.
describe('anchors ignore case', () => {
  it('matches whole tokens case-insensitively, plain and glob', () => {
    expect(anchorMatches('MAX_RETRIES', 'max_retries: 5 in values.yaml')).toBe(true);
    expect(anchorMatches('services/Payouts/retry/*', 'in SERVICES/payouts/RETRY/client.ts')).toBe(true);
    expect(anchorMatches('MAX_RETRIES', 'max_retries_webhook: 2')).toBe(false);
  });
});

// Wei Jie: anchors watched only the decision's own issue; the INC-88 hotfix was missed.
describe('projectAnchorHits', () => {
  const decision = { id: 'd', issueKey: 'PAY-412', created: '2026-11-04T00:00:00.000Z' };
  const others = [
    { key: 'INC-88', comments: [{ id: 'i1', author: 'Priya', created: '2026-11-15T22:40:00.000Z', markdown: 'Hotfix PR #231 sets max_retries=5' }, { id: 'i0', author: 'Priya', created: '2026-11-01T00:00:00.000Z', markdown: 'MAX_RETRIES is 3' }] },
    { key: 'PAY-412', comments: [{ id: 'own', author: 'Sam', created: '2026-11-16T00:00:00.000Z', markdown: 'MAX_RETRIES again' }] },
  ];
  it('finds a later comment on another issue that names the anchor, with its key and PR', () => {
    expect(projectAnchorHits(decision, ['MAX_RETRIES'], others).map((h) => [h.key, h.commentId, h.pr?.label])).toEqual([['INC-88', 'i1', 'PR #231']]);
  });
  it('clears with Still holds and returns nothing without anchors or issues', () => {
    expect(projectAnchorHits(decision, ['MAX_RETRIES'], others, { upTo: '2026-11-16T00:00:00.000Z' })).toEqual([]);
    expect(projectAnchorHits(decision, [], others)).toEqual([]);
    expect(projectAnchorHits(decision, ['MAX_RETRIES'], [])).toEqual([]);
  });
});

// Rashid: the register's history must be a chain that shows a break.
describe('hash chain', () => {
  const entry = (n) => ({ commentId: 'c4', field: 'Source', old: n ? `u${n - 1}` : null, new: `u${n}`, by: 'Mei', at: `2026-11-1${n}T00:00:00.000Z` });
  const chain = (n) => { const out = []; for (let i = 0; i < n; i += 1) out.push(chainEntry(out[out.length - 1]?.hash ?? '', entry(i), sha)); return out; };
  it('verifies an untouched chain and an empty one', () => {
    expect(verifyChain(chain(3), sha)).toEqual({ ok: true, records: 3, brokenAt: null });
    expect(verifyChain([], sha)).toEqual({ ok: true, records: 0, brokenAt: null });
  });
  it('finds an edited record and a removed one', () => {
    const edited = chain(3); edited[1] = { ...edited[1], new: 'https://forged.example' };
    expect(verifyChain(edited, sha)).toEqual({ ok: false, records: 3, brokenAt: 1 });
    const removed = chain(3); removed.splice(1, 1);
    expect(verifyChain(removed, sha)).toEqual({ ok: false, records: 2, brokenAt: 1 });
  });
});

// Rashid: the issue property is only a mirror now; say so when someone has rewritten it.
describe('mirrorDiffers', () => {
  const e = (n, extra = {}) => ({ commentId: 'c4', field: 'Owner', old: null, new: `p${n}`, by: 'Mei', at: `2026-11-0${n}T00:00:00.000Z`, ...extra });
  const ledger = [1, 2, 3].map((n) => e(n, { prev: 'x', hash: 'y' }));
  const strip = ({ commentId, prev, hash, ...rest }) => rest;
  it('is quiet when the mirror is the tail of the record, or when the record has nothing for that decision', () => {
    expect(mirrorDiffers({ c4: ledger.map(strip) }, ledger)).toBe(false);
    expect(mirrorDiffers({ c4: ledger.slice(1).map(strip) }, ledger)).toBe(false);
    expect(mirrorDiffers({ c4: [strip(e(1))] }, [])).toBe(false);
    expect(mirrorDiffers(undefined, ledger)).toBe(false);
  });
  it('speaks up when an entry was rewritten or added outside the app', () => {
    expect(mirrorDiffers({ c4: [strip(e(1)), strip(e(2)), { ...strip(e(3)), new: 'forged' }] }, ledger)).toBe(true);
    expect(mirrorDiffers({ c4: [...ledger.map(strip), strip(e(4))] }, ledger)).toBe(true);
  });
});

// Ben: a date is not an age; and a per-team line he can read out.
describe('stuckFor and teamSummary', () => {
  it('says how long a row has been stuck', () => {
    expect(stuckFor('2026-11-09T12:00:00.000Z', NOW)).toBe('stuck 10 days');
    expect(stuckFor('2026-11-18T12:00:00.000Z', NOW)).toBe('stuck 1 day');
    expect(stuckFor('2026-11-19T11:00:00.000Z', NOW)).toBe('stuck since today');
    expect(stuckFor(null, NOW)).toBe('stuck · no date');
  });
  it('gives each project its count, median stuck days and the root holding most of it', () => {
    const rows = [
      { project: 'PAY', key: 'PAY-412', since: new Date(NOW - 8 * DAY).toISOString() },
      { project: 'PAY', key: 'PAY-433', since: new Date(NOW - 14 * DAY).toISOString() },
      { project: 'PAY', key: 'PAY-418', since: new Date(NOW - 9 * DAY).toISOString() },
      { project: 'RISK', key: 'RISK-77', since: new Date(NOW - 11 * DAY).toISOString() },
      { project: 'LEDG', key: 'LEDG-203', since: null },
    ];
    expect(teamSummary(rows, [{ key: 'PAY-431', holding: ['PAY-412', 'PAY-433', 'PAY-418'] }], NOW)).toEqual([
      { project: 'PAY', blocked: 3, medianDays: 9, topRoot: 'PAY-431' },
      { project: 'RISK', blocked: 1, medianDays: 11, topRoot: null },
      { project: 'LEDG', blocked: 1, medianDays: null, topRoot: null },
    ]);
    expect(teamSummary([], [], NOW)).toEqual([]);
  });
  it('takes the middle of an even count as the mean of the two middle values, rounded down', () => {
    const rows = [2, 5].map((d, i) => ({ project: 'P', key: `P-${i}`, since: new Date(NOW - d * DAY).toISOString() }));
    expect(teamSummary(rows, [], NOW)[0].medianDays).toBe(3);
  });
});

// Aisha: the Slack source opened the channel, not the message.
describe('slackPermalink', () => {
  it('takes a pasted message link out of the decision, in any of the forms Slack sends', () => {
    expect(slackPermalink('ship at 10% <https://acme.slack.com/archives/C01PAY/p1793786700000100|link>')).toEqual({ text: 'ship at 10%', url: 'https://acme.slack.com/archives/C01PAY/p1793786700000100' });
    expect(slackPermalink('ship <https://acme.slack.com/archives/C01PAY/p1793786700000100?thread_ts=1793786700.000100&cid=C01PAY> at 10%')).toEqual({ text: 'ship at 10%', url: 'https://acme.slack.com/archives/C01PAY/p1793786700000100?thread_ts=1793786700.000100&cid=C01PAY' });
    expect(slackPermalink('ship https://acme.slack.com/archives/C01PAY/p1793786700000100')).toEqual({ text: 'ship', url: 'https://acme.slack.com/archives/C01PAY/p1793786700000100' });
  });
  it('leaves other links and plain text alone', () => {
    expect(slackPermalink('see <https://example.com/doc> first')).toEqual({ text: 'see <https://example.com/doc> first', url: null });
    expect(slackPermalink('')).toEqual({ text: '', url: null });
  });
});

// Jun: on a laptop, Your list sat under eight rows of lead content.
describe('focusOrder', () => {
  it('puts Your list before Team for someone with no saved team projects', () => {
    expect(focusOrder({ teamSaved: false })).toEqual(['changed', 'list', 'reviews', 'team']); // round 31: the phone's order, at every width
  });
  it('puts Team before Your list only when team projects are saved', () => {
    expect(focusOrder({ teamSaved: true })).toEqual(['changed', 'reviews', 'team', 'list']);
  });
});

// Judges: a fresh site could not show "Anchor changed": the sample now names an anchor and a later PR changes it.
describe('the seeded sample shows Anchor changed', () => {
  it('names an anchor that a later comment in the thread changes, with a PR', () => {
    const comments = sampleComments().map((c, i) => ({ id: String(i), author: c.author, authorId: c.author, created: c.at, markdown: adfToMarkdown(commentBody(c.text)) }));
    const first = statesOf(comments).decided[0];
    const hits = anchorHits(first, SAMPLE_ANCHORS ?? [], comments);
    expect(hits.map((h) => [h.anchors, h.pr?.label])).toEqual([[['MAX_RETRIES'], 'PR #231']]);
  });
});

// Jun and Wei Jie: GitHub's review-requested list knows what waits on you; Jira's linked PRs carry the same reviewers.
describe('prReviewRows', () => {
  const pr = (over) => ({ displayId: '#233', title: 'Webhook retries share the budget', url: 'https://github.com/acme/payouts/pull/233', status: 'OPEN', lastUpdatedAt: '2026-11-12T00:00:00.000Z', reviewers: [{ approvalStatus: 'UNAPPROVED', user: { accountId: 'mei', name: 'Mei' } }], ...over });
  it('lists open PRs on linked issues where you are a reviewer who has not answered', () => {
    expect(prReviewRows([{ key: 'PAY-431', summary: 'Webhook retries', prs: [pr({})] }], { accountId: 'mei', displayName: 'Mei' })).toEqual([
      { key: 'PAY-431', summary: 'Webhook retries', status: 'PR #233', asker: 'Webhook retries share the budget', since: '2026-11-12T00:00:00.000Z', why: 'PR waiting on your review', url: 'https://github.com/acme/payouts/pull/233' },
    ]);
  });
  it('leaves out merged PRs, PRs you approved, PRs for someone else, and an empty answer', () => {
    const me = { accountId: 'mei', displayName: 'Mei' };
    expect(prReviewRows([{ key: 'A-1', summary: '', prs: [pr({ status: 'MERGED' }), pr({ reviewers: [{ approvalStatus: 'APPROVED', user: { accountId: 'mei' } }] }), pr({ reviewers: [{ approvalStatus: 'UNAPPROVED', user: { accountId: 'sam' } }] })] }], me)).toEqual([]);
    expect(prReviewRows([], me)).toEqual([]);
    expect(prReviewRows([{ key: 'A-1', summary: '', prs: [pr({ reviewers: null })] }], me)).toEqual([]);
  });
  it('matches a reviewer the graph gives only as an identity ARI', () => {
    const me = { accountId: 'mei', displayName: 'Mei' };
    const rows = prReviewRows([{ key: 'A-1', summary: '', prs: [pr({ reviewers: [{ approvalStatus: 'UNAPPROVED', user: { id: 'ari:cloud:identity::user/mei', name: 'Someone else' } }] })] }], me);
    expect(rows).toHaveLength(1);
  });
});

// Rashid: the CSV cover says whether the ledger behind it still chains, and who recorded each decision.
describe('register cover and columns', () => {
  const base = { from: '2026-11-01', to: '2026-11-30', generatedAt: '2026-11-19T03:00:00.000Z', by: 'Mei', rows: 3, sha256: 'a'.repeat(64) };
  it('states the chain as verified with its record count, or where it broke', () => {
    expect(registerCover({ ...base, edits: 7, chain: { ok: true, records: 7, brokenAt: null } })).toContain(' · chain verified · 7 edits · sha256 ');
    expect(registerCover({ ...base, chain: { ok: false, records: 7, brokenAt: { key: 'PAY-412', index: 2 } } })).toContain(' · chain broken at PAY-412 record 3 · sha256 ');
    expect(registerCover(base)).not.toContain('chain');
  });
  it('carries Recorded by next to Who', () => {
    expect(decisionsCsv([{ key: 'PAY-1', who: 'Arjun', recordedBy: 'Mei' }]).split('\r\n')[0]).toContain('Who,Recorded by,');
  });
});

describe('round 20 · a root not on this site is never the top root (Daniel)', () => {
  it('skips a missing root and names the next one', async () => {
    const { teamSummary } = await import('../src/states.js');
    const rows = [{ key: 'PAY-1', project: 'PAY', since: null }];
    expect(teamSummary(rows, [{ key: 'OPS-9', missing: true, holding: ['PAY-1'] }])[0].topRoot).toBeNull();
    expect(teamSummary(rows, [{ key: 'OPS-9', missing: true, holding: ['PAY-1'] }, { key: 'PAY-2', holding: ['PAY-1'] }])[0].topRoot).toBe('PAY-2');
  });
});
