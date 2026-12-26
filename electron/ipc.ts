/**
 * IPC 接线中枢：把检索、下载、分析、曲库、播放器、宠物串成一条完整链路。
 *
 * 下载入库流程（对应需求"搜索下载→本地分析→入库→联动"）：
 *   SEARCH 元数据初筛 → DOWNLOAD_START 下载 → analyzeAndRescore 本地特征二次评分
 *   → upsertTrack 入库 → LIBRARY_CHANGED 广播 → 播放器/宠物收到更新
 */

import { ipcMain, BrowserWindow, dialog, shell, Menu } from 'electron'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  IPC,
  type DownloadProgress,
  type Instrument,
  type SearchResult,
  type Track
} from '../shared/types'
import { searchAll } from './sources'
import { Downloader } from './downloader'
import { analyzeAndRescore, makeFileKey } from './featureAnalyzer'
import { getCachedFeatures, listTracks, musicDir, removeTrack, upsertTrack } from './db'
import {
  registerPetIpc,
  getPetWindow,
  applyClickThrough,
  isClickThrough,
  openSoloWindow,
  getSoloWindows,
  type SoloSpec
} from './petWindow'
import {
  registerDesktopPetIpc,
  getDesktopPetWindow,
  isDesktopMode,
  refreshAndPushIcons,
  setAllPetsHidden,
  setDesktopMode,
  peekGarden
} from './desktopPetWindow'

/** 安全获取宠物窗口（可能尚未创建） */
function getPetWindowSafe() {
  try { return getPetWindow() } catch { return null }
}

/** 右键菜单里"单独拿出来养"的物种目录（与 PetConfig.json 的 8 个物种一致） */
const SOLO_CATALOG: Array<{ id: string; species: string; name: string; label: string; big: boolean }> = [
  { id: 'leaf_sprite', species: 'leaf', name: '萝萝', label: '🌿 萝萝（绿萝）', big: true },
  { id: 'flower_bud', species: 'flower', name: '葵葵', label: '🌻 葵葵（向日葵）', big: true },
  { id: 'sapling', species: 'sapling', name: '松果', label: '🌲 松果（松树）', big: true },
  { id: 'mushroom', species: 'mushroom', name: '菇菇', label: '🍄 菇菇（发光蘑菇）', big: true },
  { id: 'sprout', species: 'sprout', name: '芽芽', label: '🌱 芽芽（豆芽）', big: false },
  { id: 'berry', species: 'berry', name: '莓莓', label: '🍓 莓莓（草莓）', big: false },
  { id: 'clover', species: 'clover', name: '四叶', label: '🍀 四叶（四叶草）', big: false },
  { id: 'cactus', species: 'cactus', name: '棘棘', label: '🌵 棘棘（仙人掌）', big: false }
]

/** 植物系性格规则：六种互动 + 休息片刻 + 重置全部（发送 pet:action 到对应宠物窗口，由规则引擎判定） */
const INTERACTION_ACTIONS: Array<{ action: string; label: string }> = [
  { action: 'pet', label: '🤚 抚摸' },
  { action: 'call', label: '📣 呼唤' },
  { action: 'shake', label: '🤝 握手' },
  { action: 'brush', label: '🪮 梳理叶片' },
  { action: 'snack', label: '🍬 喂零食' },
  { action: 'play', label: '🪶 逗玩' }
]

interface IpcDeps {
  getMainWindow: () => BrowserWindow | null
  quitApp: () => void
}

/** 由 URL 生成稳定曲 ID */
function trackId(key: string): string {
  return createHash('sha1').update(key).digest('hex').slice(0, 12)
}

export function registerIpc(deps: IpcDeps): void {
  const downloader = new Downloader(musicDir())
  let animPaused = false
  let lastPlayerState: unknown = null
  let currentSkin = 'spring'
  registerPetIpc({
    getPlayerState: () => lastPlayerState,
    getSkin: () => currentSkin,
    isPaused: () => animPaused
  })
  registerDesktopPetIpc()

  // —— 宠物右键菜单 / 换肤 / 切换 / 喂水 / 单独拿出来养 / 迷你面板 ——
  const sendToPet = (channel: string, detail?: unknown) => {
    const pet = getPetWindowSafe()
    pet?.webContents.send(channel, detail)
  }

  /** 同步"暂停/恢复动画"到花园与所有单宠小窗 */
  const setAnimPaused = (paused: boolean) => {
    animPaused = paused
    sendToPet('pet:pause-anim', animPaused)
    for (const w of getSoloWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:pause-anim', animPaused)
    }
    const dw = getDesktopPetWindow()
    if (dw && !dw.isDestroyed()) dw.webContents.send('pet:pause-anim', animPaused)
  }

  // —— 模型亮度（0.55 ~ 1.9，默认 1.0）：任意窗口改动后广播到所有宠物窗口，实时生效 ——
  let currentBrightness = 1
  const clampBrightness = (v: unknown): number => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : 1
    return Math.round(Math.min(1.9, Math.max(0.55, n)) * 100) / 100
  }
  const applyBrightness = (v: unknown) => {
    currentBrightness = clampBrightness(v)
    sendToPet(IPC.PET_BRIGHTNESS, currentBrightness)
    for (const w of getSoloWindows()) {
      if (!w.isDestroyed()) w.webContents.send(IPC.PET_BRIGHTNESS, currentBrightness)
    }
    const dw = getDesktopPetWindow()
    if (dw && !dw.isDestroyed()) dw.webContents.send(IPC.PET_BRIGHTNESS, currentBrightness)
  }
  ipcMain.on(IPC.PET_SET_BRIGHTNESS, (_e, v: unknown) => applyBrightness(v))
  ipcMain.handle(IPC.PET_GET_BRIGHTNESS, () => currentBrightness)

  // —— 植物系性格规则快照：任一窗口判定后广播给其它宠物窗口与主窗口面板（花园 / 单宠 / 桌面漫游状态一致） ——
  let lastRulesRaw = ''
  ipcMain.on(IPC.PET_RULES_SYNC, (e, raw: unknown) => {
    if (typeof raw !== 'string' || raw.length > 400_000) return
    lastRulesRaw = raw
    const sender = e.sender
    const relay = (wc: Electron.WebContents | undefined | null) => {
      if (wc && !wc.isDestroyed() && wc !== sender) wc.send(IPC.PET_RULES_SYNC, raw)
    }
    relay(getPetWindowSafe()?.webContents)
    for (const w of getSoloWindows()) relay(w.webContents)
    relay(getDesktopPetWindow()?.webContents)
    relay(deps.getMainWindow()?.webContents)
  })
  ipcMain.handle(IPC.PET_RULES_GET, () => lastRulesRaw)

  // —— 最近一次判定详情（姿态 / 表情 / 植物器官 / 台词 / 前后状态 / 为什么）：广播给主窗口面板 ——
  let lastDecisionRaw = ''
  ipcMain.on(IPC.PET_RULES_DECISION, (e, raw: unknown) => {
    if (typeof raw !== 'string' || raw.length > 200_000) return
    lastDecisionRaw = raw
    const sender = e.sender
    const relay = (wc: Electron.WebContents | undefined | null) => {
      if (wc && !wc.isDestroyed() && wc !== sender) wc.send(IPC.PET_RULES_DECISION, raw)
    }
    relay(getPetWindowSafe()?.webContents)
    for (const w of getSoloWindows()) relay(w.webContents)
    relay(getDesktopPetWindow()?.webContents)
    relay(deps.getMainWindow()?.webContents)
  })
  ipcMain.handle(IPC.PET_DECISION_GET, () => lastDecisionRaw)

  /**
   * 主窗口「宠物」面板发起互动：由当前生效的宠物窗口（桌面漫游时是桌面漫游窗，否则是花园窗）执行判定与表演，
   * 判定结果照常通过 PET_RULES_SYNC 广播回来，面板实时刷新；只发给一个窗口，避免同一动作被重复结算。
   */
  ipcMain.on(IPC.PET_PANEL_ACTION, (_e, raw: unknown) => {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as { action?: string; species?: string; all?: boolean }
    const action = typeof payload.action === 'string' && payload.action ? payload.action : 'pet'
    const detail: Record<string, unknown> = { action }
    if (payload.all) detail.all = true
    else if (payload.species) detail.species = payload.species
    const desktopWin = getDesktopPetWindow()
    const gardenWin = getPetWindowSafe()
    const desktopReady = !!desktopWin && !desktopWin.isDestroyed()
    const gardenReady = !!gardenWin && !gardenWin.isDestroyed()
    const target = isDesktopMode() ? (desktopReady ? desktopWin : gardenWin) : (gardenReady ? gardenWin : desktopWin)
    if (target && !target.isDestroyed()) target.webContents.send('pet:action', detail)
    // 草坪花园给主窗口让位时：临时露出几秒看反应，结束后自动收回
    peekGarden()
  })

  /** 右键菜单里的亮度调节项：调亮/调暗/恢复默认（每次 ±0.1）+ 打开滑块面板 */
  const brightnessMenuItems = (panelSender?: Electron.WebContents): Electron.MenuItemConstructorOptions[] => {
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: `☀ 调亮模型光线（当前 ${Math.round(currentBrightness * 100)}%）`, click: () => applyBrightness(currentBrightness + 0.1) },
      { label: '🌙 调暗模型光线', click: () => applyBrightness(currentBrightness - 0.1) },
      { label: '↺ 恢复默认亮度（100%）', click: () => applyBrightness(1) }
    ]
    if (panelSender && !panelSender.isDestroyed()) {
      items.push({ type: 'separator' }, { label: '🎚 打开亮度滑块（桌面漫游）…', click: () => panelSender.send(IPC.PET_BRIGHTNESS_PANEL) })
    }
    return items
  }

  /** 右键「互动」子菜单：点一项即对目标宠物执行一次规则判定 */
  const interactionMenuItems = (send: (action: string) => void): Electron.MenuItemConstructorOptions[] => [
    ...INTERACTION_ACTIONS.map((a) => ({ label: a.label, click: () => send(a.action) })),
    { label: '😴 休息片刻', click: () => send('rest') },
    { type: 'separator' as const },
    { label: '♻ 重置全部状态与记忆', click: () => send('resetAll') }
  ]

  ipcMain.on(IPC.PET_CONTEXT_MENU, (e, raw: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || win.isDestroyed()) return
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Partial<SoloSpec> & { solo?: boolean; desktop?: boolean }

    // —— 桌面漫游（图标互动）模式下的右键菜单 ——
    if (payload.desktop) {
      const desktopTarget = { id: payload.id, species: payload.species, name: payload.name }
      const template: Electron.MenuItemConstructorOptions[] = [
        { label: '🖥 刷新桌面图标', click: () => { void refreshAndPushIcons(true) } },
        { label: '🌿 切换到草坪花园', click: () => setDesktopMode(false) },
        {
          label: `🎮 互动${payload.name ? `「${payload.name}」` : ''}`,
          submenu: interactionMenuItems((action) => win.webContents.send('pet:action', { ...desktopTarget, action }))
        },
        { label: '✨ 全员打个招呼（呼唤）', click: () => win.webContents.send('pet:switch', 'all') },
        { type: 'separator' },
        { label: '暂停/恢复动画', click: () => setAnimPaused(!animPaused) },
        ...brightnessMenuItems(win.webContents),
        { type: 'separator' },
        { label: '隐藏桌宠', click: () => setAllPetsHidden(true) },
        {
          label: '打开主窗口',
          click: () => {
            const w = deps.getMainWindow()
            w?.show()
            w?.focus()
          }
        }
      ]
      Menu.buildFromTemplate(template).popup({ window: win })
      return
    }

    // —— 单宠小窗的右键菜单 ——
    if (payload.solo) {
      const template: Electron.MenuItemConstructorOptions[] = [
        { label: '🏡 放回花园', click: () => win.close() },
        {
          label: '🎮 互动',
          submenu: interactionMenuItems((action) => win.webContents.send('pet:action', { action, all: true }))
        },
        { label: '📣 打个招呼（呼唤）', click: () => win.webContents.send('pet:action', { action: 'call', all: true }) },
        { label: '🍬 喂零食', click: () => win.webContents.send('pet:feed') },
        { type: 'separator' },
        { label: '☀ 模型亮度', submenu: brightnessMenuItems() },
        { type: 'separator' },
        { label: '暂停/恢复动画', click: () => setAnimPaused(!animPaused) }
      ]
      Menu.buildFromTemplate(template).popup({ window: win })
      return
    }

    const thisPet: SoloSpec | null = payload.id && payload.species
      ? {
          key: payload.key || payload.id,
          id: payload.id,
          species: payload.species,
          name: payload.name,
          big: payload.big,
          variant: payload.variant,
          scale: payload.scale,
          palette: payload.palette
        }
      : null

    const template: Electron.MenuItemConstructorOptions[] = [
      // —— 单独拿出来养 ——
      ...(thisPet
        ? [{ label: `🪄 把「${thisPet.name ?? '这只'}」单独拿出来`, click: () => openSoloWindow(thisPet) } as Electron.MenuItemConstructorOptions]
        : []),
      {
        label: '🪄 单独拿出来养',
        submenu: SOLO_CATALOG.map((c, i) => ({
          label: c.label,
          click: () => openSoloWindow({
            key: c.id,
            id: c.id,
            species: c.species,
            name: c.name,
            big: c.big,
            variant: i
          })
        }))
      },
      { type: 'separator' },
      {
        label: '🎮 互动',
        submenu: interactionMenuItems((action) => {
          if (thisPet) sendToPet('pet:action', { action, id: thisPet.id, species: thisPet.species, key: thisPet.key })
          else sendToPet('pet:action', { action, all: true })
        })
      },
      {
        label: '📣 打个招呼（呼唤）',
        submenu: [
          { label: '🌿 萝萝（绿萝）', click: () => sendToPet('pet:action', { action: 'call', id: 'leaf_sprite', species: 'leaf' }) },
          { label: '🌻 葵葵（向日葵）', click: () => sendToPet('pet:action', { action: 'call', id: 'flower_bud', species: 'flower' }) },
          { label: '🌲 松果（松树）', click: () => sendToPet('pet:action', { action: 'call', id: 'sapling', species: 'sapling' }) },
          { label: '🍄 菇菇（发光蘑菇）', click: () => sendToPet('pet:action', { action: 'call', id: 'mushroom', species: 'mushroom' }) },
          { label: '🌱 芽芽（豆芽）', click: () => sendToPet('pet:action', { action: 'call', id: 'sprout', species: 'sprout' }) },
          { label: '🍓 莓莓（草莓）', click: () => sendToPet('pet:action', { action: 'call', id: 'berry', species: 'berry' }) },
          { label: '🍀 四叶（四叶草）', click: () => sendToPet('pet:action', { action: 'call', id: 'clover', species: 'clover' }) },
          { label: '🌵 棘棘（仙人掌）', click: () => sendToPet('pet:action', { action: 'call', id: 'cactus', species: 'cactus' }) },
          { type: 'separator' },
          { label: '✨ 全员呼唤', click: () => sendToPet('pet:action', { action: 'call', all: true }) }
        ]
      },
      { label: '🎲 换一批小家伙', click: () => sendToPet(IPC.PET_SHUFFLE) },
      {
        label: '换肤',
        submenu: [
          { label: '春芽', click: () => { currentSkin = 'spring'; sendToPet('pet:skin', 'spring') } },
          { label: '夏花', click: () => { currentSkin = 'summer'; sendToPet('pet:skin', 'summer') } },
          { label: '秋叶', click: () => { currentSkin = 'autumn'; sendToPet('pet:skin', 'autumn') } },
          { label: '冬雪', click: () => { currentSkin = 'winter'; sendToPet('pet:skin', 'winter') } }
        ]
      },
      { label: '🍬 喂零食（全员）', click: () => sendToPet('pet:feed') },
      { label: '☀ 模型亮度', submenu: brightnessMenuItems() },
      { type: 'separator' },
      {
        label: '暂停/恢复动画',
        click: () => setAnimPaused(!animPaused)
      },
      { label: '点击穿透', type: 'checkbox', checked: isClickThrough(), click: (item) => applyClickThrough(item.checked) },
      { type: 'separator' },
      { label: '隐藏宠物', click: () => getPetWindowSafe()?.hide() }
    ]
    Menu.buildFromTemplate(template).popup({ window: win })
  })

  ipcMain.on(IPC.PET_MINI_PANEL, () => {
    // 双击宠物：显示主窗口并聚焦（迷你面板即主窗口底部播放条）
    const win = deps.getMainWindow()
    win?.show()
    win?.focus()
  })

  ipcMain.on(IPC.PET_SET_CLICKTHROUGH, (_e, enabled: boolean) => {
    const pet = getPetWindowSafe()
    pet?.setIgnoreMouseEvents(enabled, { forward: true })
  })

  // —— 曲库 ——
  ipcMain.handle(IPC.LIBRARY_LIST, () => listTracks())

  ipcMain.handle(IPC.LIBRARY_REMOVE, (_e, id: string) => {
    removeTrack(id)
    broadcast(deps, IPC.LIBRARY_CHANGED)
    return true
  })

  ipcMain.handle(IPC.LIBRARY_IMPORT_FOLDER, async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (res.canceled || !res.filePaths[0]) return 0
    const dir = res.filePaths[0]
    const files = fs.readdirSync(dir).filter((f) => /\.(mp3|flac|wav|ogg)$/i.test(f))
    let count = 0
    for (const f of files) {
      const fp = path.join(dir, f)
      const st = fs.statSync(fp)
      const id = trackId(`local:${fp}`)
      const base = {
        id,
        title: f.replace(/\.[^.]+$/, ''),
        artist: '本地导入',
        instrument: 'other' as Instrument,
        filePath: fp,
        mime: f.toLowerCase().endsWith('.flac') ? 'audio/flac' : 'audio/mpeg',
        size: st.size,
        source: 'local',
        sourceUrl: '',
        license: '用户自有',
        addedAt: Date.now()
      }
      // 本地文件也跑一次特征分析（有缓存则跳过）
      const key = makeFileKey(fp)
      const cached = getCachedFeatures(key)
      const baseScore = {
        total: 7, tier: 'backup' as const, mood: ['平和'], instruments: [], scenes: ['日常陪伴'], reasons: ['本地导入，未做元数据筛选']
      }
      const score = await analyzeAndRescore(fp, baseScore, key)
      upsertTrack({ ...base, score })
      count++
    }
    broadcast(deps, IPC.LIBRARY_CHANGED)
    return count
  })

  // —— 搜索（元数据初筛）——
  ipcMain.handle(IPC.SEARCH, async (_e, keyword: string, instrument: Instrument | 'all') => {
    return searchAll(keyword, instrument)
  })

  // —— 下载 + 本地分析 + 入库 ——
  ipcMain.handle(
    IPC.DOWNLOAD_START,
    async (event, result: SearchResult): Promise<{ ok: boolean; track?: Track; message?: string }> => {
      const emit = (p: DownloadProgress) => event.sender.send(IPC.DOWNLOAD_PROGRESS, p)
      try {
        const { filePath } = await downloader.download(result, emit)

        // 元数据初筛的分数作为基线
        const baseScore = result.score ?? {
          total: 6, tier: 'backup' as const, mood: ['平和'], instruments: [], scenes: ['日常陪伴'], reasons: []
        }

        // 本地真实特征二次评分（温馨舒适度）
        const score = await analyzeAndRescore(filePath, baseScore, makeFileKey(filePath))

        const st = fs.statSync(filePath)
        const track: Track = {
          id: trackId(result.key),
          title: result.title,
          artist: result.artist,
          instrument: result.instrument,
          filePath,
          mime: result.mime,
          size: st.size || result.size,
          source: result.source,
          sourceUrl: result.sourceUrl,
          license: result.license,
          addedAt: Date.now(),
          score
        }
        upsertTrack(track)
        broadcast(deps, IPC.LIBRARY_CHANGED)
        return { ok: true, track }
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : String(err)
        }
      }
    }
  )

  ipcMain.on(IPC.DOWNLOAD_CANCEL, (_e, key: string) => downloader.cancel(key))

  // —— 应用窗口控制 ——
  ipcMain.on(IPC.APP_MINIMIZE, () => deps.getMainWindow()?.minimize())
  ipcMain.on(IPC.APP_CLOSE_TO_TRAY, () => deps.getMainWindow()?.hide())
  ipcMain.on(IPC.APP_QUIT, () => deps.quitApp())
  ipcMain.handle(IPC.APP_GET_PATHS, () => ({
    data: path.dirname(musicDir()),
    music: musicDir()
  }))

  // —— 播放器状态：主窗口 → 主进程 → 花园窗口 + 所有单宠小窗（驱动宠物心情动画）——
  ipcMain.on(IPC.PET_PLAYER_STATE, (_e, state: unknown) => {
    lastPlayerState = state
    const pet = getPetWindowSafe()
    pet?.webContents.send(IPC.PET_PLAYER_STATE, state)
    for (const w of getSoloWindows()) {
      if (!w.isDestroyed()) w.webContents.send(IPC.PET_PLAYER_STATE, state)
    }
  })

  // —— 外链用系统浏览器打开（署名/授权页）——
  ipcMain.on('shell:open-external', (_e, url: string) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
  })
}

/** 向所有渲染进程广播事件 */
function broadcast(deps: IpcDeps, channel: string, ...args: unknown[]): void {
  deps.getMainWindow()?.webContents.send(channel, ...args)
}
