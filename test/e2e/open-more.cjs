// Round 31 folds Team, the Decision register and Channels under "More in My focus": open it once, never toggle it shut.
module.exports = async (page) => {
  const more = page.locator('details.focus-more');
  if (await more.count() && !(await more.evaluate((d) => d.open))) await more.locator('> summary').click();
};
