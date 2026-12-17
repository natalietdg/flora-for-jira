# Flora

AI sped up the work, not your attention. Flora tells you, once, when something under your decision changed.

The decision's owner gets one Jira @mention on the ticket, and no other until they press Still holds; later hits wait in My focus. The issue glance shows the next step and what it waits on before anyone opens a panel. Slack or Teams hears about stuck work only when it changes, with one recap on Monday. Each finding comes from a rule a person can read, never a model. Every one also waits in My focus under Changed under you: what changed under your work since you last looked, with its evidence and the action that clears it.

Forge app for Jira Cloud. Working draft for Codegeist 2026, Software Teams track. The entry text is in `SUBMISSION.md`, the video plan in `DEMO-SCRIPT.md`, and `BUILD-PLAN.md` holds the decisions this was built from, the prior art checked on the Marketplace, what people complain about, and what is left out on purpose.

- Price: TBD (Natalie) · placeholder, no price is decided yet; the Marketplace listing needs one
- Demo site: <demo site URL>
- Atlassian Community thread: <Community thread URL>
- Judging in ten minutes, with exact Rovo prompts: [JUDGES.md](JUDGES.md)

## Where it lands

- **On the ticket, as a Jira @mention.** When a new comment names one of a decision's anchors (what it rests on), on the same issue or on another issue in the same project, Flora posts one comment on the decision's issue that leads with the person and the action, inside the 80 characters a mention email previews: "@Mei · recheck “max 3 retries, expo…” · PR #231 changed MAX_RETRIES." It says "changed" only when the comment carries a PR or commit reference; a comment that just names the anchor reads "Bob's comment named MAX_RETRIES". It goes to the decision owner, or to its author when no owner is set, and never to the person who wrote the comment. There is one mention per decision until the owner presses Still holds: the claim in app storage is the decision and its Still holds date, so later hits collect in My focus instead of the owner's inbox, and two Jira events for the same comment post once.
- **On the issue, as a glance.** The Flora glance under the issue's details is a Next step button with a short lozenge: "Waits on PAY-431", "Ready", or "Not set" when there is no next step. It opens a compact view with the next step, what blocks it and the counts; the full discussion stays in the Flora panel.
- **In Slack or Teams, when stuck work changes.** A daily check covers every project someone saved under Team. When the projects, stuck counts or roots differ from the last post (ages alone do not count), the paired webhooks get the per-project line and the root holding most of it: "PAY · 3 blocked · median stuck 9 days · top root PAY-431" then "PAY-431 · Arjun, as reviewer · in review 14 days · holding PAY-412, PAY-433, PAY-418". On a Monday with no change it posts one recap, headed "Monday recap · nothing changed since Thu 19 Nov". Nothing stuck, nothing posted. A post the webhook refuses is sent again the next day.

## Changed under you

The top of My focus. Each row is something that moved under your work, found by a rule a person can read, never by a model. Every row shows its evidence and the action that clears it.

- **Needs review.** A decision on another issue names yours as affected. Evidence: who decided and when. Clear it with Still holds.
- **Anchor changed.** A decision names what it rests on (a file path, config key or flag), and a later comment names it: "PR #231 changed MAX_RETRIES". Comments on other issues in the same project count too: "INC-88 · PR #236 changed MAX_RETRIES". Clear it with Still holds.
- **Page changed.** Policy review merged a page that names your issue. Clear it with Still holds.
- **Follow-up quiet.** An Incident or Bug, or a Task linked to an incident, whose Next has had no comment from a person for 14 days (bots and apps do not count). Drop it asks for a one-line reason and keeps it.

At most five rows show; the rest are counted. Anchor matching is whole tokens, case-insensitive, exact text or a `*` glob (`MAX_RETRIES` does not match `MAX_RETRIES_WEBHOOK`; `services/payouts/retry/*` matches the folder). A PR reference needs the word PR or a pull-request URL, and the link in that comment becomes the evidence. Still holds clears evidence up to that date, so a later change shows again.

Tools like Stale Work flag an issue because time passed. Flora flags it because something it depends on changed, and shows you what.

## The rest of My focus

My focus is a page in Jira's Apps menu. Only Changed under you is open. The rest sits folded under Your list, reviews and team, in this order: Your list, Waiting on your review, Team, the Decision register and Channels. Someone who saved team projects sees Waiting on your review, Team, then Your list inside the fold.

- **Your list.** Every Next, Open and Blocked on your open issues, stuck work first, one row per issue with "+N more".
- **Waiting on your review.** Open issues that name you in a Reviewer or Approver field, oldest first. On a site with no such field, issues assigned to you while the status says review, never one you reported.
- **Team · stuck next steps.** The issue at the root of each blocked-by chain leads, with the person who must act and "stuck N days". The chain unfolds under its root only. One line per project reads like "PAY · 3 blocked · median stuck 9 days · top root PAY-431". A notice says when the search cap cut the list. Saving team projects moves Team above Your list.
- **Decision register.** Every Decided in your projects with issue type, who, when, Because, Not taken, the question it settles, its source and its edit history. Filter by project and date, then Download CSV. The register shows "Edit history chain verified · N decisions · M edits", or where the chain broke.

**Keyboard everywhere.** `j` and `k` move through every row and card on My focus and the issue panel (the first `j` on My focus lands on Changed under you), Enter opens a row or reaches a card's first control, Esc closes an editor or the key sheet, `?` shows the keys.

## The issue panel

The panel leads with Carry this forward (the Decided cards), then the Next card and Still unresolved. With no decision, the Next card leads. The original thread is one tab away, unchanged. The page change, Affected work and Delivery sit folded under More on this issue.

- **Carry this forward.** Each Decided: owner and recorder kept apart, Because, Settles, Not taken, the issues and pages it touches, its anchors, where it was made (a Slack or meeting link), the original wording. A card whose anchor changed shows "Anchor changed · PR #231 changed MAX_RETRIES · Still holds", the same words as the row on My focus.
- **Next.** The latest Next comment, its owner, the question it answers, and what it waits on from a Jira link. The holder is the person who must act: while the blocking issue is in review and a Reviewer or Approver field names someone, it reads "PAY-431: In review · you, as reviewer". The age is how long the Next has waited on it ("waiting 14 days").
- **Superseded by.** A Decided can point to the decision that replaced it. The old card folds and leaves the register, the JQL index and Rovo's answers.
- **Still unresolved.** Open questions, and blockers with the issue they name.
- **Affected work.** Issues a decision touches show Needs review until they answer: Still holds with a reason, or their own Decided or Done that names the decision. Jira's "updated" moves on any comment or bot, so it never clears the flag. Ask the decision owner, the recorder and the issue owner in one editable comment.
- **Concluded.** When an issue is Done and nobody said why, the panel asks what was done, the result and the impact, and writes one comment in your name.
- **Original thread.** Chronological, nothing hidden. Drag a comment onto a state to mark it (your own) or tag it (anyone else's). Marking stores the state beside the comment; tick "Also write the label into my comment" to put `**Decided:**` into the text instead. Labels you type yourself keep working.
- **Edit history.** Every edit to Source, Owner, Affects, Anchors, Answers, Mark as and Superseded is kept. The card shows the count and unfolds it; a cleared Source shows who cleared it.

No state is set without a person. A state is a bold label the author wrote (`**Decided:** …`) or a tag a reader placed. A dependency is a Jira issue link. Rovo answers from the same records and never invents a state.

Two suggestions read wording, and both are labelled and wait for a press:
- **Possible next step · unconfirmed.** On a thread with no Next, the latest comment that is not a question, status report, blocker or decision. Nothing is marked until someone presses Confirm next step.
- **Looks like a decision · Mark.** On an unmarked comment with "decided", "agreed", "we'll go with", "let's go with", "Because:" or "Not taken:".

## Install

```
nvm use 22
npm install && npm --prefix static/panel install
npm test                                   # vitest: states, staleness, register, ledger, channels, sample thread
npm run check                              # typecheck, vitest, build, then the headless suite (test/e2e); run before every commit
npm run build                              # builds the panel into static/panel/dist
forge register "Flora" --accept-terms   # once, rewrites app.id in manifest.yml
forge lint && forge deploy && forge install      # Jira, your dev site
```

On an issue with no comments the panel offers **Create sample issue**: a forty-comment thread, a dependent issue it is blocked by, and a second unmarked thread. The first decision rests on `MAX_RETRIES`, a later hotfix comment says "PR #231 sets MAX_RETRIES=5", and the decision touches the dependent. It also creates a spec page, "Payout retries spec", that names the sample issue and the dependent, in the first space of a page you recently worked in that lets you add pages; its line then counts the thread's decisions ("Since v1: 2 decisions"). With no such space the panel says so and the issues are still created. You report the created issues, so on a brand-new site My focus shows Anchor changed and Needs review at once.

Demo without Jira: `cd static/panel && npx vite preview` then `/?demo`, `/?demo=unlabelled`, `/?demo=focus`.

## Scopes

From `manifest.yml`:

| Scope | Used for |
| --- | --- |
| `read:jira-work`, `write:jira-work` | reading comments, links and the changelog; writing comments and issue properties |
| `read:jira-user` | who is looking (`/rest/api/3/myself`) |
| `storage:app` | edit history chain, channel webhooks, Slack pairings |
| `read:page:confluence`, `write:page:confluence` | the `petal-decisions` property on a touched page; the sample's spec page, in a space you recently worked in |
| `write:comment:confluence` | the footer comment on a touched page, and on Still holds for a page change |
| `report:personal-data` | the weekly personal data report: closed accounts are erased, changed names are updated |

## Load

My focus is one resolver call. Searches follow Jira's page cursor (up to 100 issues each, 200 for the register), each issue's comments are read once per call, five issues at a time, and an issue whose `flora-states` index says nothing is marked is not read at all. The project-wide anchor search on My focus is one JQL query per project, capped at 20 issues. The check behind the @mention searches only issues whose index says a live decision has anchors (`floraAnchored > 0`), up to 50; past that it logs "anchor check on PAY read 50 of 63 anchored issues" and My focus shows "Anchor check read 50 of 63 anchored issues in PAY". Issues indexed before `floraAnchored` existed are refreshed by the daily trigger, 50 a day, project by project, until a done-marker stops it.

## Where things are stored

- **On the issue.** Tags, settles, owners, touches, anchors, reviews and sources are one issue property (`petal-overlay`), so they stay with the issue after uninstall. Jira caps a property at 32 KB. Near the cap the oldest mirrored edits drop from the property first (the ledger keeps them all), so removals always save; only when the picks alone pass it is a save refused with "Not saved · KEY picks are full (32 KB)".
- **Searchable, indexed on write.** `flora-states` holds the counts and the latest Decided and Next. A Jira event trigger (`avi:jira:commented:issue`, `avi:jira:updated:issue`, `avi:jira:deleted:comment`) refreshes it when a comment lands, a comment is deleted or the issue changes (the same trigger posts the anchor @mention), and a Slack `/decided` refreshes it too, so nobody has to open the issue. JQL: `floraDecided > 0`, `floraAnchored > 0`, `floraOpen > 0 AND project = PAY`, `floraDecision ~ "production"`, `floraTouches = "PAY-431"`.
- **Edit history.** Every edit to Source, Owner, Affects, Anchors, Answers, Mark as and Superseded is kept in full in Forge app storage, which Jira users cannot write, hash-chained per issue. The issue property keeps the last 20 as a mirror, and the panel warns if the mirror differs. The CSV cover line carries "chain verified · M edits" and the file has a "Recorded by" column.
- **Spec said.** End a decision with "Spec said: the old words" and the spec page's line shows it as a change against the spec, matched to the approved version's exact text. Words that are not on the page are shown as the recorder's claim and not counted.
- **On the page.** A touched Confluence page gets a footer comment and a `petal-decisions` property that the Policy review board reads. Policy review writes `policy-review-flags` on merge; Flora reads it for Page changed.
- **On the person's Jira profile.** A Slack pairing is also saved as the `petal-slack-member` user property, so Policy review can offer it back. On uninstall Flora's `preUninstall` trigger removes the ones Flora wrote; one Policy review wrote stays.
- **Personal data.** Flora keeps a list of the people it stores (account ID, display name, and every issue, page and Slack-recorded comment that names them; none is dropped as the list grows). Once a week it reports them to Atlassian. For a closed account it deletes that person's My focus, cleared rows, team projects and Slack pairing, and replaces their name with "Former user" in `petal-overlay`, the edit history, `policy-review-flags`, `petal-decisions`, the page's Still holds record and the "Recorded from Slack by" line of a `/decided` comment. The edit history's hash chain is re-sealed from the first rewritten record. Names are matched exactly, so another person with the identical display name is replaced too. A changed name is updated in the same places.
- **In Forge storage.** Also the channel webhooks and signing secret (as a Forge secret), the admin's Figma token (as a Forge secret, never sent back to the page or logged), Slack pairings and 15-minute pairing codes, one claim per decision and Still holds date for the anchor @mention, and the digest's last signature with one claim per day, so neither repeats itself.

## Outbound

The outbound addresses are the webhooks you paste and, once an admin saves a Figma token, `api.figma.com` (Design changed reads each linked frame's versions and content once a day). Manifest excerpt:

```yaml
permissions:
  external:
    fetch:
      backend:
        - address: https://hooks.slack.com
        - address: '*.webhook.office.com'
        - address: '*.logic.azure.com'
        - address: https://api.figma.com
```

Inbound is one web trigger, `slack-events`. Slack signs every request with the app's signing secret and nothing is read from a request that fails the check (403 with no secret set, 401 on a missing, stale or bad signature).

## Slack and Teams

Out: every state mark, check-with-owner and confirmation posts one line to the Slack and Teams webhooks, and the digest posts each saved team project's stuck line and root row when they change, plus a Monday recap (a daily scheduled trigger; Forge picks the hour from the deploy time). In: `/decided KAN-9 what was decided. Because: why. Not taken: the other option.` records a Decided comment on the issue, authored by the app and named to the paired person as owner. Paste the Slack message link into the command and it becomes the source permalink; without one the source is the channel, since a slash command carries no message of its own.

### Slack app setup, once per site

One Slack app serves both Flora and Policy review.

1. Create a Slack app with an incoming webhook (the channel), a slash command `/decided`, and note its signing secret.
2. In Jira, open Apps → Flora settings (admin only). Paste the Slack webhook, the Teams workflow webhook if you use one, and the signing secret. Each newly saved webhook gets one test line.
3. The admin page shows the trigger URL. In the Slack app, put it under Slash Commands as the request URL for `/decided`. Policy review's URL goes under Interactivity. Save the same signing secret on both admin pages.

### Linking a person

Each person links their own Slack identity once, under My focus → Your list, reviews and team → Channels. Either paste your member ID, or type `/decided` in Slack first: an unlinked user gets a 6-character code, the command is held for 15 minutes, and pressing Link with that code records the held decision for you. Already linked in Policy review? Paste the same member ID. Nothing is matched by name or email.

## Rovo and MCP

Agent "Flora context" with three actions: `get-issue-states`, `record-decision` (a Slack or meeting decision pasted in becomes a Decided comment in your name, exact wording, after Rovo's confirmation), `get-my-focus`. The same three are exposed over Rovo MCP (`rovo:mcp`, Preview). In Slack, the Rovo app routes to the agent through a trigger set with `/rovo manage`.

## How it works

A state is a bold label at the start of your own comment (`**Decided:** …`), or a tag a reader places on someone else's; the tag shows who placed it. Marking your own comment Decided asks why it won and what was ruled out; both go into the comment as `Because:` and `Not taken:`, so they survive without the app.

Changed under you is a set of rules over those records: a touch someone picked, an anchor someone named, a page merge, a quiet follow-up. The app never sets a state, owner or dependency from wording or timing; the only wording-based hints are the two labelled suggestions above.
