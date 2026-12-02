// Pre-commit post-step (run by .husky/pre-commit after lint-staged has formatted, linted and restaged).
// lint-staged restores unstaged work before this runs and never passes deleted paths to tasks, so when
// any typechecked input is staged (added, modified, renamed or deleted), typecheck a private snapshot of
// the Git index instead of the working tree.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TYPECHECKED = /^src\/.+\.[cm]?tsx?$|^tsconfig\.json$/;

function git(...args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`);
  return result.stdout;
}

const staged = git('diff', '--cached', '--name-only', '--no-renames', '-z')
  .split('\0')
  .filter((file) => TYPECHECKED.test(file));
if (staged.length > 0) {
  console.log(`Typechecking the staged snapshot (${staged.length} typechecked file(s) changed)`);
  const modules = join(git('rev-parse', '--show-toplevel').trim(), 'node_modules');
  const snapshot = mkdtempSync(join(tmpdir(), 'precommit-index-'));
  // Let an interrupted tsc return here so the snapshot is still removed.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {});
  try {
    git('checkout-index', '--all', `--prefix=${snapshot}/`);
    symlinkSync(modules, join(snapshot, 'node_modules'), 'dir');
    // Buildinfo stays private to the snapshot: a shared cache keyed on ever-changing snapshot paths measured
    // within noise of a cold run and would be shared mutable state between concurrent commits.
    const tsc = spawnSync(
      process.execPath,
      [
        join(modules, 'typescript/bin/tsc'),
        ...['--noEmit', '--incremental', '--project', snapshot],
        ...['--tsBuildInfoFile', join(snapshot, '.tsbuildinfo')],
      ],
      { stdio: 'inherit' },
    );
    process.exitCode = tsc.status ?? 1;
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}
