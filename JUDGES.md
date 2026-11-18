# Judging Flora in ten minutes

Every step names what you should see. `<MAIN>`, `<DEP>` and `<UNMARKED>` are the keys step 2 creates, in your own project.

## The issue panel

1. Open any issue in a project you can create issues in, with no comments. Open the **Flora** panel.
   You see "No comments yet" and **Create sample issue**.
2. Press **Create sample issue**.
   You see "Created `<MAIN>` (marked) and `<UNMARKED>` (unmarked)". It also creates `<DEP>`, "Webhook retries", and links it so `<MAIN>` "is blocked by" `<DEP>`.
3. Open `<MAIN>`, "Retry failed payouts automatically", and its Flora panel.
   - The top card (Next) reads "Roll the flag to 10% in production once `<DEP>` is merged, Mei owns it."
   - On its right, "WAITING ON" shows `<DEP>` with its status and owner, and "Updated N days ago".
   - **Carry this forward** shows two Decided cards: "max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget" (NOT TAKEN "5, and a separate webhook budget") and "start production at 10%" (NOT TAKEN "1%").
   - **Still unresolved 3**: two open questions ("does the retry report need the partner reference or just our id?", "should prod start at 10% or 1%?") and one Blocked ("we need the idempotency keys before any retry is safe").
   - **More on this issue** is folded. Open it for the day row, affected work (`<DEP>` with "Needs review") and delivery (3 Done updates).
4. Press the **Original thread** tab: all 40 comments in order, 10 of them marked. Pick **Mark as… → Next** on any comment of yours to mark it, then the blank **Mark as…** to remove the mark.
5. Open `<UNMARKED>`, "Sandbox partner timeouts". No comment is marked.
   - The top card reads "POSSIBLE NEXT STEP · UNCONFIRMED" and "Add the 10 second timeout to the client config and rerun the sandbox suite."
   - Nothing is marked until you press **Confirm next step**. Press it: the card becomes the Next card.

## Without editing anyone's words

6. On `<UNMARKED>`, open **Original thread**. The comment "We agreed in standup to keep one client…" carries **Looks like a decision · Mark**. Press it: it becomes a Decided card. The comment text in Jira is unchanged.
7. Search in Jira (Filters → Advanced): `floraDecided > 0` lists `<MAIN>` and `<UNMARKED>` once each panel has been opened. `floraDecision ~ "production"` finds `<MAIN>` (its latest decision, "start production at 10%").

## My focus

8. In Jira's Apps menu, open **My focus**.
   - **Your list** puts stuck work first, with one red row at most. `<MAIN>` appears once, with "+N more", and the + button unfolds its other items.
   - Press `?` for "j k move · Enter open", then `j`, `k` and Enter.
   - **Team · stuck next steps**: type your project key in **Projects**, press **Show** and reload. The key is still there.
   - **Decision register**: unfold it to see every Decided in your projects with Because and Not taken. Filter by project or date, then **Download CSV**.

## Rovo (needs Rovo on the site)

Open Rovo chat, pick the **Flora context** agent and type each prompt as written.

| Prompt | Action it runs | What the answer contains |
|---|---|---|
| `What was decided on <MAIN>?` | get-issue-states | The two decisions above, each with who and when, the not-taken options ("5, and a separate webhook budget"; "1%"), and that the first one settles "do webhook retries share this budget or get their own?" |
| `What is my focus today?` | get-my-focus | Your Today, Tomorrow and Later lanes (empty until you place items), then Your list in the same order as the page. `<MAIN>` leads, with its other items in "+N more". |
| `Record this Slack decision on <MAIN>: the runbook lives in the Payouts space. Not taken: the team wiki.` | record-decision | Rovo asks you to confirm, then replies "Recorded on `<MAIN>` as Decided". The panel shows a new Decided card in your name with NOT TAKEN "the team wiki". |

The agent answers only from marked states. If an issue has none, it says the discussion has no marked states yet.
