/**
 * Electron 主进程入口。
 * 职责：窗口管理（主窗口 + 透明宠物窗）、自定义音频协议、托盘、IPC 注册。
 * 业务能力（检索/下载/分析/曲库）下沉到独立模块，由 ipc.ts 统一接线。
 */

import { app, BrowserWindow, Menu, Tray, nativeImage, protocol, net } from 'electron'
import path from 'node:path'
import { IPC } from '../shared/types'
import { registerIpc } from './ipc'
import { createPetWindow, togglePet } from './petWindow'
import { initDatabase, listTracks } from './db'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1024,
    height: 720,
    minWidth: 860,
    minHeight: 600,
    frame: false, // 自绘标题栏，治愈系圆角观感
    show: false,
    backgroundColor: '#F7F6F0',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  if (!app.isPackaged) {
    mainWindow.loadURL('http://localhost:5173/index.html')
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  // 关闭按钮 = 隐藏到托盘，音乐继续后台播放
  mainWindow.on('close', (e) => {
    if (!(app as unknown as { isQuitting?: boolean }).isQuitting) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })
}

/** 注册 plantmusic:// 自定义协议：把本地文件以流式响应喂给 <audio> */
function registerMediaProtocol(): void {
  protocol.handle(IPC.MEDIA_PROTOCOL, (request) => {
      const url = new URL(request.url)
      const id = decodeURIComponent(url.pathname.slice(1))
      const track = listTracks().find((t) => t.id === id)
      if (!track) return new Response('Not Found', { status: 404 })
    return net.fetch(`file:///${path.resolve(track.filePath).replace(/\\/g, '/')}`)
  })
}

function createTray(): void {
  // 用 1x1 透明图标兜底，避免无图标导致托盘创建失败；正式图标见 build/icon.ico
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  )
  tray = new Tray(icon)
  tray.setToolTip('植语 · 桌面宠物音乐')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => mainWindow?.show() },
    { label: '显示/隐藏宠物', click: () => togglePet() },
    { type: 'separator' },
    { label: '退出', click: () => quitApp() }
  ]))
  tray.on('double-click', () => mainWindow?.show())
}

function quitApp(): void {
  ;(app as unknown as { isQuitting?: boolean }).isQuitting = true
  app.quit()
}

// 单实例锁：避免多开导致曲库写冲突
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => mainWindow?.show())

  app.whenReady().then(async () => {
    // sql.js 需加载 wasm，先初始化数据库再注册依赖它的 IPC
    await initDatabase()
    registerMediaProtocol()
    registerIpc({
      getMainWindow: () => mainWindow,
      quitApp
    })
    createMainWindow()
    createPetWindow()
    createTray()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })
}
