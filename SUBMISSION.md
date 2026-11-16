# Petal for Jira

A Jira thread read as Decided, Next, Waiting on. Every state placed by a person.

Codegeist 2026 · Software Teams track · bonus: Rovo agent, Rovo MCP · built on Forge.

Sections follow the standard Devpost shape (Inspiration, What it does, How we built it, Challenges, Accomplishments, What we learned, What's next). The Codegeist 2026 rules page on Devpost returned 403 to a fetch on 2026-11-16, so check its required fields and word limits before pasting.

## Summary

Petal for Jira reads an issue's comments as Decided, Next and Waiting on. Nothing is inferred: a state is a label a person wrote, or a reader's tag on another comment. A Decided carries owner, because, settles, ruled out and touches. Slack /decided lands on the ticket. My focus shows what is yours today and what waits on you.

## Inspiration

Somewhere in forty comments is the decision, the question nobody answered, the blocker and the next step. Back from a week off, you read all of it.

The complaints on Atlassian Community, Hacker News and Reddit are not "the thread is too long". They are "which version is where". The decision was made in Slack and never reached the ticket. The ticket was updated and nobody told the dependent work. Atlassian's own mention-search request took twelve years and 993 votes to land (Atlassian issue tracker); finding who said what is not a solved problem.

Carrying a decision from the channel to the ticket, and from the ticket to the work it changes, is glue work nobody owns. Petal makes the ticket hold it, in the words of the person who decided.

## What it does

Next: the latest step, its owner, and what it waits on, from a Jira link. Decided: owner, because, the question it settles, what was ruled out, the issues and pages it touches. Affected work: an issue a decision touches, last updated before it, shows Needs review with the decision quoted; answer Unaffected with a reason, or Ask the owners.

Slack `/decided KAN-9 ...`, with Because and Not taken, lands on the ticket as a Decided comment in the sender's name.

When Policy review merges a page naming the issue, a Page changed card asks Still complies or Something changes.

My focus has Today, Tomorrow and Later lanes, and Waiting on you: every issue where a person's words or a Jira link wait on you, ranked by age, cleared when the blocker clears. Done issues carry Concluded: what was done, result, impact, in the person's name.

## How we built it

Forge, on Jira Cloud. A Custom UI issue panel, a My focus global page and a channels admin page, vanilla TypeScript. A resolver reads comments and links through the Jira REST API as the user.

A state label goes into the author's own comment. Tags, settles, owners, touches, reviews and sources go into one issue property, so they stay with the issue after uninstall. A touched Confluence page gets a footer comment and a property the Policy review board reads; Policy review's merge writes an issue property the panel shows as the Page changed card. Forge storage holds only focus lanes, channel webhooks and Slack pairings.

One Slack-signed web trigger takes `/decided`. A Rovo agent with three actions (issue states, record a decision, my focus) is also exposed over Rovo MCP. The Waiting on you lane and Concluded read the same comments and links; no model is involved.

## Challenges

Holding the line on nothing inferred. Two shortcuts were built and removed: reading "after PAY-431" in a sentence as a dependency, and flagging dependents by the newest decision. A wrong Decided is worse than none; people stop checking the thread. A dependency is a Jira issue link, and a dependent is flagged only after someone picks it as touched.

The start-of-day prompt was itself the unbidden UI people complain about. It opens only when there is something to review and has an off switch.

Identity. Nothing is matched by name or email. A sender pairs their own Slack member ID once, or types `/decided` and gets a code; the command waits fifteen minutes for the link.

Waiting on you with no AI: "waits on you" has to come from a person's words or a Jira link, ranked by age, and leave the lane the moment the blocker clears.

## Accomplishments

Everything the panel claims can be checked in Jira's own comment list, not in the panel. The Decided comment from Slack, with Because and Not taken in the text and "Recorded from Slack by" as its last line. The Ask comment on a touched issue, quoting the decision and mentioning the decision owner, the recorder and the issue owner. The footer comment on a touched Confluence page naming the decision and who picked it. The Still complies comment after a page changed, in the presser's name.

Rovo answers "what was decided here" from the same records. If nothing is marked, it says so.

The panel is useful on a thread with zero labels. It shows the latest comment from each person with Mark as and Tag as beside it, and the first label costs one drag.

## What we learned

People do not want structure they have to maintain. Every field the app asked for had to earn its place by being read later. Because, Settles and Ruled out stayed because the next person asks exactly those three questions. Everything that could be inferred for the reader's convenience was cut, because a guessed state teaches people to ignore the panel.

The second lesson is the one Policy review grew from. The same rule, a state placed by a person with a receipt, applies to the page people are bound by as much as to the ticket. Petal is the software-team expression; Policy review is the business-team one.

## What's next

Pull requests from Jira dev-status and feature flags shown as affected work, under the same evidence rule. The focus list, including Waiting on you, inside the Rovo Slack app. Concluded summaries surfaced on the My focus page for the week just finished.

## What is real today

Built and deployed to the dev site:

- Issue panel: Next, Decided with owner, because, settles, ruled out and touches, Still unresolved, Affected work with Needs review, Unaffected and Ask.
- Marking by drag or Mark as on your own comments; Tag as on anyone else's; nothing in a comment body edited by the app.
- Slack `/decided` with signature check and self-paired identity; one line per event out to Slack and Teams webhooks.
- Page changed card from Policy review with Still complies and Something changes; the card reads scheduled, published and cancelled.
- A touched Confluence page gets a footer comment and a property the Policy review board reads.
- My focus: Today, Tomorrow, Later lanes, the start-of-day prompt with an off switch, the My focus page in Jira's navigation.
- Waiting on you lane in My focus: every issue where a person's words or a Jira link wait on you, ranked by age, cleared when the blocker clears, no AI.
- Concluded on Done: what was done, the result, the impact, in the person's name.
- Rovo agent with three actions, also over Rovo MCP. 32 tests over the state logic, channels and the sample thread.

Planned:

- Pull requests and feature flags as affected work.
- The focus list in the Rovo Slack app.
- Concluded summaries on the My focus page.

## One family

Policy review, the sister entry in the Business Teams track, is pull requests for the Confluence pages people are bound by. Both apps hold the same rule: a state is placed by a person, nothing is inferred, and every state carries a receipt. A decision in Jira writes to the page it touches; a page change writes to the Jira work it names. One Slack app serves both.

## Links

- Video: <video URL>
- Demo site, no Jira needed: <demo site URL>
- Atlassian Community thread: <Community thread URL>
- Source: https://github.com/natalietdg/petal-for-jira
- Sister entry: https://github.com/natalietdg/policy-review
