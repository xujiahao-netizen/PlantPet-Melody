/**
 * 桌面宠物透明窗口：花园主窗 + "单独拿出来养"的独立单宠小窗。
 * 特性：无边框、置顶、跳过任务栏、透明背景、点击穿透可切换、可拖拽。
 * 点击穿透采用"鼠标进入宠物区域时才接收事件"的经典方案：
 *   setIgnoreMouseEvents(true, {forward:true}) 让鼠标事件透传到桌面，
 *   同时用 IPC 让渲染进程在 mousemove 时告知是否命中宠物，动态切换。
 *
 * 单宠小窗与花园共用同一个 pet.html 渲染入口（?solo=1&...），
 * 通过 event.sender 反查窗口，实现“谁的窗口谁接收命中/拖拽/指令”。
 */

import { app, BrowserWindow, ipcMain, screen } from 'electron'
import path from 'node:path'
import { IPC } from '../shared/types'

/** 宠物花园窗口尺寸：与渲染端 src/pet.ts 的 W×H 保持一致 */
const PET_W = 1240
const PET_H = 360
/** 独立单宠小窗尺寸：与 src/pet.ts 的 SOLO_W×SOLO_H 保持一致 */
const SOLO_W = 248
const SOLO_H = 300

let petWindow: BrowserWindow | null = null
let clickThrough = true
let petsHidden = false
const soloWindows = new Map<string, BrowserWindow>()

export interface SoloSpec {
  /** 去重键：花园里同一只小家伙 = `${id}#${slot}`；菜单目录 = 物种 id */
  key?: string
  id: string
  species?: string
  name?: string
  big?: boolean
  variant?: number
  scale?: number
  /** 花园里那只的专属配色（保证拿出来的和花园里一模一样） */
  palette?: Record<string, string>
}

interface PetIpcHooks {
  getPlayerState?: () => unknown
  getSkin?: () => string
  isPaused?: () => boolean
}

let hooks: PetIpcHooks = {}

/** 按打包/开发环境加载宠物页面（solo 参数用 query，渲染端从 search/hash 双读） */
function loadPetRoute(win: BrowserWindow, query?: Record<string, string>): void {
  if (!app.isPackaged) {
    const qs = query ? `?${new URLSearchParams(query).toString()}` : ''
    win.loadURL(`http://localhost:5173/pet.html${qs}`)
  } else {
    const file = path.join(__dirname, '../dist/pet.html')
    // Electron loadFile 的 { query } 选项会把参数拼成 ?a=b 形式
    if (query) win.loadFile(file, { query })
    else win.loadFile(file)
  }
}

/** 给透明宠物窗套上统一的无边框/置顶/穿透配置 */
function decoratePetWindow(win: BrowserWindow): void {
  win.setAlwaysOnTop(true, 'screen-saver')
  // 不抢占焦点，点击/拖拽时不打断当前正在使用的程序
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setIgnoreMouseEvents(true, { forward: true })
}

export function createPetWindow(): BrowserWindow {
  if (petWindow) return petWindow

  const area = screen.getPrimaryDisplay().workArea
  const width = Math.min(PET_W, Math.max(320, area.width - 40))
  const height = Math.min(PET_H, Math.max(220, area.height - 40))
  petWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + area.height - height - 12),
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // 透明置顶窗容易被系统/其它宠物窗判定为被遮挡而限帧（实测单宠小窗降到 ~1.4fps，反应表演与气泡会卡顿）
      backgroundThrottling: false
    }
  })

  loadPetRoute(petWindow)
  decoratePetWindow(petWindow)
  petsHidden = false
  return petWindow
}

export function getPetWindow(): BrowserWindow | null {
  return petWindow
}

export function getSoloWindows(): BrowserWindow[] {
  return [...soloWindows.values()].filter((w) => !w.isDestroyed())
}

/**
 * 单独拿出一只小家伙：在桌面右下角新开一个透明小窗，只养它一个。
 * 同一个 key 已存在时只把它唤起并打了个招呼，不重复开窗。
 */
export function openSoloWindow(spec: SoloSpec): BrowserWindow | null {
  if (!spec || !spec.id) return null
  const key = spec.key || spec.id
  const exist = soloWindows.get(key)
  if (exist && !exist.isDestroyed()) {
    if (!exist.isVisible() && !petsHidden) exist.showInactive()
    exist.webContents.send('pet:switch', 'all')
    return exist
  }

  const area = screen.getPrimaryDisplay().workArea
  const width = Math.min(SOLO_W, Math.max(180, area.width - 40))
  const height = Math.min(SOLO_H, Math.max(200, area.height - 40))
  const n = soloWindows.size
  const x = Math.round(area.x + area.width - width - 26 - (n % 6) * 28)
  const y = Math.round(area.y + area.height - height - 20 - (n % 4) * 34)

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // 透明置顶窗容易被系统/其它宠物窗判定为被遮挡而限帧（实测单宠小窗降到 ~1.4fps，反应表演与气泡会卡顿）
      backgroundThrottling: false
    }
  })

  soloWindows.set(key, win)
  if (petsHidden) win.setSkipTaskbar(true)

  const query: Record<string, string> = {
    solo: '1',
    id: spec.id,
    species: spec.species || spec.id,
    variant: String(spec.variant ?? 0),
    big: spec.big === false ? '0' : '1',
    key
  }
  if (spec.name) query.name = spec.name
  if (spec.scale) query.scale = String(spec.scale)
  if (spec.palette) {
    try {
      query.palette = JSON.stringify(spec.palette)
    } catch { /* 忽略无法序列化的配色 */ }
  }

  loadPetRoute(win, query)
  decoratePetWindow(win)

  // focusable:false 的窗口不一定触发 ready-to-show，这里用 did-finish-load + paint 双保险显示
  let shown = false
  const reveal = () => {
    if (shown || win.isDestroyed()) return
    shown = true
    if (!petsHidden) win.showInactive()
  }
  win.once('ready-to-show', reveal)
  win.webContents.once('did-finish-load', () => {
    reveal()
    if (win.isDestroyed()) return
    const state = hooks.getPlayerState?.()
    if (state) win.webContents.send(IPC.PET_PLAYER_STATE, state)
    const skin = hooks.getSkin?.()
    if (skin) win.webContents.send('pet:skin', skin)
    win.webContents.send('pet:pause-anim', !!hooks.isPaused?.())
  })

  win.on('closed', () => {
    soloWindows.delete(key)
    const g = petWindow
    // 通知花园：这只小家伙回家了
    if (g && !g.isDestroyed() && !g.webContents.isDestroyed()) {
      g.webContents.send(IPC.PET_SOLO_CLOSED, key)
    }
  })

  // 通知花园：这只小家伙被单独拿出去养了（花园里先不画它）
  if (petWindow && !petWindow.isDestroyed() && !petWindow.webContents.isDestroyed()) {
    petWindow.webContents.send(IPC.PET_SOLO_OUT, key)
  }

  return win
}

export function togglePet(): void {
  if (!petWindow) return
  const visible = petWindow.isVisible()
  petsHidden = visible
  if (visible) {
    petWindow.hide()
    for (const w of getSoloWindows()) w.hide()
  } else {
    petWindow.showInactive()
    for (const w of getSoloWindows()) w.showInactive()
  }
}

/** 统一设置花园点击穿透（供菜单与渲染进程调用，保持 clickThrough 状态一致） */
export function applyClickThrough(enabled: boolean): void {
  clickThrough = enabled
  if (petWindow) petWindow.setIgnoreMouseEvents(enabled, { forward: true })
}

export function isClickThrough(): boolean {
  return clickThrough
}

/** 注册宠物窗口相关 IPC（在主进程 IPC 汇总处调用） */
export function registerPetIpc(petHooks: PetIpcHooks = {}): void {
  hooks = petHooks

  ipcMain.on(IPC.PET_HIT_TEST, (e, hovering: boolean) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || win.isDestroyed()) return
    const isGarden = win === petWindow
    // 花园：clickThrough=false 时窗口始终可交互；=true 时仅在命中宠物时接收事件
    // 单宠小窗：始终按"是否命中那只小家伙"动态切换
    const ignore = isGarden ? (clickThrough ? !hovering : false) : !hovering
    win.setIgnoreMouseEvents(ignore, { forward: true })
  })

  ipcMain.on(IPC.PET_DRAG, (e, dx: number, dy: number) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || win.isDestroyed()) return
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    const [x, y] = win.getPosition()
    win.setPosition(Math.round(x + dx), Math.round(y + dy))
  })

  ipcMain.on(IPC.PET_SET_CLICKTHROUGH, (_e, enabled: boolean) => {
    clickThrough = enabled
    if (petWindow) petWindow.setIgnoreMouseEvents(enabled, { forward: true })
  })

  ipcMain.on(IPC.PET_HIDE, () => petWindow?.hide())
  ipcMain.on(IPC.PET_SHOW, () => petWindow?.showInactive())
  ipcMain.on(IPC.PET_TOGGLE, () => togglePet())

  ipcMain.on(IPC.PET_SOLO, (_e, spec: SoloSpec) => {
    openSoloWindow(spec)
  })
}
