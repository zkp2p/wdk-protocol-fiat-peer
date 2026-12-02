// Staged-only pre-commit gate (run by .husky/pre-commit, default backup stash kept).
// Typechecking runs afterwards against the Git index in scripts/typecheck-staged.mjs, not here, because
// lint-staged tasks see the working tree (including untracked files) and never see deletions.
export default {
  // Format + lint (safe fixes written and restaged by lint-staged); any warning fails.
  '*.{js,cjs,mjs,ts,cts,mts,json,jsonc}': 'biome check --write --error-on-warnings --no-errors-on-unmatched',
};
