#!/usr/bin/env node
/**
 * Publish as soon as a publish-capable token lands in the user .npmrc.
 *
 * A `GET /-/npm/v1/user` check cannot tell a read-only web-session token from a
 * granular token with "bypass 2FA", so the only honest probe is the publish
 * itself: a 403 with the 2FA message means "not yet", anything else is real
 * feedback. The token is never printed.
 *
 * Usage: node scripts/publish-when-ready.mjs [--minutes 90]
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const minutes = (() => {
  const i = process.argv.indexOf('--minutes')
  return i > 0 ? Number(process.argv[i + 1]) : 90
})()
const npmrc = path.join(os.homedir(), '.npmrc')
const cwd = process.cwd()
const deadline = Date.now() + minutes * 60_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const H = {
  'user-agent': 'npm/11.21.3 node/v24.23.0 win32 x64 workspaces/false',
  accept: 'application/json',
  'npm-command': 'whoami',
}

const readToken = () => {
  if (!fs.existsSync(npmrc)) return null
  const m = /^\s*\/\/registry\.npmjs\.org\/:_authToken\s*=\s*(\S+)\s*$/m.exec(fs.readFileSync(npmrc, 'utf8'))
  return m ? m[1] : null
}
const digest = (t) => (t ? createHash('sha256').update(t).digest('hex').slice(0, 12) : 'none')

const account = async (token) => {
  const res = await fetch('https://registry.npmjs.org/-/npm/v1/user', {
    headers: { ...H, authorization: `Bearer ${token}` },
  })
  if (!res.ok) return { ok: false, status: res.status }
  const b = await res.json().catch(() => ({}))
  return { ok: true, user: b.name, tfa: b.tfa }
}

const tryPublish = async () => {
  try {
    const { stdout, stderr } = await run('npm', ['publish'], { cwd, shell: true, timeout: 180_000 })
    return { ok: true, out: stdout + stderr }
  } catch (err) {
    return { ok: false, out: (err.stdout || '') + (err.stderr || ''), code: err.code }
  }
}

const baseToken = readToken()
let lastDigest = digest(baseToken)
log(`baseline token ${lastDigest}; watching ${npmrc}`)

let lastTfa
const probeAccount = async () => {
  const t = readToken()
  if (!t) return
  const a = await account(t)
  const state = a.ok ? `user=${a.user} tfa=${JSON.stringify(a.tfa)}` : `lookup ${a.status}`
  if (state !== lastTfa) {
    lastTfa = state
    log(`account: ${state}`)
    if (a.ok && a.tfa && a.tfa !== false) {
      log('2FA is now enabled — waiting for a granular token (Permissions: Read and write, Bypass 2FA)')
    }
  }
}

await probeAccount()

while (Date.now() < deadline) {
  const token = readToken()
  const d = digest(token)
  if (d !== lastDigest) {
    lastDigest = d
    log(`token changed (${d}) — probing publish`)
    const r = await tryPublish()
    if (r.ok) {
      log('publish returned success')
      console.log('PUBLISH_OK')
      process.exit(0)
    }
    if (/cannot publish over the previously published versions|EPUBLISHCONFLICT|E409/i.test(r.out)) {
      log('registry says this version already exists — treating as published')
      console.log('PUBLISH_OK')
      process.exit(0)
    }
    if (/two-factor authentication|granular access token/i.test(r.out)) {
      log('token is not publish-capable yet (2FA / bypass missing) — keep waiting')
    } else {
      log('publish failed with something else:')
      console.log(r.out.split(/\r?\n/).filter((l) => /npm (error|warn)/.test(l)).slice(0, 12).join('\n'))
    }
  } else {
    await probeAccount()
  }
  await sleep(5000)
}
log('timed out')
process.exit(1)
