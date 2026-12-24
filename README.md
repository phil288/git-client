# GitClient

[![CI](https://github.com/phil288/git-client/actions/workflows/ci.yml/badge.svg)](https://github.com/phil288/git-client/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/phil288/git-client)](https://github.com/phil288/git-client/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A free, open-source Git GUI for Linux and Windows: commit graph, hunk staging, interactive rebase and
a 3-way merge editor. For developers who like the Git tools built into IDEs but work in VS Code,
Neovim, Zed or a terminal.

```bash
curl -fsSL https://raw.githubusercontent.com/phil288/git-client/main/install.sh | bash
```

Windows (PowerShell): `irm https://raw.githubusercontent.com/phil288/git-client/main/install.ps1 | iex`

![GitClient log view: commit graph, branches, tags, commit details and side-by-side diff](docs/images/log-dark.png)

## Features

- **Commit log** — lane graph in a virtualized table, side-by-side diffs, and filters by text, regex,
  author, branch, date and path.
- **Branches** — smart checkout, merge, rebase, compare, fetch/pull/push, upstream tracking.
- **Interactive rebase** — reword, squash, fixup, drop and reorder in a dialog, with a backup ref and
  one-click undo.
- **Commit window** — stage files or single hunks, amend, sign off, commit and push.
- **3-way merge editor** — Yours/Theirs labels that stay correct during a rebase, automatic resolution of
  simple conflicts, editable result.
- **Stash, blame, file history, reflog, tags, remotes and worktrees.**
- **Git Console** (`Alt+9`) — every git command the app runs, with duration and output.
- **Optional AI help** — commit messages and conflict resolution through a coding CLI you already have
  installed. Tested with Claude Code and Cursor; Codex, Copilot and Gemini are wired up but unverified.

![GitClient 3-way merge editor resolving a rebase conflict](docs/images/merge-editor-dark.png)

There is no account and no telemetry. The app itself only contacts GitHub, to check for updates, and
you can turn that off. If you use an AI feature, your CLI sends the diff or conflicted file to its own
provider.

## Install

| Platform | Package | Command |
| --- | --- | --- |
| Ubuntu, Debian | `.deb` | the one-liner above |
| Other Linux (x64) | AppImage | the same one-liner picks it automatically |
| Linux without sudo | tar.gz or AppImage | add `-s -- --user` or `-s -- --appimage` after `bash` |
| Windows 10/11 | per-user installer | the PowerShell line above |

Downloads are checked against the release's `SHA256SUMS`. To uninstall on Linux, add `-s -- --uninstall`.
You need git 2.30 or newer; macOS is not packaged. All options, manual downloads and installing from a
clone: [docs/INSTALL.md](docs/INSTALL.md).

Then open a repository from the menu, or with `gitclient .` in a terminal.

## Design decisions

**Git runs as a process with an argument array, never through a shell.** The alternative, building
command strings, turns a branch name or path into something a shell can interpret. All git calls go
through [`GitRunner`](src/main/git/runner.ts), and ESLint fails on `exec` and `shell: true`. *Trade-off:*
values starting with `-` still need their own checks, and Windows `.cmd` launchers need special handling.

**The renderer is untrusted and talks to the main process over a typed allowlist.** It is sandboxed and can
only call the channels in [`ipc.ts`](src/shared/ipc.ts); a channel missing from either the type map or the
allowlist is a compile error. Handlers return a result envelope instead of throwing, because a plain
`ipcMain.handle` error loses git's stderr. *Trade-off:* a new feature touches the contract, a git module, a handler and the renderer.

**Interactive rebase is scripted, and every rewrite leaves a backup ref.** The app writes the todo list and
passes git a small sequence editor, so [git does the rebase](src/main/git/rewrite.ts) and an interrupted one
can be finished from a terminal. *Trade-off:* git runs that editor through its own shell, so those paths
must be quoted, and reordering across merge commits is refused.

**Only the active tab is mounted.** Keeping every tab alive would preserve its state for free, but would not
scale once each tab holds a 100,000-commit log. *Trade-off:* anything worth keeping has to be stored
explicitly in the [tabs store](src/renderer/src/stores/tabs.ts).

**The AI answers one block per conflict; the app builds the file.** Asking for the whole resolved file took
253 s for a 93 KB file with 31 conflicts, against 23 s for the blocks alone, and could change unrelated
lines. *Trade-off:* a [stricter answer format](src/shared/aiMerge.ts) to parse, with a retry for unusable
answers ([measurements](docs/tasks/2026-12-07-ai-merge-per-conflict-answers.md)).

Each larger change has a record with its rejected alternatives in [docs/tasks](docs/tasks/README.md).

## Development

Node.js 22.12+ and git 2.30+.

```bash
npm install          # also downloads Electron (about 100 MB)
npm run dev          # hot reload
npm run typecheck && npm run lint && npm test
npm run test:e2e     # builds, then drives the real app with Playwright
npm run dist:linux   # .deb, AppImage and tar.gz in dist/ (dist:win on Windows)
```

E2E tests need `E2E_NO_SANDBOX=1` where the Chromium sandbox cannot start, such as CI. Only the tests pass
`--no-sandbox`; the app never does.

```
src/shared/     IPC contract, types and pure logic (graph lanes, 3-way merge)
src/main/       Electron main process; git/ holds the runner and one module per area
src/preload/    the bridge exposed to the renderer
src/renderer/   React 19, Tailwind 4, Zustand, TanStack Query, Monaco
tests/, e2e/    Vitest on real temporary repositories; Playwright on the built app
```

Conventions and the steps for adding a feature are in [AGENTS.md](AGENTS.md), contribution guidelines in
[CONTRIBUTING.md](CONTRIBUTING.md), releasing and forking in [docs/RELEASING.md](docs/RELEASING.md).
Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
