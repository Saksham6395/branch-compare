# Compare Local with Branch

> **A simple way to compare your local changes with any branch on GitHub.** Pick a branch or an open pull
> request, see every file that differs, and tick off each one as you review it.

A side bar extension for Cursor and VS Code. It shows how your local files differ from any branch or open
pull request you choose, and lets you tick off each file as you review it.

A normal pull request view always compares with the pull request's own base branch. Compare Local with Branch is not tied
to a pull request: you choose what your local files are compared with.

## What you need

- Cursor, or VS Code 1.90 or newer
- [Git](https://git-scm.com/downloads)
- Optional: the [GitHub CLI](https://cli.github.com) (`gh`), only to compare with pull requests

The extension has been tested in Cursor on macOS. It has not yet been tested in VS Code, on Windows or on Linux.

## Install

### From the Extensions section (Cursor)

1. Open **Extensions** in Cursor and search for `saksham6395.compare-local-with-branch`.
2. Press **Install**.

It is not in the VS Code Marketplace yet. For VS Code, use one of the methods below.

### From a terminal: Cursor

```bash
curl -LO https://github.com/Saksham6395/branch-compare/releases/download/v0.3.2/compare-local-with-branch-0.3.2.vsix
cursor --install-extension compare-local-with-branch-0.3.2.vsix
```

### From a terminal: VS Code

```bash
curl -LO https://github.com/Saksham6395/branch-compare/releases/download/v0.3.2/compare-local-with-branch-0.3.2.vsix
code --install-extension compare-local-with-branch-0.3.2.vsix
```

### Manual

1. Open the [latest release](https://github.com/Saksham6395/branch-compare/releases/latest) and download the
   `.vsix` file under **Assets**.
2. In Cursor or VS Code, open the Command Palette (`Cmd+Shift+P` on macOS, `Ctrl+Shift+P` on Windows and Linux).
3. Run **Extensions: Install from VSIX...** and choose the downloaded file.

After any method, run **Developer: Reload Window** from the Command Palette.

If the terminal says `command not found` for `cursor` or `code` on macOS, open the Command Palette in that editor,
run **Shell Command: Install 'cursor' command** (in VS Code: **Shell Command: Install 'code' command in PATH**),
and open a new terminal. You can also use the manual method. In Windows PowerShell, type `curl.exe` instead of `curl`.

To update a copy installed from a file, install the `.vsix` file of a newer release in the same way.

## Use

1. Open a folder that is a Git repository.
2. Open **Compare Local with Branch** in the side bar. If you do not see it, run **View: Show Compare Local with Branch** from the
   Command Palette.
3. Press the branch icon at the top of the view and pick a branch or an open pull request. The choice is
   remembered for each workspace.
4. Click a file to open its diff.
5. Tick the box of a file when you have reviewed it. Tick a folder to mark every file in it.

![Where to click: 1 opens the view, 2 picks a branch, 3 ticks a folder, 4 ticks a file, 5 opens a diff](images/how-to-use.png)

The branch icon (2) opens a list of branches and open pull requests:

![List of branches to compare with](images/pick-branch.png)

The top of the view shows how many files you have viewed, and how many commits you are ahead and behind.
A tick is cleared when the diff of that file changes.

The letter next to a file is its status: `A` added, `M` modified, `D` deleted, `R` renamed, `U` untracked.

### Compare with a pull request

1. Install the [GitHub CLI](https://cli.github.com).
2. Sign in once with `gh auth login`.
3. Press the branch icon again. Open pull requests are listed below the branches.

Picking a pull request downloads its latest commits into `refs/branch-compare/pr/<number>`. None of your
branches change. Pick it again to update it.

## Setting

| Setting | Meaning |
|---------|---------|
| `branchCompare.defaultBase` | Branch to use before you pick one, for example `origin/main`. Empty means the default branch of `origin`. |

## Good to know

- "Local" means the files on disk: committed, uncommitted and untracked. Ignored files are left out.
- The diff starts at the merge base (the last commit both sides share), as in a GitHub pull request.
- With several repositories open, the repository of the first workspace folder is used.

## Troubleshooting

| Problem | What to do |
|---------|------------|
| A remote branch looks out of date | Run `git fetch`. The extension does not fetch branches by itself. |
| No pull requests are listed | Check that `gh auth status` shows you signed in, then press the branch icon again. |
| "HEAD and ... share no history" | The two branches have no common commit. Pick another branch. |
| The view does not appear after installing | Run **Developer: Reload Window**. |

## Build from source

You need [Node.js](https://nodejs.org) 22 or newer. The extension has no other dependencies.

```bash
git clone https://github.com/Saksham6395/branch-compare.git
cd branch-compare
npm test                     # runs the unit tests
npx @vscode/vsce package     # creates the .vsix file
```

Found a bug? [Open an issue](https://github.com/Saksham6395/branch-compare/issues).

## License

[MIT](LICENSE)
