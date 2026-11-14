# Petal for Jira

A Jira thread read as Decided, Next, Waiting on. Every state placed by a person, nothing inferred, and Slack decisions land on the ticket.

Working draft of the Codegeist 2026 entry. Track: Software Teams. Bonus: Rovo agent, Rovo MCP. Built on Forge.

## The pain

On Atlassian Community, Hacker News and Reddit the same complaints repeat: the decision is somewhere in forty comments and nobody can find it, the decision made in Slack never reached the ticket, and nobody knows which version of the policy is where. Carrying a decision from the channel to the ticket, and from the ticket to the page, is glue work nobody owns, so it does not get done.

## The moment

Someone types in Slack:

```
/decided PAY-412 max 3 retries, webhooks share the budget. Because: the partner allows 10 requests a second per key. Not taken: 5 retries.
```

The ticket gets a Decided comment with Because and Not taken, named to the sender, with a link back to the Slack channel. The panel shows it as a Decided card with "Made in slack.com". The channel hears one line back.

If the sender has not linked their Slack yet, nothing is guessed from their name. Slack answers with a 6-character code, the command is held for 15 minutes, and when they type the code under My focus → Channels and press Link, the decision is recorded for them. No retyping.

## What a judge can verify in Jira's own UI

Open the issue's comment list, not the panel:

- The Decided comment from Slack, with Because and Not taken in the text and "Recorded from Slack by <name>" as its last line.
- On a touched issue, the Ask comment: the decision quoted, with mentions of the decision owner, the recorder and the issue owner.
- On a decision that touches a Confluence page, a footer comment on that page naming the decision and who picked it.
- When Policy review merges a policy page that names this issue, the panel shows a Policy changed card. Pressing Still complies writes a comment on the issue in the presser's name and a footer comment on the policy page.

## What the panel shows

Open an issue and the panel reads the same comments as the context for the next action. The thread is one tab away, unchanged.

- **Next.** The latest Next comment, who owns it, the question it answers, and "Waiting on PAY-431: In review · Arjun" when Jira says this issue is blocked.
- **Carry this forward.** Each Decided: owner and recorder kept apart, Because, Settles, Ruled out, the issues and pages it touches, where it was made, the original wording.
- **Still unresolved.** Open questions with any later step that came after them, and blockers with the issue they name.
- **Affected work.** Issues linked in Jira or named in stated comments, with status and owner. An issue a decision touches and that was last updated before that decision shows Needs review, the decision quoted, and two actions: Unaffected with a reason, or Ask the three people in one editable comment.
- **Your focus.** Today, Tomorrow, Later lanes, placed by drag or a day picker, yours alone, across issues. A start-of-day prompt asks once and can be turned off. A My focus page in Jira's navigation shows the same list.
- **Original thread.** Chronological, nothing hidden. Drag a comment onto a state to mark it (your own) or tag it (anyone else's). Mark as Decided asks why. When nothing is marked yet, the latest comment from each person is shown with Mark as and Tag as visible.

Nothing is guessed. A state is the bold label the author wrote (`**Decided:** …`), or a tag a reader put on someone else's comment. A decision is linked to its question by a pick. A dependency is a Jira issue link. A decision flags an affected issue only after someone picks that issue as touched.

## Slack and Teams, both ways

Out: every state mark, check-with-owner and confirmation posts one line to the Slack and Teams webhooks an admin pasted. One line per event, to the channel you chose.

In: `/decided KAN-9 what was decided. Because: why. Not taken: the other option.` Slack signs the request, the app checks the signature with the signing secret, and nothing is read from a request that fails it. Each person links their own Slack identity once, by code or member ID. Nothing is matched by name or email.

## Rovo

Agent "Petal context" with three actions: `get-issue-states`, `record-decision`, `get-my-focus`. It answers "what was decided here", "what is still open" and "what is my focus today" from the same records the panel reads, and never invents a state: if nothing is marked, it says so. A Slack message or meeting note pasted into Rovo becomes a Decided comment in your name, exact wording, after Rovo's confirmation step. The same three actions are exposed over Rovo MCP (Preview).

## How it is built

Forge: a Custom UI issue panel, a My focus global page and a channels admin page (vanilla TypeScript, no framework). A resolver reads comments and links through the Jira REST API as the user. Labels go into the author's own comments and picks go into an issue property, so both survive uninstall. Forge storage holds only focus lanes, the channel webhooks and Slack pairings. One web trigger takes the signed Slack command. Pure-function state logic with tests.

```mermaid
flowchart LR
  J[Jira issue: comments, links, remote links] -->|REST, as the user| R[Forge resolver]
  R --> P[Issue panel / My focus page]
  R --> S[(Issue property: picks)]
  R --> F[(Forge storage: focus, channels, pairings)]
  A[Rovo agent: states, record decision, my focus] --> R
  M[Rovo MCP] --> A
  P -->|Mark as, labels| J
  P -->|Check with, record| J
  W[Slack /decided, signed] --> T[Web trigger] --> J
  R -->|one line per event| C[Slack and Teams webhooks]
  P -->|touch a page| K[Confluence page: footer comment, property]
```

## What was hard

Holding the line on "nothing inferred". Every tempting shortcut (reading a dependency from "after PAY-431" in a sentence, flagging dependents by the newest decision) was removed after review, because a wrong Decided is worse than none. The start-of-day prompt was itself the kind of unbidden UI people complain about, so it only opens when there is something to review and has an off switch.

What that taught us: people do not want structure they have to maintain. The panel has to be useful on a thread with zero labels, and the first label has to cost one drag.

## What's next

PRs from Jira dev-status and feature flags as affected work, with the same evidence rule. The focus list in the Rovo Slack app.

## The Confluence side

A decision in Jira writes to the policy page; a policy change flags the Jira work. The glue job nobody owns, done two ways.

Policy review, the sister entry in the Business track, leads that story. Petal is the chapter where the Jira side answers back: a decision can pick a linked Confluence page as touched, the page is told once, and Policy review lists it there. Petal is entered in the Software track on its own.

## Try it

- Install: <install link>
- Demo site: <demo site URL>
- Atlassian Community thread: <Community thread URL>
- Source: <GitHub URL>
