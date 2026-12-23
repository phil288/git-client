# "Open File Location" in file context menus

- **Date:** 2026-12-23
- **Branch:** `feat/reveal-file-location`
- **Status:** done

## Context

In the Changes view (file tree left, diff right) the file context menu offered Show Diff, Stage,
Rollback, Open in Editor and Copy Path, but no way to jump to the file in the OS file manager.

## Decisions

- New IPC channel `shell:revealInFolder` using Electron `shell.showItemInFolder`, so the file
  manager opens the parent folder **with the file selected** (on Linux via the
  `org.freedesktop.FileManager1` D-Bus API, Electron falls back to opening the folder).
- Main-side `revealTarget()` (`src/main/osOpen.ts`): requires an absolute path; if the file is gone
  (deleted change, file from an old commit) it walks up to the nearest existing folder and opens that
  with `shell.openPath`, instead of failing silently.
- Item added to both file menus that sit next to a diff: Changes view and the Log's commit details
  file list. Labelled "Open File Location" to match common IDE wording.

## Rejected alternatives

- Reusing `shell:openInFileManager` with `dirname(path)` — opens the folder but does not select the
  file, and needs path logic in the renderer.
- Restricting paths to the repository root — `openInFileManager`/`openInEditor` accept any absolute
  path already; revealing a location is non-destructive, so no extra check.

## What changed

- `src/main/osOpen.ts`: `revealTarget()`.
- `src/main/index.ts`: `shell:revealInFolder` handler.
- `src/shared/ipc.ts`, `src/renderer/src/lib/api.ts`: channel + preload API `shell.revealInFolder`.
- `src/renderer/src/features/changes/ChangesView.tsx`: menu item (`data-testid="menu-reveal-file"`).
- `src/renderer/src/features/log/CommitDetailsPanel.tsx`: menu item; `FileMenu` now takes `root`.
- Tests: `tests/unit/osOpen.test.ts` (`revealTarget`), `e2e/m7.spec.ts` asserts the item is shown.

## Evidence

`npm run typecheck`, `npm run lint`, `npm test` (35 files, 331 tests) pass;
`E2E_NO_SANDBOX=1 npx playwright test e2e/m7.spec.ts` passes.

## Corrections

None.

## Deliberately not done

- E2E does not click the item: it would launch the real file manager on the test machine.
- Not added to File History / conflicts dialog menus.

## How to verify

`npm run dev`, open a repo with local changes, right-click a file in the Changes tree →
**Open File Location**: file manager opens with the file selected. For a deleted file, its folder
opens. Same from a file in a commit's details in the Log.
