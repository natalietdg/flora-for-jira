const openDetails = require('../open-details.cjs');
// The anti-switch batch: Daniel (overload2/lead), Wei Jie (techlead/weijie), Rashid (overload2/auditor).
const openMore = require('../open-more.cjs');
const fs = require('fs');
const D = [1280, 800];
module.exports = [
  { name: 'daniel-01 the root blocker leads the team view and folds its chain', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await t.expectText('section.team .root-row', ['PAY-431', 'you, as reviewer · in review', 'days · holding PAY-412, PAY-433, PAY-418']);
    const first = await page.locator('section.team a.waiting-row').first().getAttribute('class');
    t.expect(first.includes('root-row'), 'first team row is the root', first);
    t.expect(await t.count('section.team .chain-row') === 0, 'chain folded');
    await page.locator('section.team .root-row button', { hasText: 'Show 3' }).click();
    t.expect(await t.count('section.team .chain-row') === 3, 'chain unfolded', await t.count('section.team .chain-row'));
  } },
  { name: 'daniel-02 once team projects are saved, Team comes before Your list inside the fold', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('section.team input').fill('PAY RISK LEDG'); await page.locator('section.team button', { hasText: /^Show$/ }).click();
    await page.reload(); await page.waitForSelector('details.focus-more'); await openMore(page); // round 38: Team folds even when saved
    const [team, list] = await page.evaluate(() => ['section.team h2', 'section.across h2'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    t.expect(team < list, 'Team above Your list', [team, list]);
  } },
  { name: 'daniel-03 Waiting on your review lists what a lead must review', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page); // round 38 folds this
    await t.expectText('section.reviews', ['Waiting on your review', 'PAY-431', 'Webhook retries', 'Arjun', 'named in Reviewers']);
    await t.expectText('section.reviews .changed-row', 'waiting');
  } },
  { name: 'daniel-04 Changed under you stays first and compact', route: '?demo=focus', viewport: D, run: async (page, t) => {
    // Round 31 (design #9): two lines per row, what and its action, then the evidence.
    const lines = await page.locator('section.changed .changed-row').evaluateAll((rows) => rows.map((r) => [r.querySelector('.focus-top'), r.querySelector('p.small')].map((p) => Math.round(p.getBoundingClientRect().height))));
    t.expect(lines.every(([top, evidence]) => top <= 32 && evidence <= 24), 'one top line and one evidence line per row at 1280', lines); // 24: an evidence link is a 24px target (FB2)
  } },
  { name: 'weijie-05 Drop it asks for a reason and keeps it', route: '?demo=focus', viewport: D, run: async (page, t) => {
    const row = page.locator('section.changed .changed-row', { hasText: 'PAY-377' });
    await row.locator('button', { hasText: 'Drop it' }).click();
    await row.locator('button', { hasText: 'Drop' }).click();
    await t.expectText('.demo-note', 'Say why, in one line');
    await row.locator('.drop-reason input').fill('Alert shipped in PAY-380');
    await row.locator('button', { hasText: 'Drop' }).click();
    t.expect(await page.locator('section.changed .changed-row', { hasText: 'PAY-377' }).count() === 0, 'row dropped');
  } },
  { name: 'rashid-01 a Source edit keeps who, when, old and new, shown on hover', route: '?demo', viewport: D, run: async (page, t) => {
    await openDetails(page); // round 38 folds this
    await t.expectText('.card-decided .row:has-text("Source")', 'added 4 Nov 2026 by Arjun');
    await page.locator('.card-decided').first().hover();
    await page.locator('.card-decided .row', { hasText: 'Source' }).locator('.row-edit').click();
    await page.locator('.row-editor input[type=url]').fill('https://example.com/meeting-notes'); await page.locator('.row-editor button', { hasText: 'Save' }).click();
    const title = await page.locator('.card-decided .row:has-text("Source") a.row-link').getAttribute('title');
    t.expect(title.includes('Source · Mei') && title.includes('p1793786700000100 → https://example.com/meeting-notes'), 'tooltip history', title);
  } },
  { name: 'rashid-02 the register CSV names its period and opens with a cover line and hash', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await page.locator('.register-filters input[type=date]').first().fill('2026-11-01');
    await page.locator('.register-filters input[type=date]').nth(1).fill('2026-11-30');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('button', { hasText: 'Download CSV' }).click()]);
    t.expect(dl.suggestedFilename() === 'flora-decisions_2026-11-01_to_2026-11-30.csv', 'file name', dl.suggestedFilename());
    const [cover, header, ...rows] = fs.readFileSync(await dl.path(), 'utf8').replace(/^\ufeff/, '').split('\r\n'); // the BOM is for Excel, not part of the cover
    t.expect(/^# Flora decision register · range 2026-11-01 to 2026-11-30 · generated \S+ · by Mei · 3 rows · chain verified · 4 edits · sha256 of the rows below [0-9a-f]{64}$/.test(cover), 'cover line', cover);
    t.expect(header.startsWith('Issue,Issue type,') && rows.length === 3, 'header and rows', [header, rows.length]);
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update([header, ...rows].join('\r\n')).digest('hex');
    t.expect(cover.endsWith(hash), 'hash matches the rows', hash.slice(0, 12));
  } },
  { name: 'rashid-03 the register filter survives a reload and says so', route: '?demo=focus', viewport: D, run: async (page, t) => {
    await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    await page.locator('.register-filters select').selectOption('PAY');
    await page.reload(); await page.waitForSelector('section.across', { state: 'attached' }); await openMore(page);
    await page.locator('details.register > summary').click(); await page.waitForSelector('.register-row');
    t.expect(await page.locator('.register-filters select').inputValue() === 'PAY', 'project after reload', await page.locator('.register-filters select').inputValue());
    await t.expectText('details.register', 'Kept from your last visit · PAY');
  } },
  { name: 'rashid-04 the demo Slack source is dated with its decision', route: '?demo', viewport: D, run: async (page, t) => {
    const href = await page.locator('.card-decided .row:has-text("Source") a.row-link').getAttribute('href');
    const ts = Number(/\/p(\d{10})/.exec(href)[1]) * 1000;
    t.expect(new Date(ts).toISOString().startsWith('2026-11-04'), 'Slack link date', new Date(ts).toISOString());
  } },
];
