const openDetails = require('../open-details.cjs');
const openMore = require('../open-more.cjs'); // round 38: Your list and reviews fold
// Round 31 (Flora): QA bugs 7–10, 15, 16; personas H1, H2, L2; the design review's measured values.
const LAPTOP = [1280, 800];
const PHONE = [390, 844];
// Stands in for @forge/bridge outside Jira (as in 37-round23), so the live first-visit path runs.
async function fakeBridge(page, context, handlers) {
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (!body.includes('__bridge')) return route.fulfill({ response: res, body });
    const names = [...(/export\s*\{([^}]*)\}\s*;?\s*$/.exec(body)?.[1] ?? '').matchAll(/as\s+(\w+)/g)].map((m) => m[1]);
    const fake = `const handlers = ${handlers};
const fake = { invoke: async (key, payload) => { const h = handlers[key]; return typeof h === 'function' ? h(payload) : (h ?? {}); },
  view: { getContext: async () => (${JSON.stringify(context)}), theme: { enable: async () => {} }, close: async () => {} },
  router: { open: async () => {} }, Modal: class { open() { return Promise.resolve(); } } };
export { ${names.map((n) => `fake as ${n}`).join(', ')} };`;
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fake });
  });
}
const themed = (ctx, route) => `${ctx.base}${route}${ctx.theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
// WCAG contrast of two "rgb(r, g, b)" strings.
const contrast = (a, b) => {
  const lum = (c) => { const [r, g, bl] = c.match(/\d+/g).slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const heights = (page, selector) => page.$$eval(selector, (nodes) => nodes.filter((n) => n.offsetParent !== null).map((n) => ({ text: (n.textContent ?? '').trim().slice(0, 24), h: Math.round(n.getBoundingClientRect().height) })));

module.exports = [
  { name: 'r31-qa07 dark: the primary button reads at 4.5:1 or better', route: '?demo=done', viewport: LAPTOP, themes: ['dark'], run: async (page, t) => {
    const [fg, bg] = await page.locator('.button.primary').first().evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
    t.expect(contrast(fg, bg) >= 4.5, 'primary button contrast ≥ 4.5', Number(contrast(fg, bg).toFixed(2)));
  } },
  { name: 'r31-qa08 at 390 the Concluded Cancel stays hidden with no draft', route: '?demo=done', viewport: PHONE, run: async (page, t) => {
    const shown = await page.$$eval('[hidden]', (nodes) => nodes.filter((n) => getComputedStyle(n).display !== 'none').map((n) => n.textContent));
    t.expect(shown.length === 0, 'every [hidden] control is display:none', shown);
  } },
  { name: 'r31-qa09 row Edit moves focus into the editor and Cancel brings it back', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    await page.locator('.card-decided .row:not(.row-empty) .row-edit').first().focus(); // a filled row: an empty one is hidden until hover
    await page.keyboard.press('Enter');
    t.expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.row-editor'))), 'focus is inside the editor', await page.evaluate(() => document.activeElement?.tagName));
    await page.locator('.row-editor .link', { hasText: 'Cancel' }).first().focus();
    await page.keyboard.press('Enter');
    t.expect(await page.evaluate(() => document.activeElement?.classList.contains('row-edit')), 'focus is back on Edit', await page.evaluate(() => document.activeElement?.className));
  } },
  { name: 'r31-qa10 Confirm next step leaves focus on the page, not BODY', route: '?demo=unlabelled', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('button', { hasText: 'Confirm next step' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    const tag = await page.evaluate(() => (document.activeElement === document.body ? 'BODY' : `${document.activeElement?.tagName}.${document.activeElement?.className}`));
    t.expect(tag !== 'BODY', 'focus lands on a card or heading', tag);
  } },
  { name: 'r31-qa15/16 links, lozenges, the Original decision summary and the write-label box are at least 24 px', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('details.more > summary').click();
    const small = (await heights(page, '.link, .lozenge, .original summary, .write-label, .menu-button')).filter((x) => x.h < 24);
    t.expect(small.length === 0, 'no target under 24 px', small.slice(0, 5));
    t.expect(await t.count('.title .badge') === 0, 'no "N unresolved" badge in the title (design #14)');
  } },
  { name: 'r31-design01 the spec line is a 20px/500 headline with 24px count chips and a Spec said diff', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    const font = await page.locator('.prd-headline').evaluate((h) => `${getComputedStyle(h).fontSize}/${getComputedStyle(h).fontWeight}`);
    t.expect(font === '20px/500', 'headline font', font);
    await t.expectText('.prd-headline', '3 things in Jira changed since v7 was approved'); // round 38: the count leads
    await t.expectText('.prd-counts', ['1 decision against the spec', '1 scope change', '1 slip']);
    const chips = (await heights(page, '.prd-count')).map((c) => c.h);
    t.expect(chips.every((h) => h >= 24), 'count chips ≥ 24 px', chips);
    await t.expectText('.prd-diff del', 'webhook retries have their own budget');
    await t.expectText('.prd .button', 'Still holds');
    t.expect(await t.count('.prd > p.small .nowrap') >= 3, 'footer keys never break at the hyphen (personas L2)', await t.count('.prd > p.small .nowrap'));
  } },
  { name: 'r31-H1 Still holds asks first, keeps the decision against the spec, and can be undone', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.prd .button', { hasText: 'Still holds' }).click();
    await t.expectText('.prd-confirm', 'Count from now for everyone who reads this page?');
    await page.locator('.prd-confirm .button', { hasText: 'Still holds' }).click();
    await t.expectText('.prd-headline', '1 decision still differs from the spec'); // round 38b: dated before the Still holds, so not "changed since"
    await t.expectText('.prd-counts', 'Nothing in Jira changed since you said it still holds');
    await t.expectNoText('.prd', 'nothing changed');
    t.expect(await t.count('.prd-row') === 1, 'the PAY-412 decision row stays', await t.count('.prd-row'));
    await page.locator('.prd-undo .link', { hasText: 'Undo' }).click();
    await t.expectText('.prd-headline', 'since v7 was approved');
  } },
  { name: 'r31-H2 Why this on a slip opens the issue history, not just the issue', route: '?demo=prd', viewport: LAPTOP, run: async (page, t) => {
    const href = await page.locator('.prd-row').nth(2).locator('.row-link').getAttribute('href');
    t.expect(href.includes('changehistory-tabpanel'), 'slip row links to the history tab', href);
    await page.locator('.prd-row').nth(2).locator('.row-link').click();
    await t.expectText('.demo-note', 'at its history');
  } },
  { name: 'r31-design02 the first visit to My focus paints the header, three 40px rows and the wait', route: '?demo=focus', viewport: LAPTOP, run: async (page, t, ctx) => {
    await fakeBridge(page, { siteUrl: 'https://x.atlassian.net', accountId: 'mei', extension: { type: 'jira:globalPage' } }, `{ myFocus: () => new Promise(() => {}), concludedWeek: { rows: [] }, teamBlocked: { projects: [], rows: [] } }`);
    await page.goto(themed(ctx, '?'));
    await page.waitForSelector('.skeleton-row');
    await t.expectText('.title', 'My focus');
    const rows = (await heights(page, '.skeleton-row')).map((r) => r.h);
    t.expect(rows.length === 3 && rows.every((h) => h === 40), 'three 40px skeleton rows', rows);
    await t.expectText('#panel', 'the first visit takes about 10 seconds');
    await t.expectNoText('#panel', 'Reading the discussion');
  } },
  { name: 'r31-design03 only Open and Blocked carry colour; Blocked stays red in dark', route: '?demo', viewport: LAPTOP, run: async (page, t, ctx) => {
    const fills = await page.$$eval('.lozenge:not(.lz-open):not(.lz-blocked)', (n) => [...new Set(n.map((x) => getComputedStyle(x).backgroundColor))]);
    t.expect(fills.length === 1, 'every other lozenge shares one neutral fill', fills);
    const lz = (await heights(page, '.lozenge')).map((x) => x.h);
    t.expect(lz.every((h) => h >= 24), 'lozenges ≥ 24 px', [...new Set(lz)]);
    if (ctx.theme === 'dark') {
      // The issue demo has no live blocker now, so measure a Blocked lozenge placed on the page.
      const blocked = await page.evaluate(() => { const x = document.createElement('span'); x.className = 'lozenge lz-blocked'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c; });
      t.expect(blocked === 'rgb(253, 152, 145)', 'dark Blocked is ADS red #FD9891, not orange', blocked);
    }
  } },
  { name: 'r31-design04/05 Anchor changed leads with its mention; everything under Your list folds', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.changed-row', ['ANCHOR CHANGED', 'Mei was mentioned once']); // lozenges render upper case
    await t.expectNoText('.changed', 'Design changed');
    const more = page.locator('details.focus-more');
    t.expect(!(await more.evaluate((d) => d.open)), 'More in My focus starts folded');
    await t.expectText('details.focus-more > summary', 'Your list, reviews and team'); // round 38: names what it holds
    await t.expectNoText('#panel', 'Plan today');
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    t.expect(height < 1440, 'page height at 1280 (was 1678 on 38a8abe)', height); // 1440: 24px link targets (FB2) add a few px per row
  } },
  { name: 'r31-design10 My focus keeps one order at every width', route: '?demo=focus', viewport: PHONE, run: async (page, t) => {
    const order = await page.$$eval('#panel > section, #panel > details', (n) => n.map((x) => x.className.split(' ').find((c) => ['changed', 'reviews', 'across', 'team', 'focus-more'].includes(c))).filter(Boolean));
    t.expect(JSON.stringify(order) === '["changed","focus-more"]', 'changed, then the fold (round 38)', order);
    const inside = await page.$$eval('details.focus-more > section', (n) => n.map((x) => x.className.split(' ').find((c) => ['reviews', 'across', 'team'].includes(c))).filter(Boolean));
    t.expect(inside[0] === 'across', 'Your list leads inside the fold', inside);
  } },
  { name: 'r31-design13/15/16 hero lozenge, no state menu on the summary; Blocker cleared is neutral; tabs grouped left', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.hero-label-row .lozenge', 'NEXT');
    t.expect(await t.count('.hero-label-row select') === 0, 'no select dressed as a lozenge');
    t.expect(await t.count('.hero-label-row [aria-label="Change state"]') === 0 && await t.count('#panel > :not(.ordered) select.pick') === 0, 'Mark as only in the Original thread tab (round 38)');
    await t.expectText('#panel', 'Blocker cleared');
    await t.expectText('.card-blocked .lz-neutral', 'WAS BLOCKED');
    const [a, b] = await page.$$eval('.tabbar .tab', (n) => n.map((x) => x.getBoundingClientRect()));
    t.expect(b.left - a.right <= 16, 'Original thread sits next to Summary', Math.round(b.left - a.right));
  } },
  { name: 'r31-design17/19 How to start under the hero, one verb, write-label beside Mark as', route: '?demo=unlabelled', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.howto > summary', 'Start a comment with Decided:, Next:, Open: or Blocked: · Show example');
    const above = await page.evaluate(() => { const h = document.querySelector('.howto'); const c = document.querySelector('article.card'); return Boolean(h && c && (h.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)); });
    t.expect(above, 'How to start comes before the first card');
    await t.expectNoText('#panel', 'Tag as');
    t.expect(await t.count('#panel select.pick') === 0, 'no Mark as on summary cards (round 38)');
    await page.locator('.tab', { hasText: 'Original thread' }).click();
    t.expect(await t.count('.foot .write-label') === 0 && await t.count('.card-actions .write-label') > 0, 'write-label sits with Mark as on your own comments, not in the footer');
  } },
  { name: 'r31-design20 the drop targets show only while dragging', route: '?demo', viewport: LAPTOP, run: async (page, t) => {
    await page.locator('.tab', { hasText: 'Original thread' }).click();
    const display = await page.locator('.dropbar').evaluate((b) => getComputedStyle(b).display);
    t.expect(display === 'none', 'drop strip hidden at rest', display);
  } },
  { name: 'r31-design21 settings: labels above fields, Save primary, Disconnect Slack and Teams asks first', route: '?demo=admin', viewport: LAPTOP, run: async (page, t) => {
    await t.expectText('.title', 'Flora settings');
    await t.expectText('.settings', ['Channels', 'Figma', 'Slack incoming webhook', 'Figma personal access token']);
    t.expect(await t.count('.settings-actions .button.primary') === 1, 'Save is the primary button');
    await t.expectNoText('.settings', 'Disconnect all'); // round 38b: it names what it disconnects
    await page.locator('.button', { hasText: 'Disconnect Slack and Teams' }).click();
    await t.expectText('.confirm', ['Remove both webhooks and the signing secret?', 'Disconnect', 'Cancel']);
  } },
  { name: 'r31-design22 the glance drops its filler line', route: '?demo=glance', viewport: [400, 600], run: async (page, t) => {
    await t.expectNoText('#panel', 'The full discussion is in the Flora panel');
  } },
  { name: 'r31-design23 a cleared row leaves a recorded line in its place for 5 s, so the list does not jump', route: '?demo=focus', viewport: LAPTOP, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    const below = () => page.locator('section.across').evaluate((e) => Math.round(e.getBoundingClientRect().top));
    const before = await below();
    await page.locator('section.changed .changed-row', { hasText: 'PAY-405' }).locator('button', { hasText: 'Still holds' }).click();
    await t.expectText('section.changed .changed-done', 'Still holds recorded');
    const during = await below();
    t.expect(before === during, 'Your list does not move while the line shows (was 46 px up)', [before, during]);
    await page.waitForTimeout(5500);
    t.expect(await t.count('section.changed .changed-done') === 0, 'line gone after 5 s', await t.count('section.changed .changed-done'));
  } },
];
