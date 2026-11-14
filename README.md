# Petal for Jira

A Jira issue's discussion, read as the context for the next action instead of a scroll of comments. Built on Forge for Codegeist 2026 (Software Teams).

Open an issue and the panel shows: your focus for today, the next step and what it waits on, the decisions with the question each one settled and why it won, what is still open or blocked, and the affected work with its owner and whether it needs review. The original thread is one tab away, unchanged.

Nothing is guessed. A state is the bold label the author wrote (`**Decided:** …`), or a tag a reader put on someone else's comment. A decision is linked to its question by a pick. A dependency is a Jira issue link. A decision marks an affected issue "needs review" only when someone picked that issue as touched. Rovo answers from the same records and never invents a state.

## What is in the panel

- **Your focus.** Today, Tomorrow, Later lanes, placed by drag or a day picker, yours alone, across issues. On the first open of a new day a modal asks: review the list, or continue. One click turns the prompt off. A "My focus" page in Jira's navigation shows the same list.
- **Next.** The latest Next comment, who owns it, the question it answers, and "Waiting on PAY-431: In review · Arjun" when Jira says this issue is blocked.
- **Carry this forward.** Each Decided: owner and recorder kept apart, Because, Settles, Ruled out, the issues it touches, where it was made (a Slack or meeting link), the original wording.
- **Still unresolved.** Open questions with any later step that came after them, and blockers with the issue they name.
- **Affected work.** Issues linked in Jira or named in stated comments, with status and owner. An issue a decision touches and that was last updated before that decision shows "Needs review", the decision quoted, and two actions: Unaffected (with a reason) or Ask the decision owner, the recorder and the issue owner in one editable comment.
- **Original thread.** Chronological, nothing hidden. Drag a comment onto a state to mark it (your own) or tag it (anyone else's). Mark as Decided asks why.
- **Unmarked thread.** When nothing is marked yet, the latest comment from each person, with Mark as and Tag as visible.

## Rovo and MCP

Agent "Petal context" with three actions: `get-issue-states`, `record-decision` (a Slack or meeting decision pasted in becomes a Decided comment in your name, after Rovo's confirmation), `get-my-focus`. The same three are exposed over Rovo MCP (`rovo:mcp`, Preview). In Slack, the Rovo app routes to the agent through a trigger set with `/rovo manage`.

## Run

```
nvm use 22
npm install && npm --prefix static/panel install
npm test                                   # 15 tests: states, staleness, sample thread
npm run build                              # builds the panel into static/panel/dist
forge register "Petal for Jira" --accept-terms   # once, rewrites app.id in manifest.yml
forge lint && forge deploy && forge install      # Jira, your dev site
```

On an issue with no comments the panel offers "Create a sample issue in this project": a forty-comment thread so the first screen is full.

Demo without Jira: `cd static/panel && npx vite preview` then `/?demo`, `/?demo=unlabelled`, `/?demo=focus`.

## Scopes and storage

`read:jira-work`, `write:jira-work`, `storage:app`. Tags, settles, owners, touches, reviews and sources are stored as a property on the issue itself, so they stay with the issue after uninstall; labels go into your own comments. Only your focus lanes, the channel webhooks and Slack pairings live in Forge storage. Outbound calls go only to the Slack and Teams webhooks you paste; inbound is one Slack-signed web trigger.

`BUILD-PLAN.md` holds the decisions this was built from, the prior art checked on the Marketplace, what people complain about, and what is left out on purpose.

## Slack and Teams

Out: every state mark, check-with-owner and confirmation posts one line to the Slack and Teams webhooks pasted on the My focus page. In: `/decided KAN-9 what was decided` records a Decided comment on the issue, authored by the app and naming the paired person.

Setup, once per site, by whoever owns the Slack app:
1. Create a Slack app with an incoming webhook (the channel), a slash command `/decided`, and a signing secret.
2. Point the slash command's request URL at the "Slack request URL" shown on My focus. The Approve button of Policy review uses that app's interactivity URL instead; the two apps have different URLs.
3. Paste the webhook and the signing secret on My focus. Each person pastes their own Slack member ID there once; nothing is matched by name or email.
