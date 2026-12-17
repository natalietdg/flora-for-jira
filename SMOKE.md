# Smoke list · run on the dev site after every deploy

Three minutes. Each line is pass or fail with a screenshot. Then `forge logs -e development --since 30m` must show no errors.

1. Open an issue with marked states (KAN-9). The panel shows the Decided cards under Carry this forward, then the Next hero, and the thread tab; nothing is blank.
2. Click an issue key inside a card. The issue opens in a new tab (Forge router, not a dead link).
3. Open My focus and unfold "Your list, reviews and team". "Your list" puts stuck work first; click a row, the issue opens.
4. On My focus, only Changed under you is open; Your list, reviews, Team, the register and Channels sit under "Your list, reviews and team", folded.
5. Open a Done issue without a conclusion. The Concluded form shows; record one; the card replaces the hero and the comment is on the issue in your name.
6. Open an issue the Policy review page names. The Page changed card shows the latest flag with its state and a spoken date; "Still holds" writes the comment.
7. Mark one of your own comments as Decided from the thread. The card appears; the comment text is unchanged unless "Also write the label into my comment" is ticked.
8. On a Decided card, Edit Anchors, add `MAX_RETRIES`. Comment "PR https://github.com/acme/payouts/pull/231 sets MAX_RETRIES=5" on the issue, reopen the panel: the card shows "Anchor changed · PR #231 changed MAX_RETRIES"; Still holds clears it.
9. On an older Decided, Edit Superseded, pick the later decision. The old card folds to "Superseded by KEY · date"; `floraDecided` counts one less in JQL.
10. On an issue a decision touches, add an unrelated plain comment. "Needs review" stays. Mark a comment there Done: it clears.
11. Open My focus: "Changed under you" shows at most five rows, each with evidence and a clear button; clear one, reload, it stays gone. The page loads without 429s in `forge logs`.
12. My focus: the team view opens with the root blocker row and its held issues folded; "Waiting on your review" lists any issue where you are a named reviewer. Drop a follow-up: it asks why.
13. Register: set From and To, Download CSV; the file is named with the period and its first line carries the range, generated time, you, row count and SHA-256. Reload: the range is still set.
14. Index on write (round 9): on an issue nobody has opened since the deploy, add a comment `**Decided:** smoke test`. Without opening it, JQL `floraDecision ~ "smoke"` finds it within a minute; `forge logs` shows `onIssueEvent` with no error.
15. Index after Slack: `/decided KEY-1 smoke from slack <paste a Slack message link>` on an unopened issue. JQL `floraDecided > 0` finds it; the panel's Source opens the message, not the channel.
16. Fresh sample: on an empty issue press Create sample issue. My focus shows "Anchor changed · PR #236 changed MAX_RETRIES · 1 earlier" and "Needs review" for the sample without opening it first.
17. Project-wide anchor: with `MAX_RETRIES` anchored on a Decided, comment `hotfix sets max_retries=5` on another issue in the same project. My focus shows Anchor changed naming that issue. Settles whether Jira's `comment ~ "MAX_RETRIES"` text search matches the underscore token.
18. Holder: on an issue In review with a Reviewers field naming you, the blocked issue's "Waiting on" reads "<KEY>: <status> · you, as reviewer" over "waiting N days", and the team root row reads "you, as reviewer · in review N days" (from the changelog, unchanged by a new comment). Your own In-review ticket with someone else as reviewer is NOT in "Waiting on your review".
19. Ledger: edit Source twice, then clear it. The card shows "cleared … by you" and "History · 3 edits". Register shows "Edit history chain verified". PUT the `petal-overlay` property by REST as a non-app user with a changed history: the panel shows "differs from Flora's record".
20. Jira Free + Slack (Aisha): repeat 3, 11, 14 and 15 on a Free site; nothing asks for a Premium field.
21. Cross-issue alert text: with a teammate's account, comment `PR #236 sets MAX_RETRIES=4` on another issue in the same project (no security level) that shares an anchor with your Decided. The @mention on the decision's issue reads "· <OTHER-KEY> · PR #236 changed MAX_RETRIES.", not "another issue changed". Then set an issue security level you are outside of on that issue and repeat with a new comment after Still holds: it reads "another issue changed MAX_RETRIES" and names no key, person or PR. If the owner is inside the security level and it still reads "another issue", the app's `permissions/check` call is refused (401/403) on this site.
22. `forge logs`: no `error` lines.
