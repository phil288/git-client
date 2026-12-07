# install.sh: AppImage fallback when the .deb can't be used

- **Date:** 2026-12-07
- **Branch:** `main`
- **Status:** done

## Context

`install.sh` installed the `.deb` on Debian/Ubuntu and otherwise fell back to the `.tar.gz` unpacked
into `~/.local`. Every release already ships `gitclient-linux-<arch>.AppImage`. Other projects
(e.g. video2x) point non-Debian users at the AppImage, so the installer now uses it as the fallback.

## Decisions

- New mode `--appimage`; it is the default when there is no `apt-get`/`dpkg` or no `sudo`. `--user`
  (tar.gz) stays available, unchanged, when asked for explicitly.
- The image lives at `$XDG_DATA_HOME/gitclient-appimage/gitclient.AppImage`, outside the tar.gz
  directory, because `install_user` swaps `~/.local/share/gitclient` wholesale. The path has a
  fixed name so the launcher, the menu entry and the in-app update check stay stable.
- Same checksum check as the other modes (`SHA256SUMS`). Replacement is `cp` to `.new` + `mv`
  (atomic; a running app keeps its unlinked image).
- The icon comes from `--appimage-extract resources/icon.png`, which needs no FUSE. A failure only
  costs the icon.
- The two `~/.local` installs share `~/.local/bin/gitclient` and `gitclient.desktop`, so installing
  one removes the other instead of leaving it orphaned. `--uninstall` removes both.
- FUSE 2: warn (with package names per distro) only when `ldconfig -p` shows no `libfuse.so.2`; no
  warning when `ldconfig` is unavailable.
- Ubuntu 23.10+ userns restriction: the AppArmor fix printed for `--user` targets a fixed executable
  path. An AppImage runs from a random `/tmp/.mount_*` path, so instead of a fix that might be wrong
  the installer recommends the `.deb` or `--user`.
- In-app updates: channel `linux-appimage` gets `… | bash -s -- --appimage` only when `$APPIMAGE`
  is the installer's path. A manually downloaded AppImage keeps the release-page link only, so
  nothing ends up installed twice.
- Local builds (`./install.sh --appimage` in a clone) build the `AppImage` target. On arm64 they pass
  the same `appImage.artifactName` override as CI.

## Rejected alternatives

- Keep the tar.gz as the default fallback: it works, but users of other distros expect the AppImage, and it is
  a single file to update.
- Extracting the AppImage (`--appimage-extract`) to avoid FUSE: that is the tar.gz install again.

## What changed

- `install.sh`: `--appimage`, `install_appimage`, shared `integrate_user` / `check_bin_on_path`,
  `check_fuse`, cross-removal of the two `~/.local` installs, uninstall, help text.
- `src/main/updates.ts`: `linuxUpdateCommand` (AppImage case).
- `tests/integration/installScript.test.ts`: AppImage suite (default without apt, upgrade, switching
  to/from `--user`, uninstall).
- README install section.

## Evidence

`npx vitest run tests/integration/installScript.test.ts`: 20 passed.

## Deliberately not done

- No real AppImage was run end to end in tests; a shell script stands in for it (including
  `--appimage-extract`).
- No AppArmor profile for the AppImage (see Decisions).

## How to verify

`npx vitest run tests/integration/installScript.test.ts`. Manually: on a non-Debian distro (or with
`--appimage`), run `curl -fsSL …/install.sh | bash`. You should get `~/.local/bin/gitclient`, which
links to the AppImage, and a GitClient menu entry with its icon.
