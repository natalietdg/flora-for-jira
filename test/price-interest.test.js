import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jira, plain, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const call = (functionKey, payload = {}, context = {}) => handler({ call: { functionKey, payload }, context });
const ADMIN = { extension: { type: 'jira:adminPage' } };
const as = (accountId) => { jira.me = { accountId, displayName: `Person ${accountId}` }; };
const totals = async () => (await call('channelSettings', {}, ADMIN)).priceInterest;

beforeEach(() => { resetFake(); as('nat'); });

describe('price test · alerts across all projects', () => {
  it('counts each account once, however often it clicks', async () => {
    await call('priceInterest', { answer: 'yes' });
    await call('priceInterest', { answer: 'yes' });
    as('mei');
    await call('priceInterest', { answer: 'yes' });
    expect(await totals()).toEqual({ interested: 2, notInterested: 0 });
  });

  it('records a no separately from a yes', async () => {
    await call('priceInterest', { answer: 'yes' });
    as('mei');
    await call('priceInterest', { answer: 'no' });
    await call('priceInterest', { answer: 'no' });
    expect(await totals()).toEqual({ interested: 1, notInterested: 1 });
    expect((await call('priceOffer')).answer).toBe('no');
  });

  it('keeps only a first-click time per account: no names, no emails', async () => {
    await call('priceInterest', { answer: 'yes' });
    const stored = Object.entries(plain).filter(([k]) => k.startsWith('priceInterest:'));
    expect(stored.map(([k]) => k)).toEqual(['priceInterest:yes:nat']);
    expect(Object.keys(stored[0][1])).toEqual(['at']);
    expect(JSON.stringify(stored)).not.toContain('Person');
  });

  it('refuses an answer that is not yes or no, and shows totals only on the admin page', async () => {
    expect((await call('priceInterest', { answer: 'maybe' })).error).toBeTruthy();
    expect((await call('channelSettings')).priceInterest).toBeUndefined();
  });

  it('offers it only on a site with more than one project', async () => {
    jira.projects = ['PAY'];
    expect((await call('priceOffer')).show).toBe(false);
    jira.projects = ['PAY', 'RISK'];
    expect(await call('priceOffer')).toEqual({ show: true, answer: null });
  });

  it('the button and the price line are in the panel', () => {
    const main = readFileSync(new URL('../static/panel/src/main.ts', import.meta.url), 'utf8');
    expect(main).toContain('Turn on alerts for all projects');
    expect(main).toContain('Alerts across all projects will be a paid add-on at about $0.60 per user a month. Noted that you\\\'re interested. Nothing changes today.');
    expect(main).toContain('Not interested');
  });
});
