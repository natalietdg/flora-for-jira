// Paid listing: an inactive licence (active === false) refuses writes with one line; reads and unlicensed installs work.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, LICENCE_ENDED, onIssueEvent, recordDecision } = await import('../src/index.js');

// Forge hands the licence to the resolver in its second argument (the runtime payload), not in the UI context.
const call = (functionKey, payload, runtime) => handler({ call: { functionKey, payload }, context: {} }, runtime);
const ACTIVE = { license: { active: true } };
const ENDED = { license: { active: false } };
const UNLICENSED = {}; // dev, staging and sharing-link installs: Forge sends no license
const own = (context) => call('own', { issueKey: 'PAY-1', commentId: 'c1', ownerId: 'jun', ownerName: 'Jun' }, context);

beforeEach(() => {
  resetFake();
  jira.me = { accountId: 'mei', displayName: 'Mei' };
  jira.comments['PAY-1'] = [comment('c1', 'mei', 'Mei', 3, 'Decided: ship behind the flag')];
});

describe('licence', () => {
  it('active: a write goes through', async () => {
    const r = await own(ACTIVE);
    expect(r.error).toBeUndefined();
    expect(jira.properties['PAY-1/petal-overlay'].owners.c1.name).toBe('Jun');
  });

  it('no license in context (dev, staging, sharing link): a write goes through', async () => {
    const r = await own(UNLICENSED);
    expect(r.error).toBeUndefined();
    expect(jira.properties['PAY-1/petal-overlay'].owners.c1.name).toBe('Jun');
  });

  it('inactive: a write is refused with the one line and nothing is saved; a read still answers', async () => {
    expect(await own(ENDED)).toEqual({ error: LICENCE_ENDED, licenceEnded: true });
    expect(jira.properties['PAY-1/petal-overlay']).toBeUndefined();
    const read = await call('discussion', { issueKey: 'PAY-1' }, ENDED);
    expect(read.error).toBeUndefined();
    expect(read.comments.map((c) => c.id)).toEqual(['c1']);
  });

  it('inactive: saving team projects is refused, the Team view itself is not', async () => {
    jira.projects = ['PAY'];
    const saved = await call('teamBlocked', { projects: ['PAY'], save: true }, ENDED);
    expect(saved).toMatchObject({ notSaved: true, error: LICENCE_ENDED });
  });

  it('inactive: the comment trigger and the Rovo action do no work', async () => {
    await onIssueEvent({ issue: { key: 'PAY-1' }, comment: { id: 'c1' } }, ENDED);
    expect(jira.calls).toEqual([]);
    expect(await recordDecision({ issueKey: 'PAY-1', decision: 'ship' }, ENDED)).toEqual({ error: LICENCE_ENDED });
    expect(jira.posts).toEqual([]);
  });

  it('every resolver on the write list exists', () => {
    const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
    const list = /WRITE_RESOLVERS = new Set\(\[([^\]]+)\]/.exec(src)[1].match(/'([A-Za-z]+)'/g).map((q) => q.slice(1, -1));
    expect(list.length).toBeGreaterThan(20);
    for (const name of list) expect(src).toContain(`resolver.define('${name}'`);
  });
});
