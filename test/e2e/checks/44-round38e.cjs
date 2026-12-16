const path = require('path');
const { pathToFileURL } = require('url');
// Round 38e (Flora): the issue panel reads a decision by the shared rule (no literal **, never blank), and the spec
// page byline reads like the popup's chip.
const LAPTOP = [1280, 800];
const SHOTS = '/private/tmp/claude-501/s/592753407117/scratchpad/flora-r5fix';
// Stands in for @forge/bridge outside Jira (as in 43-round38d), so the live code paths run.
async function fakeBridge(page, context, handlers) {
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (!body.includes('__bridge')) return route.fulfill({ response: res, body });
    const names = [...(/export\s*\{([^}]*)\}\s*;?\s*$/.exec(body)?.[1] ?? '').matchAll(/as\s+(\w+)/g)].map((m) => m[1]);
    const fake = `const handlers = ${handlers};
const fake = { invoke: async (key, payload) => { (window.__calls ??= []).push(key); const h = handlers[key]; return typeof h === 'function' ? h(payload) : (h ?? {}); },
  view: { getContext: async () => (${JSON.stringify(context)}), theme: { enable: async () => {} }, close: async () => {} },
  router: { open: async () => {} }, Modal: class { open() { return Promise.resolve(); } } };
export { ${names.map((n) => `fake as ${n}`).join(', ')} };`;
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fake });
  });
}
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
const ISSUE = { siteUrl: 'https://x.atlassian.net', accountId: 'nat', extension: { type: 'jira:issuePanel', issue: { key: 'KAN-3' } } };
const PRD = { siteUrl: 'https://x.atlassian.net', extension: { type: 'confluence:contentBylineItem' } };
const C = (id, minute, markdown) => ({ id, author: 'Natalie', authorId: 'nat', authorType: 'atlassian', created: `2026-11-30T10:${String(minute).padStart(2, '0')}:00.000Z`, markdown, mentions: [] });
const discussion = (comments) => JSON.stringify({ comments, overlay: { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, anchors: {}, stillHolds: {}, supersededBy: {}, history: {} },
  me: { accountId: 'nat', displayName: 'Natalie', timeZone: null }, summary: 'Payout retries', project: 'KAN', status: null, links: [], blockers: [], blockedSince: null,
  focus: { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }, policyFlags: [], ledger: { records: [], chain: { ok: true, records: 0, brokenAt: null }, differs: false } });
const issueHandlers = (comments) => `{ discussion: ${discussion(comments)}, related: { issues: [], pages: [] }, anchorsElsewhere: { hits: {} } }`;
const titles = (page) => page.locator('.card-title').allInnerTexts();

module.exports = [
  { name: 'r38e-04 a decision with bold inside reads without asterisks on its card', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ISSUE, issueHandlers([C('x1', 1, '**Decided:** use **Stripe** for payouts.'), C('x3', 3, '**Decided:** Decided: ship on Friday.')]));
    await page.goto(themed(ctx, '')); await page.waitForSelector('.card-title');
    const seen = await titles(page);
    t.expect(seen.includes('Use Stripe for payouts'), 'card titled "Use Stripe for payouts"', seen);
    t.expect(seen.includes('Ship on Friday'), 'a repeated "Decided:" is dropped from the title', seen);
    t.expect(!seen.some((s) => s.includes('**')), 'no literal ** in any card title', seen);
    await page.screenshot({ path: `${SHOTS}/issue-bold-${ctx.theme}.png`, fullPage: true });
  } },
  { name: 'r38e-05 a decision written only as clauses keeps a title', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ISSUE, issueHandlers([C('x2', 2, '**Decided:** Because: the partner limit. Not taken: 5 retries.')]));
    await page.goto(themed(ctx, '')); await page.waitForSelector('.card-title');
    const seen = await titles(page);
    t.expect(seen.length > 0 && seen.every((s) => s.trim() !== ''), 'no blank card title', seen);
    t.expect(seen.includes('Because: the partner limit. Not taken: 5 retries'), 'the card keeps its first line', seen);
    await page.screenshot({ path: `${SHOTS}/issue-clauses-only-${ctx.theme}.png`, fullPage: true });
  } },
  { name: 'r38e-10 the byline and the popup chip say the same', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    const { prdLine } = await import(pathToFileURL(path.resolve(__dirname, '../../../src/prd.js')).href);
    const base = { version: 7, approved: true, at: '2026-11-01T00:00:00Z' };
    const decision = (specFound, key) => ({ kind: 'decision', key, specFound, text: `Decision on ${key}`, at: '2026-11-05T00:00:00Z', by: 'Arjun', commentId: 'c1' });
    for (const [changes, chip] of [[[decision(true, 'PAY-400')], '1 decision against the spec'], [[decision(true, 'PAY-400'), decision(false, 'PAY-401')], '2 decisions (1 against the spec)']]) {
      const line = prdLine(base, changes);
      t.expect(line.title === `Since v7 was approved: ${chip}`, 'the byline', line.title);
      await fakeBridge(page, PRD, `{ prdState: ${JSON.stringify({ keys: ['PAY-400', 'PAY-401'], read: 2, ...line })} }`);
      await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-counts');
      await t.expectText('.prd-counts', chip);
      await page.unroute(/\/assets\/[^/]+\.js$/);
    }
    await page.screenshot({ path: `${SHOTS}/prd-chip-${ctx.theme}.png`, fullPage: true });
  } },
];
