# Judging Flora in ten minutes

AI sped up the work, not your attention. Flora tells you, once, when something under your decision changed: one Jira @mention to the decision's owner until they press Still holds, the next step on the issue glance, and a stuck line in Slack or Teams only when it changes. The same findings wait in Changed under you on My focus: what moved under your work since you last looked, with evidence and one action per row, found by rules you can read. The path opens there, then shows the decision cards behind it.

Every step names what you should see. `<MAIN>`, `<DEP>` and `<UNMARKED>` are the keys step 1 creates, in your own project. You are their reporter, so they land in your My focus.

## Changed under you

1. Open any issue with no comments in a project you can create issues in, open the **Flora** panel and press **Create sample issue**.
   You see "Created `<MAIN>` (marked) and `<UNMARKED>` (unmarked)". It also creates `<DEP>`, "Webhook retries", linked so `<MAIN>` "is blocked by" `<DEP>`.
2. In Jira's Apps menu, open **My focus**. The first section is **Changed under you**.
   - An **Anchor changed** row on `<MAIN>`: "max 3 retries, exponential backoff starting at 2s…", evidence "PR #231 changed MAX_RETRIES", button **Still holds**. The decision rests on `MAX_RETRIES`; a later hotfix comment set it to 5.
   - A **Needs review** row on `<DEP>`: "`<MAIN>` decided: max 3 retries…", with who decided and when, button **Mark unaffected**.
   - Press `?` for the key sheet, then `j` and `k` to move through the rows and Enter to open one.
3. Press **Still holds**, then **Mark unaffected**. Each row leaves at once, and the answer is recorded on the issue.
4. Open `<DEP>` and add a plain comment in Jira's own comment box: `PR #236 sets MAX_RETRIES=4 for the webhook path.` Back on My focus, reload.
   The Anchor changed row on `<MAIN>` is back, now with evidence "`<DEP>` · PR #236 changed MAX_RETRIES". Comments on other issues in the same project are searched, and Still holds only cleared evidence up to its date. Jira's search can take a minute to index a new comment. You own the decision and wrote this comment, so no @mention is posted: Flora never mentions the person who made the change. Ask a teammate to add the same comment and you get one Jira @mention on `<MAIN>` reading "@you · recheck “max 3 retries…” · `<DEP>` · PR #236 changed MAX_RETRIES." You pressed Still holds in step 3, which is what allows this new mention; more comments like it only add rows to My focus.
5. Search in Jira (Filters → Advanced): `floraTouches = "<DEP>"` finds `<MAIN>`, and `floraDecided > 0` lists it, though nobody opened its panel. Then add the comment `**Decided:** webhooks keep the shared budget.` on `<DEP>` and run `floraDecided > 0` again: `<DEP>` is listed. The index is refreshed by a Jira event trigger when the comment lands.

## The decision cards behind it

6. Open `<MAIN>`, "Retry failed payouts automatically", and its Flora panel.
   - The top card (Next) reads "Roll the flag to 10% in production once `<DEP>` is merged, Mei owns it."
   - On its right, "WAITING ON" shows `<DEP>` with its status, the person who must act, and how long it has sat in that status.
   - The **Flora** glance in the issue's details column reads the same line without opening the panel: it starts "Roll the flag to 10% in production" and ends "waiting on `<DEP>`".
   - **Carry this forward** shows two Decided cards: "max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget" (NOT TAKEN "5, and a separate webhook budget", anchor `MAX_RETRIES`) and "start production at 10%" (NOT TAKEN "1%").
   - **Still unresolved 3**: two open questions and one Blocked ("we need the idempotency keys before any retry is safe").
   - Change the Owner on the first decision card. The card's edit history count goes up; unfold it to see who, when, old and new.
7. Press the **Original thread** tab: all 40 comments in order. Pick **Mark as… → Next** on any comment, then the blank **Mark as…** to remove it. The comment text in Jira is unchanged.
8. Open `<UNMARKED>`, "Sandbox partner timeouts". No comment is marked.
   - The top card reads "POSSIBLE NEXT STEP · UNCONFIRMED", "Add the 10 second timeout to the client config and rerun the sandbox suite." Press **Confirm next step**: it becomes the Next card.
   - In **Original thread**, the comment "We agreed in standup to keep one client…" carries **Looks like a decision · Mark**. Press it: it becomes a Decided card.

## The rest of My focus

9. Back on **My focus**, below Changed under you:
   - **Waiting on your review** lists issues that name you in a Reviewer or Approver field. It is empty on a site without such a field and work in review.
   - **Your list** puts stuck work first. `<MAIN>` appears once, with "+N more".
   - **Team · stuck next steps**: type your project key in **Projects**, press **Show**. The key is kept and Team now sits above Your list. You see the per-project line (blocked count, median days stuck, top root) and `<DEP>` as the root holding `<MAIN>`.
10. Unfold **Decision register**. It shows every Decided with Because and Not taken, and "Edit history chain verified · N records". Press **Download CSV**: the first line carries the range, who generated it and "chain verified · N records", and the file has a "Recorded by" column.

## Rovo (needs Rovo on the site)

Open Rovo chat, pick the **Flora context** agent and type each prompt as written.

| Prompt | Action it runs | What the answer contains |
|---|---|---|
| `What was decided on <MAIN>?` | get-issue-states | The two decisions above, each with who and when, the not-taken options ("5, and a separate webhook budget"; "1%"), and that the first one settles "do webhook retries share this budget or get their own?" |
| `What is my focus today?` | get-my-focus | Your Today, Tomorrow and Later lanes (empty until you place items), then Your list in the same order as the page. `<MAIN>` leads, with its other items in "+N more". |
| `Record this Slack decision on <MAIN>: the runbook lives in the Payouts space. Not taken: the team wiki.` | record-decision | Rovo asks you to confirm, then replies "Recorded on `<MAIN>` as Decided". The panel shows a new Decided card in your name with NOT TAKEN "the team wiki". |

The agent answers only from marked states. If an issue has none, it says the discussion has no marked states yet.
