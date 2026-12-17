// Round 38 folds a decision card's rows past Why under Details: open every one, never toggle one shut.
// One at a time, since a repaint can replace the cards between clicks.
module.exports = async (page) => {
  const closed = page.locator('details.decision-details:not([open]) > summary');
  for (let i = 0; i < 10 && await closed.count(); i += 1) await closed.first().click();
};
