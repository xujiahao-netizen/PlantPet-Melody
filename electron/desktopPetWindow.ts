/**
 * 桌面互动模式：一层覆盖主屏工作区的全透明置顶窗，宠物以“图标大小”在真实桌面上漫游，
 * 识别桌面软件图标 / 文件夹，只在其顶部 / 表面 / 边缘做纯视觉动作（不打开、不启动任何目标）。
 *
 * 关键约束：
 *  - 窗口默认整窗鼠标穿透（setIgnoreMouseEvents(true, {forward:true})），
 *    只有渲染进程报告“鼠标真的悬在宠物身上”时才临时接收鼠标事件，桌面图标始终可正常点击。
 *  - 窗口不抢焦点、不进任务栏、不改动资源管理器任何设置，只读取桌面图标的位置。
 *  - 主屏分辨率 / DPI / 图标大小变化时：重设窗口 bounds 并重新计算图标网格与推送新布局。
 */

import { app, BrowserWindow, ipcMain, screen } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { IPC, type DesktopIconsPayload } from '../shared/types'
import { getPetWindow } from './petWindow'
import { buildDesktopIcons, getLastDesktopIcons, openDesktopItem } from './desktopIcons'

let desktopWindow: BrowserWindow | null = null
let desktopMode = true
let desktopPetsHidden = false
/** 主窗口正在前台显示时，草坪浮窗暂时收起，避免半透明草坪盖住曲库/宠物面板；主窗口收起后自动放回 */
let gardenTucked = false
let modeChangeHook: ((on: boolean) => void) | null = null
let watcherTimer: NodeJS.Timeout | null = null
let refreshing = false
let lastSignature = ''

function workAreaOfPrimary() {
  const d = screen.getPrimaryDisplay()
  const wa = d.workArea
  return { x: Math.round(wa.x), y: Math.round(wa.y), width: Math.round(wa.width), height: Math.round(wa.height) }
}

function loadDesktopRoute(win: BrowserWindow): void {
  if (!app.isPackaged) {
    win.loadURL('http://localhost:5173/desktop-pet.html')
  } else {
    win.loadFile(path.join(__dirname, '../dist/desktop-pet.html'))
  }
}

export function getDesktopPetWindow(): BrowserWindow | null {
  return desktopWindow
}

export function isDesktopMode(): boolean {
  return desktopMode
}

export function createDesktopPetWindow(): BrowserWindow | null {
  if (desktopWindow && !desktopWindow.isDestroyed()) return desktopWindow
  const wa = workAreaOfPrimary()
  const win = new BrowserWindow({
    x: wa.x,
    y: wa.y,
    width: wa.width,
    height: wa.height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  desktopWindow = win
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setIgnoreMouseEvents(true, { forward: true })
  loadDesktopRoute(win)

  win.webContents.once('did-finish-load', () => {
    if (!desktopWindow || desktopWindow.isDestroyed()) return
    if (desktopMode && !desktopPetsHidden) desktopWindow.showInactive()
    const cached = getLastDesktopIcons()
    if (cached) desktopWindow.webContents.send(IPC.DESKTOP_ICONS_UPDATE, cached)
    void refreshAndPushIcons(true)
  })
  win.on('closed', () => {
    upstreamIgnoring = false
    desktopWindow = null
  })
  return win
}

let upstreamIgnoring = true
function setOverlayInteractive(interactive: boolean): void {
  if (!desktopWindow || desktopWindow.isDestroyed()) return
  if (upstreamIgnoring === !interactive) return
  upstreamIgnoring = !interactive
  desktopWindow.setIgnoreMouseEvents(!interactive, { forward: true })
}

/** 显示器分辨率 / DPI / 工作区变化时，让覆盖窗与新工作区逐像素对齐 */
export function applyDesktopPetLayout(): void {
  if (desktopWindow && !desktopWindow.isDestroyed()) {
    const wa = workAreaOfPrimary()
    desktopWindow.setBounds({ x: wa.x, y: wa.y, width: wa.width, height: wa.height })
  }
  const win = desktopWindow
  if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
    win.webContents.send('desktop:relayout', workAreaOfPrimary())
  }
}

/** 重新扫描桌面 + 图标网格，有变化才推给渲染进程 */
export async function refreshAndPushIcons(force = false): Promise<DesktopIconsPayload | null> {
  if (refreshing && !force) return getLastDesktopIcons()
  refreshing = true
  try {
    const payload = await buildDesktopIcons(force)
    const sig = JSON.stringify({ i: payload.icons.map((x) => [x.id, x.x, x.y, x.w, x.name]), s: payload.screen, sz: payload.iconSize, src: payload.source })
    const win = desktopWindow
    const changed = sig !== lastSignature || force
    if (changed) {
      lastSignature = sig
      try {
        fs.appendFileSync(
          path.join(app.getPath('userData'), 'desktop-pet.log'),
          `[${new Date().toISOString()}] icons=${payload.icons.length} source=${payload.source} iconSize=${payload.iconSize} screen=${payload.screen.width}x${payload.screen.height}\n`
        )
      } catch { /* 日志失败不影响功能 */ }
      if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC.DESKTOP_ICONS_UPDATE, payload)
      }
    }
    return payload
  } catch {
    return getLastDesktopIcons()
  } finally {
    refreshing = false
  }
}

/** 每 15 秒静默对齐一次桌面图标（新建/删除/拖动图标都能被宠物及时感知） */
export function startDesktopIconWatcher(): void {
  if (watcherTimer) return
  watcherTimer = setInterval(() => {
    if (desktopMode && !desktopPetsHidden) void refreshAndPushIcons(false)
  }, 15000)
}

export function stopDesktopIconWatcher(): void {
  if (watcherTimer) {
    clearInterval(watcherTimer)
    watcherTimer = null
  }
}

/** 统一决定草坪浮窗此刻是否显示（桌面漫游 / 隐藏宠物 / 让位主窗口 三种情况都收起） */
function applyGardenVisibility(): void {
  const garden = getPetWindow()
  if (!garden || garden.isDestroyed()) return
  if (desktopMode || desktopPetsHidden || gardenTucked) {
    if (garden.isVisible()) garden.hide()
  } else if (!garden.isVisible()) {
    garden.showInactive()
  }
}

let tuckPeekTimer: NodeJS.Timeout | null = null

/** 主窗口显示/收起时由主进程调用：草坪浮窗给主窗口让位 */
export function setGardenTucked(tucked: boolean): void {
  const on = !!tucked
  if (gardenTucked === on) return
  gardenTucked = on
  if (tuckPeekTimer) {
    clearTimeout(tuckPeekTimer)
    tuckPeekTimer = null
  }
  applyGardenVisibility()
}

/**
 * 草坪花园处于「让位主窗口」状态时，主窗口面板发起互动 → 临时把草坪浮窗露出来几秒，
 * 让宠物的表演与气泡看得见，表演结束后自动再收回（桌面漫游模式 / 未让位时无操作）。
 */
export function peekGarden(ms = 4700): void {
  if (desktopMode || desktopPetsHidden || !gardenTucked) return
  const garden = getPetWindow()
  if (!garden || garden.isDestroyed()) return
  if (!garden.isVisible()) garden.showInactive()
  if (tuckPeekTimer) clearTimeout(tuckPeekTimer)
  tuckPeekTimer = setTimeout(() => {
    tuckPeekTimer = null
    applyGardenVisibility()
  }, ms)
}

/** 主进程挂钩：模式切到草坪花园时可把主窗口收进托盘（避免主窗口盖住刚放出来的草坪） */
export function setDesktopModeHook(fn: ((on: boolean) => void) | null): void {
  modeChangeHook = fn
}

/** 切换 桌面漫游 <-> 草坪花园（互斥显示，避免同一批宠物出现两份） */
export function setDesktopMode(on: boolean): void {
  desktopMode = !!on
  const overlay = desktopWindow
  if (desktopMode) {
    if (overlay && !overlay.isDestroyed()) {
      if (!desktopPetsHidden) overlay.showInactive()
      void refreshAndPushIcons(true)
    }
  } else if (overlay && !overlay.isDestroyed()) {
    overlay.hide()
    setOverlayInteractive(false)
  }
  applyGardenVisibility()
  // 通知主窗口等界面更新模式按钮（托盘 / 右键菜单切换时也能同步）
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.PET_DESKTOP_MODE, desktopMode)
  }
  try {
    modeChangeHook?.(desktopMode)
  } catch {
    /* 钩子异常不影响模式切换 */
  }
}

export function toggleDesktopMode(): boolean {
  setDesktopMode(!desktopMode)
  return desktopMode
}

export function areDesktopPetsHidden(): boolean {
  return desktopPetsHidden
}

/** 托盘“显示/隐藏宠物”统一入口 */
export function setAllPetsHidden(hidden: boolean): void {
  desktopPetsHidden = !!hidden
  const garden = getPetWindow()
  const overlay = desktopWindow
  if (desktopPetsHidden) {
    if (overlay && !overlay.isDestroyed()) {
      overlay.hide()
      setOverlayInteractive(false)
    }
    applyGardenVisibility()
    return
  }
  if (desktopMode) {
    if (overlay && !overlay.isDestroyed()) {
      overlay.showInactive()
      void refreshAndPushIcons(true)
    }
  }
  applyGardenVisibility()
}

export function registerDesktopPetIpc(): void {
  ipcMain.on(IPC.DESKTOP_HIT_TEST, (e, hovering: boolean) => {
    if (!desktopWindow || desktopWindow.isDestroyed()) return
    if (e.sender !== desktopWindow.webContents) return
    setOverlayInteractive(!!hovering)
  })

  ipcMain.handle(IPC.DESKTOP_GET_ICONS, async () => {
    const last = getLastDesktopIcons()
    if (last) return last
    return refreshAndPushIcons(true)
  })

  ipcMain.handle(IPC.DESKTOP_REFRESH_ICONS, async () => refreshAndPushIcons(true))

  ipcMain.handle(IPC.DESKTOP_OPEN_ITEM, async (_e, idOrPath: string) => openDesktopItem(String(idOrPath ?? '')))

  ipcMain.on(IPC.PET_DESKTOP_TOGGLE, (_e, on: unknown) => {
    if (typeof on === 'boolean') setDesktopMode(on)
    else toggleDesktopMode()
  })
  ipcMain.handle(IPC.PET_DESKTOP_GET, () => desktopMode)
}
