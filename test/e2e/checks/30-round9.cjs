// Round 9 fixes, each at the viewport of the persona who found it, light and dark (the runner runs both).
const fs = require('fs');
const LAPTOP = [1280, 800], PHONE = [390, 844], TABLET = [768, 1024], WIDE = [1360, 900];
const editRow = async (page, tag) => {
  await page.locator('.card-decided').first().hover();
  await page.locator('.card-decided .row', { hasText: tag }).first().locator('.row-edit').click();
};
module.exports = [
  { name: 'r9-jun-01 Your list starts high on a laptop for someone with no team projects', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    const top = await page.evaluate(() => Math.round(document.querySelector('section.across h2').getBoundingClientRect().top));
    const team = await page.evaluate(() => Math.round(document.querySelector('section.team h2').getBoundingClientRect().top));
    t.expect(top < 600, 'Your list heading y (was 698)', top);
    t.expect(team > top, 'Team below Your list', [top, team]);
  } },
  { name: 'r9-jun-02 the unresolved badge opens in place, no scroll', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.badge').click(); await page.waitForTimeout(200);
    t.expect(await page.evaluate(() => window.scrollY) === 0, 'scrollY after badge (was 548)', await page.evaluate(() => window.scrollY));
    const box = await page.locator('.unresolved-peek').boundingBox();
    t.expect(box && box.y + box.height < 800, 'peek on screen', box);
    t.expect((await page.locator('.badge').getAttribute('aria-expanded')) === 'true', 'badge says expanded');
  } },
  { name: 'r9-jun-03 a Review focus row for this issue closes the window', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('details.more > summary').click();
    await page.locator('.day-review').click(); await page.waitForSelector('.modal');
    await page.locator('.modal .focus-item a.key', { hasText: 'PAY-412' }).first().click(); await page.waitForTimeout(150);
    t.expect(await t.count('.modal') === 0, 'modal closed', await t.count('.modal'));
    t.expect(page.url().includes('demo'), 'stayed on the issue', page.url());
  } },
  { name: 'r9-jun-04 the ticket, the root row and the review lane name the same holder', route: '?demo', viewport: PHONE, run: async (page, t, ctx) => {
    await t.expectText('.hero-before', ['PAY-431: In review · you, as reviewer', 'In review']);
    await page.goto(`${ctx.base}?demo=focus${ctx.theme === 'dark' ? '&theme=dark' : ''}`);
    await page.waitForSelector('section.team .root-row');
    await t.expectText('section.team .root-row', 'you, as reviewer · in review');
    await t.expectText('section.reviews', ['PAY-431', 'named in Reviewers']);
  } },
  { name: 'r9-daniel-01 Show 3 keeps the chain together under its root', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('section.team .root-row button', { hasText: 'Show 3' }).click();
    const order = await page.locator('section.team a.waiting-row').evaluateAll((rows) => rows.map((r) => `${r.querySelector('b.key').textContent}${r.classList.contains('chain-row') ? '*' : ''}`));
    t.expect(JSON.stringify(order) === JSON.stringify(['PAY-431', 'PAY-412*', 'PAY-433*', 'PAY-418*', 'RISK-77', 'LEDG-203']), 'team order', order);
  } },
  { name: 'r9-ben-01 team rows say stuck N days, with a line per project', route: '?demo=focus', viewport: TABLET, run: async (page, t) => {
    const ages = await page.locator('section.team .waiting-row:not(.root-row) .small').allInnerTexts();
    t.expect(ages.length > 0 && ages.every((a) => /stuck (\d+ days?|since today)$/.test(a)), 'stuck N days on every row', ages);
    await t.expectText('section.team', ['PAY · 3 blocked · median stuck', 'top root PAY-431', 'RISK · 1 blocked', 'LEDG · 1 blocked']);
    t.expect(await t.count('.team-cap') === 0, 'no cap notice under the cap');
  } },
  { name: 'r9-ben-02 the search cap is announced', route: '?demo=focus&cap=1', viewport: TABLET, run: async (page, t) => {
    await t.expectText('.team-cap', 'Showing the oldest 5 stuck issues · more in Jira');
  } },
  { name: 'r9-dark red and amber lozenges differ', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    const [stuck, changed] = await page.evaluate(() => ['.lz-blocked', '.lz-warn'].map((s) => { const c = getComputedStyle(document.querySelector(s)); return `${c.backgroundColor}/${c.color}`; }));
    t.expect(stuck !== changed, 'stuck vs changed colours', [stuck, changed]);
  } },
  { name: 'r9-weijie-01 an anchor changed on another issue shows in Changed under you', route: '?demo=focus', viewport: WIDE, run: async (page, t) => {
    await t.expectText('section.changed', ['ANCHOR CHANGED', 'INC-88 · PR #236 changed MAX_RETRIES', 'Still holds']);
  } },
  { name: 'r9-weijie-02 a PR waiting on your review shows in the review lane, linked to the PR', route: '?demo=focus', viewport: WIDE, run: async (page, t) => {
    await t.expectText('section.reviews', ['PR #233', 'PR waiting on your review']);
    const href = await page.locator('section.reviews a.row-link').first().getAttribute('href');
    t.expect(href === 'https://github.com/acme/payouts/pull/233', 'PR link', href);
  } },
  { name: 'r9-rashid-01 clearing Source keeps its trace and the history stays visible', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await editRow(page, 'Source'); await page.locator('.row-editor input[type=url]').fill('https://example.com/notes'); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    await editRow(page, 'Source'); await page.locator('.row-editor input[type=url]').fill(''); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    await page.mouse.move(0, 0);
    await t.expectText('.card-decided .row:has-text("Source")', ['cleared', 'by Mei', 'was https://example.com/notes']);
    await page.locator('.card-decided .history-toggle').first().click();
    const lines = await page.locator('.card-decided .history-list li').allInnerTexts();
    t.expect(lines.length === 2 && lines[1].includes('https://example.com/notes → none'), 'both edits listed', lines);
  } },
  { name: 'r9-rashid-02 Superseded and Tag as keep history', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await editRow(page, 'Superseded'); await page.locator('.row-editor input').last().fill('PAY-520'); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    await page.locator('.card-superseded > summary').click();
    await t.expectText('.card-superseded .history-list', ['Superseded · Mei', 'none → PAY-520']);
    t.expect(await t.count('.card-superseded .history-list li') === 1, 'one history line');
    await page.locator('.tab', { hasText: 'Original thread' }).click();
    const row = page.locator('.ordered-row', { hasText: '5 feels high given the partner rate limit' });
    await row.locator('select.pick').selectOption('decided');
    await page.locator('.tab', { hasText: 'Working context' }).click();
    const card = page.locator('.card-decided', { hasText: '5 feels high' });
    await card.locator('.history-toggle').click();
    await t.expectText('.card-decided:has-text("5 feels high") .history-list', 'Tag · Mei');
    await t.expectText('.card-decided:has-text("5 feels high") .history-list', 'none → decided');
  } },
  { name: 'r9-rashid-03 a rewritten mirror is called out on the issue', route: '?demo&tamper=1', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.warn-note', 'differs from Flora’s record');
  } },
  { name: 'r9-rashid-04 the register states its chain, verified or broken, and the CSV cover carries it', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await t.expectText('.chain-line', 'Edit history chain verified · 3 decisions · 4 edits'); // round 11: counts the rows shown
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('button', { hasText: 'Download CSV' }).click()]);
    const [cover, header] = fs.readFileSync(await dl.path(), 'utf8').split('\r\n');
    t.expect(cover.includes(' · 3 rows · chain verified · 4 edits · sha256 of the rows below '), 'cover chain', cover);
    t.expect(header.includes('Who,Recorded by,When'), 'Recorded by column', header);
  } },
  { name: 'r9-rashid-05 a broken chain is shown', route: '?demo=focus&tamper=1', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await t.expectText('.chain-line', 'chain broken at RISK-77 record 2');
  } },
  { name: 'r9-aisha-01 a folded Team stays folded after reload', route: '?demo=focus', viewport: PHONE, run: async (page, t) => {
    await page.locator('section.team .team-fold').click();
    t.expect(await t.count('section.team input') === 0, 'folded');
    await page.reload(); await page.waitForSelector('section.team h2');
    t.expect(await t.count('section.team input') === 0, 'still folded after reload', await t.count('section.team input'));
    await page.locator('section.team .team-fold').click();
    t.expect(await t.count('section.team input') === 1, 'unfolds again');
  } },
  { name: 'r9-priyanka-01 keys on My focus: j walks from Changed under you down to Your list, ? lists the keys', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('h1').click(); await page.keyboard.press('?');
    await t.expectText('.kbd-sheet', ['j / k', 'Enter', 'Esc', '?']);
    await page.keyboard.press('j');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('.changed'))), 'first j in Changed under you (round 10)');
    for (let i = 0; i < 12 && !(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('.across')))); i += 1) await page.keyboard.press('j');
    await t.expectText('.kbd-row.cursor', 'PAY-433');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('.across'))), 'j reaches Your list');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('k');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('.reviews, .changed'))), 'k reaches the review lane');
    await page.keyboard.press('Escape');
    t.expect(await t.count('.kbd-sheet') === 0, 'Esc closes the sheet');
  } },
  { name: 'r9-priyanka-02 keys on the issue panel: j moves through cards, Enter reaches a control, Esc closes an editor', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('h1').click();
    await page.keyboard.press('j');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => r.classList.contains('hero')), 'first j on the Next card');
    await page.keyboard.press('j');
    t.expect(await page.locator('.kbd-row.cursor').evaluate((r) => r.classList.contains('card-decided')), 'second j on the decision');
    await page.keyboard.press('Enter');
    t.expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.card-decided'))), 'Enter puts focus inside the card');
    await editRow(page, 'Source');
    t.expect(await t.count('.row-open') === 1, 'editor open');
    await page.keyboard.press('Escape');
    t.expect(await t.count('.row-open') === 0, 'Esc closes it', await t.count('.row-open'));
  } },
];
