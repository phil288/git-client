import { describe, expect, it } from 'vitest'
import { batchConflicts, conflictWeight, numberConflicts, parseResolutions, renderNumbered, RESOLVED_END, resolvedHeader, spliceResolutions } from '../../src/shared/aiMerge'
import { merge3 } from '../../src/shared/merge3'

// Two conflicts (lines a and c) around stable lines, plus a one-sided change at the end.
const base = ['top', 'a', 'mid', 'mid2', 'c', 'end']
const ours = ['top', 'a-main', 'mid', 'mid2', 'c-main', 'end']
const theirs = ['top', 'a-feat', 'mid', 'mid2', 'c-feat', 'end', 'appendix']
const regions = merge3(base, ours, theirs)
const conflicts = numberConflicts(regions)
const answer = (...sections: [number, string[]][]) => [...sections.flatMap(([n, lines]) => [resolvedHeader(n), ...lines]), RESOLVED_END, ''].join('\n')

describe('numberConflicts / renderNumbered / spliceResolutions', () => {
  it('numbers conflicts in file order and marks them in the rendered file', () => {
    expect(conflicts.map((c) => c.n)).toEqual([1, 2])
    expect(renderNumbered(regions, 'main', 'feat')).toEqual([
      'top',
      '<<<<<<< main (conflict 1)',
      'a-main',
      '||||||| base',
      'a',
      '=======',
      'a-feat',
      '>>>>>>> feat',
      'mid',
      'mid2',
      '<<<<<<< main (conflict 2)',
      'c-main',
      '||||||| base',
      'c',
      '=======',
      'c-feat',
      '>>>>>>> feat',
      'end',
      'appendix'
    ])
  })

  it('shows already resolved conflicts as their resolution, keeping the numbers of the others', () => {
    const out = renderNumbered(regions, 'main', 'feat', new Map([[1, ['a-both']]]))
    expect(out.slice(0, 3)).toEqual(['top', 'a-both', 'mid'])
    expect(out).toContain('<<<<<<< main (conflict 2)')
    expect(out.join('\n')).not.toContain('(conflict 1)')
  })

  it('splices resolutions into the merge and takes everything else from the 3-way merge', () => {
    const resolved = new Map([
      [1, ['a-main', 'a-feat']],
      [2, []]
    ])
    expect(spliceResolutions(regions, resolved)).toEqual(['top', 'a-main', 'a-feat', 'mid', 'mid2', 'end', 'appendix'])
    expect(() => spliceResolutions(regions, new Map([[1, ['x']]]))).toThrow(/Conflict 2/)
  })
})

describe('batchConflicts', () => {
  it('limits requests by conflict count and by estimated answer size', () => {
    const many = numberConflicts(
      merge3(
        Array.from({ length: 10 }, (_, i) => [`s${i}`, `v${i}`]).flat(),
        Array.from({ length: 10 }, (_, i) => [`s${i}`, `v${i}-main`]).flat(),
        Array.from({ length: 10 }, (_, i) => [`s${i}`, `v${i}-feat`]).flat()
      )
    )
    expect(many).toHaveLength(10)
    expect(batchConflicts(many, 4, 1e9).map((b) => b.map((c) => c.n))).toEqual([[1, 2, 3, 4], [5, 6, 7, 8], [9, 10]])
    const w = conflictWeight(many[0]!)
    expect(w).toBe('v0-main\n'.length + 'v0-feat\n'.length)
    expect(batchConflicts(many, 100, w * 3).map((b) => b.length)).toEqual([3, 3, 3, 1])
    // A conflict heavier than the limit still gets asked, alone.
    expect(batchConflicts(many, 100, 1).map((b) => b.length)).toEqual(Array.from({ length: 10 }, () => 1))
  })
})

describe('parseResolutions', () => {
  it('reads one section per conflict, verbatim, CRLF or LF', () => {
    const r = parseResolutions(answer([1, ['  a-main', '', '  a-feat']], [2, ['c']]).replace(/\n/g, '\r\n'), conflicts)
    expect(r.problems.size).toBe(0)
    expect(r.resolved.get(1)).toEqual(['  a-main', '', '  a-feat'])
    expect(r.resolved.get(2)).toEqual(['c'])
  })

  it('ignores a preamble, text after the end line and sections nobody asked for', () => {
    const raw = `Here you go:\n${resolvedHeader(1)}\nx\n${resolvedHeader(7)}\nnope\n${RESOLVED_END}\nHope this helps`
    const r = parseResolutions(raw, [conflicts[0]!])
    expect([...r.resolved]).toEqual([[1, ['x']]])
    expect(r.problems.size).toBe(0)
  })

  it('drops the section a cut-off answer stopped in and reports the ones after it', () => {
    const r = parseResolutions(`${resolvedHeader(1)}\nx\n${resolvedHeader(2)}\nhalf`, conflicts)
    expect([...r.resolved]).toEqual([[1, ['x']]])
    expect(r.problems).toEqual(new Map([[2, 'the answer was cut off']]))
    // Without an end line even a complete-looking last section is not trusted.
    expect(parseResolutions(`${resolvedHeader(1)}\nx\n`, conflicts).problems).toEqual(
      new Map([
        [1, 'the answer was cut off'],
        [2, 'not answered']
      ])
    )
  })

  it('rejects markers, duplicates and an empty answer for a two-sided conflict', () => {
    const r = parseResolutions(answer([1, ['<<<<<<< main', 'a-main', '=======', 'a-feat', '>>>>>>> feat']], [2, ['']]), conflicts)
    expect(r.resolved.size).toBe(0)
    expect(r.problems.get(1)).toBe('left conflict markers')
    expect(r.problems.get(2)).toBe('returned no lines')
    expect(parseResolutions(answer([1, ['x']], [1, ['y']], [2, ['z']]), conflicts).problems).toEqual(new Map([[1, 'answered twice']]))
  })

  it('allows an empty answer when one side deleted the lines, and markers the file already had', () => {
    const del = numberConflicts(merge3(['keep', 'x'], ['keep'], ['keep', 'x2']))
    expect(parseResolutions(answer([1, []]), del).resolved.get(1)).toEqual([])
    const doc = numberConflicts(merge3(['x'], ['=======', 'b'], ['=======', 'c']))
    expect(parseResolutions(answer([1, ['=======', 'bc']]), doc).resolved.get(1)).toEqual(['=======', 'bc'])
  })

  it('strips a code fence around a section unless the conflict itself has fences', () => {
    expect(parseResolutions(answer([1, ['```ts', 'x', '```']], [2, ['y']]), conflicts).resolved.get(1)).toEqual(['x'])
    const md = numberConflicts(merge3(['```', 'a', '```'], ['```sh', 'a', '```'], ['```bash', 'a', '```']))
    expect(parseResolutions(answer([1, ['```sh', 'a', '```']]), md).resolved.get(1)).toEqual(['```sh', 'a', '```'])
  })
})
