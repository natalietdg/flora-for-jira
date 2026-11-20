// Round 10 (outcome lens) fixes, each at the viewport of the persona who found it, light and dark.
const LAPTOP = [1280, 800];
module.exports = [
  { name: 'r10-priyanka-01 the first j on My focus lands on Changed under you', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('h1').click();
    await page.keyboard.press('j');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('section.changed'))), 'first j in Changed under you');
    await t.expectText('.kbd-row.cursor', ['NEEDS REVIEW', 'PAY-405']);
    await page.keyboard.press('Enter');
    t.expect(await page.evaluate(() => Boolean(document.activeElement?.closest('section.changed'))), 'Enter reaches the row control');
  } },
];
