import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
// Windows checkouts may use CRLF.
const read = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n')

// The installers download these exact names from /releases/latest/download/.
const LINUX = ['gitclient-linux-x64.deb', 'gitclient-linux-x64.AppImage', 'gitclient-linux-x64.tar.gz']
const WINDOWS = 'gitclient-windows-x64-setup.exe'

/** artifactName of one top-level section of electron-builder.yml, with its macros filled in. */
function artifactName(section: string, ext: string): string {
  const body = new RegExp(`^${section}:\\n((?:[ #].*\\n|\\n)*)`, 'm').exec(read('electron-builder.yml'))?.[1] ?? ''
  const name = /^ {2}artifactName: (.+)$/m.exec(body)?.[1]
  if (!name) throw new Error(`no artifactName in ${section}`)
  return name.replace('${arch}', 'x64').replace('${ext}', ext)
}

describe('release asset names', () => {
  it('electron-builder produces the names the installers download', () => {
    expect([artifactName('deb', 'deb'), artifactName('appImage', 'AppImage'), artifactName('linux', 'tar.gz')]).toEqual(LINUX)
    expect(artifactName('win', 'exe')).toBe(WINDOWS)
  })

  it('install.sh and install.ps1 ask for those names and SHA256SUMS', () => {
    const sh = read('install.sh')
    for (const ext of ['deb', 'AppImage', 'tar.gz']) expect(sh).toContain(`local asset="gitclient-linux-$arch.${ext}"`)
    expect(sh).toContain('download_asset SHA256SUMS')
    const ps1 = read('install.ps1')
    expect(ps1).toContain(WINDOWS)
    expect(ps1).toContain('SHA256SUMS')
  })

  it('the release workflow refuses to publish without them', () => {
    const required = /for required in ([\s\S]*?); do/.exec(read('.github/workflows/release.yml'))?.[1]?.split(/[\s\\]+/).filter(Boolean)
    expect(required?.sort()).toEqual([...LINUX, WINDOWS].sort())
  })
})
