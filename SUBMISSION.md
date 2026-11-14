# Devpost submission · Petal for Jira

Category: Software Teams. Bonus: Rovo agent, Rovo MCP.

## Inspiration

Decisions get buried in comment threads and nobody can find them later. People come back from leave and read forty comments to find one sentence. Decisions made in Slack never reach the ticket. The next person does not know why the option was chosen. AI summaries were turned on for everyone, slowed the page, and made things up. Those are the complaints we found on Atlassian Community and Hacker News, in people's own words, and they shaped every screen.

## What it does

Open an issue and the panel shows the context for the next action, not the thread: your focus for today, the next step and what it waits on, each decision with the question it settled and why it won, what is still open or blocked, and the affected work with its owner and whether it needs review. The thread is one tab away, unchanged.

Nothing is guessed. A state is a bold label the author wrote, or a tag a reader put on someone else's comment. A decision is linked to its question by a pick. A dependency is a Jira issue link. A decision flags an affected issue only after someone picks that issue as touched; the owner then confirms it unaffected with a reason, or asks the decision owner, the recorder and the issue owner in one comment.

A per-person focus (Today, Tomorrow, Later) is placed by drag, across issues, with a start-of-day modal that asks once and can be turned off. Rovo answers "what was decided here" and "what is my focus today" from the same records. Two-way with Slack: every mark posts one line to Slack and Teams, and `/decided KAN-9 …` typed in Slack lands on the ticket as a Decided comment attributed to the paired person, so the top complaint, decisions made in Slack never reaching the ticket, is closed from both ends. A decision can also pick a linked Confluence page as touched; the page is told once and Policy review lists it there.

## How we built it

Forge: a Custom UI issue panel and a global page (vanilla TypeScript, no framework), a resolver that reads comments and links through the Jira REST API as the user, Forge storage for picks and focus, and labels written into the author's own comments so they survive uninstall. A Rovo agent with three actions, also exposed over Rovo MCP. Pure-function state logic with tests.

## Challenges

Holding the line on "nothing inferred". Every tempting shortcut (reading a dependency from "after PAY-431" in a sentence, flagging dependents by the newest decision) was removed after review because a wrong Decided is worse than none. The start-of-day modal was itself the kind of unbidden UI people complain about, so it only opens when there is something to review and has an off switch.

## What we learned

Users do not want structure they have to maintain. The panel has to be useful on a thread with zero labels, and the first label has to cost one drag.

## What's next

PRs from Jira dev-status and feature flags as affected work, with the same evidence rule. The focus list in the Rovo Slack app.

## Architecture

```mermaid
flowchart LR
  J[Jira issue: comments, links, remote links] -->|REST, as the user| R[Forge resolver]
  R --> P[Issue panel / My focus page]
  R --> S[(Issue property: picks)]
  R --> F[(Forge storage: focus per person)]
  A[Rovo agent: states, record decision, my focus] --> R
  M[Rovo MCP] --> A
  P -->|Mark as, labels| J
  P -->|Check with, record| J
```
