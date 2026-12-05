// Regression check for the installed pre-commit hook: `node scripts/precommit-regression.mjs`.
// Runs in a disposable clone of HEAD (dependencies linked from this checkout), so it is safe from a dirty
// checkout and never touches this checkout's index, working tree, stash or node_modules/.cache.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_|HUSKY)/.test(key)));
const run = (cwd, cmd, ...args) => {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
};
const must = (cwd, cmd, ...args) => {
  const r = run(cwd, cmd, ...args);
  if (!r.ok) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.out}`);
  return r.out;
};
const check = (cond, message, detail = '') => {
  if (!cond) throw new Error(`FAIL: ${message}\n${detail}`);
  console.log(`ok - ${message}`);
};

const source = must('.', 'git', 'rev-parse', '--show-toplevel').trim();
const head = must(source, 'git', 'rev-parse', 'HEAD').trim();
const scratch = mkdtempSync(join(tmpdir(), 'precommit-regression-'));
const repo = join(scratch, 'repo');
env.TMPDIR = join(scratch, 'tmp');
mkdirSync(env.TMPDIR);
const snapshots = () => readdirSync(env.TMPDIR).filter((entry) => entry.startsWith('precommit-index-'));
const git = (...args) => must(repo, 'git', ...args);
const write = (file, text) => writeFileSync(join(repo, file), text);
const read = (file) => readFileSync(join(repo, file), 'utf8');
const state = () => [git('rev-parse', 'HEAD'), git('write-tree'), git('diff', '--binary'), git('stash', 'list')];
const status = () => git('status', '--porcelain', '-z', '--untracked-files=all');
const commit = (message) => {
  const started = performance.now();
  const r = run(repo, 'git', 'commit', '-q', '-m', message);
  return { ...r, ms: Math.round(performance.now() - started) };
};
const MISSING_ERRORS = /TS2307: Cannot find module '\.\/errors\.ts'/;
const expectRejected = (label, error = MISSING_ERRORS) => {
  const before = [...state(), status()];
  const r = commit(label);
  check(!r.ok, `${label}: commit rejected`, r.out);
  check(r.out.includes('Typechecking the staged snapshot') && error.test(r.out), `${label}: staged error`, r.out);
  check(!/command not found|ENOENT|could not determine executable/i.test(r.out), `${label}: tools ran`, r.out);
  check(JSON.stringify([...state(), status()]) === JSON.stringify(before), `${label}: index, tree, stash unchanged`);
  check(!snapshots().length, `${label}: snapshot dir removed`, snapshots().join('\n'));
};

try {
  must(scratch, 'git', 'clone', '-q', '--no-checkout', source, repo);
  git('checkout', '-q', '--detach', head);
  git('config', 'user.name', 'precommit-regression');
  git('config', 'user.email', 'precommit-regression@example.invalid');
  // Link each installed dependency but give the clone its own node_modules/.cache.
  mkdirSync(join(repo, 'node_modules'));
  for (const entry of readdirSync(join(source, 'node_modules'))) {
    if (entry !== '.cache') symlinkSync(join(source, 'node_modules', entry), join(repo, 'node_modules', entry));
  }
  must(repo, process.execPath, 'node_modules/husky/bin.js');

  // 1. Stage only the deletion; the untracked leftover copy would satisfy the import in the working tree.
  git('rm', '-q', '--cached', 'src/errors.ts');
  expectRejected('cached deletion with untracked copy');
  git('reset', '-q');

  // 2. Stage only the deletion; unstaged edits to the tracked importers make the working tree compile.
  const errors = read('src/errors.ts');
  git('rm', '-q', 'src/errors.ts');
  write('src/protocol.ts', read('src/protocol.ts').replace("import { PeerFiatError } from './errors.ts';\n", errors));
  write('src/index.ts', read('src/index.ts').replace("from './errors.ts'", "from './protocol.ts'"));
  check(
    run(repo, process.execPath, 'node_modules/typescript/bin/tsc', '--noEmit').ok,
    'masked working tree passes tsc',
  );
  expectRejected('deletion masked by unstaged importer edits');
  git('reset', '-q', '--hard');

  // 3. Stage only a rename; importers still name the old path.
  git('mv', 'src/errors.ts', 'src/renamed-errors.ts');
  expectRejected('rename without importer updates');
  git('reset', '-q', '--hard');

  // 4. Stage a type error in a modified file; an unstaged fix makes the working tree compile.
  const types = read('src/types.ts');
  write('src/types.ts', `${types}export const broken: number = 'staged';\n`);
  git('add', 'src/types.ts');
  write('src/types.ts', `${types}export const broken: number = 1;\n`);
  expectRejected('type error masked by unstaged fix', /src\/types\.ts\(\d+,\d+\): error TS2322/);
  git('reset', '-q', '--hard');

  // 5. Positive: normal source commits preserve a partially staged file and an unfinished config.
  const timings = [];
  const config = 'lint-staged.config.js';
  const originalConfig = read(config);
  const unfinishedConfig = `${originalConfig}\nexport const draft = {\n`;
  write(config, unfinishedConfig);
  for (let i = 1; i <= 4; i++) {
    write('src/types.ts', `${types}// staged ${i}\n`);
    git('add', 'src/types.ts');
    write('src/types.ts', `${types}// staged ${i}\n// unstaged\n`);
    const r = commit(`normal source change ${i}`);
    check(r.ok, `normal source commit ${i} accepted (${r.ms} ms)`, r.out);
    check(read('src/types.ts').endsWith('// unstaged\n'), `normal source commit ${i} kept the unstaged hunk`);
    timings.push(r.ms);
    git('checkout', '--', 'src/types.ts');
  }
  check(read(config) === unfinishedConfig, 'unfinished unstaged lint-staged config is kept');
  check(git('show', `HEAD:${config}`) === originalConfig, 'committed lint-staged config is unchanged');
  write(config, originalConfig);

  // 6. Positive: multiple unimported deletions with awkward names pass the snapshot typecheck.
  const odd = ["src/odd name 'q' $(x) ;.ts", 'src/dash-ü.mts'];
  for (const file of odd) write(file, 'export const unused = 1;\n');
  git('add', '--', ...odd);
  check(commit('add unimported files').ok, 'adding awkward filenames accepted');
  git('rm', '-q', '--', ...odd);
  const r = commit('delete unimported files');
  check(r.ok && r.out.includes('Typechecking the staged snapshot'), 'snapshot typecheck accepts safe deletions', r.out);
  check(!snapshots().length, 'snapshot dir removed after success', snapshots().join('\n'));

  // 7. Positive: untracking a doc that has local-only edits, plus a separate staged TS change, keeps the doc.
  const readme = `${read('README.md')}local-only line\n`;
  git('rm', '-q', '--cached', 'README.md');
  write('README.md', readme);
  write('src/types.ts', `${types}// docs case\n`);
  git('add', 'src/types.ts');
  const docs = commit('untrack README with a staged TS change');
  check(docs.ok, 'untracked doc + staged TS change accepted', docs.out);
  check(read('README.md') === readme, 'untracked doc kept its local-only edits');
  check(git('ls-tree', '--name-only', 'HEAD', 'README.md') === '', 'doc removed from the commit');
  check(status() === '?? README.md\0', 'only the untracked doc remains', status());
  console.log(`warm normal source commit ms: ${timings.slice(1).join(', ')}`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
