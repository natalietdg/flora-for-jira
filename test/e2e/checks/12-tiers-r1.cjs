// Tier personas, round 1 (codegeist-personas/flora-tiers/free.md, paid.md, power.md), each asserted as fixed.
const DESK = [1280, 800];

module.exports = [
  {
    name: 'free-09 the unconfirmed guess skips the newest status update',
    route: '?demo=unlabelled', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('#panel', 'Hotfix'); // the newest comment is a status update
      await t.expectText('.hero', 'Roll the flag to 10% in production, after PAY-431 lands.');
      await t.expectNoText('.hero', ['Hotfix', 'PR #209 merged']);
    },
  },
  {
    name: 'free-10a Your list header matches its order: "stuck first", not "oldest first"',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.across .section-head', 'stuck first');
      await t.expectNoText('#panel', 'oldest first');
    },
  },
  {
    name: 'free-10b no "Ask Rovo" hint on My focus',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('#panel', 'Your list');
      await t.expectNoText('#panel', 'Ask Rovo');
    },
  },
  {
    name: 'free-11 a Done ticket shows one hero, the Concluded form, not the old Next',
    route: '?demo=done', viewport: DESK,
    run: async (page, t) => {
      t.expect(await t.count('.hero') === 1, 'hero cards (was 2)', await t.count('.hero'));
      await t.expectText('.hero', ['What closed this issue?', 'Step 1 of 4']);
      await t.expectNoText('.hero', 'Roll the flag to 10%');
    },
  },
  {
    name: 'paid-13 My focus can plan Today from the page',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.focus', ['Today', 'not set today', 'Plan today']);
      t.expect(await page.locator('.focus button', { hasText: 'Plan today' }).count() === 1, '"Plan today" is a button');
    },
  },
  {
    name: 'paid-S1 team view lists stuck next steps across projects',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      const text = await t.expectText('.team', ['Team · stuck next steps', 'PAY-433', 'RISK-77', 'LEDG-203']);
      t.expect(/\d+ stuck/.test(text), 'stuck count shown', text.match(/\d+ stuck/)?.[0]);
    },
  },
  {
    name: 'power-05 keyboard: ? shows the keys, j and k move the cursor',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await page.keyboard.press('?');
      await t.expectText('.kbd-hint', 'j k move · Enter open');
      for (let i = 0; i < 12 && !(await page.locator('.kbd-row.cursor').evaluate((r) => Boolean(r.closest('.across'))).catch(() => false)); i += 1) await page.keyboard.press('j'); // round 10: the first j lands on Changed under you
      await page.keyboard.press('j');
      const at = () => page.locator('.across .waiting-row').evaluateAll((rows) => rows.findIndex((r) => r.classList.contains('cursor')));
      t.expect(await at() === 1, 'cursor row after j j', await at());
      await page.keyboard.press('k');
      t.expect(await at() === 0, 'cursor row after k', await at());
    },
  },
  {
    name: 'power-07 an older comment marked Next reads NEXT in Original thread',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await page.click('text=Original thread');
      const row = '.ordered-row:has-text("Proposing we cap at 5 retries")';
      await t.expectText(row, 'Unmarked');
      await page.locator(`${row} select.pick`).selectOption('next');
      await t.expectNoText(row, 'Unmarked');
      await t.expectText(row, 'NEXT');
    },
  },
];
