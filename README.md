# Petal for Jira

A Jira issue's discussion, read as states instead of a scroll of comments: Open, Blocked, Decided, Done, one Next. Built on Forge for Codegeist 2026 (Software Teams), reusing the reader from [Petal](https://github.com/natalietdg/petal).

A comment's state is the bold label it opens with (`**Decided:** …`). Mark your own comments from the panel; tag other people's, which the app remembers as "tagged by you". A Decided can name the Open question it settles. A Rovo agent answers "what was decided here" from the same data.

## Run

```
nvm use 22
npm install && npm --prefix static/panel install
npm test                 # the state logic and ADF conversion
npm run build            # syncs Petal's parsers, builds the panel into static/panel/dist
forge login && forge register && forge deploy && forge install
```

`BUILD-PLAN.md` holds the phases and what is left out on purpose.
