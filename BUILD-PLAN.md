# Petal for Jira · build plan

Codegeist 2026, Software Teams. Deadline 22 December 2026, 12:00 Pacific. Every line below is traced to a decision in `~/AUDIT.md`.

## Decisions this plan is built from

| # | Decision | Where it lands |
|---|---|---|
| #248 | Software Teams; Petal reader layouts as the Jira panel; PostHog flags + LLM analytics as context; Rovo bonus | this repo, `manifest.yml` |
| #249 | Core: the comment thread as states (Open, Blocked, Decided, Done, Next), works on any issue without a Claude session | `src/states.js`, `static/panel` |
| #250 | Decided links to its Open by explicit pick; labels written only into the author's own comments, others get a stored "tagged by" overlay; one Next per issue; install seeds a sample issue; no AI-guessed states | `src/index.js` markOwn / tag / settle |
| #251–#252 | Four parts: related work, shared context store, overlap, thread-as-states; Petal first, Forge after | Petal: `pastel-term` branch `codegeist-views`; Forge: this repo |
| #253 | Headlines ten words or fewer | `static/panel/src/petal/headline.ts` (synced from Petal) |
| #255 | Second entry, Business Teams, is a separate repo | not here |

## Phases (reordered 2026-11-12 after an external review she pasted)

The pitch centres on **Settles**. Jira's AI summaries reduce the effort of reorienting; the distinction here is carrying explicit, attributable decisions into the next context automatically, with their relationships intact: a decision to its question, an action to its dependency, an approval to the wording it covered. Design rule for every screen: the context needed for the next action is already there when someone arrives. Supporting evidence can expand; essential context is visible. Thesis: the product pays the switching tax so the person does not. The demo shows one saved reconstruction: arrive at a ticket, understand the decision and the dependency, take the next action, without retracing the conversation.

1. **Thread as states** (done in v0.1): resolver, `statesOf`, the panel as a page, Mark as / Tag as / Settles, read in order.
2. **Deployed Rovo agent**: `get-issue-states` live on the dev site, answers link back to the comments. Needs `forge register` and deploy.
3. **One-click sample issue**: a realistic, messy 40-comment issue created by the app so the judge's first screen is full.
4. **Reliable install**: installation link, setup instructions, a fresh-site walkthrough that works without any configuration.
5. **MCP through `rovo:mcp`**: the issue's states as tools exposed by the Forge app itself (a generic MCP server would not count for the bonus). Then Claude Code loads a ticket's Decided, Open and Next on open.
6. **Demo video**, under five minutes: a messy issue; Petal revealing its open questions and decisions; someone linking a decision to the question it settles; the remaining open work updating; Rovo answering from those records with links back.
7. **Later, behind the above**: shipped-or-not from PostHog flag state; related work and overlap. A shared file or component is evidence of relation; "waits on" is shown only with evidence of an actual dependency (an issue link or a blocking PR), never inferred from timing.

## Prior art on the Marketplace (verified 2026-11-12 from the listings)

A fourth pasted review found closer overlap than earlier searches. All six apps exist; the listings were read, not the review's summary of them. Paperlatch was missed by Marketplace search and found by the direct link she pasted.

*Table. What already exists, and what each listing says.*

| App | Installs | What the listing claims | Touches |
| --- | --- | --- | --- |
| Comment Toolkit for Jira | 73 | labels per comment, who may label, filter by label, labels as automation triggers | Mark as / Tag as |
| Converse (Confluence + Jira) | not shown | Open / Resolved / Archived threads, signals decision / action / Q / risk, Jira issue linked to the decision thread | states on a discussion |
| Comments Pulse | 41 | comment search across Jira products, flat or threaded, reply in place | reading a thread without opening issues |
| Approvals for Confluence | 927 | page and section approvals, who approved or rejected and when | policy sign-off |
| Page Approval & Document Sign-off (Paperlatch) | none yet, v2.3.0 of 21 Oct 2026 | every decision bound to one page version, SHA-256 content hash, each decision chained to the one before, "Changed since approval" until approvers decide on the new version | approval binds to revision, re-approval on edit, receipts |
| AURA Workflow & Approval | 293 | readers keep the approved version while authors edit; reviewer, effective date and version frozen onto the published version | effective date, provenance |

Not found on any listing: a question linked to the decision that answers it (Converse links an issue to a decision thread, not a question to its answer); a live sentence traced to the approved change that introduced it (Paperlatch is page-level: a version, not a sentence); a proposed exact wording change reviewed while the current page stays authoritative (Paperlatch approves the version being looked at); an effective date distinct from approval (only AURA freezes one, on publish). Those are candidate advantages from listings, not established gaps: a hands-on run of Converse and Approvals for Confluence would settle whether this workflow saves more switching.

What this changes in the claim: comment labels, approvals bound to versions and section-level sign-off are table stakes and are not pitched as new. The pitch for Petal is the chain: existing Jira comments, an explicit question-to-decision link, the unresolved work and its dependencies, and that context arriving by itself in the next place work happens (Rovo now, a coding session through `rovo:mcp`). The pitch for policies is the sentence-level loop: propose an exact change, review it while the current policy stays authoritative, then trace a live sentence to its approved change. Phase 5 (MCP) moves up in weight accordingly: it is the half of the chain nothing listed does.

## The reframe (fifth pasted review, 2026-11-12)

The thing to build is a view of a change and its downstream consequences, each with why it matters, what needs changing, who owns it, and whether it has been updated. The diff and the approval receipt become supporting evidence inside that view; a list of links would still leave the person reconstructing the context. The competitive question becomes: how completely do Converse, AppFox and Paperlatch surface the affected work and its readiness next to the proposed change? The comparison so far looked only at their approval mechanics; that check is still open.

The #250 rule holds here too: an affected item appears only with evidence of the relation, never from wording or timing.

*Table. What counts as evidence of an affected item, per entry.*

| Entry | Affected item | Evidence that puts it in the view | Owner and readiness from |
| --- | --- | --- | --- |
| Petal for Jira | dependent ticket | a Jira issue link, or the key named in a stated comment | assignee, status |
| Petal for Jira | PR or file | Jira dev-status (Bitbucket/GitHub) on the issue | PR state, reviewer |
| Petal for Jira | flag rollout | PostHog flag named in a Done or Next comment, matched by exact flag key | flag state, rollout percentage |
| Petal for Jira | runbook | a Confluence page linked from the issue (remote link) | page version date vs decision date |
| Policies | handbook sections, procedures | Confluence pages that link to the policy page or quote its sentence (CQL) | page owner, last edited vs merge date |
| Policies | implementation tasks | Jira issues linked to the proposal page | assignee, status |
| Policies | acknowledgements | a per-person record the app writes when someone opens the merged version | the record itself |
| Policies | expense-form limits, validation rules | outside Atlassian: shown only if a linked issue or page names them | not available; said so on screen |

Built today in the panel: the Affected work card reads the issue's own links from Jira (link type as the reason), plus the issues the stated comments name, each with status and owner. PRs, flags and runbook pages are the next evidence sources, in that order.

## Stale dependents (pasted from an external review on 2026-11-12; her call was to build it): cache invalidation for company knowledge

When a source changes, the content that depends on it is marked "needs review" with a named owner, and stays marked until it is updated or confirmed unaffected. Checked on the Marketplace the same day: every staleness app is time-based or view-based (Stale Content Auditor 5 installs, Page Review & Outdated Pages, Better Content Archiving 1,083 installs, Pulse Content Health 143, Scroll Content Manager 2,477). Owners and "still accurate, one click" exist; a change in a source flagging its dependents does not appear on any listing. AppFox and AURA expire an approval when the approved page itself is edited, which is the page invalidating itself, not its dependents.

How it fits each entry, with the evidence rule intact:

- Jira (built 2026-11-12): the latest Decided comment newer than an affected issue's last update marks that issue "needs review" in Affected work, with two roles named apart: who wrote the decision (answers what it means) and who owns the dependent issue (answers whether it is affected). Confirmed unaffected is stored with who, when and which decision; Check with posts a comment on the dependent issue quoting the decision and mentioning both people. Earlier wording: a Decided superseded by a newer Decided marks every item in Affected work "needs review" (linked issues, named issues; later PRs and flags). The owner is the assignee. Cleared by a comment on the dependent issue or a "confirmed unaffected" click, which the app stores with who and when.
- Policies: merging a proposal marks every page that links to the policy, or includes an excerpt of it, "needs review" (Confluence backlinks and excerpt includes are evidence; CQL finds them). Owner is the page owner. Cleared by an edit after the merge date or a "confirmed unaffected" click. Content outside Atlassian (expense form limits) cannot be flagged and the screen says so.

## What people actually complain about (2026-11-13)

Three read-only sweeps of Atlassian Community, Hacker News and the Arctic Shift Reddit archive (reddit.com itself was unreachable), quotes fetched rather than taken from snippets. The audit entry is #293.

Jira, in order of recurrence and heat: the decision is in the thread but not retrievable (pin-a-comment has 407 votes since 2020); any added structure gets skipped and people read the thread anyway; decisions made in Slack or a call never reach the ticket; the "why" is missing for the next person; decision logs in Confluence exist and nobody updates them; dependencies live in heads, not fields. AI summaries are resented for being forced on, slow, un-closeable and for fabricating content. No complaint was found anywhere for "the dependent ticket was never updated after a decision changed"; stale dependents are our idea, not an observed pain, and are pitched last.

Confluence: approval is a label on a page, not on a version; there is no way to propose a change without editing the live page (CONFCLOUD-82676, 20 votes, no reply); nobody knows which of three pages is current; page history cannot say what changed and why; readers cannot say "I read version 8" and owners cannot see who has not; approvers are not notified and do not respond; admins want publish held until go-live. Comala and AppFox are called expensive, cloud-crippled and confusing; the native beta is Premium-only and gates only the first publish.

Pitch order after this: Jira, the decision reaches the ticket (Rovo record-decision from a pasted Slack message), the decision linked to its question, why it was decided, then affected work, then stale dependents. Policies, propose from your own draft without touching the live page, approvals bound to that wording, receipts an auditor can read, effective date, then read receipts.

Changes queued from it, in order: (1) Rovo `record-decision` action, built; (2) a useful first screen on an unmarked thread, built; (3) pitch order, this section; (4) Policies: one Confluence comment mentioning each reviewer when a proposal opens; (5) merge held until the effective date by a scheduled trigger; (6) per-version "I've read this" with a who-has-not list; (7) a printable diff for approvers outside Confluence. Left out: cross-page contradiction detection, self-approval for one-person teams.

## Left out on purpose

- AI-guessed states (decision #250): a wrong Decided is worse than none.
- Editing other people's comment bodies (#250).
- Claude Code session cost: raised, not built, until a PostHog event that yields it is confirmed.
- Mermaid diagrams in the panel: untested under Forge's CSP, and nothing in phase 1 needs them.

## Setup still needed on this Mac

- `forge login` with an Atlassian API token (Natalie), then `forge register` replaces the placeholder `app.id`.
- A free Atlassian dev site on her personal email, and the Devpost registration.

## The Business entry, if it is pull requests for policies

Ordinary approvals lose to Comala. The product is sentence-level provenance plus approval of an exact change, so these behaviours are the build, in order:

- An approval binds to one proposal revision; editing the proposal invalidates it and asks again.
- A live page that changed since the proposal was opened raises a conflict before merge.
- Approval, publication and the effective date are three separate events.
- Clicking a live sentence shows the change that put it there and its approval receipt.

Demo: the meal allowance goes from RM 100 to RM 150, HR approves, someone edits it to RM 200, the earlier approval drops, the final wording takes effect on its scheduled date.

## Two-way, multi-channel (2026-11-14, Natalie's direction, AUDIT #334)

Rule kept throughout: nothing inferred, every write names a person, approvals bind to wording. Both repos.

- [x] A. Teams out. `notify()` posts to Slack and Teams webhooks; Teams gets markdown links. Egress: `*.webhook.office.com`, `*.logic.azure.com`.
      Verify: unit test converts `<url|label>` to `[label](url)`; settings block shows both fields.
- [x] B1. Pairing. From Slack: an unpaired command or press answers with a 6-character code; typing it on My focus / the board while logged in binds the signed Slack ID to the account. Member ID paste still works. Site secrets live on jira:adminPage / confluence:globalSettings and are only writable there.
      Verify: resolver round-trip; block shows "Linked as U…".
- [x] B2. Slack → Petal. Web trigger `slack-events`: `/decided KAN-9 text` records a Decided comment (app-authored, names the paired person, source = Slack). Signature check with the signing secret. Unpaired → "not recognised".
      Verify: curl with a self-signed payload returns 200 and the comment appears on KAN-9; bad signature → 401.
- [x] B3. Slack → Policy. Approve button on the "waiting on" post; `block_actions` → approve bound to the revision for the paired reviewer; response_url updated.
      Verify: curl self-signed block_actions payload approves on the sample proposal; non-reviewer → refused.
- [x] C1. Policy → Jira. On merge, every Jira issue the page names (jira macro keys) gets a comment and an issue property `policy-review-flags`; Petal's panel shows "Policy changed" in the hero.
      Verify: merge the sample with KAN-9 on the page; KAN-9 panel shows it.
- [x] C2. Jira → Policy. Touch can pick a linked Confluence page; Petal posts a footer comment and a page property `petal-decisions`; the Policy board shows "Decisions touching this page".
      Verify: touch a page from KAN-9; the board lists it.
- [x] D. Deploy both (scopes changed → `--approve` + install upgrade on both sites), previews on Desktop, commit per step, UX + product-discovery agents assess.

Verified 2026-11-14: unsigned 403, mis-signed 401, signed /decided recorded on KAN-9, unpaired → code YT4YPE → linked, Approve press 200, page comment on Project plan from a touch. Not exercised live: C1 (needs a merge on a page with a Jira macro); covered by the issueKeysOn test.
