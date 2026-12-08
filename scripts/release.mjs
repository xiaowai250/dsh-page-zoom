/**
 * Release one version so installed copies can be told there is an update.
 *
 *   node scripts/release.mjs patch            # 1.0.1 -> 1.0.2 (also minor|major|x.y.z)
 *   npm publish                               # publish that exact version
 *   node scripts/release.mjs --index-only     # point market/index.json at the npm version
 *
 * The two phases are separate on purpose: the market index must never name an
 * npm version that is not published yet, or Discover would offer an install that
 * 404s. Only a registry install (or an index entry whose source is npm) lets the
 * plugin manager announce "N plugins can be updated"; a tgz/link install has no
 * update path at all.
 *
 * `--dry-run` prints every step without touching the tree.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const indexOnly = args.includes('--index-only')
const bump = args.find((value) => !value.startsWith('--')) ?? 'patch'

const git = (...argv) => execFileSync('git', argv, { encoding: 'utf8' }).trim()
// npm/node are .cmd shims on Windows, so they only resolve through a shell.
const run = (command, argv, options = {}) =>
  execFileSync(command, argv, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    ...options,
  }).trim()
const say = (message) => console.log(dryRun ? `[dry-run] ${message}` : message)

/** Read the package manifest. */
function manifest() {
  return JSON.parse(readFileSync('package.json', 'utf8'))
}

/** Fail loudly instead of releasing a tree that hides unexpected changes. */
function requireCleanTree() {
  const dirty = git('status', '--porcelain')
  if (dirty !== '') throw new Error(`working tree is not clean:\n${dirty}`)
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch !== 'main') throw new Error(`release from main, not ${branch}`)
}

/** Next version for `patch`, `minor`, `major`, or an explicit x.y.z. */
function nextVersion(current) {
  if (/^\d+\.\d+\.\d+$/u.test(bump)) return bump
  const [major, minor, patch] = current.split('.').map(Number)
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`
  if (bump === 'minor') return `${major}.${minor + 1}.0`
  if (bump === 'major') return `${major + 1}.0.0`
  throw new Error(`unknown bump "${bump}"`)
}

/** Point every documented install link at the version being released. */
function rewriteDocs(from, to) {
  for (const file of ['README.md', 'docs/DETAIL.md', 'SHARE.md']) {
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    const next = text
      .replaceAll(`dsh-page-zoom-${from}.tgz`, `dsh-page-zoom-${to}.tgz`)
      .replaceAll(`dsh-page-zoom@${from}`, `dsh-page-zoom@${to}`)
    if (next === text) continue
    say(`rewrote ${file}`)
    if (!dryRun) writeFileSync(file, next)
  }
}

/** A published npm version, or undefined when the registry does not have it. */
function publishedVersion(version) {
  try {
    return JSON.parse(run('npm', ['view', `dsh-page-zoom@${version}`, 'version', '--json']))
  } catch {
    return undefined
  }
}

function releaseVersion() {
  requireCleanTree()
  const current = manifest().version
  const next = nextVersion(current)
  say(`version ${current} -> ${next}`)
  if (dryRun) {
    say(`would pack dist/dsh-page-zoom-${next}.tgz`)
    say(`would commit "release: v${next}" and push to origin main`)
    say('next: npm publish, then node scripts/release.mjs --index-only')
    return
  }

  const pkg = manifest()
  pkg.version = next
  writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`)
  rewriteDocs(current, next)

  run('npm', ['pack', '--pack-destination', 'dist'])
  for (const file of readdirSync('dist')) {
    if (file.startsWith('dsh-page-zoom-') && file.endsWith('.tgz') && file !== `dsh-page-zoom-${next}.tgz`) {
      unlinkSync(`dist/${file}`)
      say(`removed stale dist/${file}`)
    }
  }

  git('add', '-A')
  git('commit', '-m', `release: v${next}`)
  git('push', 'origin', 'main')
  say(`pushed ${git('rev-parse', '--short', 'HEAD')}`)
  say('')
  say(`next: npm publish   (publishes dsh-page-zoom@${next})`)
  say('then: node scripts/release.mjs --index-only')
}

function releaseIndex() {
  requireCleanTree()
  const version = manifest().version
  if (publishedVersion(version) === undefined) {
    throw new Error(`dsh-page-zoom@${version} is not on npm yet; publish it before naming it in the index`)
  }
  say(`npm has dsh-page-zoom@${version}`)
  if (dryRun) {
    say('would run scripts/bump-market.mjs --source npm, commit and push')
    return
  }
  run('node', ['scripts/bump-market.mjs', '--source', 'npm'])
  run('node', ['scripts/validate-market.mjs', 'market/index.json'])
  git('add', 'market/index.json')
  git('commit', '-m', `release: market index ${version}`)
  git('push', 'origin', 'main')
  say(`pushed ${git('rev-parse', '--short', 'HEAD')}`)
  say(`installed clients now see ${version} available (registry check, or the Discover card)`)
}

if (indexOnly) releaseIndex()
else releaseVersion()
