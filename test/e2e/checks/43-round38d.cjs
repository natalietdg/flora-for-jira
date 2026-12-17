const openMore = require('../open-more.cjs');
// Round 38d (Flora): Channels calls that throw say so, an empty Save says why, Undo sends once, an unread spec page
// says only its headline, Escape cancels both inline forms on My focus.
const LAPTOP = [1280, 800];
// Stands in for @forge/bridge outside Jira (as in 37-round23), so the live code paths run.
async function fakeBridge(page, context, handlers) {
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (!body.includes('__bridge')) return route.fulfill({ response: res, body });
    const names = [...(/export\s*\{([^}]*)\}\s*;?\s*$/.exec(body)?.[1] ?? '').matchAll(/as\s+(\w+)/g)].map((m) => m[1]);
    const fake = `const handlers = ${handlers};
const fake = { invoke: async (key, payload) => { (window.__calls ??= []).push(key + (payload?.undo ? ':undo' : '')); const h = handlers[key]; return typeof h === 'function' ? h(payload) : (h ?? {}); },
  view: { getContext: async () => (${JSON.stringify(context)}), theme: { enable: async () => {} }, close: async () => {} },
  router: { open: async () => {} }, Modal: class { open() { return Promise.resolve(); } } };
export { ${names.map((n) => `fake as ${n}`).join(', ')} };`;
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fake });
  });
}
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
const calls = (page) => page.evaluate(() => window.__calls ?? []);
const focused = (page) => page.evaluate(() => (document.activeElement?.textContent ?? '').trim().slice(0, 40));
const ADMIN = { siteUrl: 'https://x.atlassian.net', extension: { type: 'jira:adminPage' } };
const FOCUS = { siteUrl: 'https://x.atlassian.net', accountId: 'mei', extension: { type: 'jira:globalPage' } };
const PRD = { siteUrl: 'https://x.atlassian.net', extension: { type: 'confluence:contentBylineItem' } };
const SETTINGS = `{ slack: true, teams: false, signing: false, inbound: null, slackUserId: null }`;
const FOCUS_ANSWER = `{ me: { accountId: 'mei', displayName: 'Mei' }, focus: { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }, candidates: [], across: [], waiting: [], changed: { items: [], cleared: {} }, reviews: { rows: [] } }`;
const focusHandlers = (extra) => `{ myFocus: ${FOCUS_ANSWER}, focus: (p) => ({ focus: p.focus }), concludedWeek: { rows: [] }, teamBlocked: { projects: [], rows: [] }, ${extra} }`;
const prdState = (named, read) => `{ keys: [${Array.from({ length: named }, (_, i) => `'PAY-${400 + i}'`).join(', ')}], read: ${read}, title: 'Since v7 was approved: 1 decision', more: 0,
  counts: [{ kind: 'decision', n: 1, text: '1 decision' }], shown: [{ kind: 'decision', key: 'PAY-400', text: 'One shared retry budget', at: '2026-11-04T10:05:00.000Z', by: 'Arjun', commentId: 'c4' }] }`;

module.exports = [
  { name: 'r38d-02a Channels settings that cannot load say so, not Checking…', route: '?demo=admin', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ADMIN, `{ channelSettings: () => { throw new Error('Jira 503'); } }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.settings');
    await t.expectText('.settings p[aria-live]', 'Could not load · Jira 503');
    await t.expectNoText('.settings', 'Checking…');
  } },
  { name: 'r38d-02b Save and Save Figma token that throw say Not saved on their own lines', route: '?demo=admin', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ADMIN, `{ channelSettings: ${SETTINGS}, channelSet: () => { throw new Error('timed out'); }, figmaTokenSet: () => { throw new Error('timed out'); } }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.settings');
    await t.expectText('.settings p[aria-live]', 'Slack connected');
    await page.getByLabel('Slack incoming webhook').fill('https://hooks.slack.com/services/T/B/x');
    await page.locator('.settings button', { hasText: /^Save$/ }).click();
    await t.expectText('.settings p[aria-live]', 'Not saved · timed out');
    await page.locator('.settings button', { hasText: 'Save Figma token' }).click();
    await t.expectText('.settings h2:text-is("Figma") + p', 'Not saved · timed out'); // the Figma line, under its own heading
    t.expect((await calls(page)).filter((c) => c === 'figmaTokenSet').length === 1, 'Figma save was sent once');
    await page.screenshot({ path: `/private/tmp/claude-501/s/592753407117/scratchpad/flora-r4fix/shots/admin-not-saved-${ctx.theme}.png`, fullPage: true });
  } },
  { name: 'r38d-02c Link on My focus that throws says Not saved', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, FOCUS, focusHandlers(`channelSettings: ${SETTINGS}, pairSlack: () => { throw new Error('Jira 500'); }`));
    await page.goto(themed(ctx, '')); await page.waitForSelector('#panel > *');
    await openMore(page);
    await page.locator('.card.slack input').fill('ABC123');
    await page.locator('.card.slack button', { hasText: /^Link$/ }).click();
    await t.expectText('.card.slack', 'Not saved · Jira 500');
  } },
  { name: 'r38d-02d Channels on My focus that cannot load say so', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, FOCUS, focusHandlers(`channelSettings: () => { throw new Error('Jira 503'); }`));
    await page.goto(themed(ctx, '')); await page.waitForSelector('#panel > *');
    await openMore(page);
    await t.expectText('.card.slack', 'Could not load · Jira 503');
    await t.expectNoText('.card.slack', 'Checking…');
  } },
  { name: 'r38d-02e Unlink me that throws says Not saved', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, FOCUS, focusHandlers(`channelSettings: { slack: true, teams: false, signing: false, inbound: null, slackUserId: 'U1', linked: 'Linked to Slack' }, pairSlack: () => { throw new Error('Jira 500'); }`));
    await page.goto(themed(ctx, '')); await page.waitForSelector('#panel > *');
    await openMore(page);
    await page.locator('.card.slack button', { hasText: 'Unlink me' }).click();
    await t.expectText('.card.slack', 'Not saved · Jira 500');
  } },
  { name: 'r38d-03 Save with every field empty says what to paste and sends nothing', route: '?demo=admin', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, ADMIN, `{ channelSettings: ${SETTINGS} }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.settings');
    await t.expectText('.settings p[aria-live]', 'Slack connected');
    await page.locator('.settings button', { hasText: /^Save$/ }).click();
    await t.expectText('.settings p[aria-live]', 'Nothing to save · paste a webhook or secret first.');
    t.expect(!(await calls(page)).includes('channelSet'), 'no save was sent', await calls(page));
  } },
  { name: 'r38d-04 Undo pressed twice sends one undo', route: '?demo=prd', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, PRD, `{ prdState: ${prdState(3, 3)}, prdStillHolds: (p) => p?.undo ? new Promise((r) => setTimeout(() => r(${prdState(3, 3)}), 400)) : ({ ...${prdState(3, 3)}, counts: [], shown: [], held: { by: 'Mei', at: '2026-12-08T00:00:00.000Z' } }) }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-row');
    await page.locator('.prd button', { hasText: 'Still holds' }).click();
    await page.locator('.prd-confirm button:text-is("Still holds")').click();
    const undo = page.locator('.prd button', { hasText: 'Undo' });
    await undo.click();
    t.expect(await undo.isDisabled(), 'Undo is off while it runs');
    await undo.click({ force: true }).catch(() => {});
    await page.waitForSelector('.prd-row');
    t.expect((await calls(page)).filter((c) => c === 'prdStillHolds:undo').length === 1, 'one undo sent', await calls(page));
  } },
  { name: 'r38d-04b an Undo that fails turns back on', route: '?demo=prd', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, PRD, `{ prdState: ${prdState(3, 3)}, prdStillHolds: (p) => { if (p?.undo) throw new Error('timed out'); return { ...${prdState(3, 3)}, counts: [], shown: [], held: { by: 'Mei', at: '2026-12-08T00:00:00.000Z' } }; } }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-row');
    await page.locator('.prd button', { hasText: 'Still holds' }).click();
    await page.locator('.prd-confirm button:text-is("Still holds")').click();
    const undo = page.locator('.prd button', { hasText: 'Undo' });
    await undo.click();
    await t.expectText('.error-note', 'Not undone · timed out');
    t.expect(await undo.isEnabled(), 'Undo can be pressed again');
  } },
  { name: 'r38d-05a a spec page with nothing read shows the headline alone', route: '?demo=prd&unread', viewport: LAPTOP, run: async (page, t, ctx) => {
    await t.expectText('.prd-headline', 'Flora could not read any of the 3 issues this page names');
    await t.expectNoText('.prd', ['@mention', 'Read 0 of', 'past the first 20']);
    await page.screenshot({ path: `/private/tmp/claude-501/s/592753407117/scratchpad/flora-r4fix/shots/prd-unread-${ctx.theme}.png`, fullPage: true });
  } },
  { name: 'r38d-05b the footer says past the first 20 only when the page names more than 20', route: '?demo=prd', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, PRD, `{ prdState: ${prdState(3, 2)} }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-row');
    await t.expectText('.prd', 'Read 2 of the 3 issues this page names (the rest are not open to you)');
    await t.expectNoText('.prd', 'past the first 20');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await fakeBridge(page, PRD, `{ prdState: ${prdState(25, 20)} }`);
    await page.goto(themed(ctx, '')); await page.waitForSelector('.prd-row');
    await t.expectText('.prd', 'Read 20 of the 25 issues this page names (the rest are past the first 20 or not open to you)');
  } },
  { name: 'r38d-06a Escape cancels the Doesn’t hold form and returns focus to its button', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    const row = page.locator('section.changed .changed-row', { hasText: 'Doesn’t hold' }).first();
    await row.locator('button', { hasText: 'Doesn’t hold' }).click();
    t.expect(await t.count('.replace-form') === 1, 'the form shows');
    await page.keyboard.press('Escape');
    t.expect(await t.count('.replace-form') === 0, 'Escape closes it');
    t.expect(await focused(page) === 'Doesn’t hold', 'focus is back on Doesn’t hold', await focused(page));
  } },
  { name: 'r38d-06b Drop it has a Cancel, and Escape runs it', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    const row = page.locator('section.changed .changed-row', { hasText: 'Add an alert when retries run out' });
    await row.locator('button', { hasText: 'Drop it' }).click();
    await page.screenshot({ path: `/private/tmp/claude-501/s/592753407117/scratchpad/flora-r4fix/shots/drop-reason-${ctx.theme}.png` });
    await row.locator('.drop-reason button', { hasText: 'Cancel' }).click();
    t.expect(await row.locator('.drop-reason').count() === 0, 'Cancel closes the reason form');
    t.expect(await focused(page) === 'Drop it', 'focus is back on Drop it', await focused(page));
    await page.keyboard.press('Enter');
    t.expect(await row.locator('.drop-reason input').count() === 1, 'Enter opens it again');
    await page.keyboard.press('Escape');
    t.expect(await row.locator('.drop-reason').count() === 0, 'Escape closes it');
    t.expect(await focused(page) === 'Drop it', 'focus is back on Drop it', await focused(page));
    t.expect(await t.count('section.changed .changed-row:has-text("Add an alert when retries run out")') === 1, 'the row stays');
  } },
];
