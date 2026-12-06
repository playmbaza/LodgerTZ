import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(root, 'dist')
const port = Number(process.env.PORT || 8080)
const vite = fs.existsSync(dist)
  ? null
  : await import('vite').then(({ createServer }) => createServer({ server: { middlewareMode: true }, appType: 'spa' }))

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
}

function sendJson(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  })
  res.end(JSON.stringify(value))
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')

  if (url.pathname === '/api/health') {
    return sendJson(res, 200, { status: 'ok', timestamp: new Date().toISOString() })
  }

  if (url.pathname.startsWith('/api/')) {
    return sendJson(res, 404, { error: 'API route not found' })
  }

  if (vite) {
    return vite.middlewares(req, res)
  }

  const staticRoot = fs.existsSync(dist) ? dist : root
  let relative = url.pathname === '/' ? '/index.html' : url.pathname
  let file = path.resolve(staticRoot, `.${relative}`)
  if (file !== staticRoot && !file.startsWith(`${staticRoot}${path.sep}`)) {
    res.writeHead(403)
    return res.end('Forbidden')
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(staticRoot, 'index.html')
  }
  if (!fs.existsSync(file)) {
    res.writeHead(404)
    return res.end('Application not built. Run npm run build first.')
  }
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream')
  res.setHeader('Cache-Control', path.extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600')
  fs.createReadStream(file).pipe(res)
})

server.listen(port, () => console.log(`LodgeLedger TZ: http://localhost:${port}`))
server.on('close', () => { if (vite) void vite.close() })
