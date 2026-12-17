// Round 32 (Flora): the todo-check gaps after round 31. Each test fails on 3521b45.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, plain, resetFake } from './fake-forge.js';
import { editedText, issueChanges, prdLine } from '../src/prd.js';
import { focusOrder } from '../src/states.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, getIssueStates, getMyFocus, onIssueEvent } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const TODO = { name: 'To Do', statusCategory: { key: 'new' } };
const issue = (key) => ({ key, fields: { summary: `${key} work`, issuelinks: [], issuetype: { name: 'Task' }, status: TODO, project: { key: key.split('-')[0] } }, properties: {} });
beforeEach(() => { resetFake(); jira.me = { accountId: 'nat', displayName: 'Natalie' }; });

describe('1 · Rovo has no day plan, like the page', () => {
  const chip = (key, text) => ({ ref: `${key}|next:c1`, issueKey: key, kind: 'Next', text, who: 'Natalie', lz: 'next' });
  const LANE_KEYS = ['todaySet', 'today', 'tomorrow', 'later', 'carriedOver', 'setOn'];
  it('a fresh user gets Your list and no Today lanes', async () => {
    const focus = await getMyFocus();
    expect(Object.keys(focus)).toEqual(['yourList']);
  });
  it('items planned before the cut never come back as waiting to be planned', async () => {
    plain['focus:nat'] = { date: '2026-11-20', expanded: true, lanes: { today: [chip('PAY-1', 'ship it')], tomorrow: [chip('PAY-2', 'tomorrow item')], later: [] } };
    const focus = await getMyFocus();
    for (const key of LANE_KEYS) expect(focus).not.toHaveProperty(key);
    expect(JSON.stringify(focus)).not.toMatch(/ship it|tomorrow item/);
  });
  it('the agent prompt, the action and JUDGES stop promising Today lanes', () => {
    const manifest = read('manifest.yml');
    expect(manifest).not.toMatch(/todaySet|carriedOver|waiting to be planned|Today lane first|Tomorrow and Later lanes/);
    expect(read('JUDGES.md')).not.toMatch(/Today, Tomorrow and Later|empty until you place items/);
  });
});

describe('2 · a short edit that flips or resizes the meaning counts', () => {
  const changeOf = (from, to) => issueChanges({ key: 'PAY-1', summary: 's', created: '2026-10-01T00:00:00Z', decisions: [], changelog: [{ created: '2026-11-05T00:00:00Z', author: 'Sam', items: [{ field: 'description', fromString: from, toString: to }] }] }, '2026-11-01T00:00:00Z', () => 'indeterminate');
  const title = (from, to) => prdLine({ version: 7, approved: true }, changeOf(from, to)).title;
  it('"will support" → "will not support" is a scope change', () => {
    expect(editedText('Description', 'We will support Safari in v1', 'We will not support Safari in v1').minor).toBeUndefined();
    expect(title('We will support Safari in v1', 'We will not support Safari in v1')).toBe('Since v7 was approved: 1 scope change');
  });
  it('"in scope" → "out of scope" is a scope change', () => {
    expect(title('SSO is in scope', 'SSO is out of scope')).toBe('Since v7 was approved: 1 scope change');
  });
  it('"3" → "10" is a scope change', () => {
    expect(title('Retry 3 times', 'Retry 10 times')).toBe('Since v7 was approved: 1 scope change');
  });
  it('a typo is still shown and not counted', () => {
    expect(editedText('Description', 'we use teh shared budget', 'we use the shared budget').minor).toBe(true);
    expect(title('we use teh shared budget', 'we use the shared budget')).toBe('Since v7 was approved: nothing changed');
  });
});

describe('3 · a blocker in a project the reader cannot browse still blocks', () => {
  const setUp = () => {
    jira.userHiddenProjects = ['SEC']; // Jira answers 404 to the reader, 200 to the app
    jira.issues['SEC-12'] = issue('SEC-12');
    jira.issues['OPS-1'] = issue('OPS-1');
    jira.comments['OPS-1'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on SEC-12, waiting for the security sign-off')];
    jira.search = (jql) => (/assignee = currentUser\(\) OR reporter = currentUser\(\)\) AND/.test(jql) ? [issue('OPS-1')] : []);
  };
  it('My focus and Rovo keep it as a blocker', async () => {
    setUp();
    const { across } = await call('myFocus');
    expect(across.map((r) => `${r.issueKey} ${r.kind}`)).toEqual(['OPS-1 Blocked']);
    const { blocked } = await getIssueStates({ issueKey: 'OPS-1' });
    expect(blocked[0]).toMatchObject({ blockers: [{ key: 'SEC-12', done: false }], cleared: false });
  });
  it('the reader\'s panel leaves the shared index as the app wrote it', async () => {
    setUp();
    await onIssueEvent({ issue: { key: 'OPS-1' } }); // the app can see SEC-12
    const shared = jira.properties['OPS-1/flora-states'];
    expect(shared).toMatchObject({ blocked: 1, blockedOn: ['SEC-12'] });
    await call('discussion', { issueKey: 'OPS-1' });
    expect(jira.properties['OPS-1/flora-states']).toBe(shared);
  });
  it('a key the app also gets 404 for is still not an issue', async () => {
    jira.issues['OPS-1'] = issue('OPS-1');
    jira.comments['OPS-1'] = [comment('c1', 'nat', 'Natalie', 4, '**Blocked:** on SHA-256 checksums matching')];
    const { blocked } = await getIssueStates({ issueKey: 'OPS-1' });
    expect(blocked[0].blockers).toEqual([]);
  });
});

describe('4 · "reading N more issues" counts each issue once', () => {
  it('ten issues that are yours and watched leave 2 to read, not 4', async () => {
    const mine = Array.from({ length: 10 }, (_, i) => issue(`OPS-${i + 1}`));
    for (const i of mine) jira.comments[i.key] = [comment('c1', 'nat', 'Natalie', 4, '**Next:** check it')];
    jira.search = () => mine; // both searches return the same issues
    expect((await call('myFocus', { first: true })).pending).toBe(2);
  });
});

describe('6 · the README matches My focus as built', () => {
  const readme = read('README.md');
  it('names the sections in the app\'s order: Changed under you open, the rest in the fold', () => {
    expect(focusOrder({ teamSaved: false })).toEqual(['changed', 'list', 'reviews', 'team']);
    expect(focusOrder({ teamSaved: true })).toEqual(['changed', 'reviews', 'team', 'list']);
    expect(readme).toContain('Only Changed under you is open. The rest sits folded under Your list, reviews and team, in this order: Your list, Waiting on your review, Team, the Decision register and Channels.');
    expect(readme).toContain('sees Waiting on your review, Team, then Your list inside the fold.');
    expect(readme).not.toContain('More in My focus'); // round 38 renamed the fold
    expect(readme.indexOf('- **Your list.**')).toBeLessThan(readme.indexOf('- **Waiting on your review.**'));
  });
  it('drops the cut day row, the old Team fold and focus lanes', () => {
    expect(readme).not.toMatch(/day row|Team folds and stays folded|focus lanes/);
  });
});
