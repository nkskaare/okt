# Working in this repo

Økt is a self-hosted training diary built on the [Open Exercise Specification](https://github.com/nkskaare/open-exercise-specification) (OES). Read `README.md` first. `node_modules/open-exercise-specification/SPEC.md` is the format.

```bash
npm run check && npm test
```

## Rules

- **Never copy or fork the spec.** Its validator, types, vocabulary and packs come from the `open-exercise-specification` package. If the format gets in the way, propose a change to the spec instead of working around it here.
- **The spec is a prerelease.** It adds to and breaks version 0.1 in place, and the app adapts to it. Follow the newest form only. Add nothing for old fields or old data: there is no data of importance yet, and what breaks can be deleted.
- **No AI in storage.** The AI only makes drafts. `Diary.add` and `Diary.replace` validate everything, whoever made it.
- **Logs and packs are insert-only.** `DiaryStore` has no way to change them. Do not add one.
- **Never guess a number.** Something vague becomes a question. What was not said is left out.
- **Code converts units, not the AI.** The AI passes on amounts as they were said.
- **The core stays pure.** `src/core` imports no adapter, database, web or AI library.
- **No training data or secrets in git.** This repo is public, so tests and examples are made up.
- Use only TypeScript that can be erased, since Node runs the source directly.
