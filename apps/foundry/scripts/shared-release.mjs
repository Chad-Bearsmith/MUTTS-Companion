// Run at the repository root. Hash the runtime inputs, independently of the order of commits.
import console from 'node:console'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const stamp = 'apps/foundry/releases/shared-rules.json'
const manifestPath = 'apps/foundry/public/system.json'
const pkgPath = 'apps/foundry/package.json'
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
const hash = createHash('sha256')
const files = execFileSync('git', ['ls-files', '-z', '--', 'packages/core/src', 'packages/core/package.json', 'packages/data'], {encoding:'utf8'}).split('\0')
for (const file of files.filter(path => path && !path.endsWith('.md')).sort()) {
  hash.update(file + '\0').update(createHash('sha256').update(readFileSync(file)).digest())
}
const fingerprint = hash.digest('hex')
const manifest = read(manifestPath)
const srd = read('packages/data/releases/srd.json')
if (srd.edition > 0) {
  const {chapters, tags, conditions} = srd
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify({chapters,tags,conditions})).digest('hex')
  if (srd.rulesRevision !== digest || srd.automationReviewed !== digest) {
    throw new Error('The published SRD needs a gameplay automation review for this revision. Confirm the reviewed content in the author editor before releasing.')
  }
}
// Compare the actual reader shipped to users. This covers transitive imports, styles,
// and the generated changelog without releasing for unrelated Companion screens.
const readerDirectory = 'apps/foundry/dist/reader'
const archive = 'apps/foundry/releases/mutts-' + manifest.version + '.zip'
function readerMatchesRelease() {
  const files = readdirSync(readerDirectory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => entry.parentPath + '/' + entry.name)
  if (!files.length) throw new Error('Build the Foundry reader before checking the release.')
  const released = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).split('\n')
    .filter(path => path.startsWith('reader/') && !path.endsWith('/'))
  return files.length === released.length && files.every(file => {
    const path = file.replace('apps/foundry/dist/', '')
    return released.includes(path) && execFileSync('unzip', ['-p', archive, path], { maxBuffer: 32 * 1024 * 1024 }).equals(readFileSync(file))
  })
}
if (existsSync(stamp) && read(stamp).fingerprint === fingerprint && readerMatchesRelease()) {
  console.log('The released Foundry package already includes these shared inputs.')
} else {
  const pkg = read(pkgPath)
  if (pkg.version !== manifest.version) throw new Error('Foundry package and manifest versions differ.')
  const [major,minor,patch] = manifest.version.split('.').map(Number)
  const next = [major, minor, patch + 1].join('.')
  const zip = 'mutts-' + next + '.zip'
  if (existsSync('apps/foundry/releases/' + zip)) throw new Error('Release archive already exists: ' + zip)
  const lock = read('package-lock.json')
  lock.packages['apps/foundry'].version = next
  save('package-lock.json',lock)
  save(pkgPath,{...pkg,version:next})
  const manifestText = readFileSync(manifestPath,'utf8')
  writeFileSync(manifestPath,manifestText.replace('"version": "' + manifest.version + '"','"version": "' + next + '"')
    .replace('mutts-' + manifest.version + '.zip',zip))
  const readme = readFileSync('README.md','utf8')
  writeFileSync('README.md',readme.replace('**Current Build: `' + manifest.version + '`**','**Current Build: `' + next + '`**'))
  save(stamp,{fingerprint, edition:srd.edition})
  console.log('Preparing Foundry ' + next + ' for SRD edition ' + srd.edition)
}
