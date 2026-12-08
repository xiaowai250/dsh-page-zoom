/**
 * Static server for the browser harness.
 *
 *   node test/browser/serve.mjs [port]
 *
 * Serves the package root so the page can load the real `client.js`, and keeps
 * every response `no-store` so a harness reload always fetches current code.
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'

const port = Number(process.argv[2] ?? 8899)
const root = resolve(new URL('../..', import.meta.url).pathname.replace(/^\/(\w:)/u, '$1'))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
  const target = join(root, normalize(pathname === '/' ? '/test/browser/index.html' : pathname))
  if (!target.startsWith(root + sep)) {
    response.writeHead(403).end()
    return
  }
  try {
    const body = await readFile(target)
    response.writeHead(200, {
      'content-type': types[extname(target)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    })
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`harness on http://127.0.0.1:${port}/test/browser/index.html`)
})
