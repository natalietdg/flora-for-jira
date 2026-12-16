const openDetails = require('../open-details.cjs');
// techlead/weijie.md and the staleness batch (5.7.0).
const D = [1280, 800];
module.exports = [
  { name: 'weijie-01 an affected issue stays not yet confirmed until it answers', route: '?demo', viewport: D, run: async (page, t) => {
    await page.locator('details.more > summary').click();
    await t.expectText('details.more', 'Arjun · not yet confirmed');
  } },
  { name: 'weijie-02 an anchor touched by a later PR shows the PR as evidence; Still holds clears it', route: '?demo', viewport: D, run: async (page, t) => {
    await t.expectText('.anchor-hit', ['ANCHOR CHANGED', 'PR #236 changed MAX_RETRIES']); // round 22: the latest hit, here from INC-88
    t.expect(await page.locator('.anchor-hit a.row-link').getAttribute('href') === 'https://github.com/acme/payouts/pull/236', 'PR link');
    await page.locator('.anchor-hit button', { hasText: 'Still holds' }).click();
    t.expect(await t.count('.anchor-hit') === 0, 'evidence cleared', await t.count('.anchor-hit'));
  } },
  { name: 'weijie-03 a superseded decision folds and leaves Carry this forward', route: '?demo', viewport: D, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    await page.locator('.card-decided').first().hover();
    await page.locator('.card-decided .row-add button', { hasText: 'superseded by' }).first().click(); // already broken on HEAD: Superseded sits in the Add line
    await page.locator('.row-editor input').fill('pay-520'); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    await t.expectText('.card-superseded > summary', 'SUPERSEDED by PAY-520');
    t.expect(await t.count('#panel > .decisions') === 0, 'no Carry this forward block', await t.count('#panel > .decisions'));
  } },
  { name: 'weijie-04 Changed under you: at most five rows, each with evidence and one clear', route: '?demo=focus', viewport: D, run: async (page, t) => {
    const rows = await t.count('section.changed .changed-row');
    t.expect(rows > 0 && rows <= 5, 'rows', rows);
    await t.expectText('section.changed', ['PR #236 changed MAX_RETRIES · 1 earlier', 'Still holds', 'Doesn’t hold']); // round 38: one verb; round 11: PR #231 folds under the latest hit
    await page.locator('section.changed .changed-row', { hasText: 'PAY-405' }).locator('button').click();
    t.expect(await t.count('section.changed .changed-row') === rows - 1, 'one row cleared', await t.count('section.changed .changed-row'));
  } },
];
