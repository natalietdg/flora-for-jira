const openDetails = require('../open-details.cjs');
// Round 10 (outcome lens) fixes, each at the viewport of the persona who found it, light and dark.
const openMore = require('../open-more.cjs');
const fs = require('fs');
const LAPTOP = [1280, 800];
module.exports = [
  { name: 'r10-priyanka-01 the first j on My focus lands on Changed under you', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('h1').click();
    await page.keyboard.press('j');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('section.changed'))), 'first j in Changed under you');
    await t.expectText('.kbd-row.cursor', ['ANCHOR CHANGED', 'PAY-412']); // round 31: the anchor row comes first
    await page.keyboard.press('Enter'); // the anchor row's first control is PAY-412, the demo issue itself
    await page.waitForSelector('.hero');
    t.expect(!page.url().includes('demo=focus'), 'Enter opened the demo issue', page.url());
  } },
  { name: 'r10-rashid-01 every row of the demo CSV names who recorded it', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await openMore(page);
    await page.click('details.register summary');
    await page.waitForSelector('details.register button:has-text("Download CSV")');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('details.register button:has-text("Download CSV")')]);
    const lines = fs.readFileSync(await file.path(), 'utf8').replace(/^\ufeff/, '').split('\r\n').filter((l) => l && !l.startsWith('#'));
    const col = lines[0].split(',').indexOf('Recorded by');
    // Cells before Recorded by hold no commas in the demo rows, so a plain split finds the column.
    const recorded = lines.slice(1).map((l) => l.split(',')[col]);
    t.expect(col > 0 && recorded.length === 3 && recorded.every(Boolean), 'Recorded by on every row', recorded);
    await t.expectText('details.register', 'recorded by Dana');
  } },
  { name: 'r10-copy-01 the same anchor change has the same name on the ticket and on My focus', route: '?demo', viewport: LAPTOP, run: async (page, t, ctx) => {
    await t.expectText('.anchor-hit', ['ANCHOR CHANGED', 'INC-88 · PR #236 changed MAX_RETRIES', '· 1 earlier']); // round 22: the same latest hit My focus shows
    await t.expectNoText('.anchor-hit', 'NEEDS REVIEW');
    await page.goto(`${ctx.base}?demo=focus${ctx.theme === 'dark' ? '&theme=dark' : ''}`);
    await t.expectText('section.changed .changed-row:has-text("PR #236")', ['ANCHOR CHANGED', '· 1 earlier']); // round 11: one row per decision, its latest hit
  } },
  { name: 'r10-ux-01 an anchor named without a PR reads named, not changed', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    await page.locator('.card-decided').first().hover();
    await page.locator('.card-decided .row', { hasText: 'Anchors' }).first().locator('.row-edit').click();
    await page.locator('.row-editor input').fill('idempotency'); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    await t.expectText('.anchor-hit', ['ANCHOR CHANGED', "Sam's comment named idempotency"]);
    await t.expectNoText('.anchor-hit', 'changed idempotency');
  } },
  { name: 'r10-ux-02 a capped anchor check says how much it read', route: '?demo=focus&scan=1', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('section.changed .anchor-scan', 'Anchor check read 50 of 63 anchored issues in PAY');
  } },
];
