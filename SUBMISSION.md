# Flora

Track key decisions and the changes under them, in Jira and on the Confluence page that specs the work.

A decision made in a thread, in Slack or on another ticket lands on the ticket as Decided. When the work under it changes, Flora says so once, with the source one click away: a PR changed the config key the decision rests on, an issue joined the scope, a sprint slipped. It shows up on the issue, in My focus, and as one line under the PRD's title, "Since v7 was approved: 1 decision, 1 scope change, 1 slip". A decision that names the words it replaces ("Spec said: 100-user pilot") reads "spec v7 said \"100-user pilot\"", checked against the approved version, never guessed. Every line says why. Nothing pops up; ignore it and it waits.

Codegeist 2026 · "Build with context. Ship with confidence." · Software Teams track · bonus: Rovo agent, Rovo MCP · built on Forge.

Sections follow the standard Devpost shape (Inspiration, What it does, How we built it, Challenges, Accomplishments, What we learned, What's next). The Codegeist 2026 rules page on Devpost returned 403 to a fetch on 2026-11-16, so check its required fields and word limits before pasting.

## Summary

Flora delivers the result where people already work. A PR that changes the config key a decision rests on puts one Jira comment on that ticket, @mentioning the decision's owner (never the person who made the change), and no second one until the owner presses Still holds. The issue glance shows the next step and what it waits on without opening anything. When stuck work changes, and once on Monday, the paired Slack or Teams channel gets one line for each project someone saved under Team: how many are stuck, for how long and the issue holding most of them, with who must act.

The same findings sit in **Changed under you** at the top of My focus: a decision another team made that names your issue, a PR that changed the config key your decision rests on, a policy page that changed, an incident follow-up gone quiet. Each row shows its evidence and the action that clears it. Code, tickets and Slack threads now move faster than anyone can re-read them; every rule here is one a person can read, and no model is involved.

## Inspiration

The complaints on Atlassian Community, Hacker News and Reddit are not "the thread is too long". They are "which version is where". The decision was made in Slack and never reached the ticket. A hotfix changed the number a decision was built on and nobody told its owner. The ticket moved and nobody told the dependent work. Atlassian's own mention-search request took twelve years and 993 votes to land (Atlassian issue tracker); finding who said what is not a solved problem.

AI tools made writing code and comments cheap. Reading them did not get cheaper. Summaries help you catch up on one thread, but they cannot tell you which of your past decisions just stopped being true.

## What it does

**Changed under you** is the top of My focus. Four rules, each with evidence and one action:

- Needs review: a decision on another issue names yours as affected. Mark unaffected.
- Anchor changed: a decision names what it rests on (a file path, config key or flag), and a later comment names it, on the same issue or anywhere in the project. "PR #231 changed MAX_RETRIES", "INC-88 · PR #236 changed MAX_RETRIES". Still holds.
- Page changed: Policy review merged a page that names your issue. Still complies.
- Follow-up quiet: an Incident or Bug Next with no comment from a person for 14 days. Drop it, with a reason.

Apps like Stale Work for Jira flag work because 7, 14 or 30 days passed. Flora flags it because something it depends on changed, and names the change.

Three outcomes reach people without opening a page: the anchor rule posts a Jira @mention to the decision owner, the issue glance carries the next step, and a digest posts the team view's stuck lines to Slack or Teams when they change.

The rest supports that lane. Decided cards carry owner, because, the question settled, what was ruled out, anchors and touches. Waiting on your review lists issues that name you as Reviewer or Approver. The team view leads with the root of each blocked-by chain and the person who must act. Slack `/decided KAN-9 ...` lands on the ticket in the sender's name.

## How we built it

Forge, on Jira Cloud. A Custom UI issue panel, a My focus global page and a channels admin page, vanilla TypeScript. A resolver reads comments, links and the changelog through the Jira REST API as the user.

Index on write: a Jira event trigger (`avi:jira:commented:issue`, `avi:jira:updated:issue`) refreshes the searchable `flora-states` property when a comment lands, and a Slack `/decided` refreshes it too. The same trigger checks the new comment against the anchored decisions on its issue and on up to 50 other issues the index marks as anchored (`floraAnchored > 0`), and says when it read fewer than exist. It posts the @mention claimed with `FAIL_IF_EXISTS` in Forge storage, keyed on the decision and its Still holds date, so the owner hears once until they act. A `jira:issueGlance` reads its status from the index, and a daily `scheduledTrigger` posts the digest through the webhooks already paired, only when its signature (projects, counts, roots) changes, plus a Monday recap. JQL such as `floraDecided > 0` and `floraTouches = "PAY-431"` works on issues nobody opened.

States, tags, owners, touches and anchors live in one issue property, so they stay after uninstall. Every edit to Source, Owner, Affects, Anchors, Answers, Tag as and Superseded is kept in Forge app storage, which Jira users cannot write, hash-chained per issue; the issue property keeps the last 20 as a mirror.

One Slack-signed web trigger takes `/decided`. A Rovo agent with three actions (issue states, record a decision, my focus) is also exposed over Rovo MCP.

## Challenges

Holding the line on nothing inferred. Two shortcuts were built and removed: reading "after PAY-431" in a sentence as a dependency, and flagging dependents by the newest decision. A wrong flag is worse than none; people stop reading the lane.

Anchor matching had to be strict enough to trust. Whole tokens, case-insensitive, exact text or a `*` glob, so `MAX_RETRIES` never matches `MAX_RETRIES_WEBHOOK`. A PR reference needs the word PR or a pull-request URL.

The first build only refreshed the index when someone opened the issue, so a Slack decision on an unopened issue was invisible to search. The event trigger fixed it.

Holder and age. "Updated" moves on any bot, so ages are time in status from the changelog, and while an issue is in review the reviewer is the one named as holding it.

## Accomplishments

Every row in Changed under you can be checked in Jira itself: the decision, the comment that named the anchor, the PR link, the page version.

A brand-new site shows the lane in one click. The sample seeds an anchor and a later "PR #231 sets MAX_RETRIES=5" comment, so Anchor changed and Needs review appear on the judge's own My focus.

The edit history is tamper-evident. The register shows "Edit history chain verified · N records" or where it broke, and the CSV cover line carries the same check.

Keyboard everywhere: `j` and `k` through every row and card, Enter, Esc, `?` for the key sheet.

## What we learned

People do not want structure they have to maintain. Because, Settles and Not taken stayed because the next person asks exactly those three questions. Anchors stayed because they turn a decision from a record into something that can raise its hand.

Attention is the scarce resource. A lane that shows five rows, each with one action, does more than a summary of everything.

## What's next

PRs waiting on your review are built: Flora reads the pull requests Jira links to your issues through the Teamwork Graph and lists the ones where you are a reviewer who has not answered. The two graph scopes make the next deploy a major version, so the dev site shows PR rows once a site admin accepts it. Then Changed under you inside the Rovo Slack app.

## What is real today

Built and deployed to the dev site:

- Changed under you: Needs review, Anchor changed (on the issue and across the project), Page changed, Follow-up quiet, each with evidence and one clearing action.
- Anchor changed as a Jira @mention to the decision owner, one per decision until Still holds. The issue glance with the next step. A Slack and Teams digest of the stuck lines when they change, plus a Monday recap. (On the branch; they reach the dev site with the next deploy.)
- Index on write through Jira event triggers and Slack `/decided`; JQL on unopened issues.
- Issue panel: Next with the holder and time in status, Decided with owner, because, settles, ruled out, anchors and touches, Still unresolved, Affected work.
- Waiting on your review from Reviewer and Approver fields, and from PRs linked through the Teamwork Graph (live on the dev site with the pending major version). Team view by blocked-by root with per-project lines.
- Edit history in Forge storage, hash-chained, with a verified line on the register and the CSV.
- Slack `/decided` with signature check, self-paired identity and the message link as source; one line per event out to Slack and Teams webhooks.
- Fresh-site sample that shows Anchor changed and Needs review at once.
- Rovo agent with three actions, also over Rovo MCP. A vitest suite and a headless suite.

Planned:

- Changed under you in the Rovo Slack app.

## One family

Policy review, the sister entry in the Business Teams track, is pull requests for the Confluence pages people are bound by. Both apps hold the same rule: a state is placed by a person, nothing is inferred, and every state carries a receipt. A page change in Policy review shows up in Flora as Page changed; a Jira decision writes to the page it touches. One Slack app serves both.

## Links

- Price: TBD (Natalie) · placeholder, no price is decided yet; the Marketplace listing needs one
- Video: <video URL>
- Demo site, no Jira needed: <demo site URL>
- Atlassian Community thread: <Community thread URL>
- Source: https://github.com/natalietdg/petal-for-jira
- Sister entry: https://github.com/natalietdg/policy-review
