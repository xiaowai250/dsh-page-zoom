#!/usr/bin/env node
/**
 * npm web-login with auto-refreshing authorize link.
 *
 * `npm login --auth-type=web` prints a link, the session expires after a few
 * minutes, and npm then silently falls back to the legacy username prompt
 * (which dies on a non-TTY stdin). This helper keeps the session fresh: when
 * the pending session expires it asks the registry for a new one and prints the
 * new link, until the browser side authorizes. On success the token is written
 * to the user .npmrc (never printed).
 *
 * Usage: node scripts/npm-login-loop.mjs [--minutes 30] [--registry URL]
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const reg = (() => {
  const i = process.argv.indexOf('--registry')
  return (i > 0 ? process.argv[i + 1] : 'https://registry.npmjs.org/').replace(/\/?$/, '/')
})()
const minutes = (() => {
  const i = process.argv.indexOf('--minutes')
  return i > 0 ? Number(process.argv[i + 1]) : 30
})()
// The registry rejects POST /-/v1/login with 401 unless the client identifies
// itself as npm running `login`; UA alone is not enough.
const UA = 'npm/11.21.3 node/v24.23.0 win32 x64 workspaces/false'
const CLI_HEADERS = {
  'user-agent': UA,
  accept: 'application/json',
  'npm-command': 'login',
  'npm-auth-type': 'web',
}
const deadline = Date.now() + minutes * 60_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

const newSession = async () => {
  const res = await fetch(new URL('-/v1/login', reg), {
    method: 'POST',
    headers: { ...CLI_HEADERS, 'content-type': 'application/json' },
    body: '{}',
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`POST /-/v1/login -> ${res.status} ${text.slice(0, 300)}`)
  const body = JSON.parse(text)
  if (!body.loginUrl || !body.doneUrl) throw new Error(`unexpected body ${text.slice(0, 300)}`)
  return body
}

const writeNpmrc = (token) => {
  const file = path.join(os.homedir(), '.npmrc')
  const host = new URL(reg).host + new URL(reg).pathname
  const key = `//${host.replace(/\/$/, '/')}:_authToken`
  let lines = []
  if (fs.existsSync(file)) {
    lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim())
  }
  const kept = lines.filter((l) => !l.startsWith(`${key}=`) && !l.startsWith('//registry.npmjs.org/:_authToken='))
  kept.push(`${key}=${token}`)
  fs.writeFileSync(file, kept.join('\n') + '\n', { encoding: 'utf8', mode: 0o600 })
  return file
}

const whoami = async (token) => {
  const res = await fetch(new URL('-/npm/v1/user', reg), {
    headers: { ...CLI_HEADERS, 'npm-command': 'whoami', authorization: `Bearer ${token}` },
  })
  if (!res.ok) return `(user lookup ${res.status})`
  const body = await res.json().catch(() => ({}))
  return body.name || body.username || '(unknown)'
}

let attempt = 0
while (Date.now() < deadline) {
  attempt += 1
  let session
  try {
    session = await newSession()
  } catch (err) {
    log(`session request failed: ${err.message}; retry in 5s`)
    await sleep(5000)
    continue
  }
  console.log(`\n=== AUTHORIZE #${attempt} (session valid a few minutes, will auto-refresh) ===`)
  console.log(session.loginUrl)
  console.log('=== open it, sign in, click "Authorize" ===\n')

  let expired = false
  while (!expired && Date.now() < deadline) {
    let res
    try {
      res = await fetch(session.doneUrl, { headers: CLI_HEADERS })
    } catch (err) {
      log(`poll error: ${err.message}`)
      await sleep(3000)
      continue
    }
    if (res.status === 200) {
      const body = await res.json().catch(() => ({}))
      if (!body.token) {
        log('poll 200 without token; requesting a new session')
        expired = true
        break
      }
      const file = writeNpmrc(body.token)
      const user = await whoami(body.token)
      log(`AUTHORIZED as ${user}; token written to ${file}`)
      console.log('LOGIN_OK')
      process.exit(0)
    }
    if (res.status === 202) {
      const retry = Number(res.headers.get('retry-after') || 3) * 1000
      await sleep(Math.max(retry, 1000))
      continue
    }
    log(`poll ${res.status} — session expired, fetching a new link`)
    expired = true
  }
}

log('gave up: no authorization before the deadline')
process.exit(1)
