import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INVOKE_CHANNELS } from '../../src/shared/ipc'

type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>
const listeners = vi.hoisted(() => new Map<string, unknown>())
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, fn: unknown) => listeners.set(channel, fn) } }))

const { assert, createRegistry } = await import('../../src/main/ipcRegistry')
const { AppError } = await import('../../src/main/git/errors')

const event = {} as IpcMainInvokeEvent
const invoke = (channel: string, ...args: unknown[]) => (listeners.get(channel) as Listener)(event, ...args)

beforeEach(() => listeners.clear())

describe('createRegistry', () => {
  it('rejects an untrusted sender without running the handler', async () => {
    const handler = vi.fn()
    createRegistry(() => false)('shell:copyText', handler)
    expect(await invoke('shell:copyText', 'x')).toEqual({ ok: false, error: { message: 'Untrusted IPC sender', code: 'INVALID_ARGUMENT' } })
    expect(handler).not.toHaveBeenCalled()
  })

  it('wraps results, and keeps the code and git stderr of errors', async () => {
    const handle = createRegistry(() => true)
    handle('app:takePendingOpens', () => [])
    handle('git:recheck', () => {
      throw new AppError('push failed', 'GIT_FAILED', { stderr: 'remote: denied', exitCode: 1 })
    })
    expect(await invoke('app:takePendingOpens')).toEqual({ ok: true, value: [] })
    expect(await invoke('git:recheck')).toMatchObject({ ok: false, error: { message: 'push failed', code: 'GIT_FAILED', stderr: 'remote: denied', exitCode: 1 } })
  })
})

describe('assert', () => {
  it('rejects wrong types from the renderer', () => {
    expect(() => assert.string(1, 'path')).toThrow('path must be a string')
    expect(() => assert.nonEmptyString('  ', 'root')).toThrow('root must not be empty')
    expect(() => assert.boolean('true', 'force')).toThrow('force must be a boolean')
    expect(() => assert.stringArray(['a', 1], 'paths')).toThrow('paths must be a string[]')
    expect(() => assert.stringArray('a', 'paths')).toThrow('paths must be a string[]')
    expect(() => assert.nullableString(undefined, 'rev')).toThrow('rev must be a string')
    expect(assert.nullableString(null, 'rev')).toBeNull()
  })
})

describe('channels', () => {
  it('every allowlisted channel has exactly one handler', () => {
    const main = resolve(__dirname, '../../src/main')
    const files = [join(main, 'index.ts'), ...readdirSync(join(main, 'handlers')).map((f) => join(main, 'handlers', f))]
    const registered = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\bhandle\(\s*'([^']+)'/g)].map((m) => m[1]!))
    expect(registered.sort()).toEqual([...INVOKE_CHANNELS].sort())
  })
})
