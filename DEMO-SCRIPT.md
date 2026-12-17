# Demo script · Flora · under 5 minutes

Verify the 2026 limit on the Devpost rules page before cutting.

Record on the dev site, on the sample the app creates, so My focus already shows Changed under you. One take per section; cut between them. Screen only, voice over. Admin setup (webhooks, signing secret, the trigger URL) is done before recording and stays off camera. The Slack beat is pre-recorded in Slack and cut in.

## 0:00 Catch the wrong detail (20 s)

Open the PRD page in Confluence. Under the title: "Since v7 was approved: 1 decision against the spec, 1 scope change, 1 slip".
"This spec still says the rollout lands in Sprint 14. Jira moved it to Sprint 15 on Monday, and nobody touched the page."
Open the line, press Why this on the slip: Jira opens on the issue that moved.
"Every line says why. Nothing popped up; the page just stopped pretending."

## 0:20 The thesis, on one row (15 s)

Open My focus. Changed under you is the first block. Hold on the Anchor changed row: "One shared retry budget: max 3 retries · INC-88 · PR #236 changed MAX_RETRIES · 1 earlier · Still holds".
"AI accelerated everything except attention span and context management, and that gap is cognitive overload. Flora tells you what changed under your work since you last looked."
"This decision rests on MAX_RETRIES. Two PRs changed it since, the latest from an incident. Here is the evidence, and one button."

## 0:35 Four rules, no model (35 s)

Point at each row in turn: Needs review, Anchor changed, Page changed, Follow-up quiet.
"A decision on another issue named mine. A PR changed what a decision rests on. A policy page changed. An incident follow-up has had no word from a person for 14 days."
"Every row comes from a rule you can read. Stale Work tools flag what got old. Flora flags what changed, and shows you what."
Press Still holds. The row leaves. Press `j`, `k`, Enter: every row is reachable from the keyboard.

## 1:10 Across the project, without opening anything (40 s)

On another issue in the same project, post a plain comment: "PR #237 sets MAX_RETRIES=4 for the webhook path." Back on My focus, reload: Anchor changed is back, "PAY-431 · PR #237 changed MAX_RETRIES".
"Still holds cleared what I had seen. This is new, and it came from a different ticket."
Run `floraDecided > 0` in Jira search: issues nobody opened are listed.
"The index is written when the comment lands, from a Jira event trigger, not when someone opens the panel."

## 1:50 The decision behind the row (35 s)

Click through to the issue. The panel: Next, "Waiting on PAY-431: In review · you, as reviewer · waiting 14 days", then the Decided card with Because, Not taken and its anchor.
"The holder is the person who must act. While it is in review, that is the reviewer. The age is how long it has waited, not the last bot update."
"A decision names the question it closes, the work it touches and what it rests on. Only then can anything be flagged."

## 2:25 Slack to ticket (35 s, pre-recorded)

In Slack, type `/decided KAN-9 max 3 retries, webhooks share the budget. Because: the partner allows 10 requests a second per key. Not taken: 5 retries.` followed by the Slack message link. Enter.
Cut to Jira: the Decided comment with Because and Not taken. The panel's card links back to the Slack message.
"The decision made in Slack is on the ticket, in your words, with the link back. The search index has it already."

## 3:00 Team and review (30 s)

Scroll My focus. Waiting on your review: PAY-431, named in Reviewers. Team: "PAY · 3 blocked · median stuck N days · top root PAY-431" (N grows by a day each day; 19 on 30 Nov 2026). Unfold the root: its held issues sit under it.
"A manager reads one line per project. The root of the chain, with the person holding it."

## 3:30 The record holds (30 s)

Change the Owner on a decision card; the history count goes up. Unfold Decision register: "Edit history chain verified · 3 decisions · 4 edits". Download CSV; the cover line carries the same check.
"Every edit is kept in app storage Jira users cannot write, hash-chained per issue. If anything changes outside Flora, the register says where."

## 4:00 Rovo (35 s)

Open Rovo chat with the Flora context agent. Ask "What was decided on this issue?"; it answers from the marked states, by whom, and the option not taken.
"Rovo answers from the records. If nothing is marked, it says so."

## 4:35 Close (20 s)

Back to My focus, Changed under you, full screen.
"Five rows at most, each with evidence and one action, and none of it guessed. What goes out is one line per event to the Slack or Teams channel you chose, and what comes in is a signed Slack command."

End card: demo site <demo site URL> · Atlassian Community thread <Community thread URL>.
