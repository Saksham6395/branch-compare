'use strict';
const vscode = require('vscode');
const path = require('node:path');
const { compare, listBranches, listPullRequests, fetchPullRequest, defaultBase } = require('./git');
const { buildTree, filesOf } = require('./tree');

const EMPTY_SCHEME = 'branch-compare-empty';
const STATUS = { A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed', C: 'Copied', T: 'Type changed', U: 'Untracked' };

class BranchCompare {
  constructor(gitApi, state) {
    this.git = gitApi;
    this.state = state;
    this.nodes = [];
    this.viewed = new Set();
    this.changed = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changed.event;
    this.run = 0;
  }

  get repo() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return (folder && this.git.getRepository(folder.uri)) || this.git.repositories[0];
  }

  get root() { return this.repo?.rootUri.fsPath; }

  async base() {
    const picked = this.state.get(`target:${this.root}`);
    if (picked) return picked;
    const ref = vscode.workspace.getConfiguration('branchCompare', this.repo.rootUri).get('defaultBase')
      || await defaultBase(this.git.git.path, this.root);
    return ref && { ref, label: ref };
  }

  async refresh() {
    const run = ++this.run;
    let result, base, error;
    try {
      base = this.repo && await this.base();
      if (base) result = await compare(this.git.git.path, this.root, base.ref);
    } catch (err) {
      error = err.message;
    }
    if (run !== this.run) return; // a newer refresh has started
    this.result = result;
    this.baseName = base?.label;
    this.viewed = new Set(this.state.get(`viewed:${this.root}`, []));
    this.nodes = result ? buildTree(result.files) : [];
    this.view.message = error || (result && result.files.length === 0 ? `No changes against ${base.label}.` : undefined);
    this.updateDescription();
    this.changed.fire();
  }

  updateDescription() {
    if (!this.result) { this.view.description = this.baseName; return; }
    const { files, ahead, behind } = this.result;
    const viewed = files.filter((f) => this.isViewed(f)).length;
    this.view.description = `${this.baseName} · ${viewed}/${files.length} viewed · ${ahead} ahead, ${behind} behind`;
  }

  // The key holds both blob hashes, so a file whose diff changes becomes "not viewed" again.
  viewedKey(file) { return `${file.path}:${file.oldBlob}:${file.newBlob}`; }
  isViewed(file) { return this.viewed.has(this.viewedKey(file)); }

  checkbox(node) {
    return filesOf(node).every((f) => this.isViewed(f))
      ? vscode.TreeItemCheckboxState.Checked : vscode.TreeItemCheckboxState.Unchecked;
  }

  async setViewed(items) {
    for (const [node, checked] of items) {
      for (const file of filesOf(node)) {
        if (checked === vscode.TreeItemCheckboxState.Checked) this.viewed.add(this.viewedKey(file));
        else this.viewed.delete(this.viewedKey(file));
      }
    }
    this.updateDescription();
    this.changed.fire(); // redraw parent and child boxes
    await this.state.update(`viewed:${this.root}`, [...this.viewed]);
  }

  getChildren(node) { return node ? node.children : this.nodes; }

  getTreeItem(node) {
    if (node.kind === 'dir') {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
      item.id = `dir:${node.path}`;
      item.iconPath = vscode.ThemeIcon.Folder;
      item.checkboxState = this.checkbox(node);
      return item;
    }
    const { file } = node;
    const item = new vscode.TreeItem(node.label);
    item.id = `file:${file.path}`;
    item.resourceUri = vscode.Uri.file(path.join(this.root, file.path));
    item.iconPath = vscode.ThemeIcon.File;
    item.description = file.status;
    item.tooltip = `${STATUS[file.status] || file.status}: ${file.oldPath === file.path ? '' : `${file.oldPath} -> `}${file.path}`;
    item.checkboxState = this.checkbox(node);
    item.command = { command: 'branchCompare.openDiff', title: 'Open Diff', arguments: [file] };
    return item;
  }

  async openDiff(file) {
    if (file.submodule) {
      vscode.window.showInformationMessage(`${file.path} is a submodule; it has no text diff.`);
      return;
    }
    const uri = (p) => vscode.Uri.file(path.join(this.root, p));
    const empty = vscode.Uri.from({ scheme: EMPTY_SCHEME, path: `/${file.path}` });
    const isNew = file.status === 'A' || file.status === 'U';
    const left = isNew ? empty : this.git.toGitUri(uri(file.oldPath), this.result.mergeBase);
    const right = file.status === 'D' ? empty : uri(file.path);
    const title = `${path.basename(file.path)} (${this.baseName} ↔ Local)`;
    await vscode.commands.executeCommand('vscode.diff', left, right, title, { preview: true });
  }

  async selectBase() {
    if (!this.repo) { vscode.window.showWarningMessage('Compare Local with Branch: no git repository is open.'); return; }
    const pick = await vscode.window.showQuickPick(this.targets(), {
      placeHolder: 'Compare local files with a branch or pull request', matchOnDescription: true,
    });
    if (!pick) return;
    if (pick.pr) await this.setPullRequest(pick.pr);
    else await this.setBase({ ref: pick.label, label: pick.label });
  }

  async targets() {
    const [branches, prs] = await Promise.all([
      listBranches(this.git.git.path, this.root),
      listPullRequests(this.root).catch(() => undefined),
    ]);
    const separator = (label) => ({ label, kind: vscode.QuickPickItemKind.Separator });
    return [
      separator('Branches'),
      ...branches.map((b) => ({ label: b.name, description: `${b.remote ? 'remote · ' : ''}${b.date}` })),
      separator(prs ? 'Open pull requests' : 'Pull requests need the GitHub CLI (gh), signed in'),
      ...(prs || []).map((pr) => ({ label: `#${pr.number} ${pr.title}`, description: pr.headRefName, pr })),
    ];
  }

  async setPullRequest(pr) {
    try {
      const ref = await vscode.window.withProgress(
        { location: { viewId: 'branchCompare.files' } },
        () => fetchPullRequest(this.git.git.path, this.root, pr),
      );
      await this.setBase({ ref, label: `PR #${pr.number}` });
    } catch (err) {
      vscode.window.showErrorMessage(`Compare Local with Branch: could not download PR #${pr.number}: ${err.message}`);
    }
  }

  async setBase(target) {
    await this.state.update(`target:${this.root}`, target);
    await this.refresh();
  }
}

async function activate(context) {
  const gitApi = (await vscode.extensions.getExtension('vscode.git').activate()).getAPI(1);
  const app = new BranchCompare(gitApi, context.workspaceState);
  app.view = vscode.window.createTreeView('branchCompare.files', {
    treeDataProvider: app,
    showCollapseAll: true,
    manageCheckboxStateManually: true, // the built-in way skips files in folders never expanded
  });

  let timer;
  const refreshSoon = () => { clearTimeout(timer); timer = setTimeout(() => app.refresh(), 500); };
  const watch = (repo) => context.subscriptions.push(repo.state.onDidChange(refreshSoon));
  gitApi.repositories.forEach(watch);

  context.subscriptions.push(
    app.view,
    app.changed,
    { dispose: () => clearTimeout(timer) },
    app.view.onDidChangeCheckboxState((e) => app.setViewed(e.items)),
    gitApi.onDidOpenRepository((repo) => { watch(repo); refreshSoon(); }),
    gitApi.onDidCloseRepository(refreshSoon),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('branchCompare')) refreshSoon(); }),
    vscode.workspace.registerTextDocumentContentProvider(EMPTY_SCHEME, { provideTextDocumentContent: () => '' }),
    vscode.commands.registerCommand('branchCompare.selectBase', () => app.selectBase()),
    vscode.commands.registerCommand('branchCompare.refresh', () => app.refresh()),
    vscode.commands.registerCommand('branchCompare.openDiff', (file) => app.openDiff(file)),
  );
  await app.refresh();
  return app;
}

module.exports = { activate };
