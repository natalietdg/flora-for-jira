// flora-tiers round 3 (free-r3, paid-r3, power-r3) and overload2/lead: the findings fixed in 5.3.0.
const openMore = require('../open-more.cjs');
const D = [1280, 800];
module.exports = [
  { name: 'r3-01 free/power: Pick another hidden when nothing else qualifies', route: '?demo=unlabelled', viewport: D, run: async (page, t) => {
    t.expect(await page.locator('button', { hasText: 'Pick another' }).count() === 0, 'Pick another buttons', await page.locator('button', { hasText: 'Pick another' }).count());
    await t.expectText('.hero-guess', 'Confirm next step');
  } },
  { name: 'r3-02 free/lead: +1 more unfolds the folded items without leaving the page', route: '?demo=focus', viewport: D, run: async (page, t, ctx) => {
    await openMore(page); // round 38 folds this
    const row = page.locator('section.across .waiting-row', { hasText: 'Roll the flag' });
    await row.locator('button', { hasText: '+1 more' }).click();
    await t.expectText('section.across .waiting-row:has(.folded)', ['Hide', 'OPEN QUESTION', 'When do we roll to production?']);
    t.expect(page.url() === ctx.url, 'URL unchanged', page.url());
  } },
  { name: 'r3-03 lead: demo clicks are never dead', route: '?demo', viewport: D, run: async (page, t) => {
    await page.locator('.hero-before a', { hasText: 'PAY-431' }).click();
    await t.expectText('.demo-note', 'Demo · PAY-431 opens in Jira');
  } },
  { name: 'r3-04 lead: a team row for the demo issue opens it', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('section.team .root-row button', { hasText: 'Show 3' }).click();
    await page.locator('section.team a.waiting-row[href$="/PAY-412"]').click(); await page.waitForSelector('.hero');
    t.expect(new URL(page.url()).searchParams.get('demo') === '1', 'opened ?demo=1', page.url());
    await t.expectText('.hero .hero-title', 'Roll the flag to 10%');
  } },
  { name: 'r3-05 free: Your list rows say waiting N days', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    const metas = await page.locator('section.across .waiting-row > .small').allInnerTexts();
    t.expect(metas.every((m) => /waiting \d+ days?|waiting since today/.test(m)), 'every row shows its age', metas);
  } },
  { name: 'r3-06 lead: the same kind has one lozenge colour; the stripe marks the first', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    const classes = await page.locator('section.across .waiting-row').evaluateAll((rows) => rows.slice(0, 2).map((r) => r.querySelector('.lozenge').className));
    t.expect(classes[0] === classes[1], 'rows 1 and 2 lozenges', classes);
  } },
  { name: 'r3-07 lead: no team row blocked by a Done issue', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await t.expectText('section.team', 'LEDG-203');
    await t.expectNoText('section.team', 'blocked by PAY-398');
  } },
  { name: 'r3-08 paid: team rows oldest first across projects', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('section.team .root-row button', { hasText: 'Show 3' }).click();
    const keys = await page.locator('section.team .waiting-row:not(.root-row) .focus-top > b.key').allInnerTexts();
    t.expect(JSON.stringify(keys) === JSON.stringify(['PAY-412', 'PAY-433', 'PAY-418', 'RISK-77', 'LEDG-203']), 'team order', keys);
  } },
  { name: 'r3-09 lead: the team filter comes back as shown', route: '?demo=focus', viewport: D, run: async (page, t, ctx) => {
    await openMore(page);
    await page.locator('section.team input').fill('PAY'); await page.locator('section.team button', { hasText: /^Show$/ }).click();
    await page.goto(ctx.url.replace('demo=focus', 'demo')); await page.waitForSelector('.hero');
    await page.goBack(); await page.waitForSelector('details.focus-more'); await openMore(page); await page.waitForSelector('section.team .waiting-row'); // round 38: Team is folded
    t.expect(await page.locator('section.team input').inputValue() === 'PAY', 'input after coming back', await page.locator('section.team input').inputValue());
    await t.expectText('section.team .section-head', '3 stuck');
  } },
  { name: 'r3-10 lead: the ticket keeps its scroll after a trip to My focus', route: '?demo', viewport: D, run: async (page, t, ctx) => {
    await page.evaluate(() => scrollTo(0, 240)); await page.waitForTimeout(400); // round 38: folded rows make the ticket shorter
    await page.goto(ctx.url.replace('?demo', '?demo=focus')); await page.waitForSelector('section.across', { state: 'attached' }); // round 38: folded
    await page.evaluate(() => scrollTo(0, 300)); await page.waitForTimeout(400);
    await page.goto(ctx.url); await page.waitForTimeout(800);
    t.expect(await page.evaluate(() => scrollY) === 240, 'ticket scrollY', await page.evaluate(() => scrollY));
  } },
  { name: 'r3-11 lead: Still unresolved counts only live items', route: '?demo', viewport: D, run: async (page, t) => {
    await t.expectText('#unresolved', 'Still unresolved | 1'); // round 31 cut the title badge and its peek
  } },
  { name: 'r3-12 lead: a blocker whose issue is Done is filed apart', route: '?demo', viewport: D, run: async (page, t) => {
    const heads = (await page.locator('#panel > .main .section-head').allInnerTexts()).map(t.flat);
    t.expect(heads.includes('Blocker cleared | 1'), 'section heads', heads);
  } },
];
