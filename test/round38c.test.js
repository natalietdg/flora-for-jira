// Round 38c (Flora): the spec line never says "nothing changed" about issues it could not read; the confirmation
// comment and Slack line give the effective date in words.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prdBaseline, prdLine } from '../src/prd.js';
import { comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
vi.mock('@forge/resolver', () => ({ default: class { constructor() { this.defs = {}; } define(n, f) { this.defs[n] = f; } getDefinitions() { return this.defs; } } }));
const { handler, prdState } = await import('../src/index.js');

const MACRO = (key) => `<ac:structured-macro ac:name="jira" ac:schema-version="1"><ac:parameter ac:name="key">${key}</ac:parameter></ac:structured-macro>`;
const decision = { kind: 'decision', key: 'PAY-1', text: 'x', at: '2026-11-23T00:00:00.000Z', by: 'Mei' };

describe('finding 2 · prdLine with fewer issues read than named', () => {
  const baseline = prdBaseline({ receipts: [], page: { version: 1, versionAt: '2026-12-01T00:00:00Z' } });
  it('read 0 of 2: says the issues could not be read, claims no change, offers nothing to confirm', () => {
    const line = prdLine(baseline, [], { read: 0, named: 2 });
    expect(line.title).toBe('Flora could not read any of the 2 issues this page names');
    expect(line.title).not.toMatch(/nothing changed/);
    expect(line).toMatchObject({ unread: true, counts: [], shown: [] });
  });
  it('read 0 of 1: names the one issue', () => {
    expect(prdLine(baseline, [], { read: 0, named: 1 }).title).toBe('Flora could not read the issue this page names');
  });
  it('read 1 of 3: qualifies both a change and no change by the part read', () => {
    expect(prdLine(baseline, [decision], { read: 1, named: 3 }).title).toBe('Since v1 in the 1 of 3 issues read: 1 decision');
    expect(prdLine(baseline, [], { read: 1, named: 3 }).title).toBe('Since v1 in the 1 of 3 issues read: nothing changed');
  });
  it('every issue read: no qualifier', () => {
    expect(prdLine(baseline, [], { read: 2, named: 2 }).title).toBe('Since v1: nothing changed');
  });
});

describe('finding 2 · prdState over a page whose issues cannot be read', () => {
  beforeEach(() => {
    resetFake();
    jira.pages['42'] = { version: 1, versionAt: '2026-12-01T00:00:00.000Z', storage: `<p>Scope</p>${MACRO('KAN-8')}${MACRO('KAN-9')}` };
  });
  it('reports read 0 of 2 and no "nothing changed"', async () => {
    const state = await prdState('42');
    expect([state.read, state.keys.length]).toEqual([0, 2]);
    expect(state.title).toBe('Flora could not read any of the 2 issues this page names');
  });
  it('one of two readable: the title says so', async () => {
    jira.issues['KAN-8'] = { key: 'KAN-8', fields: { summary: 'Retry budget', created: '2026-11-01T00:00:00.000Z', creator: { displayName: 'Dana' } }, changelog: { histories: [] } };
    jira.comments['KAN-8'] = [comment('c1', 'mei', 'Mei', 21, 'just a note')];
    const state = await prdState('42');
    expect(state.read).toBe(1);
    expect(state.title).toBe('Since v1 in the 1 of 2 issues read: nothing changed');
  });
});

describe('finding 17 · a policy answer gives the effective date in words', () => {
  const flag = { state: 'scheduled', pageId: '77', pageTitle: 'Runtime Fee policy', version: 7, effectiveDate: '2026-12-01', proposalId: 'prop-7', at: '2026-11-20T10:00:00.000Z' };
  const posted = () => JSON.stringify(jira.posts.at(-1).body);
  beforeEach(() => {
    resetFake();
    jira.me = { accountId: 'mei', displayName: 'Mei' };
    jira.properties['PAY-1/policy-review-flags'] = { flags: [{ ...flag }] };
  });
  it('Still holds comment: "effective 1 Dec 2026", never the ISO date', async () => {
    await handler.policyComplies({ payload: { issueKey: 'PAY-1', pageId: '77', version: 7 } });
    expect(posted()).toContain('effective 1 Dec 2026');
    expect(posted()).not.toContain('2026-12-01');
  });
  it('Decided comment: the same', async () => {
    await handler.policyChanges({ payload: { issueKey: 'PAY-1', pageId: '77', version: 7, text: 'Fee waived for pilots' } });
    expect(posted()).toContain('effective 1 Dec 2026');
    expect(posted()).not.toContain('2026-12-01');
  });
});
