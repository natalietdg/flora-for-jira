// Round 38j: a failed save comes back as an error line, a dead overlay lock is named and given up on in ~3 s,
// and Slack /decided takes the lock before it posts, so a busy issue never gets a decision without its owner.
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comment, jira, plain, requestJira, resetFake, secrets, store } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler, slackEvents } = await import('../src/index.js');

const call = (functionKey, payload = {}) => handler({ call: { functionKey, payload }, context: {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOCK = 'overlayLock:PAY-412';
const OVERLAY = 'PAY-412/petal-overlay';
const decidedPosts = () => jira.posts.filter((p) => JSON.stringify(p).includes('Decided:')).length;

// Real-world latency on every storage op and Jira call, so the timings below count it.
const KVS_MS = 30, JIRA_MS = 150;
let kvsLatency = 0;
const realOps = { ...store };
for (const op of ['get', 'set', 'delete']) store[op] = async (...a) => { if (kvsLatency) await sleep(kvsLatency); return realOps[op](...a); };
const withLatency = () => { kvsLatency = KVS_MS; jira.delayMs = JIRA_MS; };

function seed() {
  resetFake(); kvsLatency = 0;
  jira.me = { accountId: 'mei', displayName: 'Mei' };
  jira.comments['PAY-412'] = [comment('c1', 'arjun', 'Arjun', 4, 'retry cap 3'), comment('c2', 'arjun', 'Arjun', 5, 'note two')];
  jira.issues['PAY-412'] = { key: 'PAY-412', id: '10412', fields: { summary: 'Payout retries', issuelinks: [], project: { key: 'PAY' }, status: { name: 'To Do', statusCategory: { key: 'new' } } } };
}
beforeEach(seed);
afterEach(() => { kvsLatency = 0; requestJira.mockImplementation(REAL_JIRA); vi.restoreAllMocks(); });
// Jira refuses every overlay save; everything else answers as usual. Kept before any restore clears the implementation.
const REAL_JIRA = requestJira.getMockImplementation();
const failOverlaySaves = () => requestJira.mockImplementation(async (path, init = {}) => (init.method === 'PUT' && path.includes('/properties/petal-overlay') ? { ok: false, status: 500, json: async () => ({}) } : REAL_JIRA(path, init)));

describe('a write resolver that fails answers { error }, never a rejected call', () => {
  it('Jira refusing the overlay save', async () => {
    failOverlaySaves();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await call('tag', { issueKey: 'PAY-412', commentId: 'c1', label: 'open' });
    expect(out.error).toMatch(/Jira 500 saving/);
    expect(log).toHaveBeenCalled(); // the cause still reaches the Forge logs
  });
  it('who-you-are failing', async () => {
    jira.me = null;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await call('own', { issueKey: 'PAY-412', commentId: 'c1', ownerId: 'mei', ownerName: 'Mei' });
    expect(out.error).toMatch(/Not saved · Jira \d+ reading who you are/);
  });
});

describe('the overlay lock: a dead one is named, a live one is waited on, neither past ~3 s', () => {
  it('dead lock: plain message with when to retry, given up in about 3 s with KVS and Jira latency', async () => {
    withLatency();
    plain[LOCK] = { at: Date.now(), token: 'crashed' };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t0 = Date.now();
    const out = await call('tag', { issueKey: 'PAY-412', commentId: 'c1', label: 'open' });
    const ms = Date.now() - t0;
    console.log(`round38j: dead lock answered in ${ms} ms`);
    expect(out.error).toMatch(/^An earlier save on PAY-412 didn’t finish · try again in (2[6-9]|30) s$/);
    expect(ms).toBeLessThan(3800);
    expect(jira.properties[OVERLAY]?.tags?.c1).toBeUndefined();
  }, 20000);
  it('live lock: someone else is saving, and a lock freed within the wait still saves', async () => {
    plain[LOCK] = { at: Date.now(), token: 'busy' };
    setTimeout(() => { delete plain[LOCK]; }, 800);
    const out = await call('tag', { issueKey: 'PAY-412', commentId: 'c1', label: 'open' });
    expect(out.error).toBeUndefined();
    expect(jira.properties[OVERLAY].tags.c1.label).toBe('open');
  });
  it('live lock held by a stream of other saves: "Someone else is saving"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let on = true;
    const churn = (async () => { while (on) { plain[LOCK] = { at: Date.now(), token: String(Math.random()) }; await sleep(200); } })();
    let out;
    try { out = await call('tag', { issueKey: 'PAY-412', commentId: 'c1', label: 'open' }); } finally { on = false; await churn; }
    expect(out.error).toBe('Someone else is saving PAY-412 · try again');
  }, 20000);
});

describe('Slack /decided takes the overlay lock before it posts', () => {
  const signed = (text) => {
    const body = `command=%2Fdecided&user_id=UMEI&team_domain=acme&channel_id=C1&response_url=${encodeURIComponent('https://hooks.slack.com/commands/x')}&text=${encodeURIComponent(text)}`;
    const ts = Math.floor(Date.now() / 1000);
    return { body, headers: { 'X-Slack-Request-Timestamp': [String(ts)], 'X-Slack-Signature': [`v0=${createHmac('sha256', 'shh').update(`v0:${ts}:${body}`).digest('hex')}`] } };
  };
  beforeEach(() => {
    secrets.channels = { signingSecret: 'shh', siteUrl: 'https://acme.atlassian.net' };
    plain['slack:user:UMEI'] = { accountId: 'mei', name: 'Mei' };
    plain['slack:workspace:mei'] = 'acme';
    plain['person:mei'] = { accountId: 'mei', name: 'Mei', updatedAt: 'x', issues: ['PAY-412'], pages: [] };
  });
  const timed = async (label) => {
    const t0 = Date.now();
    const res = await slackEvents(signed('PAY-412 ship Friday'), {});
    const ms = Date.now() - t0;
    console.log(`round38j: Slack ${label} answered in ${ms} ms`);
    return { ms, text: JSON.parse(res.body).text, type: JSON.parse(res.body).response_type };
  };

  it('L2 a dead lock: nothing posted, a sensible reply inside Slack’s 3 s; the retry posts once', async () => {
    withLatency();
    plain[LOCK] = { at: Date.now(), token: 'crashed' };
    const first = await timed('dead lock');
    expect(first.text).toBe('PAY-412 is being saved by someone else · try /decided again in a moment');
    expect(first.ms).toBeLessThan(2500);
    expect(decidedPosts()).toBe(0);
    delete plain[LOCK]; // the lock expires or its holder finishes
    const retry = await timed('retry after the lock is free');
    expect(retry.type).toBe('in_channel');
    expect(retry.ms).toBeLessThan(2500);
    expect(decidedPosts()).toBe(1);
    expect(Object.values(jira.properties[OVERLAY].owners)[0].accountId).toBe('mei');
  }, 20000);
  it('a normal /decided stays under 2.5 s with latency', async () => {
    withLatency();
    const { ms, type } = await timed('normal');
    expect(type).toBe('in_channel');
    expect(ms).toBeLessThan(2500);
  }, 20000);
  it('the owner save failing after the post still says it was recorded, once', async () => {
    failOverlaySaves();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { text } = await timed('owner save failing');
    expect(text).toMatch(/^Recorded on .*PAY-412.*; owner not saved, set it in the panel$/);
    expect(decidedPosts()).toBe(1);
  });
});
