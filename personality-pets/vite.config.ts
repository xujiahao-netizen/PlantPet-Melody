import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 主工程 public/models 里放着 8 个原始 GLB（每个约 45–50MB，合计约 384MB）。
 * 不在本站 public 里复制一份：开发 / 预览服务器直接把 /models/*.glb 映射到
 * 主工程 ../public/models 下的真实模型文件，页面用 three.js 实时渲染。
 */
const MODELS_DIR = fileURLToPath(new URL('../public/models', import.meta.url))
const MODEL_RE = /^\/models\/([a-z0-9_-]+\.glb)$/i

function serveExternalModels(req: { url?: string }, res: any, next: () => void): void {
  const pathname = (req.url ?? '').split('?')[0]
  const m = MODEL_RE.exec(pathname)
  if (!m) return next()
  const file = resolve(MODELS_DIR, m[1])
  if (!file.startsWith(resolve(MODELS_DIR)) || !existsSync(file)) {
    res.statusCode = 404
    res.end('model not found')
    return
  }
  try {
    const stat = statSync(file)
    res.setHeader('Content-Type', 'model/gltf-binary')
    res.setHeader('Content-Length', String(stat.size))
    res.setHeader('Cache-Control', 'public, max-age=3600')
    const stream = createReadStream(file)
    stream.on('error', () => {
      if (!res.headersSent) res.statusCode = 500
      res.end('model read error')
    })
    stream.pipe(res)
  } catch {
    res.statusCode = 404
    res.end('model not found')
  }
}

function externalModelPlugin(): Plugin {
  return {
    name: 'plant-persona-external-models',
    configureServer(server) {
      server.middlewares.use((req, res, next) => serveExternalModels(req, res, next))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => serveExternalModels(req, res, next))
    }
  }
}

export default defineConfig({
  base: './',
  plugins: [externalModelPlugin()],
  server: { host: '127.0.0.1', port: 5179, strictPort: true },
  preview: { host: '127.0.0.1', port: 5180, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts']
  }
})
