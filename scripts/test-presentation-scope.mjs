import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { assertPresentationScope, protectedPaths } from './lib/presentation-scope.mjs'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
const temporaryRoot = fs.realpathSync(os.tmpdir())
const temporary = fs.mkdtempSync(path.join(temporaryRoot, 'agrisage-scope-'))
const root = path.join(temporary, path.basename(repo))
const hash = value => createHash('sha256').update(value).digest('hex')
try {
  fs.mkdirSync(root)
  // Read the existing object database without creating commits or changing its index.
  fs.writeFileSync(path.join(root, '.git'), `gitdir: ${git('rev-parse', '--absolute-git-dir').trim()}\n`)
  const files = git('ls-tree', '-r', '--name-only', 'HEAD').trim().split(/\r?\n/).filter(file => protectedPaths.test(file))
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), git('show', `HEAD:${file}`))
  }
  assertPresentationScope(root)
  const file = files[0]
  const original = fs.readFileSync(path.join(root, file))
  const reviewed = Buffer.concat([original, Buffer.from('\n// reviewed functional change\n')])
  fs.writeFileSync(path.join(root, file), reviewed)
  assert.throws(() => assertPresentationScope(root), /must stay unchanged/)
  const manifest = path.join(temporary, 'frozen.json')
  const entry = { head: git('rev-parse', 'HEAD').trim(), sourceHashes: { [file]: hash(reviewed) } }
  const writeAnchor = () => {
    const bytes = JSON.stringify({ [path.basename(repo)]: entry })
    fs.writeFileSync(manifest, bytes)
    return hash(bytes)
  }
  const digest = writeAnchor()
  assertPresentationScope(root, manifest, digest)
  assert.throws(() => assertPresentationScope(root, manifest), /SHA-256 is required/)
  assert.throws(() => assertPresentationScope(root, manifest, '0'.repeat(64)), /manifest changed/)
  fs.appendFileSync(path.join(root, file), '// unexpected\n')
  assert.throws(() => assertPresentationScope(root, manifest, digest), /must stay unchanged/)
  fs.rmSync(path.join(root, file))
  assert.throws(() => assertPresentationScope(root, manifest, digest), /deleted/)
  fs.writeFileSync(path.join(root, file), reviewed)
  const newFile = path.join(root, 'src/api/unreviewed-test-only.ts')
  fs.writeFileSync(newFile, 'export const unexpected = true\n')
  assert.throws(() => assertPresentationScope(root, manifest, digest), /unreviewed-test-only/)
  fs.rmSync(newFile)
  const unchanged = files[1]
  fs.appendFileSync(path.join(root, unchanged), '// unreviewed\n')
  assert.throws(() => assertPresentationScope(root, manifest, digest), /must stay unchanged/)
  fs.writeFileSync(path.join(root, unchanged), git('show', `HEAD:${unchanged}`))
  entry.head = '0'.repeat(40)
  const stale = writeAnchor()
  assert.throws(() => assertPresentationScope(root, manifest, stale), /another HEAD/)
  console.log('PASS default HEAD guard; frozen anchor; modified/deleted/new/unlisted files; digest and HEAD validation')
} finally {
  // Only the temporary directory created above is removed.
  const resolved = fs.realpathSync(temporary)
  assert.equal(path.dirname(resolved), temporaryRoot)
  assert(path.basename(resolved).startsWith('agrisage-scope-'))
  fs.rmSync(resolved, { recursive: true, force: true })
}
