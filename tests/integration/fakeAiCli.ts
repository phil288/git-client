import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { write } from '../helpers'

/**
 * Fake CLI (same seam as tests/integration/ai.test.ts): commit-message prompts get
 * `commitMessage`; conflict prompts get one `=== RESOLVED N ===` section per asked
 * conflict, holding what `resolveBody` returns for it (lines or text; `c` is
 * `{ n, ours, base, theirs, raw }` with `raw` the block including its markers).
 * `answerBody` can rewrite the whole answer (`text`), e.g. to cut it off. Both
 * see `call`, the 1-based number of this prompt, and `prompt`. Every prompt is
 * appended to <cli>.log so tests can see what was asked.
 */
export function fakeAiCli(bin: string, name: string, resolveBody = 'return [...c.ours, ...c.theirs]', commitMessage = 'feat: work from the worktree', answerBody = 'return text'): string {
  const p = join(bin, `${name}.mjs`)
  write(bin, `${name}.mjs`, '')
  writeFileSync(
    p,
    `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
const log = ${JSON.stringify(p + '.log')}
function conflictsOf(file) {
  const out = []
  let c = null
  let mode = null
  for (const l of file.split('\\n')) {
    const open = /^<<<<<<< .* \\(conflict (\\d+)\\)$/.exec(l)
    if (open) { c = { n: Number(open[1]), ours: [], base: [], theirs: [], raw: [l] }; mode = 'ours'; continue }
    if (!c) continue
    c.raw.push(l)
    if (l.startsWith('||||||| ')) mode = 'base'
    else if (l === '=======') mode = 'theirs'
    else if (l.startsWith('>>>>>>> ')) { out.push(c); c = null }
    else c[mode].push(l)
  }
  return out
}
const chunks = []
process.stdin.on('data', (c) => chunks.push(c))
process.stdin.on('end', async () => {
  const prompt = Buffer.concat(chunks).toString('utf8')
  const call = (existsSync(log) ? readFileSync(log, 'utf8').split('\\n<<END PROMPT>>\\n').length - 1 : 0) + 1
  appendFileSync(log, prompt + '\\n<<END PROMPT>>\\n')
  async function resolve(c, file) { ${resolveBody} }
  async function answer(text) { ${answerBody} }
  const m = /--- BEGIN FILE ---\\n([\\s\\S]*)\\n--- END FILE ---/.exec(prompt)
  if (!m) { process.stdout.write(${JSON.stringify(commitMessage)} + '\\n'); return }
  const asked = (/^Conflicts to resolve: (.*)$/m.exec(prompt)?.[1] ?? '').split(', ').map(Number)
  const out = []
  for (const c of conflictsOf(m[1])) {
    if (!asked.includes(c.n)) continue
    const lines = await resolve(c, m[1])
    out.push('=== RESOLVED ' + c.n + ' ===', ...(typeof lines === 'string' ? lines.split('\\n') : lines))
  }
  out.push('=== END ===')
  process.stdout.write(await answer(out.join('\\n') + '\\n'))
})
`
  )
  return p
}

/** Prompts the fake CLI received, in order. */
export const prompts = (cli: string): string[] => (existsSync(`${cli}.log`) ? readFileSync(`${cli}.log`, 'utf8').split('\n<<END PROMPT>>\n').filter(Boolean) : [])
