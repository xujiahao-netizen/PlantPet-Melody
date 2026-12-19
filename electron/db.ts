/**
 * SQLite 持久化层（sql.js / WASM 版）。
 * 选 sql.js 而非 better-sqlite3：后者是原生模块，需 Visual Studio 编译工具链，
 * 违背"开箱即跑"目标；sql.js 是纯 WASM 的真正 SQLite，跨平台零编译。
 *
 * 曲库索引与音频特征缓存统一存到桌面 180/app-data/ 下：
 *   - library.db   曲目元数据 + 治愈度评分（SQLite 文件）
 *   - feature_cache 表存每首歌的分析结果 JSON，避免重复跑 Librosa
 * 数据变更后立即把内存数据库导出写回磁盘（WASM 引擎需手动持久化）。
 */

import initSqlJs, { type Database as SqlDatabase } from 'sql.js'
import { createHash } from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import { app } from 'electron'
import type { Instrument, Track } from '../shared/types'

/** 桌面 180 下的数据目录：曲目与缓存都落这里 */
export function dataRoot(): string {
  const base = app.isPackaged
    ? path.dirname(app.getPath('exe'))
    : process.cwd()
  const dir = path.join(base, 'app-data')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function musicDir(): string {
  const dir = path.join(dataRoot(), 'music')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

let db: SqlDatabase | null = null
let dbPath = ''

/** wasm 定位：开发期在 node_modules，打包后在 resources 根目录 */
function wasmPath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'sql-wasm.wasm')
  return path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
}

/** 把内存数据库写回磁盘 */
function persist(): void {
  if (!db) return
  const data = db.export()
  fs.writeFileSync(dbPath, Buffer.from(data))
}

/** 异步初始化（sql.js 需加载 wasm）。主进程 whenReady 后首调。 */
export async function initDatabase(): Promise<void> {
  if (db) return
  const SQL = await initSqlJs({ locateFile: () => wasmPath() })
  dbPath = path.join(dataRoot(), 'library.db')
  // 已有库则载入，否则新建
  if (fs.existsSync(dbPath)) {
    try {
      db = new SQL.Database(fs.readFileSync(dbPath))
    } catch {
      db = new SQL.Database()
    }
  } else {
    db = new SQL.Database()
  }
  db.run(`
    CREATE TABLE IF NOT EXISTS tracks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      artist TEXT,
      instrument TEXT,
      file_path TEXT NOT NULL,
      mime TEXT,
      size INTEGER,
      source TEXT,
      source_url TEXT,
      license TEXT,
      score REAL,
      score_tier TEXT,
      score_json TEXT,
      added_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS feature_cache (
      file_key TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      analyzed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  persist()
}

/** 读取持久化元信息（如内置曲单的预装版本） */
function getMeta(key: string): string | null {
  const stmt = getDb().prepare('SELECT value FROM meta WHERE key = ?')
  stmt.bind([key])
  let val: string | null = null
  if (stmt.step()) val = (stmt.getAsObject().value as string) ?? null
  stmt.free()
  return val
}

function setMeta(key: string, value: string): void {
  run(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
    [key, value]
  )
}

/** 内置曲单资源目录：开发期取 seed/，打包后取 resources/builtin-music/ */
function builtinMusicDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'builtin-music')
    : path.resolve(process.cwd(), 'seed')
}

interface ManifestTrack {
  slug: string
  file: string
  title: string
  artist?: string
  instrument?: string
  license?: string
  score?: unknown
}

interface BuiltinManifest {
  version?: string
  tracks?: ManifestTrack[]
}

/**
 * 预装"内置治愈曲单"：把随应用分发的原创免版税 MP3 复制进用户曲库目录并写入索引。
 * 幂等：按 manifest.version + 曲目数记录在 meta 表，同一版本只导入一次；
 * 用户主动删除的曲目不会被重新塞回来。升级曲单版本时会自动补入新曲。
 */
export function seedBuiltinMusic(): number {
  const dir = builtinMusicDir()
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) return 0
  let manifest: BuiltinManifest
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BuiltinManifest
  } catch {
    return 0
  }
  const list = Array.isArray(manifest.tracks) ? manifest.tracks : []
  if (!list.length) return 0
  const seedVersion = `v${manifest.version ?? '1'}:${list.length}`
  if (getMeta('builtin_seed_version') === seedVersion) return 0

  const targetDir = musicDir()
  const base = Date.now()
  let added = 0
  list.forEach((m, i) => {
    if (!m || !m.file || !m.slug) return
    const src = path.join(dir, 'music', m.file)
    if (!fs.existsSync(src)) return
    try {
      const dest = path.join(targetDir, m.file)
      const srcSize = fs.statSync(src).size
      if (!fs.existsSync(dest) || fs.statSync(dest).size !== srcSize) {
        fs.copyFileSync(src, dest)
      }
      const size = fs.statSync(dest).size
      const id = createHash('sha1').update(`builtin:${m.slug}`).digest('hex').slice(0, 12)
      upsertTrack({
        id,
        title: m.title || m.file.replace(/\.[^.]+$/, ''),
        artist: m.artist || '植语小乐队',
        instrument: (m.instrument as Instrument) || 'piano',
        filePath: dest,
        mime: 'audio/mpeg',
        size,
        source: 'builtin',
        sourceUrl: '',
        license: m.license || '原创免版税 · 内置曲目',
        addedAt: base - (list.length - i) * 1000,
        score: m.score as Track['score']
      })
      added++
    } catch {
      // 单曲导入失败不影响其余曲目
    }
  })
  if (added > 0) setMeta('builtin_seed_version', seedVersion)
  return added
}

function getDb(): SqlDatabase {
  if (!db) throw new Error('数据库尚未初始化，请先 await initDatabase()')
  return db
}

/** 执行参数化 SQL（sql.js 用数组绑定） */
function run(sql: string, params: Array<string | number | null> = []): void {
  getDb().run(sql, params)
  persist()
}

/** 写入/更新一首曲目 */
export function upsertTrack(t: Track): void {
  run(`
    INSERT INTO tracks (id,title,artist,instrument,file_path,mime,size,source,source_url,license,score,score_tier,score_json,added_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      title=excluded.title, artist=excluded.artist, instrument=excluded.instrument,
      file_path=excluded.file_path, mime=excluded.mime, size=excluded.size,
      source=excluded.source, source_url=excluded.source_url, license=excluded.license,
      score=excluded.score, score_tier=excluded.score_tier, score_json=excluded.score_json
  `, [
    t.id, t.title, t.artist, t.instrument, t.filePath, t.mime, t.size,
    t.source, t.sourceUrl, t.license, t.score?.total ?? null, t.score?.tier ?? null,
    t.score ? JSON.stringify(t.score) : null, t.addedAt
  ])
}

/** 把查询结果集转成对象数组 */
function rowsToObjects(res: Array<{ columns: string[]; values: unknown[][] }>): Array<Record<string, unknown>> {
  if (!res.length) return []
  const { columns, values } = res[0]
  return values.map((row) => {
    const obj: Record<string, unknown> = {}
    columns.forEach((c, i) => (obj[c] = row[i]))
    return obj
  })
}

/** 列出全部曲目，按治愈度降序 */
export function listTracks(): Track[] {
  const res = getDb().exec('SELECT * FROM tracks ORDER BY score DESC, added_at DESC')
  return rowsToObjects(res).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    artist: (r.artist as string) ?? '',
    instrument: (r.instrument as Track['instrument']) ?? 'other',
    filePath: r.file_path as string,
    mime: (r.mime as string) ?? 'audio/mpeg',
    size: (r.size as number) ?? 0,
    source: (r.source as string) ?? 'local',
    sourceUrl: (r.source_url as string) ?? '',
    license: (r.license as string) ?? '',
    addedAt: (r.added_at as number) ?? 0,
    score: r.score_json ? JSON.parse(r.score_json as string) : undefined
  }))
}

/** 删除曲目（仅删索引，不删文件） */
export function removeTrack(id: string): void {
  run('DELETE FROM tracks WHERE id = ?', [id])
}

/** 读取特征缓存 */
export function getCachedFeatures(fileKey: string): unknown | null {
  const stmt = getDb().prepare('SELECT json FROM feature_cache WHERE file_key = ?')
  stmt.bind([fileKey])
  if (!stmt.step()) { stmt.free(); return null }
  const json = stmt.getAsObject().json as string
  stmt.free()
  return JSON.parse(json)
}

/** 写入特征缓存 */
export function putCachedFeatures(fileKey: string, features: unknown): void {
  run(
    `INSERT INTO feature_cache (file_key, json, analyzed_at) VALUES (?, ?, ?)
     ON CONFLICT(file_key) DO UPDATE SET json=excluded.json, analyzed_at=excluded.analyzed_at`,
    [fileKey, JSON.stringify(features), Date.now()]
  )
}

/** 统计信息，供 UI 展示 */
export function stats(): { total: number; featured: number; cached: number } {
  const one = (sql: string) => {
    const res = getDb().exec(sql)
    return res.length ? (res[0].values[0]?.[0] as number) : 0
  }
  return {
    total: one('SELECT COUNT(*) FROM tracks'),
    featured: one("SELECT COUNT(*) FROM tracks WHERE score_tier='featured'"),
    cached: one('SELECT COUNT(*) FROM feature_cache')
  }
}
