# Smoke list · run on the dev site after every deploy

Three minutes. Each line is pass or fail with a screenshot. Then `forge logs -e development --since 30m` must show no errors.

1. Open an issue with marked states (KAN-9). The panel shows the Next hero, Decided cards and the thread tab; nothing is blank.
2. Click an issue key inside a card. The issue opens in a new tab (Forge router, not a dead link).
3. Open My focus. "Waiting on you" lists rows oldest first; click a row, the issue opens.
4. Place one item in Today by drag or the day picker; reload; it is still there.
5. Open a Done issue without a conclusion. The Concluded form shows; record one; the card replaces the hero and the comment is on the issue in your name.
6. Open an issue the Policy review page names. The Page changed card shows the latest flag with its state and a spoken date; "Still complies" writes the comment.
7. Mark one of your own comments as Decided from the thread. The card appears; the label is in your comment text.
8. `forge logs`: no `error` lines.
