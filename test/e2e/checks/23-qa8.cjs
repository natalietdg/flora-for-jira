const openDetails = require('../open-details.cjs');
// qa8/flora.md: the QA pass on 5.3.0, fixed in 5.4.0. Numbers follow the report's bug table.
const openMore = require('../open-more.cjs');
const D = [1280, 800], P = [390, 844];
// Round 31 cut the Review focus overlay and Plan today: qa8-03, 06, 07 and 13 went with them.
const act = (page) => page.evaluate(() => `${document.activeElement.tagName}.${document.activeElement.className}`);
module.exports = [
  { name: 'qa8-01 Concluded: Enter walks the steps with focus in the next field', route: '?demo=done', viewport: D, run: async (page, t) => {
    await page.locator('.hero-concluded .row-open input').fill('Shipped retries at 3'); await page.keyboard.press('Enter');
    t.expect((await act(page)).startsWith('INPUT'), 'focus after Enter', await act(page));
    await page.keyboard.type('0 double payouts'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    await t.expectText('.hero-concluded', 'Step 4 of 4');
    t.expect((await act(page)).includes('primary'), 'focus on Record', await act(page));
  } },
  { name: 'qa8-04 an own comment can be unmarked with the blank Mark as', route: '?demo', viewport: D, run: async (page, t) => {
    await page.locator('.tab', { hasText: 'Original thread' }).click();
    const marked = page.locator('select.pick').filter({ has: page.locator('option[value="next"]:checked') });
    await marked.last().selectOption(''); await page.waitForTimeout(150);
    await t.expectText('.ordered-row:has-text("roll the flag to 10%") .ordered-meta', 'Unmarked');
  } },
  { name: 'qa8-05 focus stays on the control after an in-panel action', route: '?demo', viewport: D, run: async (page, t) => {
    await page.locator('.hero-q').click();
    t.expect((await act(page)).includes('hero-q'), 'focus after open-question click', await act(page));
  } },
  { name: 'qa8-08 no "Nothing marked yet" after a confirmed Next', route: '?demo=unlabelled', viewport: D, run: async (page, t) => {
    if (await page.locator('button', { hasText: 'Got it' }).count()) await page.locator('button', { hasText: 'Got it' }).click();
    await page.locator('button', { hasText: 'Confirm next step' }).click(); await page.waitForTimeout(150);
    await t.expectNoText('#panel', 'Nothing marked yet');
  } },
  { name: 'qa8-09 a Source that is not a link says so', route: '?demo', viewport: D, run: async (page, t, ctx) => {
    await openDetails(page); // round 38 folds this
    const src = page.locator('.card-decided .row', { hasText: 'Source' }).first();
    await page.locator('.card-decided').first().hover(); await src.locator('.row-edit').click();
    await page.locator('.row-editor input[type=url]').fill('not a url at all'); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    await t.expectText('.demo-note', 'Paste a link (https://…)');
    t.expect(await page.evaluate(() => document.documentElement.scrollWidth) === ctx.width, 'no overflow');
  } },
  { name: 'qa8-10 phone controls are at least 32px', route: '?demo', viewport: [844, 390], run: async (page, t) => {
    const small = await page.evaluate(() => [...document.querySelectorAll('#panel button, #panel a, #panel select')].filter((x) => { const r = x.getBoundingClientRect(); return r.height && r.height < 32; }).length);
    t.expect(small === 0, 'controls under 32px at 844x390', small);
  } },
  { name: 'qa8-11 the Concluded draft survives a reload', route: '?demo=done', viewport: D, run: async (page, t) => {
    await page.locator('.hero-concluded .row-open input').fill('Shipped retries at 3'); await page.keyboard.press('Enter');
    await page.reload(); await page.waitForSelector('.hero-concluded');
    await t.expectText('.hero-concluded', ['Shipped retries at 3', 'Step 2 of 4']);
  } },
  { name: 'qa8-12 an empty Record as Decided says what is missing', route: '?demo', viewport: D, run: async (page, t) => {
    await page.locator('details.more > summary').click();
    await page.locator('button', { hasText: 'Something changes' }).click(); await page.locator('button', { hasText: 'Record as Decided' }).click();
    await t.expectText('.compose .error', 'Say what changes, in one line');
  } },
  { name: 'qa8-14 typed project keys survive a repaint', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('section.team input').fill('PAY'); await page.locator('section.across button', { hasText: '+1 more' }).first().click();
    t.expect(await page.locator('section.team input').inputValue() === 'PAY', 'team input', await page.locator('section.team input').inputValue());
  } },
  { name: 'qa8-15 Cancel is hidden when there is nothing to clear', route: '?demo=done', viewport: D, run: async (page, t) => {
    t.expect(!(await page.locator('.hero-concluded button', { hasText: 'Cancel' }).isVisible()), 'Cancel hidden');
  } },
  { name: 'qa8-16 the how-to copy says where Mark as is', route: '?demo=unlabelled', viewport: D, run: async (page, t) => {
    await t.expectText('details.howto > summary', 'Start a comment with Decided:, Next:, Open: or Blocked:');
    await t.expectNoText('details.howto', 'Tag as');
  } },
  { name: 'qa8-17 the demo conclusion is PAY-412\'s own', route: '?demo=concluded', viewport: D, run: async (page, t) => {
    await t.expectText('.hero', 'Payout retries on in production at 10%');
    await t.expectNoText('.hero', 'Idempotency keys');
  } },
  { name: 'qa8-18 Unlink me answers in the demo', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('.slack button', { hasText: 'Unlink me' }).click();
    await t.expectText('.slack', 'Not linked');
  } },
  { name: 'qa8-20 Something changes writes a Decided in the demo', route: '?demo', viewport: D, run: async (page, t) => {
    const before = await t.count('.card-decided');
    await page.locator('details.more > summary').click();
    await page.locator('button', { hasText: 'Something changes' }).click();
    await page.locator('.compose textarea').fill('Webhooks share the payout budget'); await page.locator('button', { hasText: 'Record as Decided' }).click();
    t.expect(await t.count('.card-decided') === before + 1, 'Decided cards', [before, await t.count('.card-decided')]);
  } },
  { name: 'qa8-21 more than four projects says which were left out', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('section.team input').fill('pay, risk ledg app xyz'); await page.locator('section.team button', { hasText: /^Show$/ }).click();
    await t.expectText('section.team', 'Showing the first 4 · XYZ left out');
  } },
  { name: 'qa8-22 the Slack hint uses a key from this site', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await t.expectNoText('.slack', 'KAN-9');
    await t.expectText('.slack', '/decided PAY-412 what was decided');
  } },
  { name: 'qa8-23 j moves focus to the row it rings', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await page.locator('h1').click(); await page.keyboard.press('j');
    t.expect((await act(page)).includes('cursor'), 'focus on the ringed row', await act(page));
  } },
];
