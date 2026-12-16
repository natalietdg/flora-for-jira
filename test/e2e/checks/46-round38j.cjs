// Round 38j (Flora): a save that fails says so and puts the control back; a stray rejection still shows a line.
// The fake bridge (as in 45-round38i) rejects some saves outright and answers others with { error }.
const openDetails = require('../open-details.cjs');
const LAPTOP = [1280, 800];
async function fakeBridge(page, context, handlers) {
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (!body.includes('__bridge')) return route.fulfill({ response: res, body });
    const names = [...(/export\s*\{([^}]*)\}\s*;?\s*$/.exec(body)?.[1] ?? '').matchAll(/as\s+(\w+)/g)].map((m) => m[1]);
    const fake = `const handlers = ${handlers};
window.__calls = [];
const fake = { invoke: async (key, payload) => { window.__calls.push(key); const h = handlers[key]; return typeof h === 'function' ? h(payload) : (h ?? {}); },
  view: { getContext: async () => (${JSON.stringify(context)}), theme: { enable: async () => {} }, close: async () => {} },
  router: { open: async () => {} }, Modal: class { open() { return Promise.resolve(); } } };
export { ${names.map((n) => `fake as ${n}`).join(', ')} };`;
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fake });
  });
}
const ISSUE = { siteUrl: 'https://x.atlassian.net', accountId: 'nat', extension: { type: 'jira:issuePanel', issue: { key: 'KAN-3' } } };
const C = (id, minute, markdown, who = ['Arjun', 'arjun']) => ({ id, author: who[0], authorId: who[1], authorType: 'atlassian', created: `2026-11-30T10:${String(minute).padStart(2, '0')}:00.000Z`, markdown, mentions: [] });
// Arjun's decision rests on MAX_RETRIES, and a later comment changes it: the Anchor changed box with Still holds shows.
const COMMENTS = [C('q1', 1, '**Open:** how many payout retries?'), C('d1', 2, '**Decided:** max 3 payout retries'), C('c3', 5, 'bumped MAX_RETRIES to 5 in the worker')];
const DEAD = 'An earlier save on KAN-3 didn’t finish · try again in 27 s';
const handlers = `{
  discussion: ${JSON.stringify({ comments: COMMENTS, overlay: { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, anchors: { d1: { items: ['MAX_RETRIES'], by: 'Natalie', at: '2026-11-30T10:03:00.000Z' } }, stillHolds: {}, supersededBy: {}, history: {} },
    me: { accountId: 'nat', displayName: 'Natalie', timeZone: null }, summary: 'Payout retries', project: 'KAN', status: null, links: [], blockers: [], blockedSince: null,
    focus: { date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }, policyFlags: [], ledger: { records: [], chain: { ok: true, records: 0, brokenAt: null }, differs: false } })},
  related: { issues: [], pages: [] }, anchorsElsewhere: { hits: {} },
  tag: () => { throw new Error('There was an error invoking the function - Jira 500 saving the panel’s picks on KAN-3'); },
  settle: () => { throw new Error('There was an error invoking the function - Function timed out'); },
  own: { error: ${JSON.stringify(DEAD)} },
  stillHolds: { error: 'Someone else is saving KAN-3 · try again' },
}`;
const alertText = async (page) => (await page.locator('[role=alert]').allInnerTexts()).join(' | ');
const open = async (page, ctx) => {
  await fakeBridge(page, ISSUE, handlers);
  await page.goto(`${ctx.base}${ctx.theme === 'dark' ? '?theme=dark' : ''}`);
  await page.waitForSelector('.card-decided');
};

module.exports = [
  { name: 'r38j-01 Mark as that fails: the error shows and the select goes back to its saved value', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    await page.getByRole('button', { name: 'Read the thread →' }).click();
    const pickOf = () => page.locator('.ordered-row', { hasText: 'bumped MAX_RETRIES' }).locator('select.pick').first(); // Arjun's unmarked comment
    const before = await pickOf().inputValue();
    await pickOf().selectOption('decided');
    await page.waitForSelector('[role=alert]');
    t.expect((await alertText(page)).includes('Jira 500 saving the panel’s picks on KAN-3'), 'the save error is on screen', await alertText(page));
    t.expect(await pickOf().inputValue() === before, 'Mark as is back to its saved value', await pickOf().inputValue());
    t.expect(await page.evaluate(() => window.__calls.includes('tag')), 'the save was attempted');
  } },
  { name: 'r38j-01 row Save that fails (Owner, dead lock): the error names the wait and Owner stays unset', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    await openDetails(page);
    await page.locator('.card-decided .row-add button', { hasText: 'owner' }).first().click(); // empty Owner opens from the Add line
    const pick = page.locator('.card-decided .row-editor select').first();
    const options = await pick.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    await pick.selectOption(options[0]);
    await page.locator('.card-decided .row-editor .button.primary').first().click();
    await page.waitForSelector('[role=alert]');
    t.expect((await alertText(page)).includes(DEAD), 'the dead-lock line is on screen', await alertText(page));
    const owned = await page.locator('.card-decided .row').filter({ has: page.locator('.row-tag', { hasText: 'Owner' }) }).count();
    t.expect(owned === 0 && await page.locator('.card-decided .row-add button', { hasText: 'owner' }).count() === 1, 'Owner is still unset, offered on the Add line', owned);
  } },
  { name: 'r38j-01 Link as answer / Answers Save that rejects: the error shows, nothing is linked', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    const link = page.getByRole('button', { name: 'Link as answer' });
    if (await link.count()) await link.first().click();
    else { // no suggestion: the Answers row on the open question does the same save
      await openDetails(page);
      const row = page.locator('.card-open .row').filter({ has: page.locator('.row-tag', { hasText: 'Answers' }) }).first();
      await row.locator('.row-edit').click();
      const pick = page.locator('.card-open .row-editor select').first();
      await pick.selectOption('d1');
      await page.locator('.card-open .row-editor .button.primary').first().click();
    }
    await page.waitForSelector('[role=alert]');
    t.expect((await alertText(page)).includes('Not saved · Function timed out'), 'the failed call reads as not saved', await alertText(page));
    t.expect(await page.evaluate(() => window.__calls.includes('settle')), 'the save was attempted');
    t.expect(await page.locator('.card-open').count() > 0, 'the question is still open');
  } },
  { name: 'r38j-01 Still holds that fails: the error shows and the anchor box stays', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    await page.locator('.anchor-hit .button.write', { hasText: 'Still holds' }).first().click();
    await page.waitForSelector('[role=alert]');
    t.expect((await alertText(page)).includes('Someone else is saving KAN-3 · try again'), 'the live-lock line is on screen', await alertText(page));
    t.expect(await page.locator('.anchor-hit').count() > 0, 'the Anchor changed box is still there');
  } },
  { name: 'r38j-01 a rejection nobody caught still shows a line, not a page error', route: '', viewport: LAPTOP, run: async (page, t, ctx) => {
    await open(page, ctx);
    await page.evaluate(() => { void Promise.reject(new Error('stray')); });
    await page.waitForSelector('[role=alert]');
    t.expect((await alertText(page)).includes('Something went wrong'), 'the last-resort line is on screen', await alertText(page));
  } },
  { name: 'r38j-03 the Anchor changed line keeps another issue’s key whole at 288 px', route: '?demo', viewport: [288, 800], run: async (page, t) => {
    const keys = await page.evaluate(() => [...document.querySelectorAll('.anchor-hit p a.key, .anchor-hit p .nowrap')].map((k) => ({ text: k.textContent, lines: k.getClientRects().length })));
    t.expect(keys.every((k) => k.lines === 1), 'every key in an Anchor changed line sits on one line', keys);
    const flat = await page.evaluate(() => [...document.querySelectorAll('.anchor-hit p')].filter((p) => /[A-Z][A-Z0-9]+-\d+/.test([...p.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(''))).length);
    t.expect(flat === 0, 'no key left as bare text in an Anchor changed line', flat);
  } },
];
