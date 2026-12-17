const openDetails = require('../open-details.cjs');
const openMore = require('../open-more.cjs'); // round 38: Your list and reviews fold
// UX pass 2 requirements (OVERLOAD-REQUIREMENTS.md, same as codegeist-personas/flora-overload/ux-requirements.md).
// Only the clauses 10-jun.cjs does not already assert.
const DESK = [1280, 800];

module.exports = [
  {
    name: 'R1 the day plan never opens over the issue (round 31 cut it)',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await page.click('details.more summary');
      t.expect(await t.count('.modal') === 0, 'no modal after unfolding More', await t.count('.modal'));
      t.expect(await t.count('.day-review') === 0, 'no Review focus button', await t.count('.day-review'));
    },
  },
  {
    name: 'R3 the blocker says when it last changed',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      const text = await t.expectText('.hero-before', 'PAY-431: In review · you, as reviewer');
      // Round 13 replaced the per-blocker status age with the issue's waiting age, read as My focus reads it.
      t.expect(/waiting \d+ days?/.test(text), 'hero shows how long the issue has waited, as My focus does', text);
    },
  },
  {
    name: 'R4 a second click folds the open question again',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await page.click('.hero-q');
      await t.expectText('.hero', 'When do we roll to production?');
      await page.click('.hero-q');
      await t.expectNoText('.hero', 'When do we roll to production?');
      await t.expectText('.hero-q', '1 open question ›');
    },
  },
  {
    name: 'R6 Your list: task on line 1, muted age on line 2, blocks-someone rows first',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await openMore(page); // round 38 folds this
      const rows = await page.locator('.across .waiting-row').evaluateAll((els) => els.map((e) => ({
        lozenge: e.querySelector('.lozenge')?.innerText ?? '',
        second: e.querySelector('p.small.muted')?.innerText ?? '',
      })));
      t.expect(rows.length === 6, 'rows in Your list', rows.length);
      const ages = rows.filter((r) => / · waiting \d+ days?$/.test(r.second)).length;
      t.expect(ages === rows.length, 'every row ends its muted line with "waiting N days"', rows.map((r) => r.second));
      const blocks = rows.map((r) => r.lozenge === 'YOUR ISSUE BLOCKS THIS');
      t.expect(blocks[0] && blocks.indexOf(false) > blocks.lastIndexOf(true), '"Your issue blocks this" rows come first', rows.map((r) => r.lozenge));
    },
  },
  {
    name: 'R7 the guess looks unconfirmed until confirmed, then becomes the Next',
    route: '?demo=unlabelled', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.hero', ['POSSIBLE NEXT STEP · UNCONFIRMED', 'Mei · 11 Nov 2026']);
      const dashed = await page.locator('.hero').evaluate((e) => getComputedStyle(e).borderTopStyle);
      t.expect(dashed === 'dashed', 'guess border', dashed);
      await page.click('text=Confirm next step');
      await t.expectNoText('.hero', 'UNCONFIRMED');
      await t.expectText('.hero', ['Roll the flag to 10% in production', 'Mei · 11 Nov 2026']);
      const label = await t.text('.hero-label-row .lozenge');
      t.expect(label.toUpperCase() === 'NEXT', 'hero state', label);
      const solid = await page.locator('.hero').evaluate((e) => getComputedStyle(e).borderTopStyle);
      t.expect(solid !== 'dashed', 'confirmed border', solid);
    },
  },
  {
    name: 'R16 row Edit link appears on hover',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await openDetails(page); // round 38 folds this
      const row = page.locator('.row:visible', { hasText: 'OWNER' }).first();
      const opacity = () => row.locator('.row-edit').evaluate((e) => getComputedStyle(e).opacity);
      const rest = await opacity();
      await row.hover();
      await page.waitForTimeout(250); // let any fade finish
      const hovered = await opacity();
      t.expect(rest === '0' && hovered === '1', 'Edit opacity at rest → on hover', { rest, hovered });
    },
  },
];
