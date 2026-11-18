# Flora

A Jira thread read as Decided, Next, Waiting on. Every state placed by a person, and Slack decisions land on the ticket.

Forge app for Jira Cloud. Working draft for Codegeist 2026, Software Teams track. The entry text is in `SUBMISSION.md`, the video plan in `DEMO-SCRIPT.md`, and `BUILD-PLAN.md` holds the decisions this was built from, the prior art checked on the Marketplace, what people complain about, and what is left out on purpose.

- Demo site: <demo site URL>
- Atlassian Community thread: <Community thread URL>
- Judging in ten minutes, with exact Rovo prompts: [JUDGES.md](JUDGES.md)

## What is in the panel

Open an issue and the Flora panel shows the context for the next action. The original thread is one tab away, unchanged. The panel leads with the Next card, the Decided cards and Still unresolved. The day row, the page change, Affected work and Delivery sit folded under **More on this issue**.

- **Waiting on you.** The first thing on My focus: every issue where a person's words or a Jira link wait on you, a Next or question you own, a Blocked comment naming your issue, an "is blocked by" link to your issue, a Slack decision in your name not yet settled, oldest first, gone the moment it clears. No suggestions; every row traces to a comment or a link a person made.
- **Concluded.** When an issue is Done and nobody has said why, the panel asks for what was done, the result and the impact, and writes one comment in your name. The card then replaces the Next hero, and My focus lists the week's conclusions.
- **Your focus.** Today, Tomorrow, Later lanes, placed by drag or a day picker, yours alone, across issues. On the first open of a new day a modal asks: review the list, or continue. One click turns the prompt off. A "My focus" page in Jira's navigation shows the same list.
- **Next.** The latest Next comment, who owns it, the question it answers, and "Waiting on PAY-431: In review · Arjun" when Jira says this issue is blocked.
- **Carry this forward.** Each Decided: owner and recorder kept apart, Because, Settles, Ruled out, the issues and pages it touches, where it was made (a Slack or meeting link), the original wording.
- **Still unresolved.** Open questions with any later step that came after them, and blockers with the issue they name.
- **Affected work.** Issues linked in Jira or named in stated comments, with status and owner. An issue a decision touches shows "Needs review" until it answers: an explicit Unaffected against that decision, or its own Decided or Done, dated after the decision, that names it (the decision's issue key or a link to its comment). Jira's "updated" moves on any comment, label or bot, and an unrelated Done says nothing about this decision, so neither clears the flag. The card quotes the decision and offers and two actions: Unaffected (with a reason) or Ask the decision owner, the recorder and the issue owner in one editable comment.
- **Page changed.** When Policy review merges a page that names this issue, the card shows the page, its new version and who merged it. Still complies records a comment on the issue in your name and a footer comment on the page.
- **Original thread.** Chronological, nothing hidden. Drag a comment onto a state to mark it (your own) or tag it (anyone else's). Mark as Decided asks why.
- **Mark as leaves your words alone.** Marking your own comment stores the state beside it, in the issue property, the same way a tag does; the comment is not edited. Tick "Also write the label into my comment" at the foot of the panel to put `**Decided:**` into the text instead, so it survives an uninstall. Labels you type yourself keep working.
- **Anchors.** A Decided can name what it rests on: a file path (`services/payouts/retry/*`), a config key (`MAX_RETRIES`), a flag or an endpoint. A later comment on the issue that names an anchor turns the card to "Needs review · PR #231 changed MAX_RETRIES", with the PR or commit link from that comment as evidence; "Still holds" clears it up to that date. Matching is whole tokens only (`MAX_RETRIES` does not match `MAX_RETRIES_WEBHOOK`), exact text or a `*` glob, and a PR reference needs the word PR or a pull-request URL. Forge has no supported read of the Jira development panel (the `dev-status` API is private, and `devinfo` reads only data an app wrote itself), so the evidence is a comment that names the anchor: paste the PR or commit link, or let a GitHub or Bitbucket automation comment on merge.
- **Superseded by.** A Decided can point to the decision that replaced it, on the same issue or another key. The old card folds to "Superseded by PAY-520 · date" and leaves Carry this forward, the register, the JQL index and Rovo's answers.
- **Changed under you.** At the top of My focus, at most five rows, each with its evidence and one button that clears it: a decision elsewhere that touches your issue (Mark unaffected), an anchor a later comment changed (Still holds), a page change you have not answered (Still complies), and an Incident or Bug, or a Task linked to an incident, whose Next has had no comment from a person for 14 days (bots and apps do not count). Drop it asks for a one-line reason and keeps it. The rest are counted, not listed.
- **Waiting on your review.** On My focus, the open issues where you are named in a Reviewer or Approver field, or assigned while the status says review, oldest first.
- **Team chains.** The issue at the root of a "blocked by" chain leads the team view with its owner, status age and what it holds ("PAY-431 · Arjun · in review 14 days · holding PAY-412, PAY-433, PAY-418"); the held issues fold under it.
- **Decision register.** On My focus, every Decided in your projects with issue type, who, when, Because, Not taken, the question it settles, its source and the edit history of Source, Owner and Affects. Filter by project and date (kept across reloads), then Download CSV: the file name carries the period, and the first line states the range, when it was generated, by whom, the row count and the SHA-256 of the rows below it.
- **Edit history.** Source, Owner and Affects keep every change (who, when, old, new) in the issue property; hover the row to read it.
- **Unmarked thread.** When nothing is marked yet, the latest comment from each person, with Mark as and Tag as visible.

No state is set without a person. A state is the bold label the author wrote (`**Decided:** …`), or a tag a reader put on someone else's comment. A decision is linked to its question by a pick. A dependency is a Jira issue link. A decision marks an affected issue "needs review" only when someone picked that issue as touched. Rovo answers from the same records and never invents a state.

Two suggestions are read from wording, and both are labelled and wait for a press:
- **Possible next step · unconfirmed.** On a thread with no Next, the latest comment that is not a question, a status report ("merged", "deployed"…), a blocker ("blocked", "On KEY-1,", "we need … first") or a decision. Nothing is marked until someone presses Confirm next step.
- **Looks like a decision · Mark.** On an unmarked comment containing "decided", "agreed", "we'll go with", "let's go with", "Because:" or "Not taken:". Nothing is marked until someone presses the chip.

## Install

```
nvm use 22
npm install && npm --prefix static/panel install
npm test                                   # vitest: states, staleness, register, channels, sample thread
npm run check                              # typecheck, vitest, build, then the headless suite (test/e2e, one check per reviewed finding); run before every commit
npm run build                              # builds the panel into static/panel/dist
forge register "Flora" --accept-terms   # once, rewrites app.id in manifest.yml
forge lint && forge deploy && forge install      # Jira, your dev site
```

On an issue with no comments the panel offers "Create a sample issue in this project": a forty-comment thread so the first screen is full.

Demo without Jira: `cd static/panel && npx vite preview` then `/?demo`, `/?demo=unlabelled`, `/?demo=focus`.

## Scopes

From `manifest.yml`:

| Scope | Used for |
| --- | --- |
| `read:jira-work`, `write:jira-work` | reading comments and links; writing labels, comments and the issue property |
| `read:jira-user` | who is looking (`/rest/api/3/myself`) |
| `storage:app` | focus lanes, channel webhooks, Slack pairings |
| `read:page:confluence`, `write:page:confluence` | the `petal-decisions` property on a touched page |
| `write:comment:confluence` | the footer comment on a touched page, and on Still complies |

## Load

My focus is one resolver call. Searches follow Jira's page cursor (up to 100 issues each, 200 for the register) instead of stopping at 50, each issue's comments are read once per call, five issues at a time, and an issue whose `flora-states` index says nothing is marked is not read at all.

## Where things are stored

- **On the issue.** Tags (yours and readers'), settles, owners, touches, reviews and sources are one issue property (`petal-overlay`), so they stay with the issue after uninstall. Jira caps a property at 32 KB; a save past it is refused with "Not saved · KEY picks are full (32 KB)". Labels go into your comment text only when you tick the box or type them.
- **Searchable.** A second, small property, `flora-states`, holds the counts and the latest Decided and Next, refreshed when the panel reads the issue or a state changes. The manifest indexes it (`jira:entityProperty`), so JQL finds it: `floraDecided > 0`, `floraOpen > 0 AND project = PAY`, `floraDecision ~ "production"`, `floraBlocked > 0 ORDER BY updated`, and `floraTouches = "PAY-431"` for decisions that name PAY-431 as affected. Policy review writes `policy-review-flags` on merge; Petal reads it for the Page changed card.
- **On the page.** A touched Confluence page gets a footer comment and a `petal-decisions` property that the Policy review board reads. Nothing on the page is changed.
- **In Forge storage.** Your focus lanes, the channel webhooks and signing secret (as a Forge secret), Slack pairings and 15-minute pairing codes.

## Outbound

The only outbound addresses are the webhooks you paste. Manifest excerpt:

```yaml
permissions:
  external:
    fetch:
      backend:
        - address: https://hooks.slack.com
        - address: '*.webhook.office.com'
        - address: '*.logic.azure.com'
```

Inbound is one web trigger, `slack-events`. Slack signs every request with the app's signing secret and nothing is read from a request that fails the check (403 with no secret set, 401 on a missing, stale or bad signature).

## Slack and Teams

Out: every state mark, check-with-owner and confirmation posts one line to the Slack and Teams webhooks. In: `/decided KAN-9 what was decided. Because: why. Not taken: the other option.` records a Decided comment on the issue, authored by the app and named to the paired person as owner, with the Slack channel kept as the source.

### Slack app setup, once per site

One Slack app serves both Flora and Policy review.

1. Create a Slack app with an incoming webhook (the channel), a slash command `/decided`, and note its signing secret.
2. In Jira, open Apps → Flora channels (admin only). Paste the Slack webhook, the Teams workflow webhook if you use one, and the signing secret. Each newly saved webhook gets one test line.
3. The admin page shows the trigger URL. In the Slack app, put it under Slash Commands as the request URL for `/decided`. Policy review's URL goes under Interactivity. Save the same signing secret on both admin pages.

### Linking a person

Each person links their own Slack identity once, under My focus → Channels. Either paste your member ID, or type `/decided` in Slack first: an unlinked user gets a 6-character code, the command is held for 15 minutes, and pressing Link with that code records the held decision for you. Already linked in Policy review? Paste the same member ID. Nothing is matched by name or email.

## Rovo and MCP

Agent "Flora context" with three actions: `get-issue-states`, `record-decision` (a Slack or meeting decision pasted in becomes a Decided comment in your name, exact wording, after Rovo's confirmation), `get-my-focus`. The same three are exposed over Rovo MCP (`rovo:mcp`, Preview). In Slack, the Rovo app routes to the agent through a trigger set with `/rovo manage`.

## How it works

A state is a bold label at the start of your own comment (`**Decided:** …`), or a tag a reader places on someone else's; the tag shows who placed it. Marking your own comment Decided asks why it won and what was ruled out; both go into the comment as `Because:` and `Not taken:`, so they survive without the app.

An issue a decision affects, last updated before that decision, shows "not yet confirmed" until its owner marks it unaffected or updates it. The app never sets a state, owner or dependency from wording or timing; the one wording-based suggestion is the unconfirmed possible next step above.

One Slack app serves Flora and Policy review; the signing secret is pasted on both admin pages.
