# Codegeist build log 1: why nothing is inferred

Draft for the Atlassian Developer Community (category Forge; tags codegeist-2026, forge, rovo, jira-cloud).
Check the exact category and tag on the Codegeist 2026 kickoff thread before posting.
Open items before posting: the two placeholders at the end; "open since 2020" for pin-a-comment comes from BUILD-PLAN.md and is not re-verified.

---

Petal for Jira reads an issue's thread as states: Decided, Next, Waiting on, Open, Blocked. None of them is inferred. A state exists because a person wrote the label, or tagged someone else's comment with it. That was the first decision in the build, and this post is about why it holds.

The complaint behind it, from Reddit and Community threads, is not "the thread is too long". It is "which version is where". A decision was made, in the ticket or in Slack or on a call, and three weeks later nobody can say which one is current or where it lives. The request to pin a comment in Jira has been open since 2020. Copying a Slack decision back to the ticket is glue work, and glue work nobody owns does not get done. The same threads are hard on wide-and-shallow suites that add a field for everything. Teams skip the structure and read the thread anyway.

So the panel shows only what a person stated. Here is a comment before the convention:

> ok let's hold refunds 7 days, arjun can you update the ticket

Ten weeks later that line is one of forty. It does not say what was ruled out, and the ticket was never updated.

The same decision, written the way Petal reads it:

> **Decided:** Refunds hold for 7 days before payout. Because: chargebacks land inside the 7-day auth hold. Not taken: a 3-day hold, since chargebacks would post after payout.

The panel lifts it into a Decided card with the owner, the reason and the option ruled out. If the author did not write the label, a reader can tag the comment, and the tag shows who tagged it. The app never edits a comment body. Labels go into your own comments; everyone else's get an overlay.

From Slack, `/decided KAN-9 hold refunds 7 days. Because: ... Not taken: ...` posts that same comment on KAN-9. The app posts it and names the sender, and the sender is matched by a Slack ID they paired themselves, never by name or email. An unpaired sender gets a pairing code, not a guess. Rovo's record-decision action does the same from a pasted meeting note: a Decided comment in the user's own words, posted as the user, nothing rephrased, with the source link kept beside it.

Rovo answers "what was decided here" from those records. If nothing is marked, the answer is empty. It does not invent a state.

The cost is real. Someone has to write Decided, Because and Not taken, or drag a comment onto a state. Two shortcuts were built and removed after review: reading "after PAY-431" in a sentence as a dependency, and flagging dependent tickets by the newest decision. A Decided that is wrong is worse than no Decided, because people stop checking the thread. So a dependency is a Jira issue link, and a dependent is flagged only after someone picks it as touched. To keep the cost low, the panel has to be useful on a thread with zero labels (it shows the latest comment from each person, with Mark as beside it), and the first label costs one drag.

Next week: Policy review, the sister entry. Pull requests for Confluence policy pages, where an approval binds to the revision it was given on and every sentence keeps a receipt. Post 2: "Why approval binds to the revision".

Demo: <demo URL> · Devpost: <Devpost URL>
