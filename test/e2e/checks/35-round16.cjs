// Round 16 · D: the PRD line on a Confluence page.
const SIDEBAR = [420, 700];
module.exports = [
  { name: 'r16-D the PRD popup says what changed since the approved version, decisions first, with one action', route: '?demo=prd', viewport: SIDEBAR, run: async (page, t) => {
    await t.expectText('.prd', ['Since v7 was approved', '1 decision against the spec', '1 scope change', '1 slip', 'DECIDED', 'PAY-412', 'Spec v7 said: webhook retries have their own budget', 'SCOPE', 'Added: Retry report for finance', 'SLIPPED', 'Moved from Sprint 14 to Sprint 15', 'Read 3 of the 3 issues this page names']);
    t.expect(await t.count('.prd-row a.row-link:text-is("Why this")') === 3, 'every row says why', await t.count('.prd-row a.row-link'));
    await page.locator('.prd button:text-is("Mark spec reviewed")').click(); // round 31: renamed from Still holds, asks first
    await page.locator('.prd-confirm button:text-is("Reset")').click();
    await t.expectText('.prd-headline', 'Since you confirmed it');
  } },
];
