// Round 31 folds Team, the register and Channels, round 38 Your list and reviews too, under one fold: open it once, never toggle it shut.
module.exports = async (page) => {
  const more = page.locator('details.focus-more');
  if (await more.count() && !(await more.evaluate((d) => d.open))) await more.locator('> summary').click();
};
