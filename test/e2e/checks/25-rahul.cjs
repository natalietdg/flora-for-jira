// atlassian-pro/rahul.md: the beat-Rovo list (5.5.0 and 5.6.0).
const openMore = require('../open-more.cjs');
const D = [1280, 800];
module.exports = [
  { name: 'rahul-01 Mark as on your own comment leaves its text alone by default', route: '?demo', viewport: D, run: async (page, t) => {
    await page.locator('.tab', { hasText: 'Original thread' }).click(); // round 38: Mark as lives in this tab
    t.expect(!(await page.locator('.write-label input').first().isChecked()), 'Also write the label: unticked');
    await page.locator('.ordered-row', { hasText: 'Proposing we cap' }).locator('select.pick').selectOption('next');
    await t.expectText('.ordered-row:has-text("Proposing we cap")', ['NEXT', 'tagged by Mei', 'Proposing we cap at 5 retries with backoff, thoughts?']);
  } },
  { name: 'rahul-02 the decision register filters by project and date and downloads CSV', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await page.locator('.register-filters select').selectOption('RISK');
    await t.expectText('details.register > summary', 'Decision register · 1');
    await page.locator('.register-filters select').selectOption('');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('button', { hasText: 'Download CSV' }).click()]);
    const body = require('fs').readFileSync(await dl.path(), 'utf8');
    t.expect(body.includes('Issue,Issue type,Project,Decision,Who,Recorded by,When,Because,Not taken,Spec said,Settles,Source,Edit history'), 'CSV header', body.split('\r\n')[1]);
  } },
  { name: 'rahul-03 a comment worded like a decision gets a chip that waits for a press', route: '?demo=unlabelled', viewport: D, run: async (page, t) => {
    t.expect(await t.count('.card-decided') === 0, 'no Decided before the press');
    await page.locator('.decision-chip').first().click(); await page.waitForTimeout(150);
    t.expect(await t.count('.card-decided') === 1, 'Decided after the press', await t.count('.card-decided'));
  } },
  { name: 'rahul-04 the issue panel leads with the essentials; the rest is folded', route: '?demo', viewport: D, run: async (page, t) => {
    const blocks = await page.evaluate(() => [...document.querySelectorAll('#panel > *')].map((x) => (x.className || x.tagName).replace(' kbd-row', '')));
    t.expect(JSON.stringify(blocks) === JSON.stringify(['title', 'tabbar', 'decisions', 'hero', 'main', 'more', 'foot']), 'top-level blocks', blocks);
    t.expect(!(await page.locator('details.more').evaluate((d) => d.open)), 'More on this issue folded');
  } },
];
