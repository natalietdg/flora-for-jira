// One fake Forge for the round-10 tests: Jira (comments, properties, search, issues), app storage with FAIL_IF_EXISTS
// and key-prefix queries, secrets, and outbound fetch. Each call yields first, so concurrent handlers really interleave.
import { vi } from 'vitest';

export const plain = {};
export const secrets = {};
export const T = (d) => `2026-11-${String(d).padStart(2, '0')}T10:00:00.000+0000`;
export const adf = (text) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
export const jira = { properties: {}, comments: {}, posts: [], search: () => [], issues: {}, fields: [] };
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const tick = () => new Promise((r) => setTimeout(r, 0));
export const requestJira = vi.fn(async (path, init = {}) => {
  await tick();
  const prop = /\/rest\/api\/3\/issue\/([^/?]+)\/properties\/([^/?]+)/.exec(path);
  if (prop) {
    const [, key, name] = prop;
    if (init.method === 'PUT') { jira.properties[`${key}/${name}`] = JSON.parse(init.body); return respond(200, {}); }
    const value = jira.properties[`${key}/${name}`];
    return value === undefined ? respond(404, {}) : respond(200, { value });
  }
  const comments = /\/rest\/api\/3\/issue\/([^/?]+)\/comment(\?|$)/.exec(path);
  if (comments && init.method === 'POST') { jira.posts.push({ key: comments[1], body: JSON.parse(init.body).body }); return respond(201, { id: `p${jira.posts.length}` }); }
  if (comments) { const list = jira.comments[comments[1]] ?? []; return respond(200, { comments: list, total: list.length }); }
  if (path.startsWith('/rest/api/3/search/jql')) return respond(200, { issues: jira.search(decodeURIComponent(path)), ...(jira.more ? { nextPageToken: 'more' } : {}) });
  if (path.startsWith('/rest/api/3/search/approximate-count')) return respond(200, { count: jira.count ?? 0 });
  if (path.startsWith('/rest/api/3/field')) return respond(200, jira.fields);
  if (path.startsWith('/rest/api/3/project/search')) return respond(200, { values: (jira.projects ?? []).map((key) => ({ key })), isLast: true });
  const issue = /\/rest\/api\/3\/issue\/([^/?]+)/.exec(path);
  if (issue && jira.issues[issue[1]]) return respond(200, jira.issues[issue[1]]);
  return respond(404, {});
});
export const fetch = vi.fn(async () => ({ ok: true }));
export const store = {
  get: async (k) => { await tick(); return plain[k] === undefined ? undefined : structuredClone(plain[k]); },
  set: async (k, v, options) => {
    await tick();
    if (options?.keyPolicy === 'FAIL_IF_EXISTS' && plain[k] !== undefined) { const e = new Error('key exists'); e.code = 'KEY_ALREADY_EXISTS'; throw e; }
    plain[k] = structuredClone(v);
  },
  delete: async (k) => { await tick(); delete plain[k]; },
  query: () => {
    let prefix = '';
    const q = { where: (_p, c) => { prefix = c.prefix; return q; }, limit: () => q, cursor: () => q,
      getMany: async () => ({ results: Object.keys(plain).filter((k) => k.startsWith(prefix)).map((key) => ({ key, value: structuredClone(plain[key]) })) }) };
    return q;
  },
  getSecret: async (k) => secrets[k], setSecret: async (k, v) => { secrets[k] = v; },
};

export function resetFake() {
  for (const k of Object.keys(plain)) delete plain[k];
  for (const k of Object.keys(secrets)) delete secrets[k];
  Object.assign(jira, { properties: {}, comments: {}, posts: [], search: () => [], issues: {}, fields: [], more: false, count: 0, projects: [] });
  fetch.mockClear();
}
export const forgeApi = {
  default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }), fetch },
  route: (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ''), ''),
  webTrigger: { getUrl: async () => 'https://trigger.example/x' },
};
export const forgeKvs = { default: store, kvs: store, WhereConditions: { beginsWith: (prefix) => ({ condition: 'BEGINS_WITH', prefix }) } };
export const comment = (id, accountId, name, day, text, accountType = 'atlassian') => ({ id, author: { accountId, displayName: name, accountType }, created: T(day), body: adf(text) });
