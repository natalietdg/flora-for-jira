// Round 33 (Flora FB1, FB4, FB5). FB1 and FB4 fail on 18707b9; FB5 already held there and is pinned here.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const index = await import('../src/index.js');

const call = (functionKey, payload = {}, context = {}) => index.handler({ call: { functionKey, payload }, context });
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
beforeEach(() => { resetFake(); jira.me = { accountId: 'nat', displayName: 'Natalie' }; jira.keepPosts = true; });

const seed = async (payload = {}) => {
  let result = { more: true };
  for (let n = 0; n < 10 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN', ...payload });
  return result;
};

describe('FB1 · the sample creates a spec page naming its issues, in the first space the user can add pages to', () => {
  it('skips a recent space the user cannot add to, and the page line counts the thread\'s decisions', async () => {
    jira.spaces = { recent: ['11', '11', '22', '33'], writable: ['22', '33'] };
    const result = await seed();
    expect(result.page?.url).toMatch(/\/spaces\/22\/pages\//);
    const page = jira.pages[result.page.id];
    expect(page.spaceId).toBe('22');
    expect(page.title).toMatch(/^Payout retries spec \(sample /);
    expect(page.storage).toContain(`/browse/${result.key}`);
    expect(page.storage).toContain(`/browse/${result.dependent}`);
    const line = await index.prdState(result.page.id);
    expect(line.keys).toEqual([result.key, result.dependent]);
    expect(line.title).toBe('Since v1: 2 decisions (1 against the spec)');
  });
  it('uses the space the user names before any recent one', async () => {
    jira.spaces = { recent: ['22'], writable: ['22', '77'] };
    const result = await seed({ spaceId: '77' });
    expect(jira.pages[result.page.id].spaceId).toBe('77');
  });
  it('with no space to add a page to, says so and still finishes the sample', async () => {
    jira.spaces = { recent: ['11'], writable: [] };
    const result = await seed();
    expect(result.key).toBeTruthy();
    expect(result.page).toEqual({ error: 'No Confluence space you can add pages to, so there is no spec page' });
    expect(Object.keys(jira.pages)).toHaveLength(0);
  });
  it('the panel shows the page link or the reason', () => {
    const main = read('static/panel/src/main.ts');
    expect(main).toContain("'the sample spec page ↗'"); // round 38: the line leads with the page
    expect(main).toContain('made.page?.error');
  });
});

describe('FB4 · the petal-slack-member property this app wrote is removed on uninstall', () => {
  it('the manifest registers a preUninstall trigger on the cleanup handler', () => {
    const manifest = read('manifest.yml');
    expect(manifest).toMatch(/preUninstall:\n\s+- key: flora-uninstall-cleanup\n\s+function: preUninstall/);
    expect(manifest).toMatch(/- key: preUninstall\n\s+handler: index\.preUninstall/);
  });
  it('removes Flora\'s pairings and keeps one Policy review wrote', async () => {
    plain['slack:pair:acc-1'] = 'U0000001';
    plain['slack:pair:acc-2'] = 'U0000002';
    plain['slack:pair:acc-3'] = 'U0000003'; // its property is already gone
    jira.userProps['acc-1/petal-slack-member'] = { slackUserId: 'U0000001', from: 'Flora' };
    jira.userProps['acc-2/petal-slack-member'] = { slackUserId: 'U0000002', from: 'Policy review' };
    const result = await index.preUninstall();
    expect(result).toEqual({ removed: 1, kept: 2, failed: 0, cut: false });
    expect(jira.userProps).toEqual({ 'acc-2/petal-slack-member': { slackUserId: 'U0000002', from: 'Policy review' } });
  });
});

describe('FB5 · the Figma token is stored only as a secret and never returned to the panel', () => {
  const TOKEN = 'figd_SECRET-token-value-123';
  const admin = { extension: { type: 'jira:adminPage' } };
  it('is saved with setSecret, in no plain key, and no resolver answer or log line carries it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const saved = await call('figmaTokenSet', { token: ` ${TOKEN} ` }, admin);
    expect(saved).toEqual({ figma: true });
    expect(secrets.figma).toBe(TOKEN);
    expect(JSON.stringify(plain)).not.toContain(TOKEN);
    expect(JSON.stringify(await call('channelSettings', {}, admin))).not.toContain(TOKEN);
    // A rejected token: the morning check stores and logs the failure, never the token.
    jira.search = () => [{ key: 'PAY-1', fields: { description: 'https://www.figma.com/design/F1/x?node-id=1-2', comment: { comments: [] } } }];
    fetch.mockImplementation(async () => ({ ok: false, status: 403, json: async () => ({ err: 'Invalid token' }) }));
    const last = await index.checkDesigns('2026-12-03T00:00:00.000Z');
    expect(last.error).toBe('Figma 403 on /v1/files/F1/versions');
    expect(fetch.mock.calls[0][1].headers['X-Figma-Token']).toBe(TOKEN);
    expect(JSON.stringify(plain)).not.toContain(TOKEN);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify(await call('channelSettings', {}, admin))).not.toContain(TOKEN);
    warn.mockRestore();
  });
  it('only the admin page can set it', async () => {
    expect(await call('figmaTokenSet', { token: TOKEN }, { extension: { type: 'jira:issuePanel' } })).toEqual({ error: 'The Figma token is set by a Jira admin under Apps → Flora.' });
    expect(secrets.figma).toBeUndefined();
  });
});
