// Staged-only pre-commit gate (run by .husky/pre-commit).
export default {
  // Format + lint (safe fixes written and restaged by lint-staged); any warning fails.
  '*.{js,cjs,mjs,ts,cts,mts,json,jsonc}': 'biome check --write --error-on-warnings --no-errors-on-unmatched',
  // Project-wide incremental typecheck when a typechecked input changes. A function ignores
  // the staged file list so tsc keeps using tsconfig.json instead of per-file arguments.
  '{src/**/*.ts,tsconfig.json}': () =>
    'tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/tsc/precommit.tsbuildinfo',
};
