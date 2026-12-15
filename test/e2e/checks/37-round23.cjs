// Round 23 (Flora): saves that fail keep what is on screen; the demo register, dates, CSV and follow-up age; the PRD
// popup at 288 wide; keys that never break; DEMO-SCRIPT quotes what the demo shows.
const openMore = require('../open-more.cjs');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const LAPTOP = [1280, 800];
const POPUP = [288, 700];
const PHONE = [390, 844];
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
// Stands in for @forge/bridge outside Jira: the chunk that holds it is served as a fake with the same export names,
// so the live (not demo) code paths run. `handlers` is source for an object of invoke answers; a function may throw.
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
const PRD_STATE = `{ keys: ['PAY-412', 'PAY-431', 'PAY-440'], read: 3, title: 'Since v7 was approved: 1 decision, 1 scope change, 1 slip', more: 0,
  counts: [{ kind: 'decision', n: 1, text: '1 decision' }, { kind: 'scope', n: 1, text: '1 scope change' }, { kind: 'slip', n: 1, text: '1 slip' }], shown: [
  { kind: 'decision', key: 'PAY-412', text: 'One shared retry budget', at: '2026-11-04T10:05:00.000Z', by: 'Arjun', commentId: 'c4' },
  { kind: 'scope', key: 'PAY-440', text: 'Added: Retry report', at: '2026-11-22T09:00:00.000Z', by: 'Dana' },
  { kind: 'slip', key: 'PAY-431', text: 'Moved from Sprint 14 to Sprint 15', at: '2026-11-24T08:00:00.000Z', by: 'Arjun' } ] }`;
const PRD_CONTEXT = { siteUrl: 'https://x.atlassian.net', extension: { type: 'confluence:contentBylineItem' } };
const ANCHOR_ITEM = `{ id: 'anchor:PAY-412:c4:c10', kind: 'anchor', key: 'PAY-412', decision: 'PAY-412:c4', text: 'One shared retry budget: max 3 retries', evidence: 'PR #231 changed MAX_RETRIES', url: null, at: '2026-11-15T22:40:00.000Z', clear: { action: 'stillHolds', issueKey: 'PAY-412', decidedId: 'c4', upTo: '2026-11-15T22:40:00.000Z' } }`;
const FOCUS_HANDLERS = `{
  myFocus: { me: { accountId: 'mei', displayName: 'Mei' }, focus: { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }, candidates: [], across: [], waiting: [], changed: { items: [${ANCHOR_ITEM}], cleared: {} }, reviews: { rows: [] } },
  focus: (p) => ({ focus: p.focus }), concludedWeek: { rows: [] }, teamBlocked: { projects: [], rows: [] },
  stillHolds: () => { throw new Error('Jira 403 saving the panel’s picks on PAY-412'); },
}`;
const daysSince = (iso) => Math.floor((Date.now() - Date.parse(iso)) / 86400000);
module.exports = [
  { name: 'r23-05 Still holds from a reader who cannot edit keeps the rows and flashes why', route: '?demo=prd', viewport: [420, 700], run: async (page, t, ctx) => {
    await fakeBridge(page, PRD_CONTEXT, `{ prdState: ${PRD_STATE}, prdStillHolds: { error: 'Only someone who can edit this page can confirm it still holds.' } }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-row');
    await page.locator('.prd button', { hasText: 'Still holds' }).click(); await page.locator('.prd-confirm button:text-is("Still holds")').click();
    await t.expectText('.error-note', 'Only someone who can edit this page');
    t.expect(await t.count('.prd-row') === 3, 'rows kept', await t.count('.prd-row'));
  } },
  { name: 'r23-05 a Still holds call that throws keeps the rows, flashes, and the button works again', route: '?demo=prd', viewport: [420, 700], run: async (page, t, ctx) => {
    await fakeBridge(page, PRD_CONTEXT, `{ prdState: ${PRD_STATE}, prdStillHolds: () => { throw new Error('timed out'); } }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-row');
    await page.locator('.prd button', { hasText: 'Still holds' }).click();
    const reset = page.locator('.prd-confirm button:text-is("Still holds")');
    await reset.click();
    await t.expectText('.error-note', 'Not saved · timed out');
    t.expect(await t.count('.prd-row') === 3 && await reset.isEnabled(), 'rows kept, Still holds live', await t.count('.prd-row'));
  } },
  { name: 'r23-06 a My focus answer that throws brings the row back and flashes the error', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, { siteUrl: 'https://x.atlassian.net', accountId: 'mei', extension: { type: 'jira:globalPage' } }, FOCUS_HANDLERS);
    await page.goto(themed(ctx, '')); await page.waitForSelector('section.changed .changed-row');
    await page.locator('section.changed .changed-row button', { hasText: /still holds/i }).click();
    await t.expectText('.error-note', 'Jira 403 saving the panel’s picks on PAY-412');
    t.expect(await t.count('section.changed .changed-row:has-text("One shared retry budget")') === 1, 'row back after the failed save', await t.count('section.changed .changed-row'));
  } },
  { name: 'r23-09 the demo register\'s PAY-412 row and its CSV carry the Spec said the panel quotes', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await t.expectText('.register-row:has-text("PAY-412")', 'Spec said webhook retries have their own budget');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('button', { hasText: 'Download CSV' }).click()]);
    const row = fs.readFileSync(await dl.path(), 'utf8').split('\r\n').find((l) => l.startsWith('PAY-412,')) ?? '';
    t.expect(row.includes('webhook retries have their own budget'), 'CSV Spec said filled', row.slice(0, 200));
  } },
  { name: 'r23-11 register rows and panel bylines carry the year', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await t.expectText('.register-row:has-text("PAY-412")', 'Arjun · 4 Nov 2026');
    await page.goto(themed(ctx, '?demo')); await page.waitForSelector('.card-decided');
    await t.expectText('.card-decided:has-text("One shared retry budget")', '4 Nov 2026');
  } },
  { name: 'r23-12 the register CSV starts with a UTF-8 BOM and its hash still covers only the rows', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('button', { hasText: 'Download CSV' }).click()]);
    const bytes = fs.readFileSync(await dl.path());
    t.expect(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf, 'BOM first', [...bytes.subarray(0, 3)]);
    const text = bytes.toString('utf8').slice(1);
    const cut = text.indexOf('\r\n');
    const hash = /sha256 of the rows below ([0-9a-f]{64})/.exec(text.slice(0, cut))?.[1];
    t.expect(hash === crypto.createHash('sha256').update(text.slice(cut + 2)).digest('hex'), 'cover hash matches the rows', hash);
  } },
  { name: 'r23-13 the PRD popup at 288 wide gives the text the full width and keeps the date on one line', route: '?demo=prd', viewport: POPUP, run: async (page, t) => {
    const widths = await page.locator('.prd-row .focus-text').evaluateAll((els) => els.map((e) => [e, e.closest('.prd-row')].map((n) => Math.round(n.getBoundingClientRect().width))));
    t.expect(widths.every(([text, row]) => text >= row - 1 && text > 150), 'text spans the row', widths);
    const lines = await page.locator('.prd-row .small .nowrap').first().evaluate((e) => e.getClientRects().length);
    t.expect(lines === 1, 'date on one line', lines);
    const xs = await page.locator('.prd-row .focus-text').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    t.expect(new Set(xs).size === 1, 'one text column', xs);
  } },
  { name: 'r23-14 the demo PRD decision row starts with a capital', route: '?demo=prd', viewport: [420, 700], run: async (page, t) => {
    const text = await t.text('.prd-row:has-text("PAY-412") .focus-text');
    t.expect(/^[A-Z]/.test(text), 'capital first', text.slice(0, 40));
  } },
  { name: 'r23-15 an issue key in the glance Next line never breaks at its hyphen', route: '?demo=glance', viewport: PHONE, run: async (page, t) => {
    const key = page.locator('.glance-next .nowrap', { hasText: 'PAY-431' });
    t.expect(await key.count() === 1, 'key kept as one piece', await key.count());
    t.expect(await key.evaluate((e) => getComputedStyle(e).whiteSpace) === 'nowrap', 'nowrap');
  } },
  { name: 'r23-16 the demo follow-up says the live words and its real age', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('section.changed .changed-row:has-text("PAY-377")', `Incident · no word from a person for ${daysSince('2026-10-28T09:00:00.000Z')} days`);
  } },
  { name: 'r23-10 DEMO-SCRIPT quotes the strings the demo shows', route: '?demo=prd', viewport: LAPTOP, run: async (page, t, ctx) => {
    const script = fs.readFileSync(path.resolve(__dirname, '../../../DEMO-SCRIPT.md'), 'utf8');
    const line = script.split('\n').find((l) => l.includes('Under the title:')) ?? '';
    const headline = await t.text('.prd-headline');
    const counts = (await page.locator('.prd-count').allInnerTexts()).map((c) => c.split(' ').slice(0, 2).join(' ')); // "1 decision", "1 scope", "1 slip"
    t.expect(line.includes('"Since v7 was approved: ') && headline.includes('since v7 was approved') && counts.every((c) => line.includes(c)), 'PRD line and counts quoted', [headline, counts]); // round 38: the headline leads with the count; the byline keeps the line
    await page.goto(themed(ctx, '?demo=focus')); await page.waitForSelector('section.changed'); await openMore(page);
    const anchor = t.flat(await page.locator('section.changed .changed-row:has-text("ANCHOR CHANGED"), section.changed .changed-row:has-text("Anchor changed")').first().innerText());
    for (const bit of ['One shared retry budget: max 3 retries', 'INC-88 · PR #236 changed MAX_RETRIES · 1 earlier']) t.expect(anchor.includes(bit) && script.includes(bit), `anchor row: ${bit}`, anchor);
    const team = (await page.locator('.team-line').allInnerTexts()).find((l) => l.startsWith('PAY ')) ?? '';
    t.expect(/^PAY · 3 blocked · median stuck \d+ days · top root PAY-431$/.test(team) && script.includes('"PAY · 3 blocked · median stuck N days · top root PAY-431"'), 'team line', team);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.chain-line');
    const chain = await t.text('.chain-line');
    t.expect(script.includes(`"${chain}"`), 'register chain line quoted', chain);
  } },
];
