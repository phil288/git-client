# First release preparation, README rewrite and dependency fixes

- **Date:** 2026-12-24
- **Branch:** `feat/release-installers-readme-security`
- **Status:** done

## Context

The README's install commands returned 404: the repository had no release. The Release workflow only
runs on `v*` tags, none was ever pushed, and it had never run. CI on `main` was also failing.

## Decisions

- Release with the existing workflow and the version already in `package.json` (`v0.1.0`).
  `docs/RELEASING.md` now covers the first release, where there is no version to bump.
- `tests/unit/releaseAssets.test.ts` ties together the asset names in `electron-builder.yml`,
  `install.sh`, `install.ps1` and `release.yml`: a rename in one of them would only show up as a 404.
- `install.sh`: `grep -q` after a pipe replaced by `grep >/dev/null`. With `pipefail`, an early `grep -q`
  exit can kill the producer with SIGPIPE, which read as "FUSE 2 not found".
- Symlink conflicts are offered as whole sides, like binaries, and saving a resolution refuses paths
  that resolve outside the working tree or into `.git`. "Mark as resolved" keeps a dangling symlink.
- `shell:openInFileManager` only accepts folders. The `shell:showInFolder` channel had no handler or
  caller and was removed; a test now compares the allowlist with the registered handlers.
- `.deb`: added `libgbm1` and `libasound2`. electron-builder's defaults omit them, so on a system without a
  desktop the package installed but the app did not start.
- `postinstall` runs `install-electron`. Electron 44 no longer downloads itself on `npm install`, and
  electron-vite does not trigger it, so `npm run dev` on a fresh clone failed with "Electron uninstall".
- Build artifacts (`*.tsbuildinfo`) are no longer tracked.
- Dependencies: Vite 7.3.8, and an override for `semver` because electron-builder and electron-updater
  pin 7.7.x.
- README cut to what a first-time reader needs. Install options moved to `docs/INSTALL.md`, forking to
  `docs/RELEASING.md`; the milestone table and FAQ were dropped as repetition.

## Rejected alternatives

- Moving to Vite 8 for the advisory: electron-vite 5 supports Vite up to 7, and 7.3.8 has the fix.
- `npm audit fix --force` for semver: it changes electron-builder's version; the override does not.

## Evidence

- Unit and integration tests, typecheck, lint, shellcheck and `npm audit` clean; e2e 39 passed.
- `install.sh` against a local mirror of the built packages, in clean containers. Ubuntu 24.04: default,
  re-run, `--user`, `--appimage`, `--uninstall`, `--purge`, wrong checksum. Fedora 41: the same without
  the `.deb`, falling back to the AppImage.
- The installed `.deb` opens a window on Ubuntu 22.04, 24.04 and Debian 12 (Xvfb, `--no-sandbox` because
  of the container).

## Deliberately not done

- The Windows and arm64 packages are only built by the Release workflow.

## How to verify

`npm run typecheck && npm run lint && npm test && npm audit`, then `npm run dist:linux` and
`./install.sh --user`.
