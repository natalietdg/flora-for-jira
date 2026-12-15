const openMore = require('../open-more.cjs');
// Round 38b (Flora): focus after Still holds, the cleared row's height, a true spec headline, Tab past the open questions.
const LAPTOP = [1280, 800];
const focused = (page) => page.evaluate(() => { const a = document.activeElement; return { text: (a?.textContent ?? '').trim().slice(0, 30), tag: a?.tagName, tabindex: a?.getAttribute('tabindex'), outline: a ? getComputedStyle(a).outlineStyle : '' }; });

const cleared = (width) => ({ name: `r38b-02 a cleared row's line keeps that row's height at ${width}`, route: '?demo=focus', viewport: [width, 800], run: async (page, t) => {
  await openMore(page);
  const row = page.locator('section.changed .changed-row', { hasText: 'PAY-405' });
  const height = await row.evaluate((r) => r.offsetHeight);
  const below = () => page.locator('section.across').evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const before = await below();
  await row.locator('button', { hasText: 'Still holds' }).click();
  const line = await page.locator('section.changed .changed-done').evaluate((d) => d.offsetHeight);
  t.expect(line === height, 'the line is the row\'s own height (was a fixed 78 px)', [height, line]);
  t.expect(await below() === before, 'Your list does not move while the line shows', before);
} });

module.exports = [
  { name: 'r38b-01 after Still holds on the spec page, Undo has a focus ring and Tab can come back to it', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.prd .button', { hasText: 'Still holds' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const undo = await focused(page);
    t.expect(undo.text === 'Undo' && undo.tabindex === null && undo.outline !== 'none', 'Undo focused, no tabindex, ring shows', undo);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    t.expect((await focused(page)).text === 'Undo', 'Tab returns to Undo', await focused(page));
    t.expect(await page.$$eval('button[tabindex="-1"], a[tabindex="-1"]', (n) => n.length) === 0, 'no button or link is taken out of Tab order');
    await t.expectText('.prd-undo', 'Still holds · you · ');
    t.expect(await t.count('.prd-undo') === 1 && (await t.text('.prd')).split('Still holds').length === 2, 'Still holds is said once, with Undo on the same line', await t.text('.prd'));
  } },
  cleared(1280),
  cleared(360),
  { name: 'r38b-06 after Still holds the headline never claims a change dated before it', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.prd-headline', '3 things in Jira changed since v7 was approved');
    await page.locator('.prd .button', { hasText: 'Still holds' }).click();
    await page.locator('.prd-confirm .button', { hasText: 'Still holds' }).click();
    await t.expectText('.prd-headline', '1 decision still differs from the spec');
    await t.expectNoText('.prd-headline', 'changed since you said');
    await t.expectText('.prd-row', '4 Nov 2026'); // the row stays, with its own date
  } },
  { name: 'r38b-08 the spec page names no Still holds in its @mention line', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.prd', 'Each decision’s owner gets one Jira @mention when what it rests on changes, until they confirm it on their issue.');
    await t.expectNoText('.prd', 'until they press Still holds');
  } },
  { name: 'r38b-07 Still holds on a Needs review row says what it records', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    const b = page.locator('section.changed .changed-row', { hasText: 'PAY-405' }).locator('button', { hasText: 'Still holds' });
    t.expect(await b.getAttribute('title') === 'PAY-405 still holds after RISK-77’s decision', 'title', await b.getAttribute('title'));
    t.expect((await b.getAttribute('aria-label')).startsWith('Still holds · '), 'the accessible name starts with the visible word', await b.getAttribute('aria-label'));
  } },
  { name: 'r38b-11 an issue with no comments shows no thread footer', route: '?demo=empty', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('#panel', 'Create sample issue');
    t.expect(await t.count('.foot') === 0, 'no "0 original comments · Read the thread"', await t.count('.foot'));
  } },
  { name: 'r38b-13 Tab after the open questions link reaches Add owner and answers, not the page', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.hero-q').focus();
    await page.keyboard.press('Tab');
    const next = await focused(page);
    t.expect(next.tag === 'BUTTON' && next.text === 'owner', 'Tab lands on Add owner', next);
    await page.keyboard.press('Tab');
    t.expect((await focused(page)).text === 'answers', 'then Add answers', await focused(page));
    await page.keyboard.press('Enter'); // opens the Answers editor
    t.expect(await t.count('section.hero .row-editor select') === 1, 'the Answers picker opens');
  } },
];
