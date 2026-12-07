/**
 * Pure helpers of the AI conflict step (main/ai/resolveConflict.ts). The model
 * reads the whole file with numbered conflict blocks but answers with one
 * section per conflict, which is spliced into our own 3-way merge here: the
 * answer grows with the conflicts, not with the file, and nothing outside a
 * conflict can be changed or lost by the model.
 */
import { hasMergeMarkers } from './autoMerge'
import type { MergeRegion } from './merge3'

/** One conflict region of a file; `n` is 1-based, in file order. */
export interface NumberedConflict {
  n: number
  region: MergeRegion
}

export function numberConflicts(regions: readonly MergeRegion[]): NumberedConflict[] {
  const out: NumberedConflict[] = []
  for (const region of regions) if (region.kind === 'conflict') out.push({ n: out.length + 1, region })
  return out
}

/** Lines replacing each conflict, by conflict number. */
export type Resolutions = ReadonlyMap<number, readonly string[]>

/**
 * The file with diff3-style markers; the opening marker of conflict N ends with
 * `(conflict N)`. Conflicts in `resolved` are shown as their resolution, so a
 * later request sees what an earlier one decided.
 */
export function renderNumbered(regions: readonly MergeRegion[], oursLabel: string, theirsLabel: string, resolved: Resolutions = new Map()): string[] {
  const out: string[] = []
  let n = 0
  for (const r of regions) {
    if (r.kind !== 'conflict') {
      out.push(...(r.kind === 'theirs' ? r.theirs : r.ours))
      continue
    }
    n++
    const done = resolved.get(n)
    if (done) out.push(...done)
    else out.push(`<<<<<<< ${oursLabel} (conflict ${n})`, ...r.ours, '||||||| base', ...r.base, '=======', ...r.theirs, `>>>>>>> ${theirsLabel}`)
  }
  return out
}

/** The merged file; every conflict must have a resolution. */
export function spliceResolutions(regions: readonly MergeRegion[], resolved: Resolutions): string[] {
  const out: string[] = []
  let n = 0
  for (const r of regions) {
    if (r.kind !== 'conflict') {
      out.push(...(r.kind === 'theirs' ? r.theirs : r.ours))
      continue
    }
    n++
    const lines = resolved.get(n)
    if (!lines) throw new Error(`Conflict ${n} has no resolution`)
    out.push(...lines)
  }
  return out
}

const byteLength = (lines: readonly string[]): number => lines.reduce((sum, l) => sum + l.length + 1, 0)

/** Upper estimate of a conflict's answer: both sides kept. */
export function conflictWeight(c: NumberedConflict): number {
  return byteLength(c.region.ours) + byteLength(c.region.theirs)
}

/**
 * Splits conflicts into requests of at most `maxConflicts` conflicts and
 * `maxBytes` of estimated answer, so no request can outgrow its timeout. A
 * conflict heavier than `maxBytes` gets a request of its own.
 */
export function batchConflicts(conflicts: readonly NumberedConflict[], maxConflicts: number, maxBytes: number): NumberedConflict[][] {
  const batches: NumberedConflict[][] = []
  let cur: NumberedConflict[] = []
  let weight = 0
  for (const c of conflicts) {
    const w = conflictWeight(c)
    if (cur.length > 0 && (cur.length >= maxConflicts || weight + w > maxBytes)) {
      batches.push(cur)
      cur = []
      weight = 0
    }
    cur.push(c)
    weight += w
  }
  if (cur.length > 0) batches.push(cur)
  return batches
}

export const resolvedHeader = (n: number): string => `=== RESOLVED ${n} ===`
export const RESOLVED_END = '=== END ==='

const HEADER_RE = /^=== RESOLVED (\d+) ===\s*$/
const END_RE = /^=== END ===\s*$/
const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})[\w.+-]*\s*$/
const FENCE_CLOSE_RE = /^\s*(`{3,}|~{3,})\s*$/

export interface ParsedResolutions {
  /** Usable answers, by conflict number. */
  resolved: Map<number, string[]>
  /** Why an asked conflict has no usable answer (one line each, user-facing). */
  problems: Map<number, string>
}

/**
 * Reads the model's answer for the conflicts in `asked`. An answer is dropped,
 * with a reason, when it is missing, given twice, cut off (no end line after
 * it), still has conflict markers, or is empty although both sides have lines.
 * Text before the first section and after the end line is ignored.
 */
export function parseResolutions(raw: string, asked: readonly NumberedConflict[]): ParsedResolutions {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const wanted = new Map(asked.map((c) => [c.n, c.region]))
  const sections = new Map<number, string[]>()
  const twice = new Set<number>()
  let open: number | null = null
  let body: string[] = []
  let ended = false
  const close = (n: number | null): void => {
    if (n === null) return
    if (sections.has(n)) twice.add(n)
    else sections.set(n, body)
  }
  for (const line of lines) {
    const header = HEADER_RE.exec(line)
    if (header) {
      close(open)
      open = Number(header[1])
      body = []
    } else if (END_RE.test(line)) {
      ended = true
      break
    } else if (open !== null) {
      body.push(line)
    }
  }
  // No end line: the answer was cut off, so the section it stopped in is not trusted.
  const cutOff = ended ? null : open
  if (ended) close(open)

  const resolved = new Map<number, string[]>()
  const problems = new Map<number, string>()
  for (const [n, region] of wanted) {
    let answer = sections.get(n)
    if (twice.has(n)) problems.set(n, 'answered twice')
    else if (cutOff === n) problems.set(n, 'the answer was cut off')
    else if (!answer) problems.set(n, 'not answered')
    else {
      const sideLines = [...region.ours, ...region.base, ...region.theirs]
      // CLIs wrap code in fences despite the prompt; keep fences the file itself has.
      if (answer.length >= 2 && FENCE_OPEN_RE.test(answer[0]!) && FENCE_CLOSE_RE.test(answer[answer.length - 1]!) && !sideLines.some((l) => FENCE_OPEN_RE.test(l))) {
        answer = answer.slice(1, -1)
      }
      const text = answer.join('\n')
      if (hasMergeMarkers(text) && !hasMergeMarkers(sideLines.join('\n'))) problems.set(n, 'left conflict markers')
      else if (text.trim() === '' && region.ours.join('').trim() !== '' && region.theirs.join('').trim() !== '') problems.set(n, 'returned no lines')
      else resolved.set(n, answer)
    }
  }
  return { resolved, problems }
}
