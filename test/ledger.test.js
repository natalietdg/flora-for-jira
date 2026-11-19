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
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }), fetch: vi.fn(async () => ({ ok: true })) },
  route: (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ''), ''),
  storage: { get: async (k) => plain[k] ?? null, set: async (k, v) => { plain[k] = structuredClone(v); }, delete: async (k) => { delete plain[k]; }, getSecret: async () => ({}), setSecret: async () => {} },
  webTrigger: { getUrl: async () => 'https://trigger.example/x' },
}));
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
    expect(Object.keys(plain).filter((k) => k.startsWith('ledger:PAY-412:')).length).toBe(Math.ceil(120 / LEDGER_PAGE));
    expect((await ledgerState('PAY-412')).chain).toEqual({ ok: true, records: 120, brokenAt: null });
  });
  it('appends several entries at once and reads an issue with none as empty', async () => {
    await appendLedger('PAY-1', [edit(0), edit(1)]);
    expect((await readLedger('PAY-1')).map((r) => r.new)).toEqual(['u0', 'u1']);
    expect(await readLedger('PAY-2')).toEqual([]);
    await appendLedger('PAY-2', []);
    expect(await readLedger('PAY-2')).toEqual([]);
  });
  it('shows a break when a stored record is changed behind the app', async () => {
    for (let n = 0; n < 3; n += 1) await appendLedger('PAY-412', [edit(n)]);
    plain['ledger:PAY-412:0'][1].new = 'https://forged.example';
    expect((await ledgerState('PAY-412')).chain).toEqual({ ok: false, records: 3, brokenAt: 1 });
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
    jira.comments['PAY-9'] = [{ id: '1', author: { displayName: 'Mei', accountId: 'mei' }, created: '2026-11-19T00:00:00.000Z', body: adf('just chatting') }];
    await onIssueEvent({ issue: { key: 'PAY-9' } });
    expect(jira.puts.filter((p) => p.name === 'flora-states')).toHaveLength(1);
    await onIssueEvent({ issue: { key: 'PAY-9' } });
    expect(jira.puts.filter((p) => p.name === 'flora-states')).toHaveLength(1);
    await expect(onIssueEvent({})).resolves.toBeUndefined();
  });
});
