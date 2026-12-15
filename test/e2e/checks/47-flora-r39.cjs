// Round 39 walkthrough (Flora): the newest decision leads, the Next sits right under it, and a replacement on the
// same issue never names the issue as its own superseder (KAN-33, KAN-38).
const LAPTOP = [1280, 800];
// Stands in for @forge/bridge outside Jira (as in 45-round38i), so the live code paths run.
async function fakeBridge(page, context, handlers) {
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (!body.includes('__bridge')) return route.fulfill({ response: res, body });
    const names = [...(/export\s*\{([^}]*)\}\s*;?\s*$/.exec(body)?.[1] ?? '').matchAll(/as\s+(\w+)/g)].map((m) => m[1]);
    const fake = `const handlers = ${handlers};
const fake = { invoke: async (key, payload) => { const h = handlers[key]; return typeof h === 'function' ? h(payload) : (h ?? {}); },
  view: { getContext: async () => (${JSON.stringify(context)}), theme: { enable: async () => {} }, close: async () => {} },
  router: { open: async () => {} }, Modal: class { open() { return Promise.resolve(); } } };
export { ${names.map((n) => `fake as ${n}`).join(', ')} };`;
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fake });
  });
}
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
const ISSUE = { siteUrl: 'https://x.atlassian.net', accountId: 'nat', extension: { type: 'jira:issuePanel', issue: { key: 'KAN-38' } } };
const C = (id, minute, markdown) => ({ id, author: 'Natalie', authorId: 'nat', authorType: 'atlassian', created: `2026-12-05T10:${String(minute).padStart(2, '0')}:00.000Z`, markdown, mentions: [] });
// KAN-38 as walked: max 3 retries, then 10%, then a Next, then Doesn't hold replaced max 3 with max 5 on this issue.
const COMMENTS = [
  C('d1', 1, '**Decided:** max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget. Because: the partner allows 10 requests a second per key.'),
  C('t1', 3, '**Decided:** start production at 10%. Not taken: 1%.'),
  C('n1', 4, '**Next:** roll the flag to 10% once KAN-36 is merged'),
  C('d2', 6, '**Decided:** max 5 retries'),
];
const HANDLERS = (() => {
  const overlay = { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, anchors: {}, stillHolds: {},
    supersededBy: { d1: { key: 'KAN-38', commentId: 'd2', by: 'Natalie', at: '2026-12-05T10:06:00.000Z', doesntHold: { evidence: 'PR #241', upTo: '2026-12-05T10:05:00.000Z', url: null } } }, history: {} };
  const discussion = { comments: COMMENTS, overlay, me: { accountId: 'nat', displayName: 'Natalie', timeZone: null }, summary: 'Retry failed payouts automatically', project: 'KAN', status: null, links: [], blockers: [], blockedSince: null,
    focus: { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }, policyFlags: [], ledger: { records: [], chain: { ok: true, records: 0, brokenAt: null }, differs: false } };
  return `{ discussion: ${JSON.stringify(discussion)}, related: { issues: [], pages: [] }, anchorsElsewhere: { hits: {} } }`;
})();
const open = async (page, ctx) => { await fakeBridge(page, ISSUE, HANDLERS); await page.goto(themed(ctx, '')); await page.waitForSelector('.hero'); };

module.exports = [
  { name: 'r39-01 only the newest decision sits above the Next; the older one goes under it (KAN-33, KAN-38)', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    t.expect(await t.count('.decisions .card-decided') === 1, 'one decision above the Next', await t.count('.decisions .card-decided'));
    await t.expectText('.decisions .card-decided', 'Max 5 retries');
    await t.expectText('.decisions-earlier', 'Start production at 10%');
    const order = await page.evaluate(() => { // 4 = DOCUMENT_POSITION_FOLLOWING
      const [newest, next, earlier] = ['.decisions', '.hero', '.decisions-earlier'].map((s) => document.querySelector(s));
      return Boolean(newest && next && earlier && (newest.compareDocumentPosition(next) & 4) && (next.compareDocumentPosition(earlier) & 4));
    });
    t.expect(order, 'newest decision, then the Next, then earlier decisions', order);
  } },
  { name: 'r39-02 a decision replaced on KAN-38 does not read "Superseded by KAN-38" on KAN-38', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    await page.waitForSelector('.card-superseded');
    await t.expectText('.card-superseded > summary', 'by a later decision here');
    await t.expectNoText('.card-superseded > summary', 'by KAN-38');
  } },
  { name: 'r39-03 the superseded line ends at the decision\'s last word, never mid-sentence ("…share the", KAN-38)', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    await page.waitForSelector('.card-superseded');
    await t.expectText('.card-superseded > summary', 'webhook retries share the same budget');
    await t.expectNoText('.card-superseded > summary', 'Because');
  } },
];
