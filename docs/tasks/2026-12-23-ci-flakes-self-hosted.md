# Fix flaky CI (Windows timing, rewrite e2e) and add a self-hosted job

- **Date:** 2026-12-23
- **Branch:** `fix/ci-flakes`
- **Status:** done

## Context

CI on `main` failed on the last three pushes (5e40b4e, d9e9e37, 0b690b8), two distinct flakes:

1. **Windows, `npm test`** — `tests/integration/resolveConflicts.test.ts` › "resolves them a few
   at a time…" asserted wall-clock time `< 3200 ms`; the runner took 3590 / 4427 / 4761 ms.
   Spawning git + node per fake AI request is slow on `windows-latest`, so the bound measured
   process startup, not concurrency.
2. **Linux, e2e** — `e2e/rewrite.spec.ts`: `getByTestId('log-row').filter({ hasText: 'c2' })`
   hit a strict-mode violation, *"resolved to 2 elements"*. The row shows the short hash, and a
   random hash containing `c2` matched too (passed on the latest run: depends on the hashes).

The user also asked for CI to run on a self-hosted runner.

## Decisions

- Concurrency test: the three slow fake requests (f00–f02) now **rendezvous** — each writes a
  marker and waits until three markers exist (6 s deadline), then they answer in reverse order.
  They can only succeed when sent in parallel, so the test proves concurrency without any time
  bound. On deadline the fake returns a wrong resolution, so the failure reads
  `requests were not sent in parallel` instead of a test timeout.
- Rewrite e2e: match the subject cell exactly (`has: getByText('c2', { exact: true })`), the same
  pattern the spec already used after Undo.
- Self-hosted: new `self-hosted` job in `ci.yml` (`runs-on: [self-hosted, linux]`), same steps as
  the Linux job minus the `apt-get` install. Gated by `vars.SELF_HOSTED_CI == 'true'` and
  `github.event_name == 'push'`.

## Rejected alternatives

- Raising the time bound — still a wall clock on shared runners, just a later flake.
- Ungated `runs-on: self-hosted` — no runner is registered for the repo (Actions API reported 0
  runners), so every push would leave a job queued and CI pending until GitHub times it out.
- Running the self-hosted job on `pull_request` — the repo is public; fork PRs would execute
  arbitrary code on the user's machine.
- Replacing the GitHub-hosted jobs with self-hosted — the user asked for "too", and the hosted
  Windows job is the only Windows coverage.

## What changed

- `tests/integration/resolveConflicts.test.ts` — rendezvous instead of wall-clock assertion.
- `e2e/rewrite.spec.ts` — exact subject match.
- `.github/workflows/ci.yml` — `self-hosted` job.

## Evidence

- Mutation check: with `AI_CONCURRENCY = 1` the test fails with
  `+ requests were not sent in parallel`; with 3 it passes (restored, `src/` unchanged).
- Timing test passes 3/3 with every core busy (`nproc` busy loops) and 5/5 full-file runs.
- `npm run typecheck`, `npm run lint`, `npm test` (36 files, 348 tests) pass.
- `npx playwright test e2e/rewrite.spec.ts --repeat-each=8`: 8/8.
- Full e2e suite locally: 38 passed, 1 failed — `e2e/window-state.spec.ts` (window not maximized
  after relaunch). It passes alone (`--repeat-each=2`: 2/2); the full run was on a Wayland desktop,
  not CI's xvfb + openbox, and that spec never failed in the CI runs above (both Linux failures
  were `rewrite.spec.ts`). Treated as local-environment, not fixed here.

## Corrections

None.

## Deliberately not done

- No runner was registered — that needs a token from the repo settings and a machine the user
  chooses. The job is inert until `SELF_HOSTED_CI=true` is set.
- `actionlint` is not installed here; the workflow was only checked as valid YAML.
- No self-hosted Windows job.

## How to verify

```bash
npx vitest run tests/integration/resolveConflicts.test.ts
npm run build && E2E_NO_SANDBOX=1 npx playwright test e2e/rewrite.spec.ts --repeat-each=5
```

Self-hosted: register a runner (repo Settings → Actions → Runners → New self-hosted runner,
Linux), set the variable `SELF_HOSTED_CI=true`, push — the "Self-hosted Linux" job runs next to
the hosted ones.
