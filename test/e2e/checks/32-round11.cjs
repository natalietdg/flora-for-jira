// Round 11 (live dev site, 2026-11-21) fixes, light and dark.
const LAPTOP = [1280, 800];
const SIDEBAR = [360, 640]; // the glance opens in Jira's right sidebar
module.exports = [
  { name: 'r11-05 the glance opens a compact view, not a second panel', route: '?demo=glance', viewport: SIDEBAR, run: async (page, t) => {
    await t.expectText('.glance-view', ['NEXT STEP', 'Roll the flag to 10% in production', 'BLOCKED BY', 'PAY-431 · Webhook retries · In review', '1 open question · 1 decided', 'Flora panel']);
    t.expect(await t.count('.card-decided, .hero, section.across, details.register') === 0, 'no panel cards in the glance', await t.count('.card-decided, .hero, section.across, details.register'));
  } },
  { name: 'r11-03 Your list and Team say the same blocker line', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('section.across .waiting-row:has(> .focus-top > b.key:text-is("PAY-412"))', 'BLOCKED BY PAY-431');
    await page.locator('section.team .root-row button').first().click();
    await t.expectText('section.team .waiting-row:has(> .focus-top > b.key:text-is("PAY-418"))', 'blocked by PAY-412 · root PAY-431');
  } },
  { name: 'r11-04 the register chain line counts the decisions its header counts', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    const head = await t.text('details.register > summary');
    const line = await t.expectText('.chain-line', 'decisions');
    t.expect(head.endsWith('· 3') && line.includes('· 3 decisions ·'), 'header and chain line agree', [head, line]);
  } },
  { name: 'r11-06 Channels names the Slack workspace, never a member ID', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.card.slack', 'Linked to Slack · paymentsteam.slack.com');
    await t.expectNoText('.card.slack', ['Linked as', 'U02ABCDEF']);
  } },
];
