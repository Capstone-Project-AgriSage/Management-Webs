import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

export const protectedPaths = /^(?:src\/(?:api|hooks|utils|services)\/|src\/context\/(?:AuthContext|PermissionContext)\.tsx$|src\/components\/auth\/|src\/router\.tsx$|vite\.config\.ts$|src\/features\/.*\/(?:services|data)\/|src\/features\/.*\/(?:mock\w+|dashboardData)\.[tj]sx?$)/
const sha = value => createHash('sha256').update(value).digest('hex')
const normalized = value => value.toString('utf8').replaceAll('\r\n', '\n')

// UI-only work defaults to HEAD. A broader audit may explicitly supply a frozen,
// independently recorded source manifest. Never generate that manifest here.
export function assertPresentationScope(root, anchorFile, anchorSha) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  let anchor
  if (anchorFile) {
    const bytes = fs.readFileSync(anchorFile)
    assert.match(anchorSha || '', /^[a-f0-9]{64}$/, 'Frozen source manifest SHA-256 is required')
    assert.equal(sha(bytes), anchorSha, 'Source manifest changed')
    anchor = JSON.parse(bytes)[path.basename(root)]
    assert(anchor?.sourceHashes, 'Manifest must contain this repository')
    assert.equal(anchor.head, git('rev-parse', 'HEAD').trim(), 'Source manifest belongs to another HEAD')
  } else {
    assert(!anchorSha, 'Manifest SHA requires a manifest file')
  }
  const tracked = git('ls-tree', '-r', '--name-only', 'HEAD').trim().split(/\r?\n/)
  const working = git('ls-files', '--cached', '--others', '--exclude-standard').trim().split(/\r?\n/)
  const files = new Set([...tracked, ...working, ...Object.keys(anchor?.sourceHashes || {})])
  const changed = []
  for (const file of files) {
    if (!protectedPaths.test(file)) continue
    const target = path.join(root, file)
    if (!fs.existsSync(target)) { changed.push(file + ' (deleted)'); continue }
    const content = fs.readFileSync(target)
    if (anchor && Object.hasOwn(anchor.sourceHashes, file)) {
      if (sha(content) !== anchor.sourceHashes[file]) changed.push(file)
    } else if (!tracked.includes(file) || normalized(content) !== normalized(git('show', `HEAD:${file}`))) {
      changed.push(file)
    }
  }
  assert.deepEqual(changed, [], 'API, fetching, auth, permission, router, utilities, services, and data modules must stay unchanged from the explicit source anchor')
}
