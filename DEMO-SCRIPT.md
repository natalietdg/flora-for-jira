# Demo script · Petal for Jira · under 5 minutes

Verify the 2026 limit on the Devpost rules page before cutting.

Record on the dev site, on the sample issue the app creates, with one Decided already marked so the first screen is full. One take per section; cut between them. Screen only, voice over. Admin setup (webhooks, signing secret, the trigger URL) is done before recording and stays off camera. The Slack beat is pre-recorded in Slack and cut in.

## 0:00 The problem (10 s)

Open the sample issue, scroll the forty comments fast.
"Somewhere in here is the decision, a question nobody answered, a blocker, and the next step. Back from a week off, you read all of it."

## 0:10 The ticket, read as states (30 s)

Click Discussion as states. The Decided card is already there. Point at each block in order.
"The same comments, read as context for the next action. Next, and what it waits on, from a Jira link. The decision, with the question it settled and why it won. What is still open. The affected work, with owners."
"Nothing here is guessed. A state is a label a person wrote. A dependency is a Jira link."

## 0:40 Slack to ticket (40 s, pre-recorded)

In Slack, type `/decided KAN-9 max 3 retries, webhooks share the budget. Because: the partner allows 10 requests a second per key. Not taken: 5 retries.` Enter. Slack shows the one-line reply in the channel.
Cut to Jira, the comment list: the Decided comment with Because and Not taken, last line "Recorded from Slack by …". Open the panel: the Decided card with "Made in slack.com".
"The decision made in Slack is on the ticket, in your words, in your name, with the link back."
Optional, 10 s if time allows: an unlinked user's command answers with a code; typing it under My focus → Channels and pressing Link records the held decision. "Nobody is matched by name."

## 1:20 Marking (30 s)

Open the Original thread tab. Drag an unmarked comment onto Decided. The why form appears; type one line in Because, one in Not taken. Save.
"Marking is one drag. Decided asks why, and the why goes into the comment itself, so it survives without the app."
Back on Working context: the new Decided card, with Because and Ruled out.

## 1:50 Settles and touches, one page (40 s)

On the Decided card, pick the question it answers. The open question leaves Still unresolved; the card shows Settles.
Tick PAY-431 under Touches. In Affected work, PAY-431 shows Needs review with the decision quoted.
Tick the linked Confluence page under Touches. Open the page in another tab: a footer comment names the decision and who picked it.
"A decision names the question it closes and the work it touches. Only then is anything flagged. If that work is a policy page, the page is told once, and Policy review lists it there."

## 2:30 Needs review (30 s)

Click Ask Mei and Arjun. The comment is prefilled; edit a word; Post. Open PAY-431 in another tab: the comment is there with three mentions and the decision quoted.
Back: click Unaffected on PAY-440, type a reason, save. The flag becomes a green line with the reason.

## 3:00 Rovo (40 s)

Open Rovo chat. Ask "What was decided on this issue?"; it answers from the marked states, by whom, and the option not taken.
Paste a Slack message: "decided on PAY-412: max 3 retries, webhooks share the budget. Not taken: 5 retries." with a Slack permalink. Rovo shows the comment it will post; confirm. The Decided card appears with the source link.
"Rovo answers from the records. If nothing is marked, it says so."

## 3:40 Focus (30 s)

Reload on a new day (or clear the focus date in the demo). The start-of-day modal: "3 items in your focus for today". Click Review; drag one item from Tomorrow to Today; Done. The compact Today row sits at the top. Open Jira's navigation, My focus: the same list across issues.
"Your focus is yours. Placed by hand, asked about once a day, and you can turn the question off."

## 4:10 Close (25 s)

Back to Working context, full screen.
"Nothing is inferred. What goes out is one line per event to the Slack or Teams channel you chose, and what comes in is a signed Slack command. The context for the next action is there when you arrive, and the thread is still one tab away."

End card: demo site <demo site URL> · Atlassian Community thread <Community thread URL>.
