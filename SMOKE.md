# Smoke list · run on the dev site after every deploy

Three minutes. Each line is pass or fail with a screenshot. Then `forge logs -e development --since 30m` must show no errors.

1. Open an issue with marked states (KAN-9). The panel shows the Next hero, Decided cards and the thread tab; nothing is blank.
2. Click an issue key inside a card. The issue opens in a new tab (Forge router, not a dead link).
3. Open My focus. "Waiting on you" lists rows oldest first; click a row, the issue opens.
4. Place one item in Today by drag or the day picker; reload; it is still there.
5. Open a Done issue without a conclusion. The Concluded form shows; record one; the card replaces the hero and the comment is on the issue in your name.
6. Open an issue the Policy review page names. The Page changed card shows the latest flag with its state and a spoken date; "Still complies" writes the comment.
7. Mark one of your own comments as Decided from the thread. The card appears; the comment text is unchanged unless "Also write the label into my comment" is ticked.
8. On a Decided card, Edit Anchors, add `MAX_RETRIES`. Comment "PR https://github.com/acme/payouts/pull/231 sets MAX_RETRIES=5" on the issue, reopen the panel: the card shows "Needs review · PR #231 changed MAX_RETRIES"; Still holds clears it.
9. On an older Decided, Edit Superseded, pick the later decision. The old card folds to "Superseded by KEY · date"; `floraDecided` counts one less in JQL.
10. On an issue a decision touches, add an unrelated plain comment. "Needs review" stays. Mark a comment there Done: it clears.
11. Open My focus: "Changed under you" shows at most five rows, each with evidence and a clear button; clear one, reload, it stays gone. The page loads without 429s in `forge logs`.
12. My focus: the team view opens with the root blocker row and its held issues folded; "Waiting on your review" lists any issue where you are a named reviewer. Drop a follow-up: it asks why.
13. Register: set From and To, Download CSV; the file is named with the period and its first line carries the range, generated time, you, row count and SHA-256. Reload: the range is still set.
14. `forge logs`: no `error` lines.
