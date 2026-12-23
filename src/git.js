'use strict';
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

const SUBMODULE_MODE = '160000';

function run(command, cwd, args, input) {
  // Optional locks off: a background diff must never block the user's own git commands.
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { cwd, env, maxBuffer: 256 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim() || err.message));
      else resolve(stdout);
    });
    child.stdin.on('error', () => {}); // the exit code already reports the failure
    child.stdin.end(input);
  });
}

async function resolveCommit(git, cwd, ref) {
  const out = await run(git, cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`])
    .catch(() => { throw new Error(`Branch or commit not found: ${ref}`); });
  return out.trim();
}

/** Parses `git diff --raw -z`. Renames and copies carry two paths, everything else one. */
function parseRaw(out) {
  const parts = out.split('\0');
  const files = [];
  for (let i = 0; i < parts.length && parts[i]; ) {
    const [oldMode, newMode, oldBlob, newBlob, status] = parts[i++].slice(1).split(' ');
    const oldPath = parts[i++];
    const path = /^[RC]/.test(status) ? parts[i++] : oldPath;
    files.push({
      status: status[0], path, oldPath, oldBlob, newBlob,
      submodule: oldMode === SUBMODULE_MODE || newMode === SUBMODULE_MODE,
    });
  }
  return files;
}

/** git reports no hash for uncommitted content, so hash those files to notice later edits. */
async function hashLocalFiles(git, cwd, files) {
  const pending = [];
  for (const file of files) {
    if (file.status === 'D' || !/^0*$/.test(file.newBlob) || file.path.includes('\n')) continue;
    const stat = await fs.lstat(path.join(cwd, file.path)).catch(() => undefined);
    if (stat?.isFile()) pending.push(file);
  }
  if (pending.length === 0) return;
  const out = await run(git, cwd, ['hash-object', '--stdin-paths'], pending.map((f) => `${f.path}\n`).join(''))
    .catch(() => ''); // a file may vanish meanwhile; the next refresh corrects it
  const hashes = out.split('\n');
  pending.forEach((file, i) => { file.newBlob = hashes[i] || file.newBlob; });
}

/** Merge base of `base` and HEAD, against the files on disk (committed, uncommitted and untracked). */
async function compare(git, cwd, base) {
  const [baseCommit, head] = await Promise.all([resolveCommit(git, cwd, base), resolveCommit(git, cwd, 'HEAD')]);
  const mergeBase = (await run(git, cwd, ['merge-base', baseCommit, head])
    .catch(() => { throw new Error(`HEAD and ${base} share no history`); })).trim();
  const [raw, untracked, counts] = await Promise.all([
    run(git, cwd, ['diff', '--raw', '-z', '-M', '--no-abbrev', '--no-ext-diff', '--ignore-submodules=dirty', mergeBase, '--']),
    run(git, cwd, ['ls-files', '--others', '--exclude-standard', '-z']),
    run(git, cwd, ['rev-list', '--left-right', '--count', `${head}...${baseCommit}`]),
  ]);
  const [ahead, behind] = counts.trim().split(/\s+/).map(Number);
  const files = parseRaw(raw);
  const known = new Set(files.map((f) => f.path));
  for (const name of untracked.split('\0')) {
    // A trailing slash is a nested repository, not a file.
    if (!name || name.endsWith('/') || known.has(name)) continue;
    files.push({ status: 'U', path: name, oldPath: name, oldBlob: '', newBlob: '', submodule: false });
  }
  await hashLocalFiles(git, cwd, files);
  return { mergeBase, ahead, behind, files };
}

async function listBranches(git, cwd) {
  const out = await run(git, cwd, ['for-each-ref', '--sort=-committerdate',
    '--format=%(refname)%00%(refname:short)%00%(committerdate:relative)%00%(symref)', 'refs/heads', 'refs/remotes']);
  return out.split('\n').filter(Boolean).map((l) => l.split('\0'))
    .filter(([, , , symref]) => !symref)
    .map(([ref, name, date]) => ({ name, date, remote: ref.startsWith('refs/remotes/') }));
}

async function defaultBase(git, cwd) {
  const out = await run(git, cwd, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).catch(() => '');
  return out.trim() || undefined;
}

/** Open pull requests, through the GitHub CLI and its own login. */
async function listPullRequests(cwd) {
  const out = await run('gh', cwd, ['pr', 'list', '--state', 'open', '--limit', '200',
    '--json', 'number,title,headRefName,url']);
  return JSON.parse(out);
}

/** Downloads the head of a pull request into a private ref; no branch is created or moved. */
async function fetchPullRequest(git, cwd, pr) {
  const repoUrl = pr.url.replace(/\/pull\/\d+$/, '');
  const slug = new URL(repoUrl).pathname.slice(1).toLowerCase();
  const remotes = (await run(git, cwd, ['remote', '-v'])).split('\n').map((l) => l.split(/\s+/));
  const remote = remotes.find(([, url]) => url && new RegExp(`[/:]${slug}(\\.git)?/?$`).test(url.toLowerCase()));
  const ref = `refs/branch-compare/pr/${pr.number}`;
  await run(git, cwd, ['fetch', '--no-tags', '--no-write-fetch-head', remote ? remote[0] : repoUrl,
    `+refs/pull/${pr.number}/head:${ref}`]);
  return ref;
}

module.exports = { compare, listBranches, listPullRequests, fetchPullRequest, defaultBase, parseRaw };
