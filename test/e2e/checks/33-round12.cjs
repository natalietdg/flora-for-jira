const openDetails = require('../open-details.cjs');
// Round 12 (live dev site, 2026-11-21) fixes, light and dark.
const openMore = require('../open-more.cjs');
const LAPTOP = [1280, 800];
module.exports = [
  { name: 'r12-01 an open question is offered the later step that fits it', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.card-open:has-text("When do we roll to production?") .row:has(.row-tag:text-is("Answers"))', ['Roll the flag to 10% in production', 'Link as answer']);
  } },
  { name: 'r12-02 a scheduled page version publishes on its date, and one row names both issues', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    const row = 'section.changed .changed-row:has-text("Runbook: payout retries")';
    t.expect(await t.count(row) === 1, 'one page row', await t.count(row));
    const got = await t.expectText(row, ['PAY-412, PAY-440', 'version 4']);
    const scheduled = new Date().toISOString().slice(0, 10) < '2026-12-01';
    t.expect(got.includes(scheduled ? 'version 4 publishes on 1 Dec 2026' : 'is now version 4'), 'says now only once in force', got);
  } },
  { name: 'r12-04 the hero waits on the same blockers the glance names: PAY-431, not the Done PAY-398', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.hero-before', 'PAY-431');
    await t.expectNoText('.hero-before', 'PAY-398');
  } },
  { name: 'r12-05 Not taken lists its options with no dangling "and"', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    const got = await t.expectText('.card-decided .row:has(.row-tag:text-is("Not taken"))', '5 retries · a separate webhook budget');
    t.expect(!/· (and|or) /.test(got), 'no joining word after the dot', got);
  } },
  { name: 'r12-05 Slack shows Unlink when linked and Link when not, never both', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await openMore(page);
    const visible = async (text) => page.locator('.card.slack button', { hasText: new RegExp(`^${text}$`) }).isVisible();
    t.expect(await visible('Unlink me') && !(await visible('Link')), 'linked: Unlink only', [await visible('Unlink me'), await visible('Link')]);
    await page.locator('.card.slack button', { hasText: 'Unlink me' }).click();
    t.expect(!(await visible('Unlink me')) && (await visible('Link')), 'not linked: Link only', [await visible('Unlink me'), await visible('Link')]);
  } },
];
