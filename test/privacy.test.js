// Personal data reporting: who Flora stores is listed, reported weekly, and erased or renamed where it was written.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, plain, resetFake } from './fake-forge.js';

const reportPersonalData = vi.fn(async () => []);
vi.mock('@forge/api', async () => ({ ...(await import('./fake-forge.js')).forgeApi, privacy: { reportPersonalData: (a) => reportPersonalData(a) } }));
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, reportPersonalData: weeklyReport } = await import('../src/index.js');
const { replacePerson } = await import('../src/privacy.js');
const { readLedger } = await import('../src/ledger.js');
const { verifyChain } = await import('../src/states.js');
const { sha256 } = await import('../src/ledger.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const MEI = { accountId: 'mei', displayName: 'Mei' };

beforeEach(() => { resetFake(); reportPersonalData.mockReset(); reportPersonalData.mockResolvedValue([]); });

describe('replacePerson', () => {
  it('replaces the name, a "(Slack)" name and drops the account id field; untouched values keep their identity', () => {
    const value = { owner: { accountId: 'jun', name: 'Jun', by: 'Jun (Slack)' }, other: { by: 'Mei' } };
    const next = replacePerson(value, { accountId: 'jun', name: 'Jun' });
    expect(next).toEqual({ owner: { name: 'Former user', by: 'Former user (Slack)' }, other: { by: 'Mei' } });
    expect(next.other).toBe(value.other);
    expect(replacePerson(value, { accountId: 'x', name: 'Nobody' })).toBe(value);
  });
});

describe('weekly personal data report', () => {
  async function meiMakesJunOwner() {
    jira.me = MEI;
    await call('own', { issueKey: 'PAY-1', commentId: 'c1', ownerId: 'jun', ownerName: 'Jun' });
  }

  it('lists everyone an overlay edit names, with the issue', async () => {
    await meiMakesJunOwner();
    expect(plain['person:mei']).toMatchObject({ name: 'Mei', issues: ['PAY-1'] });
    expect(plain['person:jun']).toMatchObject({ name: 'Jun', issues: ['PAY-1'] });
  });

  it('reports each stored account with its updatedAt', async () => {
    await meiMakesJunOwner();
    await weeklyReport();
    const sent = reportPersonalData.mock.calls[0][0];
    expect(sent.map((a) => a.accountId).sort()).toEqual(['jun', 'mei']);
    expect(sent.every((a) => !Number.isNaN(Date.parse(a.updatedAt)))).toBe(true);
  });

  it('a closed account: name becomes Former user on the issue, in the ledger (chain still verifies) and on the page; own keys go', async () => {
    await meiMakesJunOwner();
    plain['focus:jun'] = { lanes: {} };
    plain['changedCleared:jun'] = {};
    plain['person:jun'].pages = ['42'];
    jira.pages['42'] = { properties: { 'petal-decisions': { decisions: [{ issueKey: 'PAY-1', by: 'Jun' }] } } };
    reportPersonalData.mockResolvedValue([{ accountId: 'jun', status: 'closed' }]);

    const result = await weeklyReport();

    expect(result).toMatchObject({ closed: 1, cut: false });
    const owner = jira.properties['PAY-1/petal-overlay'].owners.c1;
    expect(owner).toMatchObject({ name: 'Former user', by: 'Mei' });
    expect(owner.accountId).toBeUndefined();
    const ledger = await readLedger('PAY-1');
    expect(JSON.stringify(ledger)).not.toContain('"Jun"');
    expect(verifyChain(ledger, sha256).ok).toBe(true);
    expect(jira.pages['42'].properties['petal-decisions'].decisions[0].by).toBe('Former user');
    expect(plain['focus:jun']).toBeUndefined();
    expect(plain['changedCleared:jun']).toBeUndefined();
    expect(plain['person:jun']).toBeUndefined();
    expect(plain['person:mei']).toBeDefined();
  });

  it('an updated account: the new display name replaces the old one and updatedAt moves', async () => {
    await meiMakesJunOwner();
    const before = plain['person:jun'].updatedAt;
    jira.users = { jun: 'Jun Tan' };
    reportPersonalData.mockResolvedValue([{ accountId: 'jun', status: 'updated' }]);
    await new Promise((r) => setTimeout(r, 2));

    await weeklyReport();

    expect(jira.properties['PAY-1/petal-overlay'].owners.c1).toMatchObject({ accountId: 'jun', name: 'Jun Tan' });
    expect(plain['person:jun']).toMatchObject({ name: 'Jun Tan' });
    expect(plain['person:jun'].updatedAt > before).toBe(true);
  });
});
