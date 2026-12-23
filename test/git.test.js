'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { compare, listBranches } = require('../src/git');
const { buildTree, filesOf } = require('../src/tree');

function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-compare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' });
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  const commit = (msg) => { git('add', '-A'); git('commit', '-qm', msg); };
  git('init', '-qb', 'main');
  write('keep.txt', 'one\n'); write('gone.txt', 'bye\n'); write('a/b/old name.txt', 'line\n'.repeat(20));
  commit('base');
  git('checkout', '-qb', 'feature');
  write('keep.txt', 'two\n'); write('a/b/[new] é.txt', 'new\n');
  fs.rmSync(path.join(dir, 'gone.txt'));
  fs.renameSync(path.join(dir, 'a/b/old name.txt'), path.join(dir, 'a/b/moved.txt'));
  commit('feature work');
  git('checkout', '-q', 'main'); write('main-only.txt', 'x\n'); commit('main moves on');
  git('checkout', '-q', 'feature');
  return { dir, git, write };
}

test('compares from the merge base and handles add, modify, delete, rename', async (t) => {
  const { dir } = makeRepo(t);
  const r = await compare('git', dir, 'main');
  assert.deepStrictEqual([r.ahead, r.behind], [1, 1]);
  const got = r.files.map((f) => [f.status, f.oldPath, f.path]).sort();
  assert.deepStrictEqual(got, [
    ['A', 'a/b/[new] é.txt', 'a/b/[new] é.txt'],
    ['D', 'gone.txt', 'gone.txt'],
    ['M', 'keep.txt', 'keep.txt'],
    ['R', 'a/b/old name.txt', 'a/b/moved.txt'],
  ]); // main-only.txt must not appear
});

test('reports a missing branch and unrelated history', async (t) => {
  const { dir, git } = makeRepo(t);
  await assert.rejects(compare('git', dir, 'nope'), /not found: nope/);
  await assert.rejects(compare('git', dir, '--output=x'), /not found/);
  git('checkout', '-q', '--orphan', 'island'); git('commit', '-qm', 'island');
  await assert.rejects(compare('git', dir, 'main'), /share no history/);
});

test('includes uncommitted and untracked files, and notices later edits', async (t) => {
  const { dir, write } = makeRepo(t);
  const find = async (p) => (await compare('git', dir, 'main')).files.find((f) => f.path === p);
  const committed = await find('keep.txt');
  write('keep.txt', 'three\n'); write('a/un tracked.txt', 'u\n');
  const edited = await find('keep.txt');
  assert.notStrictEqual(edited.newBlob, committed.newBlob);
  assert.match(edited.newBlob, /[1-9a-f]/);
  const untracked = await find('a/un tracked.txt');
  assert.strictEqual(untracked.status, 'U');
  assert.match(untracked.newBlob, /[1-9a-f]/);
  write('keep.txt', 'one\n'); // back to the content of main: no longer a change
  assert.strictEqual(await find('keep.txt'), undefined);
});

test('lists branches', async (t) => {
  const { dir } = makeRepo(t);
  assert.deepStrictEqual((await listBranches('git', dir)).map((b) => b.name).sort(), ['feature', 'main']);
});

test('joins single-child folders and keeps every file', () => {
  const file = (p) => ({ path: p });
  const tree = buildTree(['x/y/z/1.txt', 'x/y/z/2.txt', 'x/y/w/3.txt', 'top.txt'].map(file));
  assert.deepStrictEqual(tree.map((n) => n.label), ['x/y', 'top.txt']);
  assert.deepStrictEqual(tree[0].children.map((n) => n.path), ['x/y/w', 'x/y/z']);
  assert.deepStrictEqual(filesOf(tree[0]).map((f) => f.path), ['x/y/w/3.txt', 'x/y/z/1.txt', 'x/y/z/2.txt']);
});
