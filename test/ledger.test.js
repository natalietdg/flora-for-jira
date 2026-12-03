// Round 9: the edit ledger in app storage (full, paged, chained) and the index refreshed by a Jira event.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const plain = {};
const jira = { properties: {}, comments: {}, puts: [] };
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body });
// One fake Jira for both clients: comments and issue properties, keyed by issue.
const requestJira = vi.fn(async (path, init = {}) => {
  const prop = /\/rest\/api\/3\/issue\/([^/]+)\/properties\/([^/?]+)/.exec(path);
  if (prop) {
    const [, key, name] = prop;
    if (init.method === 'PUT') { jira.puts.push({ key, name, value: JSON.parse(init.body) }); jira.properties[`${key}/${name}`] = JSON.parse(init.body); return respond(200, {}); }
    const value = jira.properties[`${key}/${name}`];
    return value === undefined ? respond(404, {}) : respond(200, { value });
  }
  const comments = /\/rest\/api\/3\/issue\/([^/]+)\/comment\?/.exec(path);
  if (comments) { const list = jira.comments[comments[1]] ?? []; return respond(200, { comments: list, total: list.length }); }
  return respond(404, {});
});
// A store that yields between every call, so two appends really interleave; FAIL_IF_EXISTS refuses a taken key.
const tick = () => new Promise((r) => setTimeout(r, 0));
const store = {
  get: async (k) => { await tick(); return plain[k] === undefined ? undefined : structuredClone(plain[k]); },
  set: async (k, v, options) => {
    await tick();
    if (options?.keyPolicy === 'FAIL_IF_EXISTS' && plain[k] !== undefined) { const e = new Error('key exists'); e.code = 'KEY_ALREADY_EXISTS'; throw e; }
    plain[k] = structuredClone(v);
  },
  delete: async (k) => { await tick(); delete plain[k]; },
  batchGet: async (items) => { await tick(); return { successfulKeys: items.filter((i) => plain[i.key] !== undefined).map((i) => ({ key: i.key, value: structuredClone(plain[i.key]) })), failedKeys: [] }; },
  getSecret: async () => ({}), setSecret: async () => {},
};
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }), fetch: vi.fn(async () => ({ ok: true })) },
  route: (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ''), ''),
  storage: store,
  webTrigger: { getUrl: async () => 'https://trigger.example/x' },
}));
vi.mock('@forge/kvs', () => ({ default: store, kvs: store }));
const { appendLedger, readLedger, ledgerState, LEDGER_PAGE } = await import('../src/ledger.js');
const { onIssueEvent } = await import('../src/index.js');

const adf = (text) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const edit = (n) => ({ commentId: 'c4', field: 'Source', old: n ? `u${n - 1}` : null, new: `u${n}`, by: 'Mei', at: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString() });

beforeEach(() => { for (const k of Object.keys(plain)) delete plain[k]; jira.properties = {}; jira.comments = {}; jira.puts = []; });

describe('edit ledger', () => {
  it('keeps every edit past twenty, paged, in order, and the chain verifies', async () => {
    for (let n = 0; n < 120; n += 1) await appendLedger('PAY-412', [edit(n)]);
    const records = await readLedger('PAY-412');
    expect(records).toHaveLength(120);
    expect(records.map((r) => r.new)).toEqual(Array.from({ length: 120 }, (_, n) => `u${n}`));
    expect(LEDGER_PAGE).toBeGreaterThan(0); // read back in pages of LEDGER_PAGE keys
    expect((await ledgerState('PAY-412')).chain).toEqual({ ok: true, records: 120, brokenAt: null });
  });
  it('appends several entries at once and reads an issue with none as empty', async () => {
    await appendLedger('PAY-1', [edit(0), edit(1)]);
    expect((await readLedger('PAY-1')).map((r) => r.new)).toEqual(['u0', 'u1']);
    expect(await readLedger('PAY-2')).toEqual([]);
    await appendLedger('PAY-2', []);
    expect(await readLedger('PAY-2')).toEqual([]);
  });
  it('keeps one chain when two edits are saved at the same moment', async () => {
    await Promise.all([appendLedger('PAY-7', [edit(0)]), appendLedger('PAY-7', [edit(1)]), appendLedger('PAY-7', [edit(2), edit(3)])]);
    const { records, chain } = await ledgerState('PAY-7');
    expect(records.map((r) => r.new).sort()).toEqual(['u0', 'u1', 'u2', 'u3']);
    expect(chain).toEqual({ ok: true, records: 4, brokenAt: null });
  });
  it('shows a break when a stored record is changed behind the app', async () => {
    for (let n = 0; n < 3; n += 1) await appendLedger('PAY-412', [edit(n)]);
    plain[Object.keys(plain).filter((k) => k.startsWith('ledger:PAY-412:')).sort()[1]].new = 'https://forged.example';
    expect((await ledgerState('PAY-412')).chain).toEqual({ ok: false, records: 3, brokenAt: 1 });
  });
  it('shows a break when a stored record is deleted behind the app', async () => {
    for (let n = 0; n < 3; n += 1) await appendLedger('PAY-413', [edit(n)]);
    delete plain[Object.keys(plain).filter((k) => k.startsWith('ledger:PAY-413:r:')).sort()[1]];
    expect((await ledgerState('PAY-413')).chain).toEqual({ ok: false, records: 1, brokenAt: 1 });
  });
  it('fails loudly on a storage error that is not a conflict', async () => {
    const set = store.set; store.set = async () => { throw new Error('KVS down'); };
    await expect(appendLedger('PAY-414', [edit(0)])).rejects.toThrow('KVS down');
    store.set = set;
  });
});

describe('index on write', () => {
  it('refreshes flora-states when a comment lands, without anyone opening the issue', async () => {
    jira.comments['PAY-9'] = [{ id: '1', author: { displayName: 'Mei', accountId: 'mei', accountType: 'atlassian' }, created: '2026-11-19T00:00:00.000Z', body: { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Decided:', marks: [{ type: 'strong' }] }, { type: 'text', text: ' ship at 10%' }] }] } }];
    await onIssueEvent({ eventType: 'avi:jira:commented:issue', issue: { key: 'PAY-9' }, comment: { id: '1' } });
    const put = jira.puts.find((p) => p.name === 'flora-states');
    expect(put?.value).toMatchObject({ decided: 1, latestDecided: 'ship at 10%' });
  });
  it('writes nothing when the index already says the same, and ignores an event with no issue', async () => {
    jira.comments['PAY-9'] = [{ id: '1', author: { displayName: 'Mei', accountId: 'mei' }, created: '2026-11-19T00:00:00.000Z', body: adf('**Decided:** one budget') }]; // a marked issue: one that has no states gets no write at all (round 31)
    await onIssueEvent({ issue: { key: 'PAY-9' } });
    expect(jira.puts.filter((p) => p.name === 'flora-states')).toHaveLength(1);
    await onIssueEvent({ issue: { key: 'PAY-9' } });
    expect(jira.puts.filter((p) => p.name === 'flora-states')).toHaveLength(1);
    await expect(onIssueEvent({})).resolves.toBeUndefined();
  });
});
