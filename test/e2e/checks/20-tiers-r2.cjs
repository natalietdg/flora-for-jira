// flora-tiers round 2 (free-r2, paid-r2, power-r2): the findings fixed in 5.2.0.
const openMore = require('../open-more.cjs');
const D = [1280, 800];
module.exports = [
  { name: 'r2-01 free/paid/power: Across and Waiting merged into one list', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    const heads = await page.locator('h2').allInnerTexts();
    t.expect(heads.includes('Your list') && !heads.includes('Waiting on you') && !heads.some((h) => h.startsWith('Across')), 'h2 headings', heads);
    await t.expectText('section.across .section-head', 'stuck first');
  } },
  { name: 'r2-02 free/paid/power: one red row on the whole My focus page', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    t.expect(await t.count('.waiting-row.first') === 1, 'red rows on the page', await t.count('.waiting-row.first'));
    await t.expectText('.waiting-row.first', 'PAY-433');
  } },
  { name: 'r2-03 free: each issue once in Your list', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    const keys = await page.locator('section.across .waiting-row .focus-top > b.key').allInnerTexts();
    t.expect(keys.length === new Set(keys).size, 'lead keys unique', keys);
    await t.expectText('section.across', '+1 more');
  } },
  { name: 'r2-04 power: j and k move a ring, ? shows the keys, Enter opens', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    await page.locator('h1').click(); await page.keyboard.press('?');
    await t.expectText('.kbd-hint', 'j k move · Enter open');
    for (let i = 0; i < 12 && !(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('.across'))).catch(() => false)); i += 1) await page.keyboard.press('j'); // round 10: the first j lands on Changed under you
    await page.keyboard.press('j');
    await t.expectText('.waiting-row.cursor', 'PAY-418');
    await page.keyboard.press('k'); await page.keyboard.press('Enter');
    await t.expectText('.demo-note', 'PAY-433 opens in Jira');
  } },
  { name: 'r2-05 free/paid: team box labelled Projects, header not repeating the list', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    t.expect(await page.locator('section.team input').getAttribute('placeholder') === 'PAY RISK', 'placeholder', await page.locator('section.team input').getAttribute('placeholder'));
    await t.expectText('section.team .team-projects', 'PROJECTS');
    await t.expectNoText('section.team .section-head', 'PAY · RISK');
  } },
  { name: 'r2-06 free/paid: Show filters the team view in the demo', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('section.team input').fill('RISK'); await page.locator('section.team button', { hasText: /^Show$/ }).click();
    await t.expectText('section.team', ['1 stuck', 'RISK-77']);
  } },
  { name: 'r2-07 paid: team rows oldest stuck first', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    const dates = await page.locator('section.team .waiting-row:not(.root-row)').evaluateAll((rows) => rows.map((r) => r.querySelector('.small').textContent.split(' · ').pop()));
    const sorted = [...dates].sort((a, b) => Date.parse(`${a} 2026`) - Date.parse(`${b} 2026`));
    t.expect(JSON.stringify(dates) === JSON.stringify(sorted), 'team dates ascending', dates);
  } },
  { name: 'r2-08 free/paid/power: the guess skips blocker and decision comments', route: '?demo=unlabelled', viewport: D, run: async (page, t) => {
    await t.expectText('.hero-guess .hero-title', 'Roll the flag to 10% in production, after PAY-431 lands.');
    await t.expectNoText('.hero-guess', ['idempotency keys', 'One shared retry budget']);
  } },
];
