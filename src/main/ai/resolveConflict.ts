import { batchConflicts, conflictWeight, numberConflicts, parseResolutions, renderNumbered, spliceResolutions, type NumberedConflict } from '@shared/aiMerge'
import { AI_MERGE_DATA_GUARD, AI_MERGE_FORMAT, AI_INSTRUCTIONS_MAX, defaultMergeInstructions } from '@shared/aiTool'
import { joinLines, merge3, splitLines } from '@shared/merge3'
import { AI_TOOL_LABEL, type AiTool, type ConflictVersions } from '@shared/types'
import { AppError } from '../git/errors'
import { runTool, type RunToolResult } from './commitMessage'

/** Larger sides are not sent: the whole file is in every prompt as context. */
export const AI_MERGE_MAX_BYTES = 200 * 1024
/**
 * One request asks for at most this many conflicts and this much estimated answer
 * (both sides kept). The answer is what takes time (measured 2026-12-07 with
 * claude: ~350 B/s, nothing on stdout until the end), so this keeps a request
 * around a minute whatever the size of the file or the number of conflicts.
 */
export const AI_MERGE_BATCH_CONFLICTS = 40
export const AI_MERGE_BATCH_BYTES = 24 * 1024
/** A single conflict above this (both sides together) is left for the user. */
export const AI_MERGE_CONFLICT_MAX_BYTES = 64 * 1024
const AI_MERGE_TIMEOUT_MS = 300_000
/** Budget for a request that holds one oversized conflict: 100 B/s of estimated answer. */
const AI_MERGE_MS_PER_BYTE = 10

/**
 * The CLI itself failed (exit code, timeout, not found), after one retry. Unlike
 * an unusable answer, this is likely to repeat for every other file.
 */
export class AiToolFailure extends AppError {
  constructor(cause: AppError) {
    super(cause.message, cause.code, cause.extra)
    this.name = 'AiToolFailure'
  }
}

export interface MergePromptInput {
  path: string
  /** Branch names shown in the markers. */
  oursLabel: string
  theirsLabel: string
  /** Recent commit subjects of each side since the merge base (intent hints). */
  oursSubjects: readonly string[]
  theirsSubjects: readonly string[]
  /** The file with numbered diff3-style markers around the conflicting regions only. */
  marked: string
  /** Numbers of the conflicts this request must answer. */
  conflicts: readonly number[]
  instructions?: string
}

export function buildMergePrompt(input: MergePromptInput): string {
  const custom = input.instructions?.trim().slice(0, AI_INSTRUCTIONS_MAX)
  const subjects = (label: string, s: readonly string[]) =>
    s.length ? [`Recent commits on ${label}:`, ...s.slice(0, 10).map((x) => `- ${x}`), ''] : []
  return [
    custom || defaultMergeInstructions(),
    '',
    AI_MERGE_FORMAT,
    AI_MERGE_DATA_GUARD,
    '',
    `File: ${input.path}`,
    `Target branch (first side of each conflict): ${input.oursLabel}`,
    `Incoming branch (second side of each conflict): ${input.theirsLabel}`,
    `Conflicts to resolve: ${input.conflicts.join(', ')}`,
    '',
    ...subjects(input.oursLabel, input.oursSubjects),
    ...subjects(input.theirsLabel, input.theirsSubjects),
    '--- BEGIN FILE ---',
    input.marked,
    '--- END FILE ---'
  ].join('\n')
}

export interface ResolveWithAiOptions {
  tool: { id: AiTool; path: string; model?: string }
  root: string
  versions: ConflictVersions
  oursLabel: string
  theirsLabel: string
  oursSubjects: readonly string[]
  theirsSubjects: readonly string[]
  instructions?: string
  signal?: AbortSignal
  /** Per-request timeout (tests); default: 5 minutes, more for one oversized conflict. */
  timeoutMs?: number
  /** Called before each request of a file that needs several: conflicts `from`..`to` of `total`. */
  onRequest?: (from: number, to: number, total: number) => void
}

/** Runs the CLI, once more when it fails (timeouts and API hiccups are transient); cancel is never retried. */
async function runToolTwice(o: ResolveWithAiOptions, prompt: string, timeoutMs: number): Promise<RunToolResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runTool(o.tool.id, o.tool.path, o.root, prompt, { signal: o.signal, timeoutMs, model: o.tool.model })
    } catch (e) {
      if (!(e instanceof AppError) || e.code === 'CANCELLED') throw e
      // INVALID_ARGUMENT (bad model name, unsafe path) cannot succeed on a second try.
      if (attempt === 2 || e.code === 'INVALID_ARGUMENT') throw new AiToolFailure(e)
    }
  }
}

/**
 * Asks the CLI (read-only, no tools: it never touches the repository) to resolve
 * the conflicts of one text file and returns the text to save. The CLI sees the
 * whole file but answers one section per conflict, in requests of bounded size;
 * everything outside the conflicts comes from our own 3-way merge. Conflicts
 * without a usable answer are asked once more. Throws AppError with a
 * user-facing reason when the file cannot be resolved (AiToolFailure when the
 * CLI itself failed).
 */
export async function resolveConflictWithAi(o: ResolveWithAiOptions): Promise<string> {
  const v = o.versions
  const label = AI_TOOL_LABEL[o.tool.id]
  for (const side of [v.base, v.yours, v.theirs]) {
    if (side.binary) throw new AppError(`${v.path} is binary`, 'INVALID_ARGUMENT')
    if (side.tooLarge || side.size > AI_MERGE_MAX_BYTES) throw new AppError(`${v.path} is too large for AI resolution`, 'INVALID_ARGUMENT')
  }
  const regions = merge3(splitLines(v.base.text), splitLines(v.yours.text), splitLines(v.theirs.text))
  const conflicts = numberConflicts(regions)
  const total = conflicts.length
  for (const c of conflicts) {
    const kb = Math.round(conflictWeight(c) / 1024)
    if (conflictWeight(c) > AI_MERGE_CONFLICT_MAX_BYTES) {
      throw new AppError(`conflict ${c.n} of ${total} is too large for AI resolution (${kb} KB on both sides)`, 'INVALID_ARGUMENT')
    }
  }

  const resolved = new Map<number, string[]>()
  /** Asks for `batch` and keeps the usable answers; returns why the others are missing. */
  const ask = async (batch: readonly NumberedConflict[]): Promise<Map<number, string>> => {
    // Conflicts resolved by earlier requests are shown resolved.
    const marked = joinLines(renderNumbered(regions, o.oursLabel, o.theirsLabel, resolved), { eol: '\n', finalNewline: true })
    const prompt = buildMergePrompt({ ...o, path: v.path, marked, conflicts: batch.map((c) => c.n) })
    const weight = batch.reduce((sum, c) => sum + conflictWeight(c), 0)
    const res = await runToolTwice(o, prompt, o.timeoutMs ?? Math.max(AI_MERGE_TIMEOUT_MS, weight * AI_MERGE_MS_PER_BYTE))
    const parsed = parseResolutions(res.answerFile?.trim() ? res.answerFile : res.stdout, batch)
    for (const [n, lines] of parsed.resolved) resolved.set(n, lines)
    return parsed.problems
  }

  const batches = batchConflicts(conflicts, AI_MERGE_BATCH_CONFLICTS, AI_MERGE_BATCH_BYTES)
  for (const batch of batches) {
    if (batches.length > 1) o.onRequest?.(batch[0]!.n, batch[batch.length - 1]!.n, total)
    let problems = await ask(batch)
    if (problems.size > 0) problems = await ask(batch.filter((c) => problems.has(c.n)))
    if (problems.size > 0) {
      const [n, why] = [...problems][0]!
      const more = problems.size > 1 ? ` (and ${problems.size - 1} more)` : ''
      throw new AppError(`${label} gave no usable answer for conflict ${n} of ${total}: ${why}${more}`, 'UNKNOWN')
    }
  }
  return joinLines(spliceResolutions(regions, resolved), { eol: v.eol, finalNewline: v.finalNewline })
}
