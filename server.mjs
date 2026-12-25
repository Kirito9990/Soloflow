import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ApiError, createVault, MAX_STATE } from './backend/vault.mjs'
import { createOllama } from './backend/ollama.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.bcmap': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.pfb': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
}

async function serveStatic(path, res, dist) {
  let name
  try {
    name = decodeURIComponent(path)
  } catch {
    throw new ApiError(400, 'invalid_path')
  }
  if (name.includes('\\') || name.includes('\0') || name.split('/').some((part) => part.startsWith('.'))) {
    throw new ApiError(404, 'not_found')
  }
  if (!extname(name)) name = '/index.html'
  const type = types[extname(name)]
  if (!type) throw new ApiError(404, 'not_found')
  try {
    const bytes = await readFile(join(dist, name))
    res.writeHead(200, { 'Content-Type': type }).end(bytes)
  } catch {
    throw new ApiError(404, 'not_found')
  }
}

async function readBody(req, path) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw new ApiError(415, 'json_required')
  const limit =
    path === '/api/restore' ? MAX_STATE * 1.4 : path === '/api/save' ? MAX_STATE + 256 : 1024 * 1024
  const chunks = []
  let size = 0
  if (Number(req.headers['content-length']) > limit) throw new ApiError(413, 'too_large')
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((size += chunk.length) > limit) throw new ApiError(413, 'too_large')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {
    /* reject all malformed JSON below */
  }
  throw new ApiError(400, 'invalid_data')
}

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(body)
}

export function createSoloFlow({
  directory = process.env.SOLOFLOW_DATA || join(root, '.soloflow'),
  dist = join(root, 'dist'),
  ollama = createOllama(),
} = {}) {
  const vault = createVault(directory)
  const routes = new Map([
    ['GET /api/state', vault.state],
    [
      'GET /api/models',
      () => {
        vault.assertUnlocked()
        return ollama.list()
      },
    ],
    [
      'POST /api/generate',
      (input) => {
        vault.assertUnlocked()
        return ollama.generate(input)
      },
    ],
    ['POST /api/save', vault.save],
    ['POST /api/encrypt', vault.encrypt],
    ['POST /api/unlock', vault.unlock],
    [
      'POST /api/lock',
      () => {
        ollama.cancel()
        vault.lock()
        return vault.state()
      },
    ],
    ['POST /api/backup', vault.backup],
    ['POST /api/restore', vault.restore],
  ])
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'none'",
        "connect-src 'self' blob:",
        "img-src 'self' data: blob:",
        "style-src 'self' 'unsafe-inline'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "worker-src 'self' blob:",
        "font-src 'self' data: blob:",
        "frame-src 'self' blob:",
      ].join('; '),
    )
    try {
      const { host, origin } = req.headers
      const port = req.socket.localPort
      if (
        !['127.0.0.1:' + port, 'localhost:' + port].includes(host) ||
        (origin && origin !== 'http://' + host)
      ) {
        throw new ApiError(403, 'forbidden')
      }
      const path = req.url.split('?')[0]
      if (!path.startsWith('/')) throw new ApiError(400, 'invalid_path')
      if (!path.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'method_not_allowed')
        await serveStatic(path, res, dist)
        return
      }
      const site = req.headers['sec-fetch-site']
      if (req.headers['x-soloflow'] !== '1' || (site && site !== 'same-origin'))
        throw new ApiError(403, 'forbidden')
      const handler = routes.get(req.method + ' ' + path)
      if (!handler) throw new ApiError(404, 'not_found')
      const body = req.method === 'POST' ? await readBody(req, path) : {}
      json(res, 200, await handler(body))
    } catch (error) {
      req.resume()
      if (error instanceof ApiError) json(res, error.status, { error: error.message })
      else json(res, 500, { error: 'server_error' })
    }
  })
  server.on('close', () => {
    ollama.cancel()
    vault.close()
  })
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createSoloFlow()
  server.listen(Number(process.env.PORT || 4317), '127.0.0.1', () => {
    console.log(`SoloFlow http://127.0.0.1:${server.address().port}`)
  })
}
