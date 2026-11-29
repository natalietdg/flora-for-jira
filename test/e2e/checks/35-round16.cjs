// Round 16 · D: the PRD line on a Confluence page.
const SIDEBAR = [420, 700];
module.exports = [
  { name: 'r16-D the PRD popup says what changed since the approved version, decisions first, with one action', route: '?demo=prd', viewport: SIDEBAR, run: async (page, t) => {
    await t.expectText('.prd', ['Since v7 was approved: 1 decision (1 against the spec), 1 scope change, 1 slip', 'DECIDED', 'PAY-412', 'max 3 retries with exponential backoff, and webhook retries share it · spec v7 said "webhook retries have their own budget"', 'SCOPE', 'Added: Retry report for finance', 'SLIPPED', 'Moved from Sprint 14 to Sprint 15', 'Read 3 of the 3 issues this page names']);
    t.expect(await t.count('.prd-row a.row-link:text-is("Why this")') === 3, 'every row says why', await t.count('.prd-row a.row-link'));
    await page.locator('.prd button:text-is("Still holds")').click();
    await t.expectText('.prd', 'Since you confirmed it: nothing changed');
  } },
];
