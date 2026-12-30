const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

function checkout(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'mutts-identity-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', CODEX_CI: '1' }
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, env, stdio: 'pipe', encoding: 'utf8' }).trim()
  const git = (...args) => run('git', ...args)
  const setup = mode => run(process.execPath, join(__dirname, 'git-identity.cjs'), mode)
  git('init', '-q', '-b', 'main')
  git('config', '--global', 'user.name', 'Codex')
  git('config', '--global', 'user.email', 'codex@openai.com')
  git('remote', 'add', 'origin', 'https://github.com/Chad-Bearsmith/MUTTS-Companion.git')
  return { cwd, env, git, setup }
}

test('fresh Codex checkout blocks the fallback and owner setup survives a missing global config', t => {
  const { git, setup, cwd, env } = checkout(t)
  setup('--prepare')
  assert.equal(git('config', 'user.name'), 'Codex')
  const commit = () => git('commit', '--allow-empty', '-m', 'Test')
  assert.throws(commit, /MUTTS Git identity check failed/)
  setup('--owner')
  setup('--owner')
  assert.equal(git('config', '--global', 'user.name'), 'Codex')
  rmSync(join(cwd, '.gitconfig'))
  commit()
  const id = 'Chad Bearsmith <46057286+Chad-Bearsmith@users.noreply.github.com>'
  assert.equal(git('log', '-1', '--format=%an <%ae>%n%cn <%ce>'), id + '\n' + id)
  env.GIT_COMMITTER_EMAIL = 'codex@openai.com'
  assert.throws(commit, /committer/)
  delete env.GIT_COMMITTER_EMAIL
  env.GIT_AUTHOR_NAME = 'Codex'
  assert.throws(commit, /author/)
})

test('push checks scan all outgoing commits, including co-author trailers', t => {
  const { git, setup, cwd } = checkout(t)
  const remote = join(cwd, 'remote.git')
  git('init', '--bare', remote)
  setup('--owner')
  const commit = (...args) => git('commit', '--allow-empty', '-m', 'Test', ...args)
  const push = () => git('push', remote, 'main')
  commit()
  push()
  commit('--no-verify', '--author=Codex <codex@openai.com>')
  commit()
  assert.throws(push, /Outgoing history credits Codex/)
  git('reset', '--soft', 'HEAD~2')
  commit('-m', 'Co-authored-by: Codex <codex@openai.com>')
  assert.throws(push, /Outgoing history credits Codex/)
})

test('automation, forks and existing hooks are left alone', t => {
  const { git, setup, env, cwd } = checkout(t)
  const hook = join(cwd, '.git', 'hooks', 'pre-commit')
  env.GITHUB_ACTIONS = 'true'
  setup('--prepare')
  assert.equal(existsSync(hook), false)
  delete env.GITHUB_ACTIONS
  writeFileSync(hook, '# existing hook')
  assert.throws(() => setup('--owner'), /existing hook/)
  assert.equal(readFileSync(hook, 'utf8'), '# existing hook')
  git('remote', 'set-url', 'origin', 'https://github.com/other/MUTTS-Companion.git')
  assert.throws(() => setup('--owner'), /repository origin/)
  assert.equal(git('config', 'user.name'), 'Codex')
})
