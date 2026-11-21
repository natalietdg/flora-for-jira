// Jun's overload findings (codegeist-personas/flora-overload/jun.md, jun-answers.md), each asserted as fixed.
const DESK = [1280, 800];
const PHONE = [390, 844];
const heroTop = (page) => page.locator('.hero').evaluate((e) => Math.round(e.getBoundingClientRect().top + scrollY));
const openReviewFocus = async (page) => {
  await page.click('details.more summary');
  await page.click('.day-review');
  await page.waitForFunction(() => document.activeElement?.closest('.modal')); // focus moves into the dialog
};

module.exports = [
  {
    name: 'jun-03 Esc closes Review focus',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await openReviewFocus(page);
      t.expect(await t.count('.modal') === 1, 'Review focus open', await t.count('.modal'));
      await page.keyboard.press('Escape');
      t.expect(await t.count('.modal') === 0, 'no modal after Escape', await t.count('.modal'));
    },
  },
  {
    name: 'jun-04 Review focus never says "carried from Tomorrow"',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await openReviewFocus(page);
      await t.expectText('.modal', ['TODAY', 'TOMORROW', 'LATER']);
      await t.expectNoText('.modal', ['carried from', 'Carried from']);
    },
  },
  {
    name: 'jun-07 hero keeps its place after Review focus closes',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      const before = await heroTop(page);
      await openReviewFocus(page);
      await page.keyboard.press('Escape');
      const after = await heroTop(page);
      t.expect(before === after, 'hero top unchanged', { before, after });
    },
  },
  {
    name: 'jun-08 the next action shows at most 3 times on the ticket',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      const seen = (await t.text('#panel')).split('Roll the flag to 10%').length - 1;
      t.expect(seen >= 1 && seen <= 3, '"Roll the flag to 10%" occurrences (was 5)', seen);
    },
  },
  {
    name: 'jun-09 runbook card sits folded below the decisions, not second',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      const rest = await t.expectNoText('#panel', 'PAGE CHANGE APPROVED');
      t.expect(rest.indexOf('Carry this forward') < rest.indexOf('More on this issue'), 'decisions come before "More on this issue"', rest.indexOf('More on this issue'));
      await page.click('details.more summary');
      await t.expectText('details.more', 'PAGE CHANGE APPROVED · PUBLISHES DECEMBER 1, 2026');
    },
  },
  {
    name: 'jun-10 PAY-431 in WAITING ON is a link to the blocker',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.hero-before', ['WAITING ON', 'PAY-431: In review · you, as reviewer']);
      const href = await page.locator('.hero-before a', { hasText: 'PAY-431' }).getAttribute('href');
      t.expect(href === '/browse/PAY-431', 'PAY-431 href', href);
    },
  },
  {
    name: 'jun-11 open question unfolds in place, no scroll',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await page.click('.hero-q');
      await t.expectText('.hero', 'When do we roll to production? · Sam');
      const y = await page.evaluate(() => scrollY);
      t.expect(y === 0, 'scrollY after unfolding (was 738)', y);
    },
  },
  {
    name: 'jun-12 unresolved badge is quiet, not red',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.badge', '1 UNRESOLVED');
      const [r, g] = (await page.locator('.badge').evaluate((e) => getComputedStyle(e).color)).match(/\d+/g).map(Number);
      t.expect(!(r > 150 && g < 100), 'badge text colour is not red (was rgb(174,46,36))', [r, g]);
    },
  },
  {
    name: 'jun-14 Your list lozenges say the task, not the source',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.across', ['YOUR ISSUE BLOCKS THIS', 'LINK TO QUESTION']);
      await t.expectNoText('.across', ['JIRA LINK', 'SLACK DECISION', 'BLOCKER IS YOURS']);
    },
  },
  {
    name: 'jun-16 "yours" names the issue, not a person',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.across .waiting-row:has-text("PAY-418")', 'Blocked by PAY-412, which is yours');
    },
  },
  {
    name: 'jun-17 My focus agrees with the ticket (PAY-412 waits on PAY-431, rate-limit numbers on PAY-405)',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.across .waiting-row:has-text("Roll the flag")', ['BLOCKED BY PAY-431', 'PAY-412']); // round 11: the blocker line Team uses
      await t.expectText('.across .waiting-row:has-text("rate-limit numbers")', 'PAY-405');
      await t.expectNoText('.across .waiting-row:has-text("PAY-420")', 'rate-limit');
    },
  },
  {
    name: 'jun-18 blocked card says its blocker is done',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('#panel', 'Blocker done');
      await t.expectText('.card:has-text("We need the idempotency keys first.")', ['BLOCKED', 'PAY-398 · Done']);
    },
  },
  {
    name: 'jun-19 unlabelled ticket opens on a possible next step, tip below it',
    route: '?demo=unlabelled', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.hero', ['POSSIBLE NEXT STEP · UNCONFIRMED', 'Roll the flag to 10% in production', 'Confirm next step']);
      const text = await t.text('#panel');
      t.expect(text.indexOf('HOW TO START') > text.indexOf('Confirm next step'), 'HOW TO START comes after the guess', text.indexOf('HOW TO START'));
    },
  },
  {
    name: 'jun-20 reload keeps scroll and the unfolded question',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await page.click('.hero-q');
      await page.evaluate(() => scrollTo(0, 300));
      await page.waitForTimeout(500); // scroll is saved on a short debounce
      await page.reload();
      await page.waitForSelector('#panel > *');
      await page.waitForTimeout(200);
      const y = await page.evaluate(() => scrollY);
      t.expect(Math.abs(y - 300) <= 2, 'scrollY after reload (was 673 → 628)', y);
      await t.expectText('.hero', 'When do we roll to production? · Sam');
    },
  },
  {
    name: 'jun-21 no Edit links visible at rest',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      const shown = await page.evaluate(() => [...document.querySelectorAll('button, a')]
        .filter((e) => e.innerText.trim() === 'Edit' && e.getClientRects().length && getComputedStyle(e).opacity !== '0').length);
      t.expect(shown === 0, 'visible Edit links (was 8)', shown);
    },
  },
  {
    name: 'jun-22 ticket keys stay on one line at 390',
    route: '?demo', viewport: PHONE,
    run: async (page, t) => {
      const wrapped = await page.evaluate(() => [...document.querySelectorAll('.key')]
        .filter((e) => e.getClientRects().length > 1).map((e) => e.innerText));
      t.expect(wrapped.length === 0, 'keys broken across lines (was "PAY-" / "412")', wrapped);
    },
  },
  {
    name: 'jun-23 planning today on My focus unfolds one board, no second modal',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await page.click('text=Plan today');
      t.expect(await t.count('.modal') === 0, 'no modal', await t.count('.modal'));
      const boards = await page.locator('h2, h3', { hasText: 'Your focus' }).count();
      t.expect(boards === 1, '"Your focus" boards on screen (was 2)', boards);
      await t.expectText('.focus', ['TODAY', 'TOMORROW', 'LATER']);
    },
  },
];
