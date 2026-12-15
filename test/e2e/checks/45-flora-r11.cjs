// Flora round 11: a grouped Changed under you row sends its plain clears in one call, so none overwrites another.
const LAPTOP = [1280, 800];
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
// Stands in for @forge/bridge outside Jira (as in 37-round23), recording each call with its payload.
async function fakeBridge(page, context, handlers) {
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (!body.includes('__bridge')) return route.fulfill({ response: res, body });
    const names = [...(/export\s*\{([^}]*)\}\s*;?\s*$/.exec(body)?.[1] ?? '').matchAll(/as\s+(\w+)/g)].map((m) => m[1]);
    const fake = `const handlers = ${handlers};
const fake = { invoke: async (key, payload) => { (window.__calls ??= []).push({ key, payload }); const h = handlers[key]; return typeof h === 'function' ? h(payload) : (h ?? {}); },
  view: { getContext: async () => (${JSON.stringify(context)}), theme: { enable: async () => {} }, close: async () => {} },
  router: { open: async () => {} }, Modal: class { open() { return Promise.resolve(); } } };
export { ${names.map((n) => `fake as ${n}`).join(', ')} };`;
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fake });
  });
}
const FOCUS = { siteUrl: 'https://x.atlassian.net', accountId: 'mei', extension: { type: 'jira:globalPage' } };
const design = (key) => `{ id: 'design:${key}:F1:1:2:2026-11-18T09:30:00.000Z', kind: 'design', key: '${key}', text: 'Retry dashboard / Summary', evidence: 'Mei · “Spacing fix” · 18 Nov 2026', url: null, at: '2026-11-18T09:30:00.000Z', clear: { action: 'stillMatches' } }`;
const HANDLERS = `{ myFocus: { me: { accountId: 'mei', displayName: 'Mei' }, across: [], waiting: [], changed: { items: [${design('PAY-433')}, ${design('PAY-440')}], cleared: {} }, reviews: { rows: [] } },
  concludedWeek: { rows: [] }, teamBlocked: { projects: [], rows: [] }, clearChanged: (p) => ({ cleared: {} }) }`;

module.exports = [
  { name: 'r11-03 a grouped row clears both issues in one clearChanged call', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, FOCUS, HANDLERS);
    await page.goto(themed(ctx, '')); await page.waitForSelector('section.changed .changed-row');
    await t.expectText('section.changed .changed-row', ['PAY-433', 'PAY-440']);
    await page.locator('section.changed .changed-row button', { hasText: /still holds/i }).click();
    await page.waitForFunction(() => (window.__calls ?? []).some((c) => c.key === 'clearChanged'));
    const clears = (await page.evaluate(() => window.__calls)).filter((c) => c.key === 'clearChanged');
    t.expect(clears.length === 1, 'one clearChanged call', clears.length);
    const ids = (clears[0].payload.entries ?? []).map((e) => `${e.id}=${e.reason}`).sort();
    t.expect(ids.length === 2 && ids[0].startsWith('design:PAY-433') && ids[1].startsWith('design:PAY-440') && ids.every((x) => x.endsWith('=Still matches')), 'both items, Still matches', ids.join(' | '));
  } },
];
