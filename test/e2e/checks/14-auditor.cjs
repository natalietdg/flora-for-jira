const openDetails = require('../open-details.cjs');
// Auditor persona, Flora findings only (codegeist-personas/overload2/auditor.md, first round).
const openMore = require('../open-more.cjs');
const fs = require('fs');
const DESK = [1280, 800];

module.exports = [
  {
    name: 'auditor-14 the Decided card shows who and why at rest, not taken and source under Details',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await t.expectText('.card:has-text("One shared retry budget")', ['DECIDED', 'Arjun · 4 Nov 2026', 'WHY']);
      await t.expectNoText('.card:has-text("One shared retry budget")', ['NOT TAKEN', 'SOURCE']); // round 38: folded
      await openDetails(page);
      await t.expectText('.card:has-text("One shared retry budget")', ['NOT TAKEN', 'SOURCE', 'paymentsteam.slack.com ↗']);
    },
  },
  {
    name: 'auditor-19 Original thread keeps each comment state and who tagged it',
    route: '?demo', viewport: DESK,
    run: async (page, t) => {
      await page.click('text=Original thread');
      await t.expectText('.ordered-row:has-text("When do we roll to production?")', ['OPEN', 'tagged by Arjun']);
      await t.expectText('.ordered-row:has-text("Not taken: 5 retries")', ['Arjun', 'DECIDED', 'Because:']);
    },
  },
  {
    name: 'auditor-20 Decision register exports decisions as a CSV with who, when, why and source',
    route: '?demo=focus', viewport: DESK,
    run: async (page, t) => {
      await openMore(page);
      await page.click('details.register summary');
      await page.waitForSelector('details.register button:has-text("Download CSV")'); // rows are read on first open
      await t.expectText('details.register', ['Decision register · 3', 'Download CSV']);
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('details.register button:has-text("Download CSV")')]);
      const csv = fs.readFileSync(await file.path(), 'utf8');
      const header = csv.split('\n').find((l) => l.startsWith('Issue,')) ?? '';
      t.expect(['Issue', 'Who', 'When', 'Because', 'Not taken', 'Source'].every((c) => header.includes(c)), 'CSV header', header);
      t.expect(csv.includes('PAY-412') && csv.includes('Arjun'), 'CSV carries the PAY-412 decision by Arjun', csv.split('\n').length - 1 + ' data lines');
    },
  },
];
