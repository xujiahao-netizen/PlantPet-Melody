/**
 * 桌面宠物透明窗口。
 * 特性：无边框、置顶、跳过任务栏、透明背景、点击穿透可切换、可拖拽。
 * 点击穿透采用"鼠标进入宠物区域时才接收事件"的经典方案：
 *   setIgnoreMouseEvents(true, {forward:true}) 让鼠标事件透传到桌面，
 *   同时用 IPC 让渲染进程在 mousemove 时告知是否命中宠物，动态切换。
 */

import { app, BrowserWindow, ipcMain, screen } from 'electron'
import path from 'node:path'
import { IPC } from '../shared/types'

/** 宠物花园窗口尺寸：与渲染端 src/pet.ts 的 W×H 保持一致 */
const PET_W = 1240
const PET_H = 360
let petWindow: BrowserWindow | null = null
let clickThrough = true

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
      nodeIntegration: false
    }
  })

  if (!app.isPackaged) {
    petWindow.loadURL('http://localhost:5173/pet.html')
  } else {
    petWindow.loadFile(path.join(__dirname, '../dist/pet.html'))
  }

  // 初始为穿透状态
  petWindow.setIgnoreMouseEvents(true, { forward: true })
  petWindow.setAlwaysOnTop(true, 'screen-saver')
  // 花园窗口不抢占焦点，点击/拖拽时不打断当前正在使用的程序
  petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  return petWindow
}

export function getPetWindow(): BrowserWindow | null {
  return petWindow
}

export function togglePet(): void {
  if (!petWindow) return
  if (petWindow.isVisible()) petWindow.hide()
  else petWindow.show()
}

/** 统一设置点击穿透（供菜单与渲染进程调用，保持 clickThrough 状态一致） */
export function applyClickThrough(enabled: boolean): void {
  clickThrough = enabled
  if (petWindow) petWindow.setIgnoreMouseEvents(enabled, { forward: true })
}

/** 注册宠物窗口相关 IPC（在主进程 IPC 汇总处调用） */
export function registerPetIpc(): void {
  ipcMain.on(IPC.PET_HIT_TEST, (_e, hovering: boolean) => {
    if (!petWindow) return
    // clickThrough=false 时窗口始终可交互；=true 时仅在命中宠物时接收事件
    const ignore = clickThrough ? !hovering : false
    petWindow.setIgnoreMouseEvents(ignore, { forward: true })
  })

  ipcMain.on(IPC.PET_DRAG, (_e, dx: number, dy: number) => {
    if (!petWindow) return
    const [x, y] = petWindow.getPosition()
    petWindow.setPosition(x + dx, y + dy)
  })

  ipcMain.on(IPC.PET_SET_CLICKTHROUGH, (_e, enabled: boolean) => {
    clickThrough = enabled
    if (petWindow) petWindow.setIgnoreMouseEvents(enabled, { forward: true })
  })

  ipcMain.on(IPC.PET_HIDE, () => petWindow?.hide())
  ipcMain.on(IPC.PET_SHOW, () => petWindow?.show())
  ipcMain.on(IPC.PET_TOGGLE, () => togglePet())
}
