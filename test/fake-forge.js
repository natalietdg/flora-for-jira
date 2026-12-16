// One fake Forge for the round-10 tests: Jira (comments, properties, search, issues), app storage with FAIL_IF_EXISTS
// and key-prefix queries, secrets, and outbound fetch. Each call yields first, so concurrent handlers really interleave.
import { vi } from 'vitest';

export const plain = {};
export const secrets = {};
export const T = (d) => `2026-11-${String(d).padStart(2, '0')}T10:00:00.000+0000`;
export const adf = (text) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
export const jira = { properties: {}, comments: {}, posts: [], search: () => [], issues: {}, fields: [] };
const FRESH = () => ({ userProps: {}, users: {}, spaces: { recent: [], writable: [] }, pages: {}, statuses: [], properties: {}, comments: {}, posts: [], search: () => [], issues: {}, fields: [], more: false, count: 0, projects: [], cannotBrowse: [], hiddenProjects: [], userHiddenProjects: [], me: null, keepPosts: false, failComments: [], calls: [], commentPuts: [], issueTypes: [{ id: '10002', name: 'Task', subtask: false }, { id: '10003', name: 'Sub-task', subtask: true }], created: 0, clock: 0, latency: 0, delayMs: 0, t0: null });
const respond = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const tick = () => new Promise((r) => setTimeout(r, 0));
// `calls` logs each request as it starts and each comment read as it finishes, so a test can see what ran in parallel.
export const requestJira = vi.fn(async (path, init = {}) => {
  jira.calls.push(`${init.method ?? 'GET'} ${path}${jira.delayMs ? ` @${Math.round((Date.now() - (jira.t0 ??= Date.now())) / jira.delayMs)}` : ''}`);
  jira.clock += jira.latency; // a fake clock: each Jira call costs `latency` ms, for tests of the 25 s limit
  await tick();
  if (jira.delayMs) await new Promise((r) => setTimeout(r, jira.delayMs)); // real wall time per call, for profiling waves
  const userProp = /^\/rest\/api\/3\/user\/properties\/([\w-]+)\?accountId=([\w:-]+)$/.exec(path); // userProps: `${accountId}/${key}` → value
  if (userProp) {
    const at = `${userProp[2]}/${userProp[1]}`;
    if (init.method === 'PUT') { jira.userProps[at] = JSON.parse(init.body); return respond(200, {}); }
    if (init.method === 'DELETE') { const had = at in jira.userProps; delete jira.userProps[at]; return respond(had ? 204 : 404, {}); }
    return at in jira.userProps ? respond(200, { key: userProp[1], value: jira.userProps[at] }) : respond(404, {});
  }
  const user = /^\/rest\/api\/3\/user\?accountId=([\w:-]+)$/.exec(path); // users: accountId → displayName, for the privacy refresh
  if (user) return jira.users?.[user[1]] ? respond(200, { accountId: user[1], displayName: jira.users[user[1]] }) : respond(404, {});
  if (path.startsWith('/rest/api/3/myself')) return jira.me ? respond(200, jira.me) : respond(404, {});
  if (init.method === 'POST' && /^\/rest\/api\/3\/issue(\?|$)/.test(path)) {
    const { project, summary, issuetype } = JSON.parse(init.body).fields;
    jira.created += 1;
    const key = `${project.key}-${jira.created}`;
    jira.issues[key] = { key, fields: { summary, issuelinks: [], issuetype } };
    return respond(201, { key });
  }
  if (path.startsWith('/rest/api/3/issueLink')) {
    const { inwardIssue, outwardIssue } = JSON.parse(init.body); // Blocks: the outward issue is blocked by the inward one
    jira.issues[outwardIssue.key]?.fields.issuelinks.push({ type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: inwardIssue.key, fields: { summary: jira.issues[inwardIssue.key]?.fields.summary ?? '', status: { statusCategory: { key: 'new' } } } } });
    return { ok: true, status: 201, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } }; // Jira sends no body
  }
  const prop = /\/rest\/api\/3\/issue\/([^/?]+)\/properties\/([^/?]+)/.exec(path);
  if (prop) {
    const [, key, name] = prop;
    if (init.method === 'PUT') { jira.properties[`${key}/${name}`] = JSON.parse(init.body); jira.calls.push(`saved ${key}/${name}`); return respond(200, {}); }
    const value = jira.properties[`${key}/${name}`];
    return value === undefined ? respond(404, {}) : respond(200, { value });
  }
  const oneComment = /\/rest\/api\/3\/issue\/([^/?]+)\/comment\/([^/?]+)$/.exec(path);
  if (oneComment && !init.method) { const c = (jira.comments[oneComment[1]] ?? []).find((x) => x.id === oneComment[2]); return c ? respond(200, c) : respond(404, {}); }
  // commentPuts: each comment edit as sent; like Jira, a PUT without visibility leaves the comment public.
  if (oneComment && init.method === 'PUT') {
    const sent = JSON.parse(init.body);
    jira.commentPuts.push({ key: oneComment[1], id: oneComment[2], ...sent });
    const c = (jira.comments[oneComment[1]] ?? []).find((x) => x.id === oneComment[2]);
    if (!c) return respond(404, {});
    c.body = sent.body; if (sent.visibility) c.visibility = sent.visibility; else delete c.visibility;
    return respond(200, c);
  }
  const comments = /\/rest\/api\/3\/issue\/([^/?]+)\/comment(\?|$)/.exec(path);
  if (comments && init.method === 'POST') {
    const { body, visibility } = JSON.parse(init.body);
    jira.posts.push({ key: comments[1], body, ...(visibility ? { visibility } : {}) });
    const id = `p${jira.posts.length}`;
    // keepPosts: a posted comment joins the thread, a minute after the last one, as the caller (jira.me).
    if (jira.keepPosts) (jira.comments[comments[1]] ??= []).push({ id, author: { ...jira.me, accountType: 'atlassian' }, created: new Date(Date.parse('2026-11-04T09:00:00.000Z') + jira.posts.length * 60000).toISOString(), body, ...(visibility ? { visibility } : {}) });
    return respond(201, { id });
  }
  if (comments && jira.failComments?.includes(comments[1])) return respond(429, { errorMessages: ['Rate limit exceeded'] });
  if (comments) { const list = jira.comments[comments[1]] ?? []; const newestFirst = /orderBy=-created/.test(path); jira.calls.push(`read comments ${comments[1]}`); return respond(200, { comments: newestFirst ? [...list].reverse() : list, total: list.length }); } // like Jira: -created lists newest first
  if (path.startsWith('/rest/api/3/search/jql') && jira.busySearch) return respond(429, { errorMessages: ['Rate limit exceeded'] }); // busySearch: Jira search overloaded
  if (path.startsWith('/rest/api/3/search/jql')) return respond(200, { issues: jira.search(decodeURIComponent(path)), ...(jira.more ? { nextPageToken: 'more' } : {}) });
  // Bulk permission check: every asked issue is browsable, except to accounts in cannotBrowse (an issue security level).
  if (path === '/rest/api/3/permissions/check' && init.method === 'POST') {
    const { accountId, projectPermissions = [] } = JSON.parse(init.body);
    const blocked = (jira.cannotBrowse ?? []).includes(accountId);
    return respond(200, { globalPermissions: [], projectPermissions: projectPermissions.flatMap((p) => p.permissions.map((permission) => ({ permission, issues: blocked ? [] : p.issues ?? [], projects: [] }))) });
  }
  if (path.startsWith('/rest/api/3/search/approximate-count')) return respond(200, { count: jira.count ?? 0 });
  if (path === '/rest/api/3/status') return respond(200, jira.statuses);
  if (path.startsWith('/rest/api/3/field')) return respond(200, jira.fields);
  if (path.startsWith('/rest/api/3/project/search')) return respond(200, { values: (jira.projects ?? []).map((key) => ({ key })), isLast: true });
  const project = /^\/rest\/api\/3\/project\/([A-Z][A-Z0-9_]+)$/.exec(path); // a project the caller cannot browse is a 404
  if (project && (jira.busyProjects ?? []).includes(project[1])) return respond(503, {}); // busyProjects: Jira overloaded
  if (project) return (jira.hiddenProjects ?? []).includes(project[1]) ? respond(404, {}) : respond(200, { key: project[1], issueTypes: jira.issueTypes }); // issueTypes: what the project offers
  const log = /\/rest\/api\/3\/issue\/([^/?]+)\/changelog/.exec(path);
  if (log && jira.failChangelog) return respond(429, { errorMessages: ['Rate limit exceeded'] }); // failChangelog: history read throttled
  if (log) return respond(200, { values: jira.issues[log[1]]?.changelog?.histories ?? [], isLast: true });
  const issue = /\/rest\/api\/3\/issue\/([^/?]+)/.exec(path);
  const moving = /\/rest\/api\/3\/issue\/([^/?]+)\/transitions/.exec(path);
  if (moving && init.method === 'POST') { jira.issues[moving[1]].fields.status = { name: 'Done', statusCategory: { key: 'done' } }; return respond(204, {}); }
  if (moving) return respond(200, { transitions: [{ id: '11', to: { statusCategory: { key: 'indeterminate' } } }, { id: '31', to: { statusCategory: { key: 'done' } } }] });
  if (issue && jira.issues[issue[1]]) return respond(200, jira.issues[issue[1]]);
  return respond(404, {});
});
// userHiddenProjects: the reader can't browse these, so their issues answer 404 to the user and 200 to the app, like Jira.
const asReader = (path, init) => {
  const key = /^\/rest\/api\/3\/issue\/([A-Z][A-Z0-9_]+)-\d+(\?|$)/.exec(path)?.[1];
  return key && (jira.userHiddenProjects ?? []).includes(key) ? respond(404, {}) : requestJira(path, init);
};
// Confluence: pages by id with a storage body and version; the Policy receipts property when a test sets one.
// spaces.recent: space ids of the pages the reader recently changed; spaces.writable: the ones they can add a page to.
export const requestConfluence = vi.fn(async (path, init = {}) => {
  await tick();
  if (init.method === 'POST' && path === '/wiki/api/v2/pages') {
    const { spaceId, title, body } = JSON.parse(init.body);
    if (!jira.spaces.writable.includes(spaceId)) return respond(403, { errors: [{ title: 'Not permitted to create a page' }] });
    const id = String(9000 + Object.keys(jira.pages).length);
    jira.pages[id] = { title, spaceId, storage: body.value, version: 1, versionAt: '2026-11-01T00:00:00.000Z' }; // before the fake's comments
    return respond(200, { id, title, _links: { base: 'https://site.example/wiki', webui: `/spaces/${spaceId}/pages/${id}` } });
  }
  if (path.startsWith('/wiki/api/v2/pages?')) return respond(200, { results: jira.spaces.recent.map((spaceId, i) => ({ id: String(100 + i), spaceId })) });
  const prop = /\/wiki\/api\/v2\/pages\/(\d+)\/properties\?key=([\w-]+)/.exec(path);
  if (prop) { const v = jira.pages[prop[1]]?.properties?.[prop[2]]; return respond(200, { results: v === undefined ? [] : [{ id: prop[2], key: prop[2], value: v, version: { number: 1 } }] }); }
  const propPost = /\/wiki\/api\/v2\/pages\/(\d+)\/properties$/.exec(path); // a page's first value for a key
  if (propPost && init.method === 'POST') { const { key, value } = JSON.parse(init.body); (jira.pages[propPost[1]].properties ??= {})[key] = value; return respond(200, { id: key }); }
  const propPut = /\/wiki\/api\/v2\/pages\/(\d+)\/properties\/([\w-]+)$/.exec(path); // the fake's property id is its key
  if (propPut && init.method === 'PUT') { (jira.pages[propPut[1]].properties ??= {})[propPut[2]] = JSON.parse(init.body).value; return respond(200, {}); }
  const ops = /\/wiki\/api\/v2\/pages\/(\d+)\/operations/.exec(path);
  if (ops) return respond(200, { operations: (jira.pages[ops[1]]?.ops ?? ['read', 'update']).map((operation) => ({ operation })) });
  const page = /\/wiki\/api\/v2\/pages\/(\d+)\?/.exec(path);
  if (page && jira.pages[page[1]]) {
    const p = jira.pages[page[1]];
    const asked = Number(/[?&]version=(\d+)/.exec(path)?.[1] ?? p.version); // an older version a test sets in p.versions
    return respond(200, { id: page[1], title: p.title ?? 'PRD', ...(p.base ? { _links: { base: p.base } } : {}), version: { number: asked, createdAt: p.versionAt }, body: { storage: { value: asked === p.version ? p.storage : p.versions?.[asked] ?? '' } } });
  }
  return respond(404, {});
});
const okFetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
export const fetch = vi.fn(okFetch);
export const store = {
  get: async (k) => { await tick(); return plain[k] === undefined ? undefined : structuredClone(plain[k]); },
  set: async (k, v, options) => {
    await tick();
    if (options?.keyPolicy === 'FAIL_IF_EXISTS' && plain[k] !== undefined) { const e = new Error('key exists'); e.code = 'KEY_ALREADY_EXISTS'; throw e; }
    plain[k] = structuredClone(v);
  },
  delete: async (k) => { await tick(); delete plain[k]; },
  batchGet: async (items) => { await tick(); return { successfulKeys: items.filter(({ key }) => plain[key] !== undefined).map(({ key }) => ({ key, value: structuredClone(plain[key]) })), failedKeys: [] }; },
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
  Object.assign(jira, FRESH());
  fetch.mockReset(); fetch.mockImplementation(okFetch); // a test's own Figma or webhook replies never carry over
}
export const forgeApi = {
  default: { asApp: () => ({ requestJira, requestConfluence }), asUser: () => ({ requestJira: asReader, requestConfluence }), fetch },
  route: (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ''), ''),
  webTrigger: { getUrl: async () => 'https://trigger.example/x' },
};
export const forgeKvs = { default: store, kvs: store, WhereConditions: { beginsWith: (prefix) => ({ condition: 'BEGINS_WITH', prefix }) } };
export const comment = (id, accountId, name, day, text, accountType = 'atlassian') => ({ id, author: { accountId, displayName: name, accountType }, created: T(day), body: adf(text) });
