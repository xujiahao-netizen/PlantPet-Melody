/**
 * 主进程与渲染进程共享的数据结构与 IPC 通道常量。
 * 放在 shared/ 下由两端共同 import，避免通道名字符串散落各处导致拼写漂移。
 */

/** 乐器分类枚举，用于曲库分组与搜索过滤 */
export type Instrument =
  | 'piano'
  | 'violin'
  | 'erhu'
  | 'flute'
  | 'guzheng'
  | 'guitar'
  | 'musicbox'
  | 'other'

/**
 * 治愈度特征向量。免 Key 音源元数据不含这些字段，故由可选的特征提供者填充；
 * 缺省时评分器退化为纯元数据规则打分，不影响主流程。
 */
export interface AudioFeatures {
  bpm: number
  energy: number
  valence: number
  acousticness: number
  instrumentalness: number
  speechiness: number
}

/** 音频特征提取扩展点：接入 librosa / 本地分析时实现此接口即可提升评分精度 */
export interface AudioFeatureProvider {
  extractFeatures(filePath: string): Promise<AudioFeatures | null>
}

/** 治愈度评分结果 */
export interface HealingScore {
  /** 总分 0-10 */
  total: number
  /** featured ≥8 进主推荐；backup 5-8 进备选；excluded <5 或命中硬排除词 */
  tier: 'featured' | 'backup' | 'excluded'
  /** 打出的心情标签，如 治愈 / 宁静 / 温暖 */
  mood: string[]
  instruments: Instrument[]
  /** 适用场景标签，如 睡前 / 学习 / 雨天 */
  scenes: string[]
  /** 各项得分明细，便于 UI 解释"为什么推荐" */
  reasons: string[]
  /** 若已有真实特征向量，一并附带 */
  features?: AudioFeatures
}

/** 一首曲目的完整描述 */
export interface Track {
  /** 本地唯一标识，取源文件相对路径的 sha1 前 12 位 */
  id: string
  /** 展示标题 */
  title: string
  /** 作者/来源（合规音源必填） */
  artist: string
  /** 乐器分类 */
  instrument: Instrument
  /** 本地绝对路径 */
  filePath: string
  /** 音频 MIME 类型 */
  mime: string
  /** 文件大小（字节） */
  size: number
  /** 来源平台标识，如 wikimedia / internet_archive / local */
  source: string
  /** 来源页面链接，用于署名与版权追溯 */
  sourceUrl: string
  /** 授权协议简称，如 CC0 / CC BY 4.0 / PD */
  license: string
  /** 加入曲库的时间戳 */
  addedAt: number
  /** 治愈度评分 */
  score?: HealingScore
}

/** 在线搜索返回的一条候选结果，尚未下载到本地 */
export interface SearchResult {
  /** 来源平台 + 远程文件标识组合出的唯一键 */
  key: string
  title: string
  artist: string
  instrument: Instrument
  /** 可直接下载的音频 URL */
  downloadUrl: string
  /** 来源页面 URL */
  sourceUrl: string
  mime: string
  size: number
  license: string
  source: string
  /** 缩略图（若有） */
  thumbnail?: string
  /** 治愈度评分（检索阶段即完成过滤/打标） */
  score?: HealingScore
}

/** 下载任务的实时进度快照 */
export interface DownloadProgress {
  key: string
  title: string
  /** 0 ~ 100 */
  percent: number
  /** 已下载字节 */
  received: number
  /** 总字节，未知时为 0 */
  total: number
  /** 状态机 */
  status: 'queued' | 'downloading' | 'retrying' | 'done' | 'error' | 'cancelled'
  /** 错误说明 */
  message?: string
  /** 第几次重试（从 0 开始） */
  attempt: number
}

/** 播放器对外暴露的只读状态快照 */
export interface PlayerSnapshot {
  trackId: string | null
  playing: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  loopMode: 'off' | 'all' | 'one'
  shuffle: boolean
}

/**
 * 音乐律动联动数据（AudioLinker）。
 * 由播放器广播给宠物窗口，把音频特征映射为动画参数。
 */
export interface AudioLinkState {
  playing: boolean
  title: string
  /** 每分钟节拍数，来自本地分析 */
  bpm: number
  /** 0-1 能量 */
  energy: number
  /** 0-1 情绪效价 */
  valence: number
  /** 治愈度总分 0-10 */
  healingScore: number
  mood: string[]
  tier: 'featured' | 'backup' | 'excluded'
}

/** 宠物情绪状态（状态机） */
export type PetMood = 'happy' | 'shy' | 'curious' | 'sleepy' | 'focused' | 'idle'

/** 桌面图标类型：文件夹 / 程序与快捷方式 / 普通文件 / 系统壳对象（如回收站） */
export type DesktopIconKind = 'folder' | 'app' | 'file' | 'system'

/** 一枚桌面图标在桌宠覆盖窗坐标系（DIP，相对主屏工作区左上角）里的位置与尺寸 */
export interface DesktopIconInfo {
  /** 稳定标识（路径或壳对象名的短哈希） */
  id: string
  /** 展示名（快捷方式去掉 .lnk/.url 后缀） */
  name: string
  /** 原始文件名（用于与壳布局表比对） */
  rawName: string
  /** 绝对磁盘路径，或 shell: 协议路径 */
  path: string
  kind: DesktopIconKind
  /** 图标字形（不含文字标签）的矩形 */
  x: number
  y: number
  w: number
  h: number
}

/** 主进程推送给桌宠覆盖窗的桌面图标布局快照 */
export interface DesktopIconsPayload {
  icons: DesktopIconInfo[]
  /** 图标字形边长（DIP） */
  iconSize: number
  /** 网格单元宽高（DIP） */
  cellW: number
  cellH: number
  /** 覆盖窗所在工作区（DIP） */
  screen: { x: number; y: number; width: number; height: number }
  /** 位置来源：registry=读取资源管理器图标布局表；grid=按网格推算 */
  source: 'registry' | 'grid' | 'none'
  updatedAt: number
}

/** 宠物配置（pets/PetConfig.json 的结构） */
export interface PetConfig {
  version: string
  defaultPet: string
  scale: number
  soundEnabled: boolean
  physics: {
    gravity: number
    bounce: number
    friction: number
    springK: number
    damping: number
    edgeMagnet: number
  }
  particles: { maxCount: number; spawnRate: number }
  care: { decayPerMin: number; interactGain: number; musicGainPerMin: number }
  pets: Array<{
    id: string
    name: string
    species: 'leaf' | 'flower' | 'sapling' | 'mushroom' | 'sprout' | 'berry' | 'clover' | 'cactus'
    palette: Record<string, string>
  }>
  skins: Array<{ id: string; name: string; seasons: string[]; palette: Record<string, string> }>
}

/** IPC 通道常量：集中定义，两端引用同一份 */
export const IPC = {
  // 曲库
  LIBRARY_LIST: 'library:list',
  LIBRARY_ADD: 'library:add',
  LIBRARY_REMOVE: 'library:remove',
  LIBRARY_IMPORT_FOLDER: 'library:import-folder',
  LIBRARY_CHANGED: 'library:changed',

  // 搜索与下载
  SEARCH: 'search:query',
  DOWNLOAD_START: 'download:start',
  DOWNLOAD_CANCEL: 'download:cancel',
  DOWNLOAD_PROGRESS: 'download:progress',

  // 宠物窗口
  PET_TOGGLE: 'pet:toggle',
  PET_SHOW: 'pet:show',
  PET_HIDE: 'pet:hide',
  PET_SET_CLICKTHROUGH: 'pet:set-clickthrough',
  PET_HIT_TEST: 'pet:hit-test',
  PET_DRAG: 'pet:drag',
  PET_PLAYER_STATE: 'pet:player-state',
  PET_CONTEXT_MENU: 'pet:context-menu',
  PET_MINI_PANEL: 'pet:mini-panel',
  PET_SWITCH: 'pet:switch',
  PET_SHUFFLE: 'pet:shuffle',
  PET_SOLO: 'pet:solo',
  /** 主进程 → 花园：某只小家伙被单独拿出去养了（key）/ 放回花园了（key） */
  PET_SOLO_OUT: 'pet:solo-out',
  PET_SOLO_CLOSED: 'pet:solo-closed',
  PET_SKIN: 'pet:skin',  PET_FEED: 'pet:feed',
  PET_PAUSE_ANIM: 'pet:pause-anim',
  PET_STATE: 'pet:state',
  /** 模型亮度：渲染进程上报/修改 → 主进程保存并广播给所有宠物窗口 */
  PET_SET_BRIGHTNESS: 'pet:set-brightness',
  PET_GET_BRIGHTNESS: 'pet:get-brightness',
  PET_BRIGHTNESS: 'pet:brightness',
  PET_BRIGHTNESS_PANEL: 'pet:brightness-panel',
  /** 植物系性格规则快照：任一宠物窗口判定后广播给其余窗口（跨窗同步状态与记忆） */
  PET_RULES_SYNC: 'pet:rules-sync',
  /** 主窗口「宠物」面板：读取当前规则快照 / 指定互动动作（由主进程转发给当前生效的宠物窗口） */
  PET_RULES_GET: 'pet:rules-get',
  PET_PANEL_ACTION: 'pet:panel-action',
  /** 最近一次规则判定的完整结果（含姿态 / 表情 / 植物器官 / 台词 / 前后状态 / 为什么），广播给主窗口面板 */
  PET_RULES_DECISION: 'pet:rules-decision',
  PET_DECISION_GET: 'pet:decision-get',

  // 桌面图标互动（桌面漫游模式）
  PET_DESKTOP_TOGGLE: 'pet:desktop-toggle',
  PET_DESKTOP_MODE: 'pet:desktop-mode',
  PET_DESKTOP_GET: 'pet:desktop-get',
  DESKTOP_HIT_TEST: 'desktop:hit-test',
  DESKTOP_ICONS_UPDATE: 'desktop:icons-update',
  DESKTOP_GET_ICONS: 'desktop:get-icons',
  DESKTOP_REFRESH_ICONS: 'desktop:refresh-icons',
  DESKTOP_OPEN_ITEM: 'desktop:open-item',

  // 应用
  APP_MINIMIZE: 'app:minimize',
  APP_CLOSE_TO_TRAY: 'app:close-to-tray',
  APP_QUIT: 'app:quit',
  APP_GET_PATHS: 'app:get-paths',

  // 音频文件流协议名（自定义 scheme）
  MEDIA_PROTOCOL: 'plantmusic',
  // 3D 宠物 GLB 模型协议名（自定义 scheme）
  MODEL_PROTOCOL: 'petmodel'
} as const

/** 乐器分类的中文展示名，UI 与搜索共用 */
export const INSTRUMENT_LABELS: Record<Instrument, string> = {
  piano: '钢琴',
  violin: '小提琴',
  erhu: '二胡',
  flute: '笛子',
  guzheng: '古筝',
  guitar: '吉他',
  musicbox: '八音盒',
  other: '其他'
}

/** 根据文件名/标题里的关键词推断乐器分类 */
export function guessInstrument(text: string): Instrument {
  const t = text.toLowerCase()
  const rules: Array<[Instrument, string[]]> = [
    ['piano', ['piano', '钢琴', '键盘']],
    ['violin', ['violin', '小提琴', '提琴']],
    ['erhu', ['erhu', '二胡']],
    ['flute', ['flute', '笛', '长笛', '竹笛']],
    ['guzheng', ['guzheng', '古筝', '筝']],
    ['guitar', ['guitar', '吉他']],
    ['musicbox', ['musicbox', 'music box', '八音盒', '八音']]
  ]
  for (const [instrument, keywords] of rules) {
    if (keywords.some((k) => t.includes(k))) return instrument
  }
  return 'other'
}
