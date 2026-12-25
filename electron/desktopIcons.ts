/**
 * 桌面图标识别：枚举桌面上的软件 / 文件夹 / 文件，并计算它们在屏幕上的真实位置。
 *
 * 位置来源（按优先级）：
 *  1. 注册表 HKCU\Software\Microsoft\Windows\Shell\Bags\1\Desktop\IconLayouts
 *     —— Windows 11 资源管理器保存的桌面图标网格布局（列/行），
 *     以二进制形式存放图标名列表 + 每个图标所在的网格单元 (col,row)。
 *     网格单元到像素的换算用 100% 缩放 / 48px 图标下实测标定的常量，并按图标大小等比缩放。
 *  2. 兜底网格：拿不到布局表时，把桌面项目按名称排序后按列优先填入网格。
 *
 * 只读取系统信息，绝不修改桌面图标位置、排序方式或任何资源管理器设置。
 */

import { app, screen, shell } from 'electron'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { DesktopIconInfo, DesktopIconKind, DesktopIconsPayload } from '../shared/types'

/** 以 48px 图标（IconSize=48）为基准实测标定的网格常量（DIP） */
const REF_ICON = 48
const REF_CELL_W = 95.5
const REF_CELL_H = 121.2
const REF_PAD_X = 37
const REF_PAD_Y = 43

const APP_EXTS = new Set(['.lnk', '.url', '.exe', '.bat', '.cmd', '.msi', '.ps1', '.vbs'])
const RECYCLE_GUID = '::{' + '645FF040-5081-101B-9F08-00AA002F954E' + '}'

interface FsEntry {
  rawName: string
  fullPath: string
  isDir: boolean
}

interface LayoutData {
  size: number
  names: string[]
  cells: Map<number, { col: number; row: number }>
}

let cachedLayout: LayoutData | null = null
let layoutFetchedAt = 0
let layoutInFlight: Promise<LayoutData | null> | null = null
let lastPayload: DesktopIconsPayload | null = null

function stableId(seed: string): string {
  return createHash('md5').update('desk:' + seed).digest('hex').slice(0, 10)
}

function desktopDirs(): string[] {
  const dirs: string[] = []
  try {
    const d = app.getPath('desktop')
    if (d) dirs.push(d)
  } catch { /* ignore */ }
  const pub = process.env.PUBLIC || 'C:\\Users\\Public'
  const pubDesk = path.join(pub, 'Desktop')
  if (!dirs.some((x) => x.toLowerCase() === pubDesk.toLowerCase())) dirs.push(pubDesk)
  return dirs
}

function psQuote(s: string): string {
  return "'" + s.replace(/'/g, "''") + "'"
}

/** 用 PowerShell 读取资源管理器的桌面图标布局（IconLayouts 二进制 + IconSize），不编译任何代码 */
function readLayoutViaPowerShell(): Promise<LayoutData | null> {
  return new Promise((resolve) => {
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      "$p=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\Shell\\Bags\\1\\Desktop'",
      "$o=@{size=48; layouts=$null; ok=$false}",
      'if($p){ $o.ok=$true; if($p.IconSize){ $o.size=[int]$p.IconSize }; if($p.IconLayouts){ $o.layouts=[Convert]::ToBase64String($p.IconLayouts) } }',
      '$o | ConvertTo-Json -Compress'
    ].join('; ')
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 6000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) { resolve(null); return }
        try {
          const text = String(stdout || '').trim()
          if (!text) { resolve(null); return }
          const json = JSON.parse(text) as { size?: number; layouts?: string | null; ok?: boolean }
          if (!json || !json.ok) { resolve(null); return }
          const size = Number(json.size) > 0 ? Number(json.size) : REF_ICON
          if (!json.layouts) { resolve({ size, names: [], cells: new Map() }); return }
          const parsed = parseIconLayouts(Buffer.from(json.layouts, 'base64'))
          if (!parsed) { resolve({ size, names: [], cells: new Map() }); return }
          resolve({ size, names: parsed.names, cells: parsed.cells })
        } catch {
          resolve(null)
        }
      }
    )
  })
}

/**
 * 解析 IconLayouts 二进制。
 * 结构（已在本机 Win11 上逐字节验证）：
 *   0x00  16 字节 0
 *   0x10  8 字节 版本/标志（03 00 01 00 01 00 01 00）
 *   0x18  u64 条目数 N
 *   0x20  名称表：N × [u64 字符数 + UTF-16LE 字符串]，字符串末尾 4 个码元为 ">xx\0" 类型后缀
 *   名称表之后：20 字节位置表头（u32 20, u32 8, u32 1, u32 N, u32 0）
 *   之后      N × [f32 col, f32 row, u16 名称索引]
 */
export function parseIconLayouts(buf: Buffer): { names: string[]; cells: Map<number, { col: number; row: number }> } | null {
  try {
    if (buf.length < 0x30) return null
    const count = Number(buf.readBigUInt64LE(0x18))
    if (!count || count > 500) return null
    let off = 0x20
    const names: string[] = []
    for (let i = 0; i < count; i++) {
      if (off + 8 > buf.length) return null
      const n = Number(buf.readBigUInt64LE(off))
      off += 8
      if (n <= 0 || n > 520 || off + n * 2 > buf.length) return null
      let s = buf.toString('utf16le', off, off + n * 2)
      off += n * 2
      // 去掉末尾的类型后缀（">  \0" / "> |\0" / ">\\ \0"）
      if (s.length >= 4 && s.charCodeAt(s.length - 4) === 0x3e) s = s.slice(0, -4)
      names.push(s)
    }
    const cells = new Map<number, { col: number; row: number }>()
    // 名称表之后先跟一小段分组信息（长度随系统版本变化），再出现 20 字节位置表头：
    //   u32 20, u32 8, u32 1, u32 N（条目数）, u32 0；随后是 N × [f32 col, f32 row, u16 名称索引]
    // 这里按 4 字节步进向后扫描表头，兼容不同版本的分组块长度。
    let found = -1
    for (let scan = off; scan + 20 <= buf.length && scan < off + 512; scan += 4) {
      if (
        buf.readUInt32LE(scan) === 20 &&
        buf.readUInt32LE(scan + 4) === 8 &&
        buf.readUInt32LE(scan + 8) === 1 &&
        buf.readUInt32LE(scan + 12) === count &&
        buf.readUInt32LE(scan + 16) === 0
      ) {
        found = scan
        break
      }
    }
    if (found >= 0) {
      let q = found + 20
      for (let i = 0; i < count && q + 10 <= buf.length; i++) {
        const col = buf.readFloatLE(q)
        const row = buf.readFloatLE(q + 4)
        const idx = buf.readUInt16LE(q + 8)
        q += 10
        if (idx < count && Number.isFinite(col) && Number.isFinite(row) && col >= 0 && row >= 0 && col < 300 && row < 200) {
          cells.set(idx, { col: Math.round(col), row: Math.round(row) })
        }
      }
    }
    return { names, cells }
  } catch {
    return null
  }
}

async function getLayout(force = false): Promise<LayoutData | null> {
  const now = Date.now()
  if (!force && cachedLayout && now - layoutFetchedAt < 4000) return cachedLayout
  if (layoutInFlight) return layoutInFlight
  layoutInFlight = readLayoutViaPowerShell().then((res) => {
    layoutInFlight = null
    if (res) {
      cachedLayout = res
      layoutFetchedAt = Date.now()
    }
    return res ?? cachedLayout
  })
  return layoutInFlight
}

function listFsEntries(): FsEntry[] {
  const out: FsEntry[] = []
  const seen = new Set<string>()
  for (const dir of desktopDirs()) {
    let names: string[] = []
    try { names = fs.readdirSync(dir) } catch { continue }
    for (const rawName of names) {
      const lower = rawName.toLowerCase()
      if (lower === 'desktop.ini' || rawName.startsWith('~$')) continue
      if (seen.has(lower)) continue
      const fullPath = path.join(dir, rawName)
      let isDir = false
      try { isDir = fs.statSync(fullPath).isDirectory() } catch { continue }
      seen.add(lower)
      out.push({ rawName, fullPath, isDir })
    }
  }
  return out
}

function classify(entry: FsEntry): DesktopIconKind {
  if (entry.isDir) return 'folder'
  const ext = path.extname(entry.rawName).toLowerCase()
  return APP_EXTS.has(ext) ? 'app' : 'file'
}

/** 桌面展示名：文件/快捷方式按资源管理器默认“隐藏已知扩展名”的观感去掉后缀 */
function displayName(rawName: string, kind: DesktopIconKind): string {
  if (kind === 'folder' || kind === 'system') return rawName
  const ext = path.extname(rawName)
  if (!ext || ext.length >= rawName.length) return rawName
  return rawName.slice(0, -ext.length)
}

interface RawItem {
  rawName: string
  path: string
  kind: DesktopIconKind
  name: string
  col: number
  row: number
}

function resolveSystemItem(rawName: string): { name: string; path: string; kind: DesktopIconKind } | null {
  if (rawName === RECYCLE_GUID || rawName.toUpperCase().startsWith('::{645FF040-5081-101B-9F08')) {
    return { name: '回收站', path: 'shell:RecycleBinFolder', kind: 'system' }
  }
  if (rawName.startsWith('::{')) {
    // 其他壳对象（控制面板等）暂不参与互动
    return null
  }
  return null
}

function buildItems(layout: LayoutData | null, fsEntries: FsEntry[]): { items: RawItem[]; source: DesktopIconsPayload['source'] } {
  const byName = new Map<string, FsEntry>()
  for (const e of fsEntries) if (!byName.has(e.rawName.toLowerCase())) byName.set(e.rawName.toLowerCase(), e)

  const items: RawItem[] = []
  const usedRaw = new Set<string>()
  let source: DesktopIconsPayload['source'] = 'grid'

  if (layout && layout.cells.size > 0 && layout.names.length > 0) {
    source = 'registry'
    layout.names.forEach((rawName, idx) => {
      const cell = layout.cells.get(idx)
      if (!cell) return
      const sys = resolveSystemItem(rawName)
      if (sys) {
        items.push({ rawName, path: sys.path, kind: sys.kind, name: sys.name, col: cell.col, row: cell.row })
        usedRaw.add(rawName.toLowerCase())
        return
      }
      const fsHit = byName.get(rawName.toLowerCase())
      if (!fsHit) return
      const kind = classify(fsHit)
      items.push({
        rawName: fsHit.rawName,
        path: fsHit.fullPath,
        kind,
        name: displayName(fsHit.rawName, kind),
        col: cell.col,
        row: cell.row
      })
      usedRaw.add(fsHit.rawName.toLowerCase())
    })
    // 布局表里还没有记录的新图标：放进最靠左的空闲网格
    const occupied = new Set(items.map((it) => `${it.col},${it.row}`))
    const fresh = fsEntries.filter((e) => !usedRaw.has(e.rawName.toLowerCase()))
    if (fresh.length) {
      const rows = 8
      for (const e of fresh) {
        let col = 0
        let row = 0
        for (let k = 0; k < 400; k++) {
          col = Math.floor(k / rows)
          row = k % rows
          if (!occupied.has(`${col},${row}`)) break
        }
        occupied.add(`${col},${row}`)
        const kind = classify(e)
        items.push({ rawName: e.rawName, path: e.fullPath, kind, name: displayName(e.rawName, kind), col, row })
      }
    }
  }

  if (!items.length) {
    // 兜底：未拿到布局表时按“文件夹优先 + 名称”排序，列优先填网格
    source = 'grid'
    const sorted = [...fsEntries].sort((a, b) => {
      const ka = classify(a) === 'folder' ? 0 : 1
      const kb = classify(b) === 'folder' ? 0 : 1
      if (ka !== kb) return ka - kb
      return a.rawName.localeCompare(b.rawName, 'zh-CN')
    })
    sorted.forEach((e, i) => {
      const kind = classify(e)
      items.push({ rawName: e.rawName, path: e.fullPath, kind, name: displayName(e.rawName, kind), col: Math.floor(i / 8), row: i % 8 })
    })
  }
  return { items, source }
}

/** 构建当前桌面图标快照（窗口本地坐标：相对主屏工作区左上角的 DIP） */
export async function buildDesktopIcons(force = false): Promise<DesktopIconsPayload> {
  const display = screen.getPrimaryDisplay()
  const work = display.workArea
  const bounds = display.bounds
  const sf = display.scaleFactor || 1
  const layout = await getLayout(force)
  const fsEntries = listFsEntries()
  const { items, source } = buildItems(layout, fsEntries)

  const iconSizePhys = layout && layout.size > 0 ? layout.size : REF_ICON
  // 注册表里的 IconSize 是物理像素；换算到 DIP 并相对 48px 基准等比缩放
  const iconDip = Math.max(24, Math.min(192, iconSizePhys / sf))
  const s = iconDip / REF_ICON
  const cellW = REF_CELL_W * s
  const cellH = REF_CELL_H * s
  const padX = REF_PAD_X * s
  const padY = REF_PAD_Y * s
  const originX = bounds.x - work.x
  const originY = bounds.y - work.y

  const icons: DesktopIconInfo[] = []
  for (const it of items) {
    const cx = originX + padX + it.col * cellW
    const cy = originY + padY + it.row * cellH
    const x = Math.round(cx - iconDip / 2)
    const y = Math.round(cy - iconDip / 2)
    // 完全跑出工作区的图标不参与互动（例如布局表里残留的旧屏幕坐标）
    if (cx < work.x - 20 || cx > work.x + work.width + 20 || cy < work.y - 20 || cy > work.y + work.height + 20) continue
    icons.push({
      id: stableId(it.rawName.toLowerCase() + '|' + it.path),
      name: it.name,
      rawName: it.rawName,
      path: it.path,
      kind: it.kind,
      x,
      y,
      w: iconDip,
      h: iconDip
    })
  }

  const payload: DesktopIconsPayload = {
    icons,
    iconSize: iconDip,
    cellW,
    cellH,
    screen: { x: work.x, y: work.y, width: work.width, height: work.height },
    source,
    updatedAt: Date.now()
  }
  lastPayload = payload
  return payload
}

export function getLastDesktopIcons(): DesktopIconsPayload | null {
  return lastPayload
}

/** 打开（或定位）桌面项目：只调用系统默认打开方式，对回收站用 explorer 壳命令 */
export async function openDesktopItem(idOrPath: string): Promise<{ ok: boolean; error?: string; icon?: DesktopIconInfo }> {
  const payload = lastPayload ?? await buildDesktopIcons().catch(() => null)
  const icon = payload?.icons.find((i) => i.id === idOrPath || i.path === idOrPath)
  if (!icon) return { ok: false, error: '图标已不存在' }
  try {
    if (icon.path === 'shell:RecycleBinFolder') {
      const { spawn } = await import('node:child_process')
      const child = spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' })
      child.unref()
      return { ok: true, icon }
    }
    // 仅允许打开桌面目录内真实存在的项目，防止渲染进程伪造任意路径
    const dirs = desktopDirs().map((d) => path.resolve(d).toLowerCase())
    const target = path.resolve(icon.path)
    const inside = dirs.some((d) => target.toLowerCase().startsWith(d.endsWith(path.sep) ? d : d + path.sep))
    if (!inside) return { ok: false, error: '不在桌面目录内' }
    if (!fs.existsSync(target)) return { ok: false, error: '文件已不存在' }
    const errText = await shell.openPath(target)
    if (errText) return { ok: false, error: errText, icon }
    return { ok: true, icon }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), icon }
  }
}
