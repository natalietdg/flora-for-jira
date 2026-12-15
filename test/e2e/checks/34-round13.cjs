const openDetails = require('../open-details.cjs');
// Round 13 (live dev site, 2026-11-22) fixes, light and dark. ?demo=kan15 is the seeded sample as KAN-15 had it.
const LAPTOP = [1280, 800];
module.exports = [
  { name: 'r13-01 the Next names its owner in words, so Owner reads it from the comment', route: '?demo=kan15', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.hero .row:has(.row-tag:text-is("Owner"))', ['Mei', 'from the comment']);
    await t.expectNoText('.hero .row:has(.row-tag:text-is("Owner"))', 'not set');
  } },
  { name: 'r13-02 "10% or 1%?" reads as likely answered by the 10% decision and is not counted open', route: '?demo=kan15', viewport: LAPTOP, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    await t.expectText('.card-likely', ['Should prod start at 10% or 1%?', 'LIKELY ANSWERED BY', 'Start production at 10%', 'Link', 'Not this']);
    await t.expectText('.hero-q', '1 open question');
    await t.expectNoText('.card-open:not(.card-likely)', 'Should prod start');
    await page.locator('.card-likely button', { hasText: /^Link$/ }).click();
    t.expect(await t.count('.card-likely') === 0, 'linked: the likely card is gone', await t.count('.card-likely'));
    await t.expectText('.card-decided:has-text("Start production at 10%") .row:has(.row-tag:text-is("Answers"))', 'Should prod start at 10% or 1%?');
  } },
  { name: 'r13-02 Not this puts the question back among the open ones', route: '?demo=kan15', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.card-likely button', { hasText: 'Not this' }).click();
    await t.expectText('.hero-q', '2 open questions');
    t.expect(await t.count('.card-likely') === 0, 'no likely card left', await t.count('.card-likely'));
  } },
  { name: 'r13-03 Waiting on names both blockers on first paint, with one waiting age', route: '?demo=kan15', viewport: LAPTOP, run: async (page, t) => {
    const first = await t.expectText('.hero-before', ['PAY-431', 'PAY-398', 'waiting']);
    t.expect(!/\d+ days?(?! )|To Do 0 days|In review \d/.test(first.replace(/waiting \d+ days?/, '')), 'no second age beside the waiting one', first);
    await page.waitForTimeout(600); // the related read lands
    await t.expectText('.hero-before', ['PAY-431: In review · you, as reviewer', 'PAY-398', 'waiting']);
    t.expect(await t.count('.hero-waiting') === 1, 'one age line', await t.count('.hero-waiting'));
  } },
  { name: 'r13-04 Not taken in the sample says "5 retries"', route: '?demo=kan15', viewport: LAPTOP, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    await t.expectText('.card-decided:has-text("max 3 retries") .row:has(.row-tag:text-is("Not taken"))', '5 retries · a separate webhook budget'); // round 39: newest decision first, so pick the card by its text
  } },
];
module.exports.push(
  { name: 'r13-04 one decision in Changed under you: the anchor row first, the review its own row (round 31)', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    const rows = 'section.changed .changed-row:has-text("One shared retry budget")';
    t.expect(await t.count(rows) === 2, 'two rows for the decision', await t.count(rows));
    await t.expectText(`${rows} >> nth=0`, ['ANCHOR CHANGED', 'PAY-412', 'Still holds']);
    await t.expectNoText(`${rows} >> nth=0`, 'NEEDS REVIEW');
    await t.expectText(`${rows} >> nth=1`, ['NEEDS REVIEW', 'PAY-431', 'Still holds']);
  } },
);
