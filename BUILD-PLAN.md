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

## Phases

1. **Thread as states** (done in v0.1): resolver reads comments as markdown, `statesOf` groups them, the panel draws Petal-style, Mark as / Tag as / Settles work through Forge storage and the Jira comment API.
2. **Rovo agent** (manifest done, untested): `get-issue-states` action returns the same grouping; needs `forge deploy` and a site with Rovo.
3. **Shipped or not**: a context strip with the feature flag's rollout per environment from PostHog, configured through an app settings page with a demo mode. Not started.
4. **Related work and overlap**: issues sharing a component, page or file (via Bitbucket PR file lists and Teamwork Graph). Not started; Teamwork Graph API access to verify first.
5. **Seeded sample issue** on install, so the judge's first screen is full. Not started.
6. **Demo video** under five minutes, opening on the raw thread for five seconds, then the same thread as states.

## Left out on purpose

- AI-guessed states (decision #250): a wrong Decided is worse than none.
- Editing other people's comment bodies (#250).
- Claude Code session cost: raised, not built, until a PostHog event that yields it is confirmed.
- Mermaid diagrams in the panel: untested under Forge's CSP, and nothing in phase 1 needs them.

## Setup still needed on this Mac

- `forge login` with an Atlassian API token (Natalie), then `forge register` replaces the placeholder `app.id`.
- A free Atlassian dev site on her personal email, and the Devpost registration.
