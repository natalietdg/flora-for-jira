const openDetails = require('../open-details.cjs');
// Rounds 21 and 22 (Flora): one demo story across the panel, glance and PRD line; anchor hits from other issues in the
// panel; PRD columns; dark hero; Concluded tray; phone meta; PRD flash; Channels usage.
const openMore = require('../open-more.cjs');
const LAPTOP = [1280, 800];
const SIDEBAR = [420, 700];
const PHONE = [390, 844];
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? '&theme=dark' : ''}`;
module.exports = [
  { name: 'r21-05 the demo decision shows its Spec said, and the PRD line quotes the same decision and words', route: '?demo', viewport: LAPTOP, run: async (page, t, ctx) => {
    await openDetails(page); // round 38 folds this
    await t.expectText('.card-decided:has-text("One shared retry budget") .row:has(.row-tag:text-is("Spec said"))', 'webhook retries have their own budget');
    await page.goto(themed(ctx, '?demo=prd'));
    await page.waitForSelector('.prd-row');
    await t.expectText('.prd-row:has-text("PAY-412")', ['One shared retry budget: max 3 retries', 'Spec v7 said: webhook retries have their own budget', 'Arjun · 4 Nov 2026']);
    await t.expectNoText('.prd', ['5 times', 'Not taken: 1%']); // nothing the panel's decision ruled out
  } },
  { name: 'r22-04 the glance says what the panel says: the same Next and the same number of decisions', route: '?demo', viewport: LAPTOP, run: async (page, t, ctx) => {
    const next = t.flat(await page.locator('.hero .hero-title').innerText()).replace(/\.$/, '');
    const decided = await t.count('#panel .card-decided');
    await page.goto(themed(ctx, '?demo=glance'));
    await page.waitForSelector('.glance-view');
    const glance = await t.text('.glance-next');
    t.expect(glance.toLowerCase().startsWith(next.toLowerCase()), 'same Next', [next, glance]);
    await t.expectText('.glance-counts', `${decided} decided`);
  } },
  { name: 'r22-02 the panel shows the latest anchor hit, from another issue, as My focus does; Still holds there clears My focus too', route: '?demo', viewport: LAPTOP, run: async (page, t, ctx) => {
    await t.expectText('.anchor-hit', ['ANCHOR CHANGED', 'INC-88 · PR #236 changed MAX_RETRIES', '1 earlier']);
    await page.locator('.anchor-hit button', { hasText: 'Still holds' }).click();
    t.expect(await t.count('.anchor-hit') === 0, 'panel cleared', await t.count('.anchor-hit'));
    await page.goto(themed(ctx, '?demo=focus'));
    await page.waitForSelector('section.changed');
    await t.expectNoText('section.changed', ['ANCHOR CHANGED', 'PR #236', 'PR #231']);
    await t.expectText('section.changed .changed-row:has-text("One shared retry budget")', 'NEEDS REVIEW'); // the review stays its own answer
  } },
  { name: 'r21-09 every PRD row starts its text at one x', route: '?demo=prd', viewport: SIDEBAR, run: async (page, t) => {
    const xs = await page.locator('.prd-row .focus-text').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    t.expect(xs.length >= 3 && new Set(xs).size === 1, 'one text column', xs);
  } },
  { name: 'r21-10 the hero is not a pale block in dark', route: '?demo', viewport: LAPTOP, run: async (page, t, ctx) => {
    const lum = await page.locator('.hero').evaluate((e) => { const [r, g, b] = getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number); return (r + g + b) / 3; });
    t.expect(ctx.theme === 'dark' ? lum < 80 : lum > 180, 'hero background follows the theme', lum);
  } },
  { name: 'r21-11 Concluded this week, in the Decision register, and its middot never starts a line', route: '?demo=focus', viewport: PHONE, run: async (page, t) => {
    await openMore(page);
    await page.locator('details.register > summary').click();
    const meta = page.locator('.concluded-week .register-row .small').first();
    const text = await meta.innerText();
    const day = /(\d+ \w{3} \d{4})/.exec(text)?.[1];
    const age = (Date.now() - Date.parse(`${day} 12:00`)) / 86400000;
    t.expect(day && age < 7, 'dated within the week, day month year', text);
    const [dot, row] = await meta.evaluate((e) => { const r = document.createRange(); const n = e.firstChild; const i = n.textContent.indexOf('·'); r.setStart(n, i); r.setEnd(n, i + 1); return [r.getBoundingClientRect().left, e.closest('.register-row').getBoundingClientRect().left]; });
    t.expect(dot - row > 8, 'middot follows the text', [dot, row]);
  } },
  { name: 'r21-12 on a phone the Changed under you text gets its own line, so no word is orphaned', route: '?demo=focus', viewport: PHONE, run: async (page, t) => {
    const [text, meta] = await page.locator('section.changed .changed-row:has-text("RISK-77")').evaluate((row) => [row.querySelector('.focus-text'), row.querySelector('.small.muted')].map((e) => e.getBoundingClientRect()));
    t.expect(meta.top >= text.bottom - 1, 'meta under the text', [text.bottom, meta.top]);
  } },
  { name: 'r21-13 Still holds on the PRD line clears the Why this note', route: '?demo=prd', viewport: SIDEBAR, run: async (page, t) => {
    await page.locator('.prd-row a.row-link').first().click();
    t.expect(await t.count('.demo-note') === 1, 'note shown');
    await page.locator('.prd button:text-is("Still holds")').click();
    await page.locator('.prd-confirm button:text-is("Still holds")').click();
    t.expect(await t.count('.demo-note') === 0, 'note cleared', await t.count('.demo-note'));
  } },
  { name: 'r21-14 the Channels footer names Spec said, as the Slack usage does', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await openMore(page);
    await t.expectText('.slack', '/decided PAY-412 what was decided. Because: why. Not taken: the other option. Spec said: the old words it replaces.');
  } },
];
