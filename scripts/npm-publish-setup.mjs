#!/usr/bin/env node
/**
 * One-shot npm publish setup, v2. Runs in its own console window.
 *
 * The account ended up in `tfa.mode = auth-and-writes` with no enrolled device,
 * so the registry falls back to "OTP by email" and refuses writes. This script
 * repairs that from the inside:
 *
 *   1. asks for the npm password once (hidden, memory only);
 *   2. enrols TOTP with that password — the registry mails a code, the script
 *      prompts for it in the console, then it confirms enrolment with a code it
 *      computes itself and stores the seed under ~/.dsh/npm-2fa/;
 *   3. creates a granular publish token (all packages, read-write, bypass 2fa)
 *      using the newly enrolled TOTP;
 *   4. replaces the token line in ~/.npmrc, backing the old file up.
 *
 * Console output is ASCII on purpose: a CP936 console mangles Chinese.
 */

import { execSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'

try {
  execSync('chcp 65001', { stdio: 'ignore' })
} catch {}

const REG = 'https://registry.npmjs.org'
const NPMRC = path.join(os.homedir(), '.npmrc')
const STATE_DIR = path.join(os.homedir(), '.dsh', 'npm-2fa')
const STATE_FILE = path.join(STATE_DIR, 'totp.json')
const TOKEN_NAME = 'dsh-page-zoom-publish'
const UA = 'npm/11.21.3 node/v24.23.0 win32 x64 workspaces/false'
const line = (s = '') => console.log(s)

function ask(query, silent) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    if (silent) {
      const write = rl._writeToOutput.bind(rl)
      rl._writeToOutput = (s) => {
        if (s.includes(query)) write(s)
      }
    }
    rl.question(query, (answer) => {
      rl.close()
      if (silent) process.stdout.write('\n')
      resolve(answer)
    })
  })
}

const readToken = () => {
  const m = /^\s*\/\/registry\.npmjs\.org\/:_authToken\s*=\s*(\S+)\s*$/m.exec(
    fs.existsSync(NPMRC) ? fs.readFileSync(NPMRC, 'utf8') : ''
  )
  return m ? m[1] : null
}

const api = async (method, pathname, { token, body, otp } = {}) => {
  const headers = { 'user-agent': UA, accept: 'application/json', 'npm-command': 'token' }
  if (token) headers.authorization = `Bearer ${token}`
  if (otp) headers['npm-otp'] = otp
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(REG + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: res.status, ok: res.ok, json, text }
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const base32Decode = (input) => {
  const clean = input.replace(/=+$/, '').toUpperCase().replace(/\s/g, '')
  let bits = 0
  let value = 0
  const out = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx === -1) throw new Error(`bad base32 char ${ch}`)
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

const totp = (secret, step = 30, digits = 6, at = Date.now()) => {
  const counter = Math.floor(at / 1000 / step)
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  buf.writeUInt32BE(counter % 2 ** 32, 4)
  const hmac = createHmac('sha1', base32Decode(secret)).update(buf).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const bin =
    ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
  return String(bin % 10 ** digits).padStart(digits, '0')
}

const wantsOtp = (r) => /one.time.password|otp|EOTP/i.test(r.text) && !/bypass/i.test(r.text)

const writeNpmrc = (token) => {
  const current = fs.existsSync(NPMRC) ? fs.readFileSync(NPMRC, 'utf8') : ''
  if (current) fs.writeFileSync(`${NPMRC}.bak-${Date.now()}`, current, { encoding: 'utf8', mode: 0o600 })
  const kept = current
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s*\/\/registry\.npmjs\.org\/:_authToken\s*=/.test(l))
  kept.push(`//registry.npmjs.org/:_authToken=${token}`)
  fs.writeFileSync(NPMRC, kept.join('\n') + '\n', { encoding: 'utf8', mode: 0o600 })
}

const main = async () => {
  line('npm publish setup v2 - dsh-page-zoom')
  line('Password is used once, in memory only: not stored, not echoed.')
  line()

  const token = readToken()
  if (!token) {
    line('x no //registry.npmjs.org/:_authToken in .npmrc - run `npm login` first')
    return 1
  }
  let who = await api('GET', '/-/npm/v1/user', { token })
  if (!who.ok) {
    line(`x current token rejected (${who.status}) - log in again`)
    return 1
  }
  const email = who.json?.email || 'your account email'
  line(`  account: ${who.json?.name}   email: ${email}`)
  line(`  2FA now: ${who.json?.tfa ? JSON.stringify(who.json.tfa) : 'disabled'}`)
  line()

  const password = await ask('npm password (hidden): ', true)
  if (!password) {
    line('x empty password, aborting')
    return 1
  }

  // Ask for the mailed code whenever the registry demands an OTP.
  let mailedOtp = null
  const askMailedOtp = async (why) => {
    line()
    line('-> the registry wants a one-time password sent by email.')
    line(`   reason: ${why.slice(0, 160)}`)
    line(`   open ${email}, take the newest npm code, type it here.`)
    for (let i = 0; i < 3; i += 1) {
      const code = (await ask('   email code: ')).trim().replace(/\s+/g, '')
      if (/^[0-9]{6,8}$/.test(code)) {
        mailedOtp = code
        return code
      }
      line('   x that is not a 6-digit code, try again')
    }
    throw new Error('no usable emailed code')
  }

  const withOtpRetry = async (label, fn) => {
    let r = await fn(mailedOtp)
    if (!r.ok && wantsOtp(r)) {
      const code = await askMailedOtp(r.text)
      r = await fn(code)
    }
    if (!r.ok) line(`   ! ${label}: ${r.status} ${r.text.slice(0, 240)}`)
    return r
  }

  // 1) enrol TOTP so future writes never need an email round-trip again
  let secret = null
  const startEnrol = await withOtpRetry('enrol challenge', (otp) =>
    api('POST', '/-/npm/v1/user', {
      token,
      otp,
      body: { tfa: { password, mode: 'auth-and-writes' } },
    })
  )
  const otpauth = typeof startEnrol.json?.tfa === 'string' ? startEnrol.json.tfa : null
  if (otpauth) {
    const url = new URL(otpauth)
    secret = url.searchParams.get('secret')
    line(`-> got TOTP challenge; computed code ${totp(secret)}`)
    const confirm = await api('POST', '/-/npm/v1/user', { token, body: { tfa: [totp(secret)] } })
    if (!confirm.ok) {
      line(`   ! confirm failed: ${confirm.status} ${confirm.text.slice(0, 240)}`)
      secret = null
    } else {
      fs.mkdirSync(STATE_DIR, { recursive: true })
      fs.writeFileSync(
        STATE_FILE,
        JSON.stringify(
          {
            secret,
            account: decodeURIComponent(url.pathname.replace(/^\//, '')),
            issuer: url.searchParams.get('issuer'),
            createdAt: new Date().toISOString(),
          },
          null,
          2
        ),
        { encoding: 'utf8', mode: 0o600 }
      )
      line(`-> TOTP enrolled. seed saved at ${STATE_FILE}`)
      line(`   otpauth URI (import into a phone app if you want a backup): ${otpauth}`)
      const codes = Array.isArray(confirm.json?.tfa) ? confirm.json.tfa : []
      if (codes.length) {
        line('-> RECOVERY CODES (write these down, only way back if this PC dies):')
        for (const c of codes) line('     ' + c)
      }
    }
  } else if (startEnrol.ok) {
    line('   (2FA mode already set, no new challenge returned)')
  }

  const codeFor = () => (secret ? totp(secret) : mailedOtp)

  // 2) create the publish token
  const createToken = await withOtpRetry('create token', (otp) =>
    api('POST', '/-/npm/v1/tokens', {
      token,
      otp: otp || codeFor(),
      body: {
        name: TOKEN_NAME,
        password,
        packages_all: true,
        packages_and_scopes_permission: 'read-write',
        bypass_2fa: true,
      },
    })
  )
  if (!createToken.ok || !createToken.json?.token) {
    line(`x token creation failed: ${createToken.status} ${createToken.text.slice(0, 400)}`)
    return 1
  }

  writeNpmrc(createToken.json.token)
  const verify = await api('GET', '/-/npm/v1/user', { token: createToken.json.token })
  who = verify
  line()
  line(`OK token written to ${NPMRC} (old file kept as .bak-*)`)
  line(`   prefix ${String(createToken.json.token).slice(0, 8)}...  length ${String(createToken.json.token).length}`)
  line(`   reading account with it: ${verify.ok ? verify.json.name : 'FAILED ' + verify.status}`)
  line('TOKEN_WRITTEN')
  return 0
}

main()
  .then(async (code) => {
    line()
    await ask('Press Enter to close this window...')
    process.exit(code)
  })
  .catch(async (err) => {
    line('x ' + err.message)
    line()
    await ask('Press Enter to close this window...')
    process.exit(1)
  })
