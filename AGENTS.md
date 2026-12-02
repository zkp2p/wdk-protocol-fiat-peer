# AGENTS.md

## Gates

- The `Required` CI job must be green before merge; any failed or cancelled CI job fails it and blocks the merge.
- Trust CI for the state of the repo; run `npm run validate` locally to reproduce it.
- The pre-commit hook (husky + lint-staged, installed by `npm install`) runs Biome format/lint with safe fixes on staged files (zero warnings) and an incremental `tsc --noEmit` when `src/**/*.ts` or `tsconfig.json` is staged.
- Never bypass hooks with `--no-verify`; fix the reported problem instead.
- Prefer lint rules and types for catching mistakes. Write unit tests for real logic (mapping, validation, amounts, errors), not for asserting that a mock was called or returned what it was given.
