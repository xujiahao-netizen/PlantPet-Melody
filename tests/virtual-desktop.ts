/**
 * 隔离自测用的「虚拟桌面」：完全在浏览器离屏页面内模拟桌面与图标网格，
 * 复用真实 DesktopPet3D / iconPerch / stageRig 渲染代码，不读取真实桌面图标、
 * 不在主桌面投放任何窗口，也绝不调用任何打开项目的接口。
 *
 * 用法：
 *   /tests/virtual-desktop.html          虚拟图标网格 + 图标视觉互动
 *   /tests/virtual-desktop.html?zoom=1   八宠放大特写 + 3D 偏航中间态检查
 */
import { DesktopPet3D, type DeskPetDraw } from '../src/pet/DesktopPet3D'
import type { PetSpecies } from '../src/pet/PetRenderer'
import { PETS } from '../src/pet/plant/core/pets'
import { computeOrganPose } from '../src/pet/plant/rigModel'
import {
  planPerch, type PerchAction, type PerchContext, type PerchPlan
} from '../src/desktopPet/iconPerch'
import type { DesktopIconInfo } from '../shared/types'

const W = 1280
const H = 800
const zoom = new URLSearchParams(location.search).get('zoom') === '1'
const bg = document.getElementById('vd-bg') as HTMLCanvasElement
const ctx = bg.getContext('2d')!
const renderer = new DesktopPet3D('vd-gl', W, H)

const SPECIES: { id: string; species: PetSpecies; petId: keyof typeof PETS; name: string; color: string }[] = [
  { id: 'v-leaf', species: 'leaf', petId: 'tengteng', name: '萝萝', color: '#8FC08A' },
  { id: 'v-flower', species: 'flower', petId: 'kuikui', name: '葵葵', color: '#F4C86A' },
  { id: 'v-sapling', species: 'sapling', petId: 'yuanbao', name: '松果', color: '#7FB583' },
  { id: 'v-mushroom', species: 'mushroom', petId: 'naonao', name: '菇菇', color: '#E8928C' },
  { id: 'v-sprout', species: 'sprout', petId: 'xiaojin', name: '芽芽', color: '#CFE2A4' },
  { id: 'v-berry', species: 'berry', petId: 'natie', name: '莓莓', color: '#F0707E' },
  { id: 'v-clover', species: 'clover', petId: 'niangao', name: '四叶', color: '#63AD7F' },
  { id: 'v-cactus', species: 'cactus', petId: 'molan', name: '棘棘', color: '#6FB8A2' }
]

/** 虚拟图标：6 列 × 4 行，与真实桌面无任何关联 */
const LABELS = ['项目资料', '音乐库', '设计稿', '读书笔记', '植语', '相册', '文档', '代码',
  '录音', '备份', '手账', '工具', '素材', '课程', '练习', '清单',
  '收藏', '日历', '图鉴', '草稿', '归档', '脚本', '截图', '随笔']
const iconSize = 40
const cellW = 86
const cellH = 102
const icons: DesktopIconInfo[] = LABELS.map((label, i) => {
  const col = i % 6
  const row = Math.floor(i / 6)
  return {
    id: `vicon-${i}`,
    name: label,
    rawName: label,
    path: `virtual://${label}`,
    kind: i % 3 === 0 ? 'folder' : 'app',
    x: 26 + col * cellW + (cellW - iconSize) / 2,
    y: 24 + row * cellH,
    w: iconSize,
    h: iconSize
  }
})

const petW = 58
const petH = 64
const perchCtx: PerchContext = {
  icons,
  iconById: new Map(icons.map((i) => [i.id, i])),
  iconSize,
  cellW,
  cellH,
  W,
  H,
  petW,
  petH,
  occupied: () => false,
  rng: () => 0.42
}

const ACTIONS: PerchAction[] = ['stand', 'sit', 'lie', 'hang', 'climb', 'stand', 'sit', 'lie']
const plans: PerchPlan[] = SPECIES.map((s, i) =>
  planPerch(icons[6 + i], ACTIONS[i], perchCtx)
)
const facings: number[] = [1, 1, -1, 1, 0, -1, 1, -1]

function roundRect(x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawBackground(): void {
  const g = ctx.createLinearGradient(0, 0, W, H)
  if (zoom) {
    g.addColorStop(0, '#f2f7f0')
    g.addColorStop(1, '#e1ecdf')
  } else {
    g.addColorStop(0, '#c9e2d0')
    g.addColorStop(0.55, '#dcecd8')
    g.addColorStop(1, '#f3f5e9')
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // 虚拟桌面装饰带
  ctx.fillStyle = 'rgba(255,255,255,0.28)'
  ctx.beginPath()
  ctx.moveTo(0, H * 0.72)
  ctx.quadraticCurveTo(W * 0.5, H * 0.6, W, H * 0.78)
  ctx.lineTo(W, H)
  ctx.lineTo(0, H)
  ctx.closePath()
  ctx.fill()

  if (zoom) {
    ctx.fillStyle = '#526656'
    ctx.font = '600 18px sans-serif'
    ctx.fillText('虚拟桌面 · 器官材质与表情深度特写（facingFrac = 1 / 0 / -1）', 28, 36)
    return
  }

  // 任务栏
  ctx.fillStyle = 'rgba(46, 64, 52, 0.72)'
  ctx.fillRect(0, H - 40, W, 40)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = '12px sans-serif'
  ctx.fillText('虚拟桌面 · 隔离自测环境（非主桌面）', 14, H - 16)

  for (const ic of icons) {
    roundRect(ic.x, ic.y, ic.w, ic.h, 8)
    ctx.fillStyle = ic.kind === 'folder' ? '#f4cf7d' : '#9ed2bc'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.45)'
    roundRect(ic.x + 6, ic.y + 6, ic.w - 12, ic.h - 14, 4)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = '11px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(ic.name, ic.x + ic.w / 2, ic.y + ic.h + 15, cellW - 6)
    ctx.textAlign = 'left'
  }
  // 抓握边缘与抓点
  for (const p of plans) {
    if (p.edge) {
      ctx.strokeStyle = 'rgba(240, 160, 120, 0.75)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(p.edge.x1, p.edge.y1)
      ctx.lineTo(p.edge.x2, p.edge.y2)
      ctx.stroke()
    }
    for (const gp of p.grips) {
      ctx.fillStyle = '#f2a07a'
      ctx.beginPath()
      ctx.arc(gp.x, gp.y, 3, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function draws(now: number): DeskPetDraw[] {
  const t = now / 1000
  return SPECIES.map((s, i) => {
    const plan = plans[i]
    const prof = PETS[s.petId]
    const stats = prof.initial
    const reaction = prof.dominant
    return {
      id: s.id,
      species: s.species,
      x: zoom ? 100 + i * 154 : plan.x,
      y: zoom ? 660 : plan.y,
      lift: zoom ? 0 : (plan.action === 'climb' ? Math.abs(Math.sin(t * 2 + i)) * 4 : 0),
      modelH: zoom ? 300 : petH,
      facing: facings[i] >= 0 ? 1 : -1,
      facingFrac: facings[i],
      tilt: Math.sin(t * 1.1 + i) * 0.03,
      breath: 1 + Math.sin(t * 2.2 + i * 0.7) * 0.012,
      phase: i * 0.8,
      pose: zoom ? undefined : plan.pose,
      plant: {
        petId: s.petId,
        reaction,
        progress: (t * 0.35 + i * 0.13) % 1,
        profile: prof,
        stats
      }
    }
  }) as DeskPetDraw[]
}

function render(now: number): void {
  drawBackground()
  const list = draws(now)
  renderer.render(list)
  ;(window as unknown as Record<string, unknown>).__vdLast = list.map((d) => ({
    id: d.id, x: d.x, y: d.y, facingFrac: d.facingFrac, plant: d.plant?.reaction
  }))
}

const staticMode = new URLSearchParams(location.search).get('static') === '1'
let frames = 0
let lastTick = 0
function loop(now: number): void {
  // 离屏软件 WebGL 下限制到 ~12fps，避免合成器被连续自阴影渲染占满导致截图超时
  if (!staticMode && now - lastTick > 80) {
    render(now)
    lastTick = now
    frames++
  }
  requestAnimationFrame(loop)
}

;(window as unknown as Record<string, unknown>).__vd = {
  // 常量：隔离虚拟桌面从不调用任何系统「打开图标」接口
  openItemCalls: 0,
  zoom,
  staticMode,
  icons: icons.length,
  pets: SPECIES.map((s) => s.id),
  frames: () => frames,
  setFacing: (idx: number, f: number) => { facings[idx] = Math.max(-1, Math.min(1, f)) },
  setAction: (idx: number, a: PerchAction) => { plans[idx] = planPerch(icons[6 + idx], a, perchCtx) },
  render: (now = performance.now()) => render(now),
  organPoseOf: (idx: number) => {
    const s = SPECIES[idx]
    const prof = PETS[s.petId]
    return computeOrganPose(s.petId, prof.dominant, 0.5, performance.now() / 1000, prof.initial)
  },
  last: () => (window as unknown as Record<string, unknown>).__vdLast
}

renderer.onReady = () => {
  render(1000)
  frames++
  ;(window as unknown as Record<string, unknown>).__vdReady = true
}
if (!staticMode) requestAnimationFrame(loop)
