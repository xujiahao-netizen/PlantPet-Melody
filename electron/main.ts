/**
 * Electron 主进程入口。
 * 职责：窗口管理（主窗口 + 透明宠物窗）、自定义音频协议、托盘、IPC 注册。
 * 业务能力（检索/下载/分析/曲库）下沉到独立模块，由 ipc.ts 统一接线。
 */

import { app, BrowserWindow, Menu, Tray, nativeImage, protocol, screen } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { Readable } from 'node:stream'
import { IPC } from '../shared/types'
import { registerIpc } from './ipc'
import { createPetWindow } from './petWindow'
import {
  areDesktopPetsHidden,
  applyDesktopPetLayout,
  createDesktopPetWindow,
  isDesktopMode,
  refreshAndPushIcons,
  setAllPetsHidden,
  setDesktopMode,
  setDesktopModeHook,
  setGardenTucked,
  startDesktopIconWatcher
} from './desktopPetWindow'
import { initDatabase, listTracks, seedBuiltinMusic } from './db'

// 全局异常兜底：把启动期未捕获错误写入日志文件，便于排查"启动即退"
function logToFile(msg: string): void {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `[${new Date().toISOString()}] ${msg}\n`)
  } catch { /* ignore */ }
}
process.on('uncaughtException', (err) => logToFile('uncaughtException: ' + (err?.stack || err)))
process.on('unhandledRejection', (err) => logToFile('unhandledRejection: ' + String(err)))

// 自定义协议必须在 app ready 之前声明特权：standard 让 URL 正常解析宿主/路径，
// stream 允许 <audio> 以流式（含 Range 分片）加载本地音频，secure 避免被当作不安全源。
protocol.registerSchemesAsPrivileged([
  {
    scheme: IPC.MEDIA_PROTOCOL,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  },
  {
    scheme: IPC.MODEL_PROTOCOL,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

// 桌面音乐应用：启动即自动播放内置曲单，不因自动播放策略静音
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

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
  // 主窗口可见时草坪浮窗让位（收起），主窗口收起 / 最小化后再放回，避免草坪盖住曲库与宠物面板
  const syncGardenWithMain = () => {
    const visible = !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
    setGardenTucked(!isDesktopMode() && visible)
  }
  mainWindow.on('show', syncGardenWithMain)
  mainWindow.on('hide', syncGardenWithMain)
  mainWindow.on('minimize', syncGardenWithMain)
  mainWindow.on('restore', syncGardenWithMain)
  mainWindow.on('closed', () => {
    mainWindow = null
    setGardenTucked(false)
  })
}

/** 注册 plantmusic:// 自定义协议：把本地文件以流式响应（支持 Range 分片，可拖动进度）喂给 <audio> */
function registerMediaProtocol(): void {
  protocol.handle(IPC.MEDIA_PROTOCOL, (request) => {
    try {
      const url = new URL(request.url)
      // 标准协议会把 plantmusic:///<id> 规范化为 plantmusic://<id>/（id 落到 host）；
      // 新格式 plantmusic://track/<id> 则把 id 放在 pathname，两种都兼容
      let id = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      if (!id) id = decodeURIComponent(url.hostname)
      const track = listTracks().find((t) => t.id === id)
      if (!track) return new Response('Not Found', { status: 404 })

      const filePath = path.resolve(track.filePath)
      let stat: fs.Stats
      try {
        stat = fs.statSync(filePath)
      } catch {
        return new Response('Not Found', { status: 404 })
      }
      const mime = track.mime || 'audio/mpeg'
      const range = request.headers.get('Range')
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range)
        let start = m && m[1] ? Number(m[1]) : 0
        let end = m && m[2] ? Number(m[2]) : stat.size - 1
        if (!Number.isFinite(start) || start < 0) start = 0
        if (!Number.isFinite(end) || end >= stat.size) end = stat.size - 1
        if (start > end) {
          return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } })
        }
        const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end })) as unknown as ReadableStream
        return new Response(stream, {
          status: 206,
          headers: {
            'Content-Type': mime,
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes'
          }
        })
      }
      const stream = Readable.toWeb(fs.createReadStream(filePath)) as unknown as ReadableStream
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Content-Length': String(stat.size),
          'Accept-Ranges': 'bytes'
        }
      })
    } catch (err) {
      return new Response(`Bad Request: ${err instanceof Error ? err.message : ''}`, { status: 400 })
    }
  })
}

/**
 * 注册 petmodel:// 自定义协议：把 3D 宠物 GLB 以流式响应喂给 GLTFLoader。
 * 开发期模型在 public/models，打包后作为 extraResources 放到 resources/models。
 */
function registerModelProtocol(): void {
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'models')
    : path.join(__dirname, '../public/models')
  protocol.handle(IPC.MODEL_PROTOCOL, (request) => {
    try {
      const url = new URL(request.url)
      const name = decodeURIComponent(url.pathname.replace(/^\/+/, '')) || decodeURIComponent(url.hostname)
      // 仅允许 .glb，防止路径穿越读其它文件
      if (!name || !/^[A-Za-z0-9_-]+\.glb$/.test(name)) return new Response('Not Found', { status: 404 })
      const filePath = path.join(root, name)
      let stat: fs.Stats
      try {
        stat = fs.statSync(filePath)
      } catch {
        return new Response('Not Found', { status: 404 })
      }
      const stream = Readable.toWeb(fs.createReadStream(filePath)) as unknown as ReadableStream
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(stat.size) }
      })
    } catch (err) {
      return new Response(`Bad Request: ${err instanceof Error ? err.message : ''}`, { status: 400 })
    }
  })
}

function rebuildTrayMenu(): void {
  if (!tray) return
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => mainWindow?.show() },
    { label: areDesktopPetsHidden() ? '显示宠物' : '隐藏宠物', click: () => { setAllPetsHidden(!areDesktopPetsHidden()); rebuildTrayMenu() } },
    { type: 'separator' },
    {
      label: '🖥 桌面漫游 · 图标互动',
      type: 'checkbox',
      checked: isDesktopMode(),
      click: (item) => { setDesktopMode(item.checked); rebuildTrayMenu() }
    },
    {
      label: '🌿 草坪花园模式',
      type: 'checkbox',
      checked: !isDesktopMode(),
      click: (item) => { setDesktopMode(!item.checked); rebuildTrayMenu() }
    },
    { label: '刷新桌面图标', click: () => { void refreshAndPushIcons(true) } },
    { type: 'separator' },
    { label: '退出', click: () => quitApp() }
  ]))
}

function createTray(): void {
  // 用 1x1 透明图标兜底，避免无图标导致托盘创建失败；正式图标见 build/icon.ico
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  )
  tray = new Tray(icon)
  tray.setToolTip('植语 · 桌面宠物音乐')
  rebuildTrayMenu()
  tray.on('double-click', () => mainWindow?.show())
}

function quitApp(): void {
  ;(app as unknown as { isQuitting?: boolean }).isQuitting = true
  app.quit()
}

// 单实例锁：避免多开导致曲库写冲突
const gotLock = app.requestSingleInstanceLock()
logToFile(`gotLock=${gotLock}, packaged=${app.isPackaged}`)
if (!gotLock) {
  logToFile('未获取单实例锁，退出')
  app.quit()
} else {
  app.on('second-instance', () => mainWindow?.show())

  app.whenReady().then(async () => {
    console.log('[main] app ready')
    // sql.js 需加载 wasm，先初始化数据库再注册依赖它的 IPC
    await initDatabase()
    // 首次启动（或曲单升级）时把随应用预装的原创治愈曲单导入曲库
    seedBuiltinMusic()
    registerMediaProtocol()
    registerModelProtocol()
    registerIpc({
      getMainWindow: () => mainWindow,
      quitApp
    })
    createMainWindow()
    createPetWindow()
    createDesktopPetWindow()
    startDesktopIconWatcher()
    // 从主窗口切到草坪花园时把主窗口收进托盘，让草坪完整露出来；托盘/右键切回草坪时同理
    setDesktopModeHook((on) => {
      if (!on && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.hide()
    })
    // 默认进入“桌面漫游 · 图标互动”模式：宠物以图标大小显示在真实桌面上，草坪花园先收起
    setDesktopMode(true)
    createTray()
    // 分辨率 / DPI / 图标大小变化时：覆盖窗重新贴合工作区，并重算图标网格与宠物比例
    const onDisplayChanged = () => {
      applyDesktopPetLayout()
      void refreshAndPushIcons(true)
      rebuildTrayMenu()
    }
    screen.on('display-metrics-changed', onDisplayChanged)
    screen.on('display-added', onDisplayChanged)
    screen.on('display-removed', onDisplayChanged)
    console.log('[main] 窗口已创建')

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  }).catch((err) => {
    console.error('[main] 启动失败:', err)
  })
}
