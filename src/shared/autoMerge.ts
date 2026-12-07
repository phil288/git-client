/** Pure helpers of the worktree Auto Merge (main/autoMerge.ts): file classification and conflict markers. */

/** Conflicts in these files are resolved by keeping both sides, without asking the AI. */
export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path)
}

const MARKER_RE = /^(?:<{7}|\|{7}|={7}|>{7})(?: |\r?$)/m

/** A line starting with a git conflict marker (diff3 base marker included). */
export function hasMergeMarkers(text: string): boolean {
  return MARKER_RE.test(text)
}

/** Steps of the pipeline, in order; progress percent = step number (1-based) / count. */
export const AUTO_MERGE_STEPS = ['Commit worktree changes', 'Check the target is clean', 'Merge', 'Resolve conflicts', 'Commit the merge', 'Remove worktree and branch'] as const

export function autoMergePercent(step: number): number {
  return Math.round((step * 100) / AUTO_MERGE_STEPS.length)
}

/** 1-based step for a progress percent from autoMergePercent; 0 before the first step. */
export function autoMergeStepOf(percent: number | null): number {
  return percent === null ? 0 : Math.round((percent * AUTO_MERGE_STEPS.length) / 100)
}
