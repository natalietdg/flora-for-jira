// Cross-flow checks: every route at every viewport, light and dark.
const ROUTES = ['?demo', '?demo=focus', '?demo=unlabelled', '?demo=done', '?demo=concluded'];
const VIEWPORTS = [[1280, 800], [390, 844], [844, 390]];
const checks = [];
for (const route of ROUTES) for (const viewport of VIEWPORTS) {
  checks.push({
    name: `cross-01 no sideways scroll, no modal on open, one red row per list ${route}`, route, viewport,
    run: async (page, t, ctx) => {
      await page.waitForTimeout(300);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      t.expect(width === ctx.width, `scrollWidth equals viewport ${ctx.width}`, width);
      t.expect(await t.count('.modal-backdrop') === 0, 'no modal on open', await t.count('.modal-backdrop'));
      const reds = await page.evaluate(() => [...document.querySelectorAll('section')].map((s) => s.querySelectorAll(':scope > .waiting-row.first').length));
      t.expect(reds.every((n) => n <= 1), 'at most one red row in each list', reds);
    },
  });
  if (viewport[0] < 600 || viewport[1] < 500) checks.push({
    name: `cross-02 tap targets at least 32px ${route}`, route, viewport,
    run: async (page, t) => {
      const small = await page.evaluate(() => [...document.querySelectorAll('#panel button, #panel a, #panel select, #panel input, #panel summary')]
        .filter((x) => { const r = x.getBoundingClientRect(); return r.width && r.height && getComputedStyle(x).visibility !== 'hidden' && r.height < 32; })
        .map((x) => (x.textContent ?? '').trim().slice(0, 24) || x.tagName));
      t.expect(small.length === 0, 'controls under 32px', small);
    },
  });
}
for (const route of ['?demo', '?demo=unlabelled']) for (const viewport of [[1280, 800], [390, 844]]) checks.push({
  name: `cross-03 a Decided decision then the hero lead under the tabs and do not move after load ${route}`, route, viewport,
  run: async (page, t) => {
    const top = () => page.evaluate(() => Math.round(document.querySelector('.hero').getBoundingClientRect().top + scrollY));
    const first = await top();
    await page.waitForTimeout(1200);
    const later = await top();
    t.expect(first === later, 'hero top unchanged 1.2s after load', [first, later]);
    const lead = await page.evaluate(() => Math.round((document.querySelector('#panel > .decisions') ?? document.querySelector('.hero')).getBoundingClientRect().top + scrollY));
    t.expect(lead <= 160, 'the decision, or the hero when there is none, within the first 160px', lead);
    const before = await page.evaluate(() => { const h = document.querySelector('.hero'); let n = h.previousElementSibling; const names = []; while (n) { names.push(n.className); n = n.previousElementSibling; } return names; });
    t.expect(before.every((c) => /crumbs|title|tabbar|decisions/.test(c)), 'only the crumbs, title, tabs and the decision above the hero', before);
    if (before.includes('decisions')) t.expect(before[0] === 'decisions', 'the hero sits directly under the decision', before);
  },
});
// Round 38: only Changed under you is open; Your list, reviews and team fold under it. Both start above the fold,
// on a phone too (round 38b tightened the phone rows), and the fold's summary shows whole.
const wanted = ['Changed under you', 'Your list, reviews and team'];
for (const viewport of [[1280, 800], [390, 844]]) checks.push({
  name: 'cross-04 My focus sections keep their order and stay above the fold', route: '?demo=focus', viewport,
  run: async (page, t, ctx) => {
    const tops = await page.evaluate(() => [...document.querySelectorAll('#panel > section, #panel > details')].map((s) => [s.querySelector('h2, summary')?.textContent?.split(' · ')[0] ?? s.className, Math.round(s.getBoundingClientRect().top)]).sort((a, b) => a[1] - b[1]));
    const seen = tops.map(([name]) => wanted.find((w) => name.startsWith(w))).filter(Boolean).filter((w, i, all) => all.indexOf(w) === i);
    t.expect(JSON.stringify(seen.slice(0, wanted.length)) === JSON.stringify(wanted), 'section order by position', tops);
    const below = tops.filter(([name, top]) => wanted.some((w) => name.startsWith(w)) && top >= ctx.height);
    t.expect(below.length === 0, 'these headings above the fold', tops.filter(([name]) => wanted.some((w) => name.startsWith(w))));
    const summary = await page.locator('details.focus-more > summary').evaluate((x) => Math.round(x.getBoundingClientRect().bottom));
    t.expect(summary <= ctx.height, 'the fold summary shows whole on first load', [summary, ctx.height]);
  },
});
module.exports = checks;
