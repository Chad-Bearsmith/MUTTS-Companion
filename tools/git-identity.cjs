#!/usr/bin/env node
// MUTTS Git identity guard
const { execFileSync } = require('node:child_process')
const { existsSync, readFileSync, mkdirSync, writeFileSync, chmodSync, lstatSync } = require('node:fs')
const { basename, join } = require('node:path')

const name = 'Chad Bearsmith'
const email = '46057286+Chad-Bearsmith@users.noreply.github.com'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const fallback = /^(?:Codex(?:\[bot\])?\s*<|.*<(?:codex@openai\.com|(?:\d+\+)?codex@users\.noreply\.github\.com)>)/im

function stop(message) {
  console.error('MUTTS Git identity check failed. ' + message)
  process.exit(1)
}

function checkCommit() {
  const owner = git('config', '--local', '--default=false', '--get', 'mutts.ownerCommits') === 'true'
  for (const role of ['AUTHOR', 'COMMITTER']) {
    const ident = git('var', 'GIT_' + role + '_IDENT')
    if (fallback.test(ident) || (owner && !ident.startsWith(name + ' <' + email + '> '))) {
      stop('Check the Git ' + role.toLowerCase() + ' before committing. See AGENTS.md.')
    }
  }
}

function checkPush() {
  // Also catch commits created before setup or with commit hooks bypassed.
  for (const line of readFileSync(0, 'utf8').trim().split('\n')) {
    if (!line) continue
    const [, tip, , old] = line.split(' ')
    if (/^0+$/.test(tip)) continue // Ref deletion.
    const range = /^0+$/.test(old) ? tip : old + '..' + tip
    const credits = git('log', '--format=%an <%ae>%n%cn <%ce>%n%(trailers:key=Co-authored-by,valueonly)', range, '--')
    if (fallback.test(credits)) stop('Outgoing history credits Codex. Correct the affected commits before pushing.')
  }
}

function setup(owner) {
  // A dependency install must never assign another person's identity.
  if (!owner && (process.env.GITHUB_ACTIONS || !(process.env.CODEX_CI || process.env.CODEX_THREAD_ID) || !existsSync('.git'))) return
  const remote = git('config', '--default=', '--get', 'remote.origin.url')
  if (!/^(?:https:\/\/github\.com\/|git@github\.com:)Chad-Bearsmith\/MUTTS-Companion(?:\.git)?\/?$/i.test(remote)) {
    if (owner) stop('Check the MUTTS repository origin.')
    return
  }
  if (git('config', '--default=', '--get', 'core.hooksPath')) {
    if (owner) stop('A custom hooks directory is already configured. Preserve its hooks.')
    return
  }
  const hooks = git('rev-parse', '--git-path', 'hooks')
  const source = readFileSync(__filename, 'utf8')
  const paths = ['pre-commit', 'pre-push'].map(hook => join(hooks, hook))
  for (const path of paths) {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || !readFileSync(path, 'utf8').startsWith('#!/usr/bin/env node\n// MUTTS Git identity guard\n'))) {
      if (owner) stop('Preserve the existing hook at ' + path + ' before installing.')
      return
    }
  }
  mkdirSync(hooks, { recursive: true })
  for (const path of paths) {
    writeFileSync(path, source)
    chmodSync(path, 0o755)
  }
  if (owner) {
    git('config', '--local', 'user.name', name)
    git('config', '--local', 'user.email', email)
    git('config', '--local', 'mutts.ownerCommits', 'true')
    checkCommit()
  }
}

switch (basename(__filename)) {
  case 'pre-commit': checkCommit(); break
  case 'pre-push': checkPush(); break
  default:
    if (!['--owner', '--prepare'].includes(process.argv[2])) stop('Choose --owner or --prepare.')
    setup(process.argv[2] === '--owner')
}
