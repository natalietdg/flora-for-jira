// Round 38i (Flora): a restored decision's trail never says it was replaced, and opened Details rows fit a 288 px panel.
const openDetails = require('../open-details.cjs');
const LAPTOP = [1280, 800];
const NARROW = [288, 800];
// Stands in for @forge/bridge outside Jira (as in 44-round38e), so the live code paths run.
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
const ISSUE = { siteUrl: 'https://x.atlassian.net', accountId: 'nat', extension: { type: 'jira:issuePanel', issue: { key: 'KAN-3' } } };
const C = (id, minute, markdown) => ({ id, author: 'Natalie', authorId: 'nat', authorType: 'atlassian', created: `2026-11-30T10:${String(minute).padStart(2, '0')}:00.000Z`, markdown, mentions: [] });
// d1 answered one anchor change, then was replaced by `replacementId` on this issue after a second change.
const handlers = (comments, replacementId) => {
  const overlay = { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, anchors: { d1: { items: ['MAX_RETRIES'], by: 'Natalie', at: '2026-11-30T10:02:00.000Z' } },
    stillHolds: { d1: { upTo: '2026-11-30T10:03:00.000Z', by: 'Natalie', at: '2026-11-30T10:04:00.000Z', evidence: 'PR #12', url: null } },
    supersededBy: { d1: { key: 'KAN-3', commentId: replacementId, by: 'Natalie', at: '2026-11-30T10:06:00.000Z', doesntHold: { evidence: 'PR #20', upTo: '2026-11-30T10:05:00.000Z', url: null } } }, history: {} };
  const discussion = { comments, overlay, me: { accountId: 'nat', displayName: 'Natalie', timeZone: null }, summary: 'Payout retries', project: 'KAN', status: null, links: [], blockers: [], blockedSince: null,
    focus: { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }, policyFlags: [], ledger: { records: [], chain: { ok: true, records: 0, brokenAt: null }, differs: false } };
  return `{ discussion: ${JSON.stringify(discussion)}, related: { issues: [], pages: [] }, anchorsElsewhere: { hits: {} } }`;
};
const D1 = C('d1', 1, '**Decided:** max 3 retries');
const D2 = C('d2', 6, '**Decided:** max 6 retries');

// Every element of an opened card that ends past the card's right edge.
const overflowing = (page) => page.evaluate(() => {
  const out = [];
  for (const card of document.querySelectorAll('.card')) {
    const cr = card.getBoundingClientRect();
    if (!cr.width) continue;
    for (const e of card.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width && r.right > cr.right + 1) out.push(`${e.tagName}.${e.className} "${(e.textContent ?? '').trim().slice(0, 30)}"`); }
  }
  return [...new Set(out)].slice(0, 6);
});

module.exports = [
  { name: 'r38i-02 a decision whose replacement was deleted shows no "replaced" step in its trail', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ISSUE, handlers([D1], 'gone'));
    await page.goto(themed(ctx, '')); await page.waitForSelector('.card-decided');
    await openDetails(page);
    const trail = await t.expectText('.card-decided ol.trail', ['Decided', 'Still holds']);
    t.expect(!/Doesn’t hold|Superseded|replaced by/.test(trail), 'no replaced step on the live decision', trail);
  } },
  { name: 'r38i-02 a decision whose replacement is still here keeps "replaced by a later decision here"', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ISSUE, handlers([D1, D2], 'd2'));
    await page.goto(themed(ctx, '')); await page.waitForSelector('.card-superseded');
    await page.locator('.card-superseded > summary').first().click();
    await t.expectText('.card-superseded ol.trail', ['Doesn’t hold', 'replaced by a later decision here']);
  } },
  ...['?demo', '?demo=kan15', '?demo=done', '?demo=concluded'].map((route) => ({
    name: `r38i-04 opened Details rows stay inside the card at 288 px (${route})`, route, viewport: NARROW, run: async (page, t) => {
      await page.waitForSelector('.card-decided');
      await openDetails(page);
      const open = await page.locator('details.decision-details[open]').count();
      t.expect(open > 0, 'Details opened', open);
      t.expect((await overflowing(page)).length === 0, 'nothing ends past its card', await overflowing(page));
      const edit = await page.evaluate(() => {
        const row = [...document.querySelectorAll('.card-decided details[open] .row')].find((r) => /anchors/i.test(r.querySelector('.row-tag')?.textContent ?? ''));
        const button = row?.querySelector('.row-edit'); const card = row?.closest('.card');
        return button && card ? button.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1 : null;
      });
      t.expect(edit === true, 'the Anchors row Edit button sits inside the card', edit);
    },
  })),
];
