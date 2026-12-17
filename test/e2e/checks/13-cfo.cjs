// CFO persona, Flora findings only (codegeist-personas/overload2/cfo.md). She ran on a phone.
const openMore = require('../open-more.cjs');
const PHONE = [390, 844];

module.exports = [
  {
    name: 'cfo-15 the finance row says what blocks it and how long, on a phone',
    route: '?demo=focus', viewport: PHONE,
    run: async (page, t) => {
      await openMore(page); // round 38 folds this
      const text = await t.expectText('.across .waiting-row:has-text("PAY-418")', ['Blocked by PAY-412, which is yours', 'Payout report for finance']);
      t.expect(/waiting \d+ days?/.test(text), 'age shown', text.match(/waiting \d+ days?/)?.[0]);
    },
  },
  {
    name: 'cfo-17 team rows no longer wait on a Done issue (LEDG-203 is blocked by RISK-77)',
    route: '?demo=focus', viewport: PHONE,
    run: async (page, t) => {
      await openMore(page);
      await t.expectText('.team .waiting-row:has-text("LEDG-203")', 'blocked by RISK-77');
      await t.expectNoText('.team', 'blocked by PAY-398');
    },
  },
  {
    name: 'cfo-i3 the team project filter survives a reload',
    route: '?demo=focus', viewport: PHONE,
    run: async (page, t) => {
      await openMore(page);
      await page.locator('.team-projects input').fill('LEDG RISK');
      await page.click('.team-form button:has-text("Show")');
      await page.reload();
      await page.waitForSelector('#panel > *');
      await openMore(page); // round 38: Team stays folded even when saved
      const kept = await page.locator('.team-projects input').inputValue();
      t.expect(kept === 'LEDG RISK', 'projects box after reload', kept);
      await t.expectText('.team', ['2 stuck', 'RISK-77', 'LEDG-203']);
      await t.expectNoText('.team', 'PAY-433');
    },
  },
];
