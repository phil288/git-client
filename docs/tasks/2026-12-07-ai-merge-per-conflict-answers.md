# AI merge that survives many conflicts: one answer per conflict

- **Date:** 2026-12-07
- **Branch:** `main` (uncommitted when this was written)
- **Status:** done

## Context

Resolve with AI / Auto Merge / Auto Rebase "stop working when there are lots of conflicts". There is no
log of the failures, so the cause was reproduced instead.

The conflict step ([2026-10-27-worktree-auto-merge.md](2026-10-27-worktree-auto-merge.md),
[2026-10-27-ai-resolve-conflicts.md](2026-10-27-ai-resolve-conflicts.md)) sent the file with markers and
asked for **the complete resolved file** back, with a fixed 300 s timeout per file, one file at a time.
The answer is what takes the time, so the cost grew with the size of the file, not with the conflicts:

- Measured with claude 2.1.335 and the app's exact prompt and flags, on a synthetic 93 KB TypeScript file
  with 31 conflicts: **253 s**, nothing on stdout until second 252. That is about 350 B/s, so the timeout
  is reached around 105–110 KB while sides up to 200 KB were accepted. A slower model or a loaded service
  lowers that ceiling.
- The same file and conflicts, answered with only the 31 resolved blocks: **23 s**.
- One failed file stops everything after it: Auto Merge returns `stopped`, Auto Rebase stops at the step,
  lockfiles are not regenerated. A retry sends the same file and waits the same 5 minutes.
- Many conflicted files ran one after the other.
- The only checks on the answer were "not empty" and "no markers". A cut-off answer passes both and would
  have been saved as the file. Not observed, but nothing prevented it.

## Decisions

- **The model answers one section per conflict; the app builds the file.** The prompt still holds the
  whole file (context is cheap to read), with numbered markers `<<<<<<< main (conflict N)`. The answer is
  `=== RESOLVED N ===` + the replacement lines per conflict, then `=== END ===`. `spliceResolutions` puts
  each answer into its conflict region of our own `merge3`; every other line comes from the 3-way merge.
  So the answer grows with the conflicts only, and "do not change anything outside the conflict blocks"
  is now guaranteed by construction instead of asked for.
- **Checks per conflict** (`parseResolutions`): answered exactly once, not the section a cut-off answer
  stopped in (no end line), no conflict markers unless the conflict's own lines have them, not empty
  when both sides have lines. Text before the first section and after the end line is ignored.
- **Unusable sections are asked once more, alone.** Still unusable: the file stays conflicted, with the
  first reason ("conflict 3 of 31: the answer was cut off (and 2 more)"). Nothing partial is saved.
- **Bounded requests.** At most 40 conflicts and 24 KB of estimated answer (both sides kept) per request
  (`batchConflicts`); a file with more is asked in several requests, in order. Later requests show the
  earlier conflicts already resolved, so decisions stay consistent across requests. At the measured rate a
  full request is about a minute against a 300 s timeout.
- **A single conflict over 64 KB (both sides) is left for the user** with that reason, without asking.
  Between 24 and 64 KB it gets a request of its own and a longer timeout (10 ms per estimated byte).
- **The CLI is run once more when it fails** (non-zero exit, timeout): API hiccups are transient. Cancel
  and invalid arguments are not retried. A failure after the retry is an `AiToolFailure`.
- **Three files at a time** (`AI_CONCURRENCY`). Answers arrive in parallel; `saveResolution` (`git add`,
  index lock) goes through a one-at-a-time chain. Results are reported in conflict order whatever the
  arrival order. On cancel every worker is awaited before the error leaves, so none is still saving.
- **Early stop.** After 2 files in a row fail with `AiToolFailure` (not logged in, usage limit, service
  down), the remaining files are not tried and one line says so, instead of the same error per file after
  minutes of waiting.
- **The answer format is not part of the editable prompt any more.** `defaultMergeInstructions` now only
  says how to decide; `AI_MERGE_FORMAT` is always appended and says it replaces anything above about what
  to output, because a custom prompt copied from the old default still asks for the whole file.
- **A file where `merge3` finds no conflict** (git is stricter about adjacent changes) is saved from the
  3-way merge without a request. It is still listed under "Resolved by AI (worth a review)".

## Rejected alternatives

- **A longer timeout.** Moves the ceiling, makes every failure slower, and the CLI's own output limit
  still caps the file size.
- **Sending only the conflicts with a few lines of context.** Same speed in the measurement (the answer is
  the cost, not the prompt), but the model loses imports, types and the rest of the file. It would lift the
  200 KB input limit; see "Deliberately not done".
- **Keeping the whole-file answer as a fallback.** Two formats to parse and test, and the fallback is the
  one that fails.
- **Requests of one file in parallel.** Later requests would not see earlier decisions. Files are the
  unit of parallelism.
- **A streaming output format to reset the timeout on progress.** Differs per CLI (only some have it) and
  does not make a large answer faster.

## What changed

- `src/shared/aiMerge.ts` (new, pure): `numberConflicts`, `renderNumbered`, `spliceResolutions`,
  `conflictWeight`, `batchConflicts`, `parseResolutions`.
- `src/main/ai/resolveConflict.ts`: `resolveConflictWithAi` rewritten around requests per batch, the
  retry of unusable sections and `runToolTwice`; `AiToolFailure`; `buildMergePrompt` takes the conflict
  numbers and appends `AI_MERGE_FORMAT`; limits `AI_MERGE_BATCH_*`, `AI_MERGE_CONFLICT_MAX_BYTES`.
- `src/main/resolveConflicts.ts`: worker pool, serialised saves, ordered results, early stop, progress
  "Resolving <file> (i/n), conflicts a–b of t…" for files that need several requests.
- `src/shared/aiTool.ts`: shorter `defaultMergeInstructions`, new `AI_MERGE_FORMAT`.
- `src/shared/autoMerge.ts`: `cleanMergeAnswer` removed (whole-file answers are gone).
- `SettingsDialog.tsx`: help and placeholder of "AI conflict prompt".
- Tests: `tests/unit/aiMerge.test.ts` (new); `tests/unit/autoMerge.test.ts`; `tests/integration/fakeAiCli.ts`
  now answers per conflict (`resolveBody` gets one conflict `c`, `answerBody` can mangle the answer);
  `tests/integration/resolveConflicts.test.ts` gained "many conflicts" and "many files"; the fake CLIs of
  `e2e/ai-resolve.spec.ts`, `e2e/auto-merge.spec.ts` and `e2e/auto-rebase.spec.ts`.

## Evidence

- `npm run typecheck`, `npm run lint`: clean.
- `npm test`: 36 files, 348 tests passed. New cases:
  - 60 conflicts in one file: 2 requests (1–40, 41–60), the second sees the first's resolutions, result
    is exactly the expected file;
  - an answer with extra text before and after the sections cannot change the rest of the file;
  - cut-off answer: sections 2 and 3 asked again and resolved; cut off twice: file stays conflicted;
  - a 130 KB add/add conflict: left for the user, no request;
  - 8 files: resolved three at a time, reported in order although later files answer first;
  - CLI fails once: retried; CLI always fails on 10 files: at most 10 requests instead of 20, one
    "N more files not tried" line.
- `npm run build && E2E_NO_SANDBOX=1 npx playwright test e2e/ai-resolve.spec.ts e2e/auto-merge.spec.ts
  e2e/auto-rebase.spec.ts e2e/conflicts.spec.ts`: 9 passed.
- Real CLI (claude 2.1.335, default model), through `resolveConflictWithAi`, synthetic TypeScript:
  run twice with the same outcome:
  - 87 KB, 31 conflicts: **22 s**, one request (the old prompt: 253 s);
  - 179 KB, 110 conflicts: **76 s**, three requests starting at 0, 28 and 55 s. At the measured 350 B/s
    the old prompt would have needed about 500 s, past its timeout;
  - in both: every unchanged line present and in order (1949 and 3850), no markers, and both sides'
    changes present in every conflict (the page limit from one side, the timeout and the metric from the
    other).
  The check was a temporary opt-in test (`REAL_AI=…`), not kept: it needs a logged-in CLI.

## Corrections

- The first reading of the 253 s run reported "1 unchanged line missing". It was the file's trailing blank
  line, stripped by the check script, not by the model. The whole-file answer was correct, only slow.

## Deliberately not done

- **The 200 KB per side input limit stays.** The whole file is still in every prompt. Lifting it needs
  the context-only prompt for large files.
- **Timeouts and limits are constants**, sized from one measurement with one CLI and model. No setting.
- **A request's timeout does not react to progress.** A stalled CLI is noticed after 300 s, then retried.
- **No migration of a custom `aiMergeInstructions`.** An old "output the complete file" sentence stays in
  the user's text; the appended format block overrides it.
- **The result toast still lists every file and reason**, which is long with dozens of files.
- **Markdown, lockfiles, binary, delete/modify rules are unchanged.**

## How to verify

```bash
npm run typecheck && npm run lint && npm test
npx vitest run tests/unit/aiMerge.test.ts tests/integration/resolveConflicts.test.ts
npm run build && E2E_NO_SANDBOX=1 npx playwright test e2e/ai-resolve.spec.ts e2e/auto-merge.spec.ts e2e/auto-rebase.spec.ts
```

Manual check (`npm run dev`): merge two branches that both changed many places of a large source file
and several other files, click **Resolve with AI**. Expect the status bar to move through the files
(with "conflicts a–b of t" on the large one), a toast listing the files resolved by AI, and no conflict
markers or changes outside the conflicting places in `git diff`.
