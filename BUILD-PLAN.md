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
