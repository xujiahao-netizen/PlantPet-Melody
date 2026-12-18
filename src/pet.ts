/**
 * 宠物窗口主循环：组装状态机 + 物理 + 粒子 + 渲染 + 音乐联动。
 * 负责 DOM 事件（悬停/点击/双击/拖拽/右键）与主循环调度，
 * 并通过 window.plantPet 与主进程/播放器通信。
 *
 * 命中测试：Canvas 透明区域不接收点击——根据宠物当前位置判断鼠标是否落在
 * 身体半径内，实时上报主进程切换 setIgnoreMouseEvents，实现精准穿透。
 *
 * 拖拽：窗口跟手移动时用 e.movementX/Y（屏幕位移），
 * 因为窗口一旦移动，"窗口内相对坐标"差值会恒为 0，不能用于位移。
 */

import type { AudioLinkState, PetConfig } from '../shared/types'
import { PetStateMachine } from './pet/PetStateMachine'
import { PetPhysics } from './pet/PetPhysics'
import { ParticlePool } from './pet/PetParticles'
import { PetRenderer } from './pet/PetRenderer'
import { AudioLinker } from './pet/AudioLinker'

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!

const W = 200
const H = 220
// 高分屏适配：按 devicePixelRatio 放大画布，逻辑坐标仍为 W×H
const dpr = Math.min(window.devicePixelRatio || 1, 2)
canvas.width = W * dpr
canvas.height = H * dpr
ctx.scale(dpr, dpr)

// preload 未注入时的兜底：纯浏览器预览或桥接异常时宠物仍能正常渲染，
// 只是无法与主进程通信（拖拽/菜单失效），不阻塞动画循环。
const noop = () => {}
const noopSub = () => noop
const api: typeof window.plantPet = window.plantPet ?? ({
  petDrag: noop, petHitTest: noop, showMiniPanel: noop, showContextMenu: noop,
  petToggle: noop, petHide: noop, petShow: noop, minimize: noop,
  closeToTray: noop, quit: noop, setClickThrough: noop,
  emitPlayerState: noop, onPetPlayerState: noopSub, onPetCommand: noopSub,
  listTracks: async () => [], removeTrack: async () => true, importFolder: async () => 0,
  onLibraryChanged: noopSub, search: async () => [], download: async () => ({ ok: false }),
  cancelDownload: noop, onDownloadProgress: noopSub, getPaths: async () => ({ data: '', music: '' }),
  openExternal: noop
} as typeof window.plantPet)

const DEFAULT_CONFIG: PetConfig = {
  version: '1.0.0', defaultPet: 'leaf_sprite', scale: 1, soundEnabled: false,
  physics: { gravity: 0.55, bounce: 0.42, friction: 0.92, springK: 0.08, damping: 0.82, edgeMagnet: 24 },
  particles: { maxCount: 120, spawnRate: 1 },
  care: { decayPerMin: 0.8, interactGain: 3.5, musicGainPerMin: 2.2 },
  pets: [
    { id: 'leaf_sprite', name: '绿萝叶灵', species: 'leaf', palette: { body: '#8FC08A', bodyLight: '#BFE0B0', bodyDark: '#5E9660', cheek: '#F3B8AE', eye: '#3B4A3A', glow: '#DFF6C8' } },
    { id: 'flower_bud', name: '向日葵团子', species: 'flower', palette: { body: '#F4C86A', bodyLight: '#FFE3A3', bodyDark: '#D9A23E', cheek: '#F1A79C', eye: '#4A3B2A', glow: '#FFF3C4' } },
    { id: 'sapling', name: '松树苗苗', species: 'sapling', palette: { body: '#7FB583', bodyLight: '#A9D6A6', bodyDark: '#4E8557', cheek: '#F0B5AA', eye: '#37452F', glow: '#D6F0D2' } },
    { id: 'mushroom', name: '发光蘑菇崽', species: 'mushroom', palette: { body: '#E8928C', bodyLight: '#F7C1B8', bodyDark: '#C46E6C', cheek: '#F6B4AB', eye: '#4A3230', glow: '#FFE9A8' } }
  ],
  skins: [
    { id: 'spring', name: '春芽', seasons: [], palette: { tint: '#CDEFB8', accent: '#F7B7C4' } },
    { id: 'summer', name: '夏花', seasons: [], palette: { tint: '#BFE8B0', accent: '#FFD98A' } },
    { id: 'autumn', name: '秋叶', seasons: [], palette: { tint: '#E8C08A', accent: '#E39A6A' } },
    { id: 'winter', name: '冬雪', seasons: [], palette: { tint: '#DCE8F0', accent: '#BFD6E8' } }
  ]
}

async function loadConfig(): Promise<PetConfig> {
  try {
    const res = await fetch('/pets/PetConfig.json')
    if (res.ok) return (await res.json()) as PetConfig
  } catch { /* 回退到默认配置 */ }
  return DEFAULT_CONFIG
}

let cfg: PetConfig = DEFAULT_CONFIG
let petId = cfg.defaultPet
let skinId = cfg.skins[0]?.id ?? 'spring'
let animPaused = false
let lastFrame = performance.now()
let lastAmbientNote = 0
let lastEnvGlow = 0
let walkTimer = 0
let lastDragTime = 0

const state = new PetStateMachine()
let particles = new ParticlePool(DEFAULT_CONFIG.particles.maxCount)
const linker = new AudioLinker()
let physics = new PetPhysics(W, H, DEFAULT_CONFIG.physics)
let renderer = new PetRenderer(ctx, W, H, DEFAULT_CONFIG)

let mouse = { x: W / 2, y: H / 2 }
let dragging = false
let lastClickAt = 0

function hitTest(x: number, y: number): boolean {
  const dx = x - physics.pos.x
  const dy = y - physics.pos.y
  return Math.hypot(dx, dy) < 44
}

function relPos(e: MouseEvent): { x: number; y: number } {
  const r = canvas.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

// —— 交互事件 ——
canvas.addEventListener('mousemove', (e) => {
  mouse = relPos(e)
  const dx = mouse.x - physics.pos.x
  const dy = mouse.y - physics.pos.y
  state.setGaze(
    Math.max(-1, Math.min(1, dx / 40)) * 6,
    Math.max(-1, Math.min(1, dy / 40)) * 6
  )

  if (dragging) {
    const now = performance.now()
    const dt = now - lastDragTime || 16
    lastDragTime = now
    // 窗口位移用屏幕增量；物理层记录速度用于甩动眩晕（不改相对位置）
    api.petDrag(e.movementX, e.movementY)
    physics.noteDragVelocity(e.movementX / (dt / 16.67), e.movementY / (dt / 16.67))
    // 拖尾残影：快速甩动时留下渐隐光点
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3 && now % 2 < 1) {
      particles.emitTrail(mouse.x, mouse.y, '#DFF6C8')
    }
  }

  api.petHitTest(hitTest(mouse.x, mouse.y))
})

canvas.addEventListener('mouseenter', () => {
  state.dispatch('hover-in')
  // 被关注时冒出环绕光点，像被摸头后开心
  particles.emitOrbit(physics.pos.x, physics.pos.y - 8, '#FFF0A8', 3)
})
canvas.addEventListener('mouseleave', () => {
  if (dragging) return
  state.dispatch('hover-out')
  api.petHitTest(false)
})

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return
  const pos = relPos(e)
  if (!hitTest(pos.x, pos.y)) return
  const now = performance.now()
  // 双击判定：350ms 内第二次点击 → 展开迷你控制面板
  if (now - lastClickAt < 350) {
    dragging = false
    lastClickAt = 0
    api.showMiniPanel()
    return
  }
  lastClickAt = now
  dragging = true
  lastDragTime = now
  state.dispatch('drag-start')
})

window.addEventListener('mouseup', () => {
  if (!dragging) return
  dragging = false
  const speed = Math.hypot(physics.vel.x, physics.vel.y)
  physics.endDrag()
  state.dispatch('drag-end')
  if (speed > 8) {
    particles.emit('star', physics.pos.x, physics.pos.y, 6, '#F5D97A', 'burst')
    particles.emitRing(physics.pos.x, physics.pos.y, '#FFF0A8')
  }
})

canvas.addEventListener('click', (e) => {
  const pos = relPos(e)
  if (!hitTest(pos.x, pos.y)) return
  const now = performance.now()
  if (now - lastClickAt < 20) return // 双击的第二次 click 不再触发单击效果
  state.dispatch('click')
  // 点击特效：爱心上飘 + 花瓣绽放 + 星光 + 地面涟漪光环
  particles.emit('heart', physics.pos.x, physics.pos.y - 24, 6, '#F3B8AE', 'float')
  particles.emit('petal', physics.pos.x, physics.pos.y - 18, 8, '#F7C1B8', 'burst')
  particles.emit('star', physics.pos.x, physics.pos.y - 20, 5, '#F5D97A', 'burst')
  particles.emitRing(physics.pos.x, physics.pos.y + 30, '#FFF0A8')
  physics.hop(6)
})

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const pos = relPos(e)
  if (!hitTest(pos.x, pos.y)) return
  api.showContextMenu()
})

// —— 音乐联动状态订阅 ——
api.onPetPlayerState((raw) => {
  const link = raw as AudioLinkState
  linker.onPlayerState(link)
  if (link.playing) {
    if (state.state !== 'music_sync') state.dispatch('music-play')
  } else if (state.state === 'music_sync') {
    state.dispatch('music-stop')
  }
})

// —— 主进程指令 ——
api.onPetCommand('pet:switch', (detail) => {
  const id = detail as string
  if (cfg.pets.some((p) => p.id === id)) {
    petId = id
    state.dispatch('click')
    particles.emit('sparkle', physics.pos.x, physics.pos.y - 20, 8, '#FFF0A8')
  }
})
api.onPetCommand('pet:skin', (detail) => {
  skinId = detail as string
  renderer.setSkin(skinId)
})
api.onPetCommand('pet:feed', () => {
  state.care = Math.min(100, state.care + cfg.care.interactGain)
  state.dispatch('wake')
  physics.hop(10)
  particles.emit('heart', physics.pos.x, physics.pos.y - 24, 8, '#F7C1B8')
})
api.onPetCommand('pet:pause-anim', (detail) => {
  animPaused = detail as boolean
})

// —— 主循环 ——
function frame(now: number): void {
  const dt = Math.min(now - lastFrame, 50)
  lastFrame = now

  if (!animPaused) {
    state.tick(dt, cfg.care)
    physics.step(dt)
    linker.tick(dt)
    particles.update(dt)

    if (state.state === 'idle' && !dragging) {
      walkTimer += dt
      if (walkTimer > 8000 && Math.random() < 0.015) {
        physics.wander()
        walkTimer = 0
      }
    }

    // 状态驱动特效
    // 睡眠：缓缓上飘的 Zzz
    if (state.state === 'sleep' && now - lastAmbientNote > 1400) {
      particles.emitAmbient('zzz', physics.pos.x + 22, physics.pos.y - 26, '#A9C7D6')
      lastAmbientNote = now
    }
    // 行走：脚下飘落的小叶片
    else if (state.state === 'walk' && Math.abs(physics.vel.x) > 0.3 && now - lastAmbientNote > 450) {
      particles.emitAmbient('leaf', physics.pos.x - Math.sign(physics.vel.x) * 20, physics.pos.y + 10, '#A9D6A6')
      lastAmbientNote = now
    }
    // 音乐律动：高治愈分飘音符 + 踩点光环
    else if (linker.output.emitNotes && now - lastAmbientNote > 900) {
      particles.emitAmbient('note', physics.pos.x + 26, physics.pos.y - 10, '#9BC7A0')
      lastAmbientNote = now
    }
    if (linker.state?.playing && linker.output.beatPhase < 0.06 && Math.random() < 0.5) {
      particles.emitRing(physics.pos.x, physics.pos.y, '#DFF6C8')
    }
    // 常驻环境光点：每 2.6 秒一颗缓慢漂浮的柔光，营造"住在光里"的氛围
    if (now - lastEnvGlow > 2600) {
      particles.emitAmbient('glow', 20 + Math.random() * (W - 40), 30 + Math.random() * (H - 80), '#E8F6D8')
      lastEnvGlow = now
    }

    if (linker.state?.playing) {
      state.applyAudioLink(linker.state.energy, linker.state.valence, linker.state.bpm)
    }
  }

  renderer.draw(dt, petId, state, physics, linker)
  particles.draw(ctx)
  requestAnimationFrame(frame)
}

async function boot(): Promise<void> {
  cfg = await loadConfig()
  petId = cfg.defaultPet
  skinId = cfg.skins[0]?.id ?? 'spring'
  particles = new ParticlePool(cfg.particles.maxCount)
  physics = new PetPhysics(W, H, cfg.physics)
  renderer = new PetRenderer(ctx, W, H, cfg)
  renderer.setSkin(skinId)
  requestAnimationFrame(frame)
}

void boot()
