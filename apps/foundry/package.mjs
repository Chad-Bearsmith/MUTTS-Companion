import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const manifest = JSON.parse(readFileSync('dist/system.json', 'utf8'))
if (manifest.version !== version) throw new Error('Foundry package and system versions must match')
const out = resolve('artifacts')
mkdirSync(out, { recursive: true })
copyFileSync('../companion/src/activation.css', 'dist/activation.css')
copyFileSync('../companion/src/library-choice.css', 'dist/library-choice.css')
const archive = resolve(out, `mutts-${version}.zip`)
rmSync(archive, { force: true })
execFileSync('zip', ['-q', '-X', '-r', archive, '.'], { cwd: 'dist' })
copyFileSync('dist/system.json', resolve(out, 'system.json'))
console.log(archive)
