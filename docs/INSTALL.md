# Installing GitClient

The short version is in the [README](../README.md#install). This page covers the options, what the
installers do, and installing from a clone.

## Linux

```bash
curl -fsSL https://raw.githubusercontent.com/phil288/git-client/main/install.sh | bash
```

On Debian/Ubuntu this downloads the `.deb`, verifies its SHA-256 against the release's `SHA256SUMS`,
and installs it with `apt` (it asks for `sudo` and says why). apt pulls in dependencies (including
`git`), the menu entry, the `gitclient` command and the Chromium sandbox/AppArmor setup.

Where the `.deb` can't be used (no `apt`/`dpkg`, or no `sudo`) it installs the AppImage instead,
verified the same way. AppImages need FUSE 2 (`libfuse.so.2`); the installer warns with the package
name per distro when it is missing.

Options go after `bash -s --`, for example `… | bash -s -- --user`:

| Option | Env var | Effect |
| --- | --- | --- |
| `--appimage` | | No sudo: AppImage in `~/.local/share/gitclient-appimage`, `~/.local/bin/gitclient` and a menu entry |
| `--user` | | No sudo: tar.gz in `~/.local/share/gitclient`, `~/.local/bin/gitclient` and a menu entry |
| `--version v0.1.0` | `GITCLIENT_VERSION` | Install that release instead of the latest |
| `--uninstall` | | Remove GitClient (settings in `~/.config/GitClient` are kept) |
| `--uninstall --purge` | | Also delete settings |
| `--quiet` | `GITCLIENT_QUIET=1` | Only errors and the result |
| | `GITHUB_TOKEN` | Optional: raises the GitHub API rate limit (or for a private fork) |

Running the installer again upgrades. On Ubuntu 23.10+ a `--user` install cannot ship the AppArmor
profile the Chromium sandbox needs; the installer detects this and prints the exact one-line fix (it
never launches with `--no-sandbox`).

### From a clone

`./install.sh` in a clone installs your local build instead of downloading, with the same `--user`
and `--appimage` options. If the package in `dist/` is missing or older than the sources it is built
first, as your user, never as root. `--rebuild` forces a build; `--remote` (or `--version`) downloads
a release instead. Local builds have no `SHA256SUMS`, so that check is skipped.

## Windows 10/11

PowerShell 5.1 or 7:

```powershell
irm https://raw.githubusercontent.com/phil288/git-client/main/install.ps1 | iex
```

Downloads `gitclient-windows-x64-setup.exe`, verifies its SHA-256, and runs the per-user installer
silently (`%LOCALAPPDATA%\Programs`, no admin rights). It adds Start-menu and desktop shortcuts, puts
`gitclient` on your user PATH and registers "Open in GitClient" on folders (toggle in Settings).
If Git for Windows is missing it tells you to run `winget install --id Git.Git -e`. The installer is
not code-signed, so SmartScreen may warn when you download and run it by hand.

`irm | iex` cannot pass parameters, so options are environment variables (or parameters when you save
and run the script):

| Parameter | Env var | Effect |
| --- | --- | --- |
| `-Version v0.1.0` | `GITCLIENT_VERSION` | Install that release |
| `-Uninstall` | `GITCLIENT_UNINSTALL=1` | Run the uninstaller silently (settings in `%APPDATA%\GitClient` are kept) |
| `-Quiet` | `GITCLIENT_QUIET=1` | Only errors and the result |
| | `GITHUB_TOKEN` | Optional: raises the GitHub API rate limit (or for a private fork) |

## Manual download

Every [release](https://github.com/phil288/git-client/releases) uses the same asset names:
`gitclient-linux-x64.deb`, `gitclient-linux-x64.AppImage`, `gitclient-linux-x64.tar.gz`,
`gitclient-windows-x64-setup.exe` and `SHA256SUMS`. A Linux arm64 build is attempted for each release.

## Updates

GitClient checks the latest GitHub release at startup (Settings → General) and from Help → Check for
Updates. On Windows it downloads and restarts into the new version. On Linux it shows the matching
install one-liner to copy, plus a link to the release page.
