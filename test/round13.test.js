// Round 13: findings from the live dev site on 2026-11-22. Each block was written before its fix and run red first.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, jira, resetFake } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { handler } = await import('../src/index.js');
const states = await import('../src/states.js');
const { adfToMarkdown } = await import('../src/adf.js');
const { sampleComments, SAMPLE_DESCRIPTION } = await import('../src/sample.js');

const call = (functionKey, payload = {}, context = {}) => handler({ call: { functionKey, payload }, context });
const NAT = { accountId: 'nat', displayName: 'Natalie' };
const blockedBy = (key, summary = 'Webhook retries') => ({ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key, fields: { summary, status: { name: 'To Do', statusCategory: { key: 'new' } } } } });

beforeEach(() => { resetFake(); jira.me = NAT; });

const kan15 = () => sampleComments('KAN-14').map((c, i) => ({ id: `c${i}`, author: c.author, authorId: c.author.toLowerCase(), created: c.at, markdown: c.text }));
const idOf = (thread, start) => thread.find((c) => c.markdown.startsWith(start)).id;
const seed = async () => {
  jira.keepPosts = true;
  let result = { more: true };
  for (let n = 0; n < 10 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN' });
  return result;
};

// 1 · KAN-15: Next says "Mei owns it", Owner says "not set".
describe('the owner a Next names in its own words', () => {
  it('reads "X owns it" and "owner: X", and nothing else', () => {
    expect(states.ownerInText('roll the flag to 10% in production once KAN-14 is merged, Mei owns it.')).toBe('Mei');
    expect(states.ownerInText('send the numbers, owner: Dana Lee.')).toBe('Dana Lee');
    expect(states.ownerInText('Mei to own it later, maybe')).toBeNull();
    expect(states.ownerInText('it owns itself')).toBeNull();
  });
  it('the seed saves the Next owner it names', async () => {
    const result = await seed();
    const thread = jira.comments[result.key].map((c) => ({ id: c.id, text: adfToMarkdown(c.body) }));
    const nextId = thread.find((c) => c.text.startsWith('**Next:**')).id;
    expect(jira.properties[`${result.key}/petal-overlay`].owners[nextId]).toMatchObject({ accountId: 'nat' }); // round 33: the Next @mentions the installer
  });
});

// 2 · "Start production at 10%" is Decided while "Should prod start at 10% or 1%?" still counts as open.
describe('a question a decision clearly answers reads as likely answered', () => {
  const kan15States = (overlay = {}) => {
    const thread = kan15();
    const settles = { [idOf(thread, '**Decided:** max 3')]: idOf(thread, '**Open:** do webhook') };
    return { thread, s: states.statesOf(thread, { tags: {}, settles, ...overlay }) };
  };
  it('offers "start production at 10%" as likely, and leaves the partner question open', () => {
    const { thread, s } = kan15States();
    const likely = states.likelyAnswers(s);
    expect(Object.entries(likely).map(([q, c]) => `${q} → ${c.id}`)).toEqual([`${idOf(thread, '**Open:** should prod start')} → ${idOf(thread, '**Decided:** start production')}`]);
    expect(states.openCount(s)).toBe(1);
  });
  it('a dismissed suggestion counts as open again; a link settles it', () => {
    const { thread } = kan15States();
    const q = idOf(thread, '**Open:** should prod start');
    const d = idOf(thread, '**Decided:** start production');
    const { s } = kan15States({ notAnswers: { [q]: { id: d } } });
    expect(states.likelyAnswers(s)).toEqual({});
    expect(states.openCount(s)).toBe(2);
  });
  it('the glance count leaves it out, and Not this is saved on the issue', async () => {
    jira.comments['KAN-15'] = kan15().map((c) => comment(c.id, 'nat', 'Natalie', 4, c.markdown));
    jira.comments['KAN-15'].forEach((c, i) => { c.created = sampleComments()[i].at; });
    jira.issues['KAN-15'] = { key: 'KAN-15', fields: { summary: 'Retry', issuelinks: [] }, properties: {} };
    await call('discussion', { issueKey: 'KAN-15' });
    jira.issues['KAN-15'].properties = { 'flora-states': jira.properties['KAN-15/flora-states'] };
    expect((await call('glanceView', { issueKey: 'KAN-15' })).open).toBe(1); // nothing linked: webhook and 10%-or-1% read as likely answered, the partner question stays
    const thread = kan15();
    const q = idOf(thread, '**Open:** should prod start');
    const { overlay } = await call('notAnswer', { issueKey: 'KAN-15', openId: q, candidateId: idOf(thread, '**Decided:** start production') });
    expect(overlay.notAnswers[q]).toMatchObject({ id: idOf(thread, '**Decided:** start production'), by: 'Natalie' });
  });
});

// 3 · KAN-15's Waiting on showed PAY-398 first and KAN-14 later, "To Do 0 days" against My focus's "waiting 8 days".
describe('Waiting on: both blockers at once, aged like My focus', () => {
  const setUp = () => {
    jira.comments['KAN-15'] = [
      comment('c8', 'nat', 'Natalie', 5, '**Blocked:** on PAY-398, we need the idempotency keys before any retry is safe.'),
      comment('c39', 'nat', 'Natalie', 14, '**Next:** roll the flag to 10% in production once KAN-14 is merged, Mei owns it.'),
    ];
    const fields = { summary: 'Retry failed payouts automatically', issuelinks: [blockedBy('KAN-14')], status: { name: 'To Do', statusCategory: { key: 'new' } } };
    const changelog = { histories: [{ created: T(3), author: { displayName: 'Natalie' }, items: [{ field: 'Link', toString: 'This issue is blocked by KAN-14' }] }] };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields, changelog, properties: {} };
    jira.issues['PAY-398'] = { key: 'PAY-398', fields: { summary: 'Idempotency keys', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } }; // a real issue: a key Jira 404s is not a blocker
    jira.search = (jql) => (/statusCategory != Done/.test(jql) ? [{ key: 'KAN-15', fields, changelog, properties: {} }] : []);
  };
  it('the panel read returns both blockers and the same since My focus shows', async () => {
    setUp();
    const d = await call('discussion', { issueKey: 'KAN-15' });
    expect(d.blockers.map((b) => b.key)).toEqual(['KAN-14', 'PAY-398']);
    const { across } = await call('myFocus');
    expect(d.blockedSince).toBe(T(3));
    expect(across.find((r) => r.kind === 'Waiting').since).toBe(d.blockedSince);
  });
  it('a Blocked comment naming a Done linked issue blocks nothing', async () => {
    jira.comments['KAN-15'] = [comment('c8', 'nat', 'Natalie', 5, '**Blocked:** on KAN-3, keys first.')];
    const done = { name: 'Done', statusCategory: { key: 'done' } };
    jira.issues['KAN-3'] = { key: 'KAN-3', fields: { summary: 'Keys', status: done } };
    jira.issues['KAN-15'] = { key: 'KAN-15', fields: { summary: 'Retry', issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'KAN-3', fields: { summary: 'Keys', status: done } } }] }, properties: {} };
    expect((await call('discussion', { issueKey: 'KAN-15' })).blockers).toEqual([]);
  });
  it('the shared rule: the first blocker link, else the Blocked comment naming a blocker, else the Next', () => {
    const blockers = [{ key: 'KAN-14' }, { key: 'PAY-398' }];
    const blocked = [{ text: 'on PAY-398, keys', created: T(5) }];
    const next = { created: T(14) };
    expect(states.blockedSince({ blockers, linkLog: [{ key: 'KAN-14', at: T(3) }, { key: 'KAN-2', at: T(1) }], blocked, next })).toBe(T(3));
    expect(states.blockedSince({ blockers, linkLog: [], blocked, next })).toBe(T(5));
    expect(states.blockedSince({ blockers: [{ key: 'KAN-14' }], linkLog: [], blocked: [], next })).toBe(T(14));
  });
});

// 4 · Low: one decision listed twice in Changed under you; "Not taken: 5"; the old panel name in the sample.
describe('Changed under you names one decision once', () => {
  const review = { id: 'review:KAN-15:c5:KAN-14', kind: 'review', key: 'KAN-14', decision: 'KAN-15:c5', text: 'KAN-15 decided: max 3 retries', evidence: 'Natalie · 2026-11-21', url: null, at: '2026-11-21T10:00:00.000Z', clear: { action: 'review' } };
  const anchor = { id: 'anchor:KAN-15:c5:c40', kind: 'anchor', key: 'KAN-15', decision: 'KAN-15:c5', text: 'max 3 retries', evidence: 'PR #236 changed MAX_RETRIES', url: null, at: '2026-11-21T11:00:00.000Z', clear: { action: 'stillHolds' } };
  // Round 31: the anchor hit carries the pitch, so it keeps its own row and leads; the review stays one row.
  it('a review and an anchor change on the same decision are two rows, the anchor first', () => {
    const { shown } = states.changedList([review, anchor]);
    expect(shown.map((r) => `${r.keys.join(', ')} · ${r.kinds.join(' + ')}`)).toEqual(['KAN-15 · anchor', 'KAN-14 · review']);
  });
  it('My focus tags both rows with their decision', async () => {
    const d = comment('c5', 'nat', 'Natalie', 4, '**Decided:** max 3 retries');
    jira.comments['KAN-15'] = [d, comment('c40', 'nat', 'Natalie', 6, 'PR #236 raises MAX_RETRIES to 4')];
    jira.comments['KAN-14'] = [comment('c1', 'nat', 'Natalie', 2, 'plain')];
    const overlay = { touches: { c5: { keys: ['KAN-14'] } }, anchors: { c5: { items: ['MAX_RETRIES'] } } };
    const issue = (key, props = {}) => ({ key, fields: { summary: key, issuelinks: [] }, properties: props });
    jira.search = (jql) => (/floraTouches/.test(jql) ? [issue('KAN-15', { 'petal-overlay': overlay })] : /statusCategory != Done/.test(jql) ? [issue('KAN-14'), issue('KAN-15', { 'petal-overlay': overlay })] : []);
    const { changed } = await call('myFocus');
    expect(changed.items.map((i) => `${i.kind}:${i.decision}`).sort()).toEqual(['anchor:KAN-15:c5', 'review:KAN-15:c5']);
  });
  it('the sample says "5 retries" and names the panel Flora', () => {
    expect(sampleComments()[5].text).toContain('Not taken: 5 retries, and a separate webhook budget.');
    const description = JSON.stringify(SAMPLE_DESCRIPTION);
    expect(description).toContain('Open the Flora panel');
    expect(description).not.toContain('Discussion as states');
  });
});

// 6 · The listing needs a price; none is decided, so the docs carry a marked placeholder.
describe('price placeholder', () => {
  it('SUBMISSION.md and README carry "Price: TBD (Natalie)"', () => {
    for (const file of ['SUBMISSION.md', 'README.md']) expect(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).toContain('Price: TBD (Natalie)');
  });
});

// Live 2026-11-23: "KAN-12, KAN-13" and "KAN-13, KAN-12" swapped between loads, since issues come back in any order.
describe('Changed under you keeps one order however the issues arrive', () => {
  const page = (key, at = '2026-11-20T10:00:00.000Z') => ({ id: `page:${key}:77:7`, kind: 'page', key, text: '“Runtime Fee policy” version 7 publishes on 1 Jan 2027', evidence: 'Natalie · approved', url: null, at });
  it('names grouped issues in key order', () => {
    const forward = states.changedList([page('KAN-12'), page('KAN-13')]).shown[0].keys;
    const reverse = states.changedList([page('KAN-13'), page('KAN-12')]).shown[0].keys;
    expect(reverse).toEqual(forward);
    expect(forward).toEqual(['KAN-12', 'KAN-13']);
  });
  it('rows of the same kind and age keep the same order', () => {
    const a = { ...page('KAN-2'), text: 'page A' }, b = { ...page('KAN-4'), id: 'page:KAN-4:78:2', text: 'page B' };
    expect(states.changedList([b, a]).shown.map((i) => i.text)).toEqual(states.changedList([a, b]).shown.map((i) => i.text));
  });
});

// Live 2026-11-23: KAN-7 and KAN-9 hold "Decided: start production at 10%" under "Open: should prod start at 10% or
// 1%?", yet My focus still listed the question as an Open question card. The panel already shows it as likely answered.
describe('My focus leaves out a question the issue shows as likely answered', () => {
  const setUp = () => {
    jira.comments['KAN-7'] = [
      comment('c4', 'nat', 'Natalie', 14, '**Open:** should prod start at 10% or 1%?'),
      comment('c6', 'nat', 'Natalie', 15, '**Decided:** start production at 10%. Not taken: 1%.'),
      comment('c7', 'nat', 'Natalie', 15, '**Open:** does the retry report need the partner reference or just our id?'),
    ];
    const fields = { summary: 'Retry rollout', issuelinks: [], status: { name: 'To Do', statusCategory: { key: 'new' } } };
    jira.issues['KAN-7'] = { key: 'KAN-7', fields, properties: {} };
    jira.search = (jql) => (/statusCategory != Done/.test(jql) ? [{ key: 'KAN-7', fields, properties: {} }] : []);
  };
  it('lists only the question nothing answers', async () => {
    setUp();
    const { across } = await call('myFocus');
    expect(across.filter((r) => r.kind === 'Open question').map((r) => r.text)).toEqual(['does the retry report need the partner reference or just our id?']);
  });
});

// Live 2026-11-23: My focus took about 8.1 s cold and 4.4 s warm before showing anything. The last full read paints at
// once while the fresh one loads, for the same person only, and never once it is a week old.
describe('My focus paints the last visit while it reads', () => {
  const read = { across: [{ ref: 'KAN-7|next:c7', kind: 'Next' }], pending: 0 };
  const now = Date.parse('2026-11-23T10:00:00Z');
  it('gives back the last read for the same person', () => {
    expect(states.focusFromCache(states.focusCacheEntry(read, 'nat', now), 'nat', now + 3600e3)).toEqual(read);
  });
  it('never shows another person\'s list, a week-old list, or a broken entry', () => {
    const entry = states.focusCacheEntry(read, 'nat', now);
    expect(states.focusFromCache(entry, 'mei', now)).toBeNull();
    expect(states.focusFromCache(entry, 'nat', now + 7 * 864e5)).toBeNull();
    expect(states.focusFromCache(entry, undefined, now)).toBeNull();
    expect(states.focusFromCache('{not json', 'nat', now)).toBeNull();
    expect(states.focusFromCache(null, 'nat', now)).toBeNull();
  });
});

// Live 2026-11-23: the cached My focus showed 5 rows, the fresh read 6. A comment read that failed (a 429) dropped its
// issue's rows with no error, and that partial read was then cached as the last full one.
describe('My focus reports a comment read it could not make', () => {
  const setUp = () => {
    for (const key of ['KAN-2', 'KAN-3']) {
      jira.comments[key] = [comment(`${key}-n`, 'nat', 'Natalie', 14, `**Next:** ship ${key}`)];
      jira.issues[key] = { key, fields: { summary: key, issuelinks: [], status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: {} };
    }
    jira.search = (jql) => (/statusCategory != Done/.test(jql) ? Object.values(jira.issues) : []);
    jira.failComments = ['KAN-3'];
  };
  it('names the issue in acrossError, and Waiting too, instead of dropping it silently', async () => {
    setUp();
    const { across, acrossError, waitingError } = await call('myFocus');
    expect(across.map((r) => r.issueKey)).toEqual(['KAN-2']);
    expect(acrossError).toMatch(/KAN-3/);
    expect(waitingError).toMatch(/KAN-3/);
  });
  it('the panel never caches a read that carries an error', () => {
    const main = readFileSync(new URL('../static/panel/src/main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/if \(!partial\) try \{ localStorage\.setItem\(FOCUS_CACHE_KEY/);
  });
});

// Round 14, live 2026-11-24: the sample's earlier blocker PAY-398 does not exist on the site, so Team showed it as the
// top root, "unassigned", though the sample's own thread says it merged.
describe('the sample names only issues the site has', () => {
  it('seeds a Done "Idempotency keys" issue and the thread blocks on it, not on PAY-398', async () => {
    jira.keepPosts = true;
    let result = { more: true };
    for (let n = 0; n < 10 && result.more; n += 1) result = await call('seedSample', { projectKey: 'KAN' });
    const keys = Object.values(jira.issues).find((i) => i.fields.summary === 'Idempotency keys');
    expect(keys.fields.status.statusCategory.key).toBe('done');
    const thread = jira.comments[result.key].map((c) => adfToMarkdown(c.body)).join('\n');
    expect(thread).not.toMatch(/PAY-398/);
    expect(thread).toContain(`**Blocked:** on ${keys.key}`);
  });
});
