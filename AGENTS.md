# AGENTS.md

## Gates

- The `Required` CI job must be green before merge; any failed or cancelled CI job fails it and blocks the merge.
- Trust CI for the state of the repo; run `npm run validate` locally to reproduce it.
- The pre-commit hook (husky + lint-staged, installed by `npm install`) runs Biome format/lint with safe fixes on staged files (zero warnings), then, when any `src/**` TS file or `tsconfig.json` is staged (including deletions and renames), `tsc --noEmit` against a temp snapshot of the index (`scripts/typecheck-staged.mjs`). `node scripts/precommit-regression.mjs` checks the hook in a disposable clone.
- An untracked file can satisfy a local import, but `Required` checks a clean checkout.
- Never bypass hooks with `--no-verify`; fix the reported problem instead.
- Prefer lint rules and types for catching mistakes. Write unit tests for real logic (mapping, validation, amounts, errors), not for asserting that a mock was called or returned what it was given.
