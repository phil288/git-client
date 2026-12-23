import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { revealTarget, tokenizeCommand } from '../../src/main/osOpen'
import { tempDir } from '../helpers'

describe('tokenizeCommand', () => {
  it('splits on whitespace and honours quotes', () => {
    expect(tokenizeCommand('code --new-window')).toEqual(['code', '--new-window'])
    expect(tokenizeCommand('"C:\\Program Files\\Editor\\ed.exe" -n')).toEqual(['C:\\Program Files\\Editor\\ed.exe', '-n'])
    expect(tokenizeCommand("idea  'my arg'  ''")).toEqual(['idea', 'my arg', ''])
    expect(tokenizeCommand('   ')).toEqual([])
  })

  it('does not interpret shell metacharacters', () => {
    expect(tokenizeCommand('code; rm -rf /')).toEqual(['code;', 'rm', '-rf', '/'])
    expect(tokenizeCommand('code $(whoami)')).toEqual(['code', '$(whoami)'])
  })
})

describe('revealTarget', () => {
  const dir = tempDir()
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src', 'a.ts'), '')

  it('selects an existing file', () => {
    expect(revealTarget(join(dir, 'src', 'a.ts'))).toEqual({ kind: 'item', path: join(dir, 'src', 'a.ts') })
  })

  it('falls back to the nearest existing folder for a deleted file', () => {
    expect(revealTarget(join(dir, 'src', 'gone.ts'))).toEqual({ kind: 'folder', path: join(dir, 'src') })
    expect(revealTarget(join(dir, 'gone', 'deeper', 'x.ts'))).toEqual({ kind: 'folder', path: dir })
  })

  it('rejects relative paths', () => {
    expect(() => revealTarget('src/a.ts')).toThrow(/absolute/)
  })
})
