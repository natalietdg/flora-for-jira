# Judging Flora in ten minutes

AI sped up the work, not your attention. On a signed-off Confluence spec page, Flora shows what the Jira work changed since approval, and every row links to the comment or history behind it. When something a decision rests on changes, its owner gets one Jira @mention until they press Still holds. Every line comes from a rule you can read, never a model. The path opens on the spec page, then follows the same findings into My focus and the issue.

Every step names what you should see. `<MAIN>`, `<DEP>` and `<UNMARKED>` are the keys step 1 creates, in your own project. You are their reporter, so they land in your My focus.

## The spec page

1. Open any issue with no comments in a project you can create issues in, open the **Flora** panel and press **Create sample issue**.
   You see "Created the sample spec page ↗. Start there: its line says what changed in `<MAIN>`, and Why this opens the comment behind each row." It also creates `<DEP>`, "Webhook retries", linked so `<MAIN>` "is blocked by" `<DEP>`, and `<UNMARKED>`, a plain thread. The page goes in the first space of a page you recently worked in that lets you add pages; with no such space the line says so and steps 2 and 3 are skipped.
2. Press **the sample spec page ↗**. Under the page title, the Flora byline reads "Since v1: 2 decisions (1 against the spec)". Press it.
   - The headline reads "2 things in Jira changed since v1", with a "2 decisions (1 against the spec)" chip and one line on who gets the @mention.
   - Two **Decided** rows on `<MAIN>`, the one against the spec first: "Max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget", then "Page says:" with the spec's words struck through ("Failed payouts retry up to 5 times with backoff"). Then "Start production at 10%". Each has who and when, then **Why this**.
   - Press **Why this** on the max 3 retries row. `<MAIN>` opens at the decision comment itself.
3. Back on the page, press **Still holds**, then **Still holds** again to confirm. The headline now counts from your answer: "1 decision still differs from the spec", with a "Nothing in Jira changed since `<your name>` said it still holds" chip. The max 3 retries row stays, marked "from before the last check", and **Undo** stays for ten seconds. Only someone who can edit the page can press it.

## Changed under you

4. In Jira's Apps menu, open **My focus**. The first section is **Changed under you**.
   - An **Anchor changed** row on `<MAIN>`: "max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget", evidence "PR #236 changed MAX_RETRIES · 1 earlier", button **Still holds**. The decision rests on `MAX_RETRIES`; the hotfix comment (PR #231) and the sample's last comment (PR #236) both change it.
   - A **Needs review** row on `<DEP>`: "`<MAIN>` decided: max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget", with who decided and when, button **Still holds**.
   - Press `?` for the key sheet, then `j` and `k` to move through the rows and Enter to open one.
5. Press **Still holds** on both rows. Each row leaves at once, and the answer is recorded on the issue.
6. Open `<DEP>` and add a plain comment in Jira's own comment box: `PR #236 sets MAX_RETRIES=4 for the webhook path.` Back on My focus, reload.
   The Anchor changed row on `<MAIN>` is back, now with evidence "`<DEP>` · PR #236 changed MAX_RETRIES". Comments on other issues in the same project are searched, and Still holds only cleared evidence up to its date. Jira's search can take a minute to index a new comment. You own the decision and wrote this comment, so no @mention is posted: Flora never mentions the person who made the change. Ask a teammate to add the same comment and you get one Jira @mention on `<MAIN>` reading "@you · recheck “max 3 retrie…” · `<DEP>` · PR #236 changed MAX_RETRIES." You pressed Still holds in step 5, which is what allows this new mention; more comments like it only add rows to My focus.
7. Search in Jira (Filters → Advanced): `floraTouches = "<DEP>"` finds `<MAIN>`, and `floraDecided > 0` lists it, though nobody opened its panel. Then add the comment `**Decided:** webhooks keep the shared budget.` on `<DEP>` and run `floraDecided > 0` again: `<DEP>` is listed. The index is refreshed by a Jira event trigger when the comment lands.

## The decision cards behind it

8. Open `<MAIN>`, "Retry failed payouts automatically", and its Flora panel.
   - The top card (Next) reads "Roll the flag to 10% in production after `<DEP>` lands, @`<your name>` owns it."
   - On its right, "WAITING ON" shows `<DEP>` with its status, the person who must act, and how long it has sat in that status.
   - The **Flora** glance in the issue's details column shows the lozenge "Waits on `<DEP>`". Open it: the same Next step, then "Blocked by" `<DEP>` · Webhook retries · its status.
   - **Carry this forward** shows two Decided cards: "Max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget", with its Why, and "Start production at 10%", which has no Why yet and offers "Add why". Unfold **Details** for the rest: NOT TAKEN "5 retries · a separate webhook budget" and anchor `MAX_RETRIES` on the first, NOT TAKEN "1%" on the second.
   - **Still unresolved 1**: the open question "does the retry report need the partner reference or just our id?" (its only answer is an unmarked reply).
   - **Blocker cleared 1**: the Blocked comment ("we need the idempotency keys before any retry is safe"), since the sample moved the keys issue to Done.
   - Under **Details** on the first decision card, change the Owner. The card's edit history count goes up; unfold it to see who, when, old and new.
9. Press the **Original thread** tab: all 41 comments in order. Pick **Mark as… → Next** on any comment, then the blank **Mark as…** to remove it. The comment text in Jira is unchanged.
10. Open `<UNMARKED>`, "Sandbox partner timeouts". No comment is marked.
   - The top card reads "POSSIBLE NEXT STEP · UNCONFIRMED", "Add the 10 second timeout to the client config and rerun the sandbox suite." Press **Confirm next step**: it becomes the Next card.
   - In **Original thread**, the comment "We agreed in standup to keep one client…" carries **Looks like a decision · Mark**. Press it: it becomes a Decided card.

## The rest of My focus

11. Back on **My focus**, unfold **Your list, reviews and team** below Changed under you:
   - **Your list** puts stuck work first. `<MAIN>` appears once, with "+N more".
   - **Waiting on your review** lists issues that name you in a Reviewer or Approver field. It is empty on a site without such a field and work in review.
   - **Team · stuck next steps**: type your project key in **Projects**, press **Show**. The key is kept and Team now sits above Your list. You see the per-project line (blocked count, median days stuck, top root) and `<DEP>` as the root holding `<MAIN>`.
12. Unfold **Decision register**. It shows every Decided with Because and Not taken, and "Edit history chain verified · N decisions · M edits". Press **Download CSV**: the first line carries the range, who generated it and "chain verified · M edits", and the file has a "Recorded by" column.

## Rovo (needs Rovo on the site)

Open Rovo chat, pick the **Flora context** agent and type each prompt as written.

| Prompt | Action it runs | What the answer contains |
|---|---|---|
| `What was decided on <MAIN>?` | get-issue-states | The two decisions above, each with who and when, the not-taken options ("5 retries · a separate webhook budget"; "1%"), and that the first one settles "do webhook retries share this budget or get their own?" |
| `What is my focus today?` | get-my-focus | Your list in the same order as the My focus page, stuck first. `<MAIN>` leads, with its other items in "+N more". |
| `Record this Slack decision on <MAIN>: the runbook lives in the Payouts space. Not taken: the team wiki.` | record-decision | Rovo asks you to confirm, then replies "Recorded on `<MAIN>` as Decided". The panel shows a new Decided card in your name with NOT TAKEN "the team wiki". |

The agent answers only from marked states. If an issue has none, it says the discussion has no marked states yet.
