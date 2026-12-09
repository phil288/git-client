# Fix Dependabot alerts (tar, dompurify, cross-spawn, minimatch, eslint chain)

- **Date:** 2026-12-09
- **Branch:** `main`
- **Status:** done

## Context

GitHub reported 11 open Dependabot alerts on `main` (9 high, 2 moderate). `gh` is not installed
here, so the alerts were mapped through `npm audit` (23 findings: 1 critical, 2 high, 20 moderate):

| Package | Severity | Pulled in by | Runtime? |
| --- | --- | --- | --- |
| tar 7.5.22 (≈20 advisories, symlink escapes / PAX parsing / DoS) | high | app-builder-lib, node-gyp | build only |
| dompurify 3.4.17 | high | `monaco-editor@0.56.0` (exact pin, overridden) | yes, renderer |
| cross-spawn 7.0.6 | critical | eslint, builder-util, @electron/rebuild | dev/build only |
| minimatch 9.x / 10.x | moderate | eslint, typescript-eslint, app-builder-lib, @electron/universal | dev/build only |
| glob 7, rimraf, temp, electron-winstaller, @electron/asar | moderate | electron-builder | build only |

## Decisions

- `npm audit fix` (lockfile only) — eslint 10.16.0, typescript-eslint 8.75.0, cross-spawn 7.1.2,
  dompurify 3.5.1 (already allowed by the override range).
- Raise `overrides.dompurify` to `^3.5.1` so the lockfile can't fall back to a vulnerable version.
- `overrides.tar: ^8.1.6` — no 7.x release is patched (`<=8.0.1` vulnerable). app-builder-lib and
  node-gyp only use `tar.create` / `tar.extract`, both unchanged in 8.x, which still ships CommonJS.
  It needs Node ≥22, which the project already requires.
- `overrides["minimatch@>=7 <11.0.8"]: ^11.0.12` — targets only the vulnerable range; minimatch 3.x
  and 5.x (glob 7, filelist) are outside it and keep their old callback-era majors. 9/10 → 11 has
  the same named-export API.

## Rejected alternatives

- `npm audit fix --force` — downgrades electron-builder to 25.1.0 and monaco-editor to 0.53.0,
  both breaking, and still doesn't clear glob/temp.
- Overriding `glob` to 15 — `@electron/asar` 3.4.1 and `rimraf` 2 call glob 7's callback API; 15 would
  break packaging.

## What changed

`package.json` (`overrides`), `package-lock.json`.

## Evidence

- `npm audit`: 10 moderate left, 0 high/critical (was 1 critical, 2 high, 20 moderate).
- `npm ls`: tar 8.1.6, dompurify 3.5.1, minimatch 11.0.12 (×5) + 3.1.5 / 5.1.9, cross-spawn 7.1.2.
- `npm run typecheck`, `npm run lint`, `npm test` (348 passed).
- `npm run dist:linux` succeeded: AppImage, tar.gz (75 entries incl. `app.asar`) and deb — exercises
  `tar.create` and minimatch 11 inside app-builder-lib.
- e2e (Monaco + smoke): smoke, commit, conflicts, worktree-conflicts, ai-commit — 13 passed.

## Corrections

None.

## Deliberately not done

- The 10 remaining moderate findings are all one chain inside electron-builder: glob ≤14.0.5 (absolute
  `ignore` patterns bypassed) via `@electron/asar` / `rimraf` 2 / `temp` / `electron-winstaller`. No
  upstream release fixes them (`temp` and `electron-winstaller` are flagged in every version); they only
  run at packaging time against our own files. Revisit when electron-builder 27 is stable.
- `npm run dist:win` not run (no Windows toolchain here); it shares the overridden tar/minimatch.
- Dependabot alerts close by themselves once this reaches `main`; not dismissed by hand.

## How to verify

```bash
npm ci
npm audit
npm ls tar dompurify minimatch cross-spawn
npm run dist:linux
```

Expect only the moderate glob/temp/electron-winstaller chain in `npm audit`, the versions under
Evidence, and a successful package build.
