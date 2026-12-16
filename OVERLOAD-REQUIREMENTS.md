# Flora overload · UX pass 2: settled diagnosis and requirements

Sources: Jun's account and measurements (jun.md, run.txt, timed.txt), pass 1 (ux-pass1.md), and Jun's answers (jun-answers.md). Code is in `/Users/natalieleong/CascadeProjects/petal-for-jira`. Line refs are `static/panel/src/main.ts` unless another file is named. Everything below is a proposal for Natalie.

## Verdict

Flora's overload is mainly an information architecture problem: 10 of the 22 rows settle as IA, 7 as interaction and 5 as visual hierarchy. Interaction is where Jun lost the most time, though; the modal, the 48px jump and the lost place cost her seconds and trust. **The root cause is that the ticket panel also hosts the cross-issue day plan.** The modal (`main.ts:137`, `:1273`), the Today chips (`main.ts:921`) and the focus box that swaps position (`main.ts:1244-1252`) all compete with the hero, which already answers her question in two lines. Most of the interaction cost comes out of that one IA decision.

## Settled diagnosis

Pass 1 numbering. "Changed" means the category moved after Jun's answers.

| # | Trigger | Final primary | Secondary | Settled by | Demo-only? |
|---|---|---|---|---|---|
| 1 | Popup covers the ticket | IxD | structure | Q1: "mostly the first… A popup that repeats the page is just a door." | No. Jira opens it too (`main.ts:137`) |
| 2 | Popup shown 5 times | IxD | structure | Q2: "Esc fixes the exit, not the interruption." | The count of 5 is demo-only (`main.ts:78`, `:845-846`). Once a day in Jira still interrupts |
| 3 | Esc does nothing | IxD | structure | Q2 | Demo overlay only (`main.ts:1004-1011`). Forge Modal Esc untested |
| 4 | "1 carried from Tomorrow" | IA | copy | Q3: doubted "3", couldn't tell if "4 items" included it | No (`main.ts:966`) |
| 5 | Modal shows 7 rows, none of them the ticket | IA | structure | Q1: "both", and the hero already says it | No |
| 6 | Dead click on the modal card | IxD | structure | Q4 re-check: a new tab to a nonexistent demo URL; she expected the modal to close on the same ticket | The dead URL is demo-only. "New tab for the ticket I'm on" is real (`main.ts:534-537`, `:550`) |
| 7 | Layout jumps 48px after dismiss | IxD | layout | Q5: "where did it go"; she looked for Today, not the hero | Partly. The demo fixture starts expanded (`main.ts:78`); Jira can hit the same swap when stored `expanded` is true (`main.ts:1244`, `:950`) |
| 8 | Same items shown 3 to 4 times | IA | structure | Idea 4 accepted | No |
| 9 | Runbook card second, full width | IA (changed from VH) | layout | Q9: due Dec 1, "sometime before the end of the month"; a timing and placement problem more than a weight problem | No |
| 10 | Blocker not clickable in WAITING ON | IA (changed from IxD) | data | Q6: the real need is "has it moved", the click is a workaround | No (`main.ts:419`) |
| 11 | "1 open question" scrolls 738px | IxD | motion | Q6: "open under the blue box" | No (`main.ts:405-408`) |
| 12 | Red "2 UNRESOLVED" badge, unexplained | VH | colour | Not asked; measurement only | No |
| 13 | Same red border on all Waiting rows | VH | colour | Q7: "would have made it faster and I wouldn't have read all four" | No (`panel.css:251`) |
| 14 | Lozenges name the source, not the task | IA | copy | Idea 3 accepted | No (`main.ts:527`) |
| 15 | Sorted oldest first | VH | structure | Q7: she picked PAY-412 because it was her ticket and had the scariest words, "not because the screen told me"; keep age as a muted line | No (`src/states.js:91-92`) |
| 16 | "Blocker is yours" is ambiguous | IA | copy | Q8: "didn't know if 'yours' meant me, Mei, or the issue owner" | No (`main.ts:527`) |
| 17 | Three contradictions | IA | data | Q8: "One wrong row makes me check everything" | Yes, fixture (`src/sample.js:76-77` vs `main.ts:79`, `:88`, `:97`). The trust damage is real for judges |
| 18 | Blocked card hides that its blocker is Done | IA | data | Jun's account; no new answer needed | No (`main.ts:670`) |
| 19 | Unlabelled ticket: tutorial, no next step | IA | data | Q10: a guess beats nothing if it "looks different until someone confirms" | No (`main.ts:786-823`, `:1250`) |
| 20 | Place lost after a reload | IxD (changed from IA) | structure | Ranking: "where I was reading" is 3rd; it is a state-keeping failure | Partly. The demo reload is Playwright's; Jira re-renders the iframe on tab switch (untested) |
| 21 | 8 "Edit" links | VH | colour | Not asked; low cost | No (`main.ts:279`) |
| 22 | Keys wrap on mobile | VH | layout | Not asked; measurement only | No (`panel.css:38`, `:222`) |

Totals: IA 10 · IxD 7 · VH 5. Fully demo-only: #17. Partly demo: #2, #3, #6, #7, #20.

## Context contract

Jun's ranking, 1 = hurts most to lose. "Survives" covers a reload, a Jira tab switch that re-renders the iframe, and coming back.

| Rank | Context piece | Where it must live | How it survives | Shown today? |
|---|---|---|---|---|
| 1 | Next action on this ticket | Hero, first element under the tabs, every time | Comes from the comments (`main.ts:1250`), so a re-render rebuilds it. Survives as long as nothing renders above it (R1, R2) | Yes on marked tickets. No on unlabelled (R7) |
| 2 | Who I'm waiting on | Hero right column, as a link | Comes from Jira links (`main.ts:413`), so it rebuilds on render | Yes, but not clickable (`main.ts:419`) |
| 3 | Where I was reading | Restored scroll position, plus the open question left expanded | sessionStorage per issue key, restored after `render()` (`main.ts:1274`). **Assumption to validate:** does sessionStorage persist across Jira's iframe re-render? Check in a real Forge install | No. No scroll state anywhere in main.ts |
| 4 | Whether my blocker moved | Hero, next to the blocker, as "Updated 15 days ago" | Comes from `Related.updated` (`main.ts:27`), already loaded per related issue | No |
| 5 | What's first across all my tickets | Top row of My Focus, once a day | Server-side focus and waiting rows (`main.ts:846`, `src/states.js:60-93`) | No. Oldest first, all rows red |
| 6 | What I promised someone | Not placed yet | No producing source. "Owner" rows (`src/states.js:69-72`) cover Next/Open you own, not promises made in Slack or DMs | No. Raised, not built (see Not doing) |
| 7 | Which ticket I came from | Browser history | Jun: "I can find it in the browser history." Flora does not need to hold it | No, and none needed |
| 8 | What was decided and why | Decided card, one scroll down | Comes from the comments | Yes, at y≈566. Jun: "fine one scroll down" |

## Design requirements

Ranked by effect on time to the top-priority item. Baseline: next action read at 9.7s, blocker at 12.2s, 4 dead clicks, 3 contradictions. Costs are rough changed lines.

| # | Requirement (testable) | Category | Touches | Metric · today → target | Cost |
|---|---|---|---|---|---|
| R1 | Opening an issue or My Focus never opens a modal. A one-line day row shows instead: label "Today · 3 placed", link "Review focus". The modal opens only from that link. | IxD | `main.ts:137`, `:1224`, `:1273`, `:842` | Time to next action 9.7s → ≤3s · clicks before the hero 1 → 0 · popups per session 5 (demo) / 1 per day (Jira) → 0 | ~20 |
| R2 | The hero is always the first block under the tabs. The day row sits under it and nothing changes position on dismiss or toggle. | IxD | `main.ts:1244-1252`, `:913` | Hero shift 48px → 0px · re-find after dismiss ~1s → 0 | ~8 |
| R3 | The WAITING ON key is a link to the blocker, with "Updated N days ago" from `Related.updated` under it. | IA | `main.ts:419`, `:27`, `:534` | Click depth to the blocker: not possible from the hero → 1 · "did it move" needs a tab open → read in place (0 clicks) | ~8 |
| R4 | "1 open question" expands the question inline under the hero and collapses on a second click. No scroll. | IxD | `main.ts:405-408` | Clicks to the question 2 → 1 (with R1) · scroll 738px → 0 · hero stays on screen | ~15 |
| R5 | After any re-render the panel restores the scroll position and the expanded question for that issue. | IxD | `main.ts:1274`, `render()` | Re-find after a reload ~2.5s + 1 click → 0s, 0 clicks · scroll drift 45px → 0 | ~15 |
| R6 | My Focus Waiting rows: one task label on line 1, source and age muted on line 2. Red border on the top row only. Sorted by a fixed rule: your issue blocks someone, then your Next/Open, then decisions to link; oldest first within each group. | VH | `main.ts:527`, `:544`, `:550-554`, `panel.css:251`, `src/states.js:91-92` | Time to first item on My Focus: not reached → ≤5s · rows read 4 → 1 | ~25 |
| R7 | On an unlabelled thread, the latest comment shows in the hero slot, dashed and unfilled. Label "Possible next step · unconfirmed", byline, buttons "Confirm next step" and "Pick another". The tip moves below. | IA | `main.ts:1250`, `:786-823` | Time to next action on unlabelled: never → ≤4s · comments read 4–8 → 1 | ~30 |
| R8 | The runbook card moves below the Decided and Unresolved sections. It goes back up only in the 7 days before its effective date. | IA | `main.ts:1251`, `:1170` | Blocks between the hero and the first in-ticket content 1 (1180px card) → 0 | ~8 |
| R9 | Each focus item appears once per screen. The ticket shows the count row only (R1), and "Review focus" replaces the My Focus board instead of stacking a second one. | IA | `main.ts:921`, `:969`, `:973`, `:927-939`, `:983-986` | "Roll the flag to 10%" on the ticket 5 → 3 · boards on screen after Review 2 → 1 | ~15 |
| R10 | Demo data agrees with itself and every demo link resolves. In the modal, a row for the current issue closes the modal. A test asserts that fixture keys and owners match the demo thread. | IA | `src/sample.js:76-77`, `main.ts:79`, `:88`, `:97`, `:536-537`, `:550` | Contradictions 3 → 0 · dead clicks 4 → 0 (with R1) | ~20 incl. test |
| R11 | The blocked card shows its blocker's status inline: "PAY-398 · Done". | IA | `main.ts:670` | Contradictions found on the ticket 1 → 0 | ~5 |
| R12 | Waiting lozenges say the task: "Your issue blocks this" (blocker and Jira link rows, which mean the same), "Yours to do" (owner), "Link to question" (Slack). | IA | `main.ts:527` | Re-reads per row ("read it three times") → 1 | ~3 |
| R13 | Review modal copy: "1 moved from Tomorrow" replaces "carried from", and the title becomes "Today · 3 placed". | IA | `main.ts:964-966` | Count re-reads 2 → 0 | ~2 |
| R14 | The "unresolved" badge becomes muted and expands the Unresolved section the same way as R4. | VH | `main.ts:1041-1045`, `.badge` `panel.css:52` | Red elements above the fold 2 → 1 | ~6 |
| R15 | Ticket keys never wrap (`white-space: nowrap` on `.key`). | VH | `panel.css:38` | Wrapped keys at 390px: present → 0 | 1 |
| R16 | Row "Edit" links show on row hover or focus only, like the existing card actions. | VH | `main.ts:279`, `panel.css:100` | Visible "Edit" links at rest 8 → 0 | ~3 |

> **For Natalie: decisions inside these requirements**
> - **R7 goes against a principle written into the code.** `main.ts:786-787` and `:803-804` say nothing is inferred. R7 does not infer: it shows the latest comment and labels it unconfirmed, which meets Jun's condition (Q10). It is still your call.
> - **R3 shows "Updated", not "Moved".** `Related.updated` changes on any field edit. Jun asked about review movement. Showing status-change time needs a changelog read in the resolver. **Assumption to validate:** check whether the related-issues resolver already fetches the changelog.
> - **R8 moves the bridge to your Policy review entry further down the page.** That card is where the two Codegeist entries meet. The proposal moves it rather than removing it, and brings it back up the week it is due.
> - **R6's sort is a fixed rule, not a judgement call.** **Assumption to validate:** the order blocks-someone, then yours to do, then link a decision. Test it with a second persona whose top row is not the ticket they opened (Jun, Q7).

## Not doing

| Idea | Why it was dropped |
|---|---|
| Keep the modal and add Esc | Jun, Q2: Esc fixes the exit, not the interruption |
| Modal filtered to the current issue | Jun, Q1: she'd "still want it gone"; the hero already shows it |
| "Ping Arjun about PAY-431" as row text | Naming who to ping takes inference Flora can't back with data; R12 uses rule-based task labels |
| Remove the age line from Waiting rows | Jun uses it ("Keep the age line though") |
| Remove the runbook card | It is the cross-product bridge; R8 moves it instead |
| "Back to PAY-412" on My Focus | Ranked 7th; browser history covers it |
| Move the Decided card up | Ranked 8th; "fine one scroll down" |
| A "What I promised" lane | No service produces promises; it would ship empty. Raise as a data question first |
| Motion to show what moved | Jun valued zero motion; R2 removes the moves instead |
| Status-change timestamp now | Needs the resolver changelog check first; R3 ships the honest "Updated" label |
