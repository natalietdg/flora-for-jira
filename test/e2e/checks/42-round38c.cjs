const openDetails = require('../open-details.cjs');
// Round 38c (Flora): phone widths, the spec line with nothing read, Undo's timeout and Escape leave focus alone,
// the demo sample button, one primary on Settings, no dangling "·".
const LAPTOP = [1280, 800];
const focused = (page) => page.evaluate(() => { const a = document.activeElement; return { text: (a?.textContent ?? '').trim().slice(0, 40), tag: a?.tagName }; });
// Anything in the panel that runs past the window's right edge, and the page's own width.
const overflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth;
  const over = [...document.querySelectorAll('#panel *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > W + 1 && getComputedStyle(e).position !== 'fixed'; }).map((e) => `${e.className || e.tagName}:${Math.round(e.getBoundingClientRect().right)}`);
  return { W, scroll: document.documentElement.scrollWidth, over: over.slice(0, 6) };
});
const stillHolds = async (page) => {
  await page.locator('.prd .button', { hasText: 'Still holds' }).click();
  await page.locator('.prd-confirm .button', { hasText: 'Still holds' }).click();
};

const addRow = ([w, h]) => ({ name: `r38c-01 the Add line on a decision card wraps inside ${w} px`, route: '?demo=kan15', viewport: [w, h], run: async (page, t) => {
  await openDetails(page);
  const adds = page.locator('.card-decided .row-add');
  t.expect(await adds.count() >= 2, 'two decision cards have an Add line', await adds.count());
  const tenPercentCard = page.locator('.card-decided:has-text("Start production at 10%")'); // round 39: newest first, so by text not position
  await tenPercentCard.hover(); // the Add line shows on hover or focus
  const longestAdd = tenPercentCard.locator('.row-add').first(); // owner · answers · affects · anchors · source · superseded by
  const seen = await overflow(page);
  t.expect(seen.scroll <= seen.W && !seen.over.length, 'nothing runs past the window', seen);
  const lines = await longestAdd.locator('.row-add-links').evaluate((e) => Math.round(e.getBoundingClientRect().height / 22));
  t.expect(lines >= 2, 'the 10% card\'s six-link Add line takes more than one line', lines);
} });

const noDangling = ([w, h]) => ({ name: `r38c-15 after Still holds no "·" ends a line at ${w} px`, route: '?demo=prd', viewport: [w, h], run: async (page, t) => {
  await stillHolds(page);
  // Every separator but the held line's own lead sits in a nowrap span with the words after it.
  const loose = await page.$$eval('.prd-row > .small.muted, .prd-undo', (boxes) => boxes.flatMap((b) => [...b.childNodes].slice(b.classList.contains('prd-undo') ? 1 : 0).filter((n) => n.nodeType === 3 && n.textContent.includes('·')).map((n) => n.textContent)));
  t.expect(!loose.length, 'no bare "·" text between parts', loose);
  t.expect(await page.locator('.prd-undo .nowrap', { hasText: '· Undo' }).count() === 1, '"· Undo" is one unbreakable piece');
  const meta = await t.text('.prd-row > .small.muted');
  t.expect(/from before the last check · Why this$/.test(meta), 'the carried note comes before Why this', meta);
  const seen = await overflow(page);
  t.expect(seen.scroll <= seen.W, 'the page keeps its width', seen);
} });

module.exports = [
  addRow([390, 844]),
  addRow([288, 600]),
  { name: 'r38c-02 a spec page whose issues could not be read claims no change and offers no Still holds', route: '?demo=prd&unread', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.prd-headline', 'Flora could not read any of the 3 issues this page names');
    await t.expectNoText('.prd', ['nothing changed', 'Nothing in Jira changed']);
    t.expect(await page.locator('.prd .button', { hasText: 'Still holds' }).count() === 0, 'no Still holds button');
    await t.expectNoText('.prd', ['Read 0 of the 3 issues', '@mention']); // round 38d: the headline says it once
  } },
  { name: 'r38c-10a Undo leaving after ten seconds does not move focus from Why this', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await page.clock.install();
    await stillHolds(page);
    await page.keyboard.press('Shift+Tab');
    const before = await focused(page);
    t.expect(before.text === 'Why this', 'Shift+Tab from Undo reaches Why this', before);
    await page.clock.runFor(11000);
    t.expect(await t.count('.prd-undo') === 0 && await page.locator('.prd button', { hasText: 'Undo' }).count() === 0, 'Undo is gone');
    const after = await focused(page);
    t.expect(after.text === 'Why this', 'focus stays on Why this', after);
    await t.expectText('.prd', 'Still holds · you · ');
  } },
  { name: 'r38c-10b Undo leaving after ten seconds moves focus to the headline only when Undo had it', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await page.clock.install();
    await stillHolds(page);
    t.expect((await focused(page)).text === 'Undo', 'Undo has focus', await focused(page));
    await page.clock.runFor(11000);
    const after = await focused(page);
    t.expect(after.tag === 'H2', 'focus moves to the headline', after);
  } },
  { name: 'r38c-11a Escape on the spec page confirm cancels it and returns to Still holds', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.prd .button', { hasText: 'Still holds' }).click();
    t.expect(await t.count('.prd-confirm') === 1, 'the confirm shows');
    await page.keyboard.press('Escape');
    t.expect(await t.count('.prd-confirm') === 0, 'Escape closes it');
    const f = await focused(page);
    t.expect(f.text === 'Still holds' && f.tag === 'BUTTON', 'focus is back on Still holds', f);
    await t.expectText('.prd-headline', '3 things in Jira changed since v7 was approved'); // nothing recorded
  } },
  { name: 'r38c-11b Escape on the Disconnect confirm cancels it and returns to Disconnect', route: '?demo=admin', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('button', { hasText: 'Disconnect Slack and Teams' }).click();
    t.expect(await t.count('.settings .confirm') === 1, 'the confirm shows');
    await page.keyboard.press('Escape');
    t.expect(await t.count('.settings .confirm') === 0, 'Escape closes it');
    const f = await focused(page);
    t.expect(f.text === 'Disconnect Slack and Teams', 'focus is back on Disconnect', f);
  } },
  { name: 'r38c-19 Disconnect says what happened and puts focus back', route: '?demo=admin', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('button', { hasText: 'Disconnect Slack and Teams' }).click();
    await page.locator('.settings .confirm button', { hasText: /^Disconnect$/ }).click();
    await t.expectText('.settings [role="status"]', 'Disconnected Slack and Teams');
    t.expect((await focused(page)).text === 'Disconnect Slack and Teams', 'focus is back on Disconnect', await focused(page));
  } },
  { name: 'r38c-12 the demo Create sample issue gives a demo note, not a timeout', route: '?demo=empty', viewport: LAPTOP, run: async (page, t) => {
    const seed = page.locator('button', { hasText: 'Create sample issue' });
    await seed.click();
    await t.expectText('.demo-note', 'Demo · ');
    await t.expectNoText('#panel', ['took too long', 'press to resume']);
    t.expect(await seed.isEnabled() && (await seed.innerText()) === 'Create sample issue', 'the button is unchanged', await seed.innerText());
  } },
  { name: 'r38c-13 Settings has one primary button', route: '?demo=admin', viewport: LAPTOP, run: async (page, t) => {
    const primary = await page.$$eval('button.primary', (b) => b.filter((e) => e.offsetParent).map((e) => e.textContent.trim()));
    t.expect(primary.length === 1 && primary[0] === 'Save', 'only Save is primary', primary);
    t.expect(await page.locator('button.write', { hasText: 'Save Figma token' }).count() === 1, 'Save Figma token is a secondary button');
  } },
  { name: 'r38c-14 a long URL in a comment wraps at 288 px', route: '?demo=unlabelled', viewport: [288, 600], run: async (page, t) => {
    const seen = await overflow(page);
    t.expect(seen.scroll <= seen.W && !seen.over.length, 'nothing runs past the window', seen);
  } },
  noDangling([288, 600]),
  noDangling([1280, 800]),
];
