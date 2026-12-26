/**
 * 3D 宠物渲染器：用 three.js 单 WebGLRenderer 渲染 8 只 GLB 手办，替换原 2D Canvas 形象。
 *
 * 设计要点：
 *  - 与 PetRenderer 完全一致的公开接口（constructor / setSkin / draw / drawSolo），
 *    pet.ts 只需把 new PetRenderer 换成 new Pet3DRenderer，物理、拖拽、命中检测、音频联动全部保留。
 *  - 正交相机，像素坐标系与 2D 完全对齐：x 向右、y 向下，地面接触点 = (p.x, p.y)。
 *  - 8 份 GLB 几何体/材质共享，20 只宠物只是 8 个模板的 clone，避免重复显存。
 *  - 透明背景（alpha:true），适配 Electron 透明置顶宠物窗。
 *  - GLB 是静态网格（无骨骼/动画）， breathing / tilt / lift / glow 用 Object3D 变换与材质 emissive 近似。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { PetConfig } from '../../shared/types'
import type { PetDraw, GardenEnv, PetSpecies } from './PetRenderer'
import { createStageRig, type StageRig } from './plant/stageRig'
import { computeOrganPose } from './plant/rigModel'
import {
  BASE_PITCH, BASE_YAW, VOLUME_NORMAL_SCALE, applyVolumeLighting, fitKeyShadow,
  tickShadowMap, type ShadowClock, volumeAmbient, volumeEnv, volumeExposure
} from './volumeLook'

/** 物种 → GLB 文件名（public/models 下） */
const MODEL_FILE: Record<PetSpecies, string> = {
  leaf: 'leaf3d.glb',
  flower: 'sunflower.glb',
  sapling: 'pine.glb',
  mushroom: 'mushroom.glb',
  sprout: 'bean.glb',
  berry: 'strawberry.glb',
  clover: 'clover.glb',
  cactus: 'cactus.glb'
}

/** 每只宠物的基准高度（像素）：3D 模型归一化到这个高度再乘压缩后的尺寸系数 */
const BASE_HEIGHT = 160
/**
 * 2D 的 scale 跨度很大（大号 1.3、小号 0.7），直接乘到 3D 上手办差近一倍，视觉参差。
 * 这里把它压缩到 0.9~1.1 的窄区间：保留大小层级，但不再一大一小割裂。
 */
const SCALE_MIN = 0.62
const SCALE_MAX = 1.36
const SIZE_LOW = 0.9
const SIZE_HIGH = 1.1
/** 轻透视相机 + 统一立体塑形打光（与桌面漫游 / 主舞台一致） */
const CAMERA_FOV = 26

/** 待机动作：没人动它们时轮流摆出的"无聊小动作" */
type IdleKind = 'rest' | 'tilt' | 'look' | 'hop' | 'sway' | 'stretch' | 'doze'
interface IdlePose {
  tilt: number
  yaw: number
  lift: number
  sy: number
}

interface IdleState {
  kind: IdleKind
  /** 动作开始时间（秒） */
  start: number
  /** 动作时长（秒） */
  dur: number
  /** 下次开始新动作的时间（秒） */
  nextAt: number
  /** 被互动 / 悬停打断时的淡出起点 */
  fadeFrom?: IdlePose
  fadeAt?: number
}

/** 单个待机小动作的平滑包络：起止导数为 0，不 sudden-start / sudden-stop */
function idlePoseOf(kind: Exclude<IdleKind, 'rest'>, u: number): IdlePose {
  const c = Math.max(0, Math.min(1, u))
  const w = Math.sin(Math.PI * c)
  const arc = Math.sin(Math.PI * c) ** 2
  switch (kind) {
    case 'tilt': return { tilt: Math.sin(c * Math.PI * 2) * 0.16 * w, yaw: 0, lift: 0, sy: 1 }
    case 'look': return { tilt: 0, yaw: Math.sin(c * Math.PI * 2) * 0.26 * w, lift: 0, sy: 1 }
    case 'hop': return { tilt: 0, yaw: 0, lift: arc * 24, sy: 1 + arc * 0.04 }
    case 'sway': return { tilt: Math.sin(c * Math.PI * 4) * 0.085 * w, yaw: 0, lift: 0, sy: 1 }
    case 'stretch': return { tilt: 0, yaw: 0, lift: 0, sy: 1 + w * 0.11 }
    case 'doze': return { tilt: w * 0.11, yaw: 0, lift: 0, sy: 1 - w * 0.035 }
  }
}

interface Template {
  scene: THREE.Group
  height: number
}

export class Pet3DRenderer {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private envRT: THREE.WebGLRenderTarget | null = null
  private loader = new GLTFLoader()
  private cfg: PetConfig
  private w: number
  private h: number
  private basePath: string
  /** 模型亮度系数（0.55 ~ 1.9，1 = 默认；见 setBrightness / src/pet/brightness.ts） */
  private brightness = 1
  private ambient!: THREE.AmbientLight
  private keyLight!: THREE.DirectionalLight
  private shadowClock: ShadowClock = { last: 0, group: 0 }

  /** 8 个物种模板（异步加载），已归一化：脚底 y=0、高度=1 */
  private templates = new Map<PetSpecies, Template>()
  /** 每个宠物 id → 场景节点 */
  private nodes = new Map<string, THREE.Group>()
  /** 已经在加载中的物种，避免重复请求 */
  private loading = new Set<PetSpecies>()
  private skinAccent = '#F7B7C4'
  /** 花园舞台：晶莹草坪 + 藤蔓，垫在宠物脚下 */
  private stageGroup: THREE.Group | null = null
  /** 每只宠物的待机动作状态（没人动时自己做小动作） */
  private idle = new Map<string, IdleState>()
  /** 接触阴影贴图（懒创建，所有宠物共用） */
  private shadowTex: THREE.CanvasTexture | null = null
  /** 每只宠物挂载的植物系部件骨架（表情层 + 植物器官）；与节点同生命周期 */
  private rigs = new Map<string, { rig: StageRig; species: PetSpecies }>()

  constructor(_ctx: CanvasRenderingContext2D, width: number, height: number, cfg: PetConfig) {
    this.w = width
    this.h = height
    this.cfg = cfg

    // 透明 WebGL 画布，覆盖在原 2D canvas 之上（pet.html 里两个 canvas 叠放）
    const glCanvas = document.getElementById('pet-gl-canvas') as HTMLCanvasElement | null
    this.renderer = new THREE.WebGLRenderer({
      canvas: glCanvas ?? undefined,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true
    })
    // 小模型也清晰：至少 2 倍超采样（渲染分辨率 ≥ 2× 逻辑像素）
    this.renderer.setPixelRatio(Math.max(2, Math.min(window.devicePixelRatio || 1, 3)))
    this.renderer.setSize(width, height, false)
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = volumeExposure(1)

    // 轻透视相机：z=0 平面与原来的正交像素坐标系严格对齐（x 向右、y 向上），
    // 但手办自身的前后厚度会出现近大远小的视差，转头/摆臂时立体感明显更强。
    const halfW = width / 2 + 60
    const halfH = height / 2 + 20
    const dist = halfH / Math.tan((CAMERA_FOV * Math.PI) / 360)
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, halfW / halfH, 1, 8000)
    this.camera.position.set(width / 2, height / 2, dist)
    this.camera.lookAt(width / 2, height / 2, 0)

    const lighting = applyVolumeLighting(this.scene, this.renderer)
    this.ambient = lighting.ambient
    this.keyLight = lighting.key
    this.envRT = lighting.envRT

    // Electron 环境走自定义 petmodel:// 协议（dev/打包统一）；
    // 纯 Vite 浏览器预览走 /models/（public 目录）。
    const inElectron = typeof window !== 'undefined' && !!(window as unknown as { plantPet?: unknown }).plantPet
    if (inElectron) {
      this.basePath = 'petmodel:///'
    } else {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
      this.basePath = `${base.endsWith('/') ? base : base + '/'}models/`
    }

    if (cfg.skins[0]) this.skinAccent = cfg.skins[0].palette.accent ?? this.skinAccent
    // 花园模式（宽画布）才建舞台；单宠小窗保持纯透明
    if (this.w >= 400) this.buildStage()
    this.preloadAll()
  }

  setSkin(skinId: string): void {
    const skin = this.cfg.skins.find((s) => s.id === skinId)
    if (skin?.palette.accent) this.skinAccent = skin.palette.accent
  }

  /**
   * 模型亮度调试（0.55 ~ 1.9，默认 1.0）：
   * 曝光按系数线性缩放，环境光随系数温和联动（与 DesktopPet3D 同一套取值）。
   */
  setBrightness(v: number): void {
    const b = Math.min(1.9, Math.max(0.55, Number.isFinite(v) ? v : 1))
    this.brightness = b
    this.renderer.toneMappingExposure = volumeExposure(b)
    if (this.ambient) this.ambient.intensity = volumeAmbient(b)
    this.scene.environmentIntensity = volumeEnv(b)
  }

  getBrightness(): number {
    return this.brightness
  }

  /** 3D 无 2D 草地缓存，换皮肤时无需刷新地面；保留接口兼容 */
  refreshGround(_seed: number): void {
    /* noop */
  }

  /**
   * 构建花园舞台：一块晶莹草坪 + 垂挂藤蔓，用离屏 Canvas 画成纹理贴到平面上。
   * 平面放在宠物后方（世界 z 为负），宠物脚底正好落在草坪上。
   * 采用屏幕坐标绘制（y 向下），最后整体翻转 y 以匹配 three 的世界坐标。
   */
  private buildStage(): void {
    const W = this.w
    const H = this.h
    const ss = 2 // 超采样，纹理更清晰
    const c = document.createElement('canvas')
    c.width = Math.round((W + 120) * ss)
    c.height = Math.round((H + 40) * ss)
    const g = c.getContext('2d')!
    g.setTransform(ss, 0, 0, ss, 0, 0)
    const PW = W + 120
    const PH = H + 40

    // —— 远方淡绿山坡（半透明，营造层次）——
    const far = g.createLinearGradient(0, 250, 0, PH)
    far.addColorStop(0, 'rgba(214,236,200,0)')
    far.addColorStop(0.5, 'rgba(198,230,184,0.30)')
    far.addColorStop(1, 'rgba(176,214,160,0)')
    g.fillStyle = far
    g.beginPath()
    g.moveTo(0, 300)
    g.bezierCurveTo(PW * 0.16, 262, PW * 0.3, 280, PW * 0.46, 268)
    g.bezierCurveTo(PW * 0.62, 258, PW * 0.74, 284, PW * 0.88, 272)
    g.lineTo(PW, 278)
    g.lineTo(PW, PH)
    g.lineTo(0, PH)
    g.closePath()
    g.fill()

    // —— 晶莹草坪主体（果冻青绿渐变，加深加实，透明桌面上才看得清）——
    const near = g.createLinearGradient(0, 296, 0, PH)
    near.addColorStop(0, 'rgba(196,230,176,0.10)')
    near.addColorStop(0.14, 'rgba(172,214,148,0.86)')
    near.addColorStop(0.5, 'rgba(140,192,118,0.94)')
    near.addColorStop(1, 'rgba(112,168,92,0.97)')
    g.fillStyle = near
    g.beginPath()
    g.moveTo(0, 322)
    g.bezierCurveTo(PW * 0.12, 302, PW * 0.24, 312, PW * 0.38, 306)
    g.bezierCurveTo(PW * 0.54, 299, PW * 0.66, 316, PW * 0.8, 308)
    g.bezierCurveTo(PW * 0.9, 302, PW * 0.97, 310, PW, 313)
    g.lineTo(PW, PH)
    g.lineTo(0, PH)
    g.closePath()
    g.fill()

    // 顶部水润高光带
    const sheen = g.createLinearGradient(0, 314, 0, 366)
    sheen.addColorStop(0, 'rgba(255,255,246,0.42)')
    sheen.addColorStop(0.3, 'rgba(236,255,224,0.18)')
    sheen.addColorStop(1, 'rgba(255,255,240,0)')
    g.fillStyle = sheen
    g.fillRect(0, 314, PW, 52)

    // 固定种子随机
    let seed = 20261222
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0xffffffff
    }

    // 小草簇
    for (let i = 0; i < 54; i++) {
      const x = 30 + rnd() * (PW - 60)
      const y = 318 + rnd() * 44
      const hgt = 6 + rnd() * 9
      g.strokeStyle = `rgba(100,158,86,${0.28 + rnd() * 0.22})`
      g.lineWidth = 1.6
      g.lineCap = 'round'
      for (const d of [-2.4, 0, 2.4]) {
        g.beginPath()
        g.moveTo(x + d, y)
        g.quadraticCurveTo(x + d * 1.9, y - hgt * 0.55, x + d * 2.9, y - hgt)
        g.stroke()
      }
    }

    // 露珠闪光 + 十字星芒
    for (let i = 0; i < 38; i++) {
      const x = 20 + rnd() * (PW - 40)
      const y = 310 + rnd() * 48
      const r = 1.2 + rnd() * 1.6
      g.fillStyle = 'rgba(255,255,244,0.9)'
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
      if (rnd() > 0.6) {
        g.strokeStyle = 'rgba(255,255,240,0.72)'
        g.lineWidth = 0.9
        g.beginPath()
        g.moveTo(x - r * 3, y); g.lineTo(x + r * 3, y)
        g.moveTo(x, y - r * 3); g.lineTo(x, y + r * 3)
        g.stroke()
      }
    }

    // —— 垂挂藤蔓（左右长藤 + 中间短藤，根粗梢细）——
    const drawVine = (xTop: number, len: number, amp: number, phase: number) => {
      const steps = Math.max(8, Math.floor(len / 4))
      const pts: Array<{ x: number; y: number }> = []
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * len
        const x = xTop + amp * Math.sin(t / 46 + phase) + amp * 0.32 * Math.sin(t / 19 + phase * 1.7)
        pts.push({ x, y: t })
      }
      for (let i = 1; i < pts.length; i++) {
        const r = i / pts.length
        const cr = Math.round(74 + (138 - 74) * r)
        const cg = Math.round(134 + (184 - 134) * r)
        const cb = Math.round(66 + (110 - 66) * r)
        g.strokeStyle = `rgba(${cr},${cg},${cb},${0.9 - 0.2 * r})`
        g.lineWidth = 3.2 * (1 - 0.7 * r)
        g.lineCap = 'round'
        g.beginPath()
        g.moveTo(pts[i - 1].x, pts[i - 1].y)
        g.lineTo(pts[i].x, pts[i].y)
        g.stroke()
      }
      // 心形叶 + 叶脉
      for (let t = 20; t < len - 6; t += 30) {
        const k = Math.min(pts.length - 1, Math.round((t / len) * steps))
        const p = pts[k]
        const side = (Math.round(t / 30) % 2 === 0) ? 1 : -1
        const lx = p.x + side * 9
        const ly = p.y
        g.fillStyle = 'rgba(110,174,92,0.9)'
        g.beginPath()
        g.moveTo(lx, ly - 6)
        g.bezierCurveTo(lx + side * 11, ly - 9, lx + side * 11, ly + 5, lx, ly + 7)
        g.bezierCurveTo(lx - side * 2, ly + 3, lx - side * 2, ly - 3, lx, ly - 6)
        g.fill()
        g.strokeStyle = 'rgba(70,130,62,0.55)'
        g.lineWidth = 0.8
        g.beginPath()
        g.moveTo(lx, ly - 5); g.lineTo(lx, ly + 6)
        g.stroke()
      }
      // 末端卷须
      const tip = pts[pts.length - 1]
      g.strokeStyle = 'rgba(120,178,98,0.8)'
      g.lineWidth = 1.2
      g.beginPath()
      g.arc(tip.x + 4, tip.y + 3, 4, 0, Math.PI * 1.5)
      g.stroke()
    }
    // 左右两根长藤（顶端在画面上方，垂到宠物头顶附近）
    drawVine(58, 150, 13, 0.3)
    drawVine(PW - 66, 142, 12, 1.4)
    // 中间几根短藤
    drawVine(PW * 0.30, 58, 8, 2.1)
    drawVine(PW * 0.52, 52, 7, 3.4)
    drawVine(PW * 0.74, 60, 9, 4.6)

    // 生成纹理：Canvas 纹理的 y 向下，平面贴上去后需翻转 y 才与世界坐标一致
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    })
    // 平面覆盖世界 x=-60..w+60，y=-20..h+20；纹理 y 翻转对齐屏幕坐标
    const geo = new THREE.PlaneGeometry(PW, PH)
    const mesh = new THREE.Mesh(geo, mat)
    // 平面覆盖世界 x=-60..w+60、y=-20..h+20，中心 (w/2, h/2)，放在宠物后方
    mesh.position.set(W / 2, this.h / 2, -50)
    // 翻转 UV 的 y，让纹理顶部对应世界顶部
    tex.flipY = false
    const group = new THREE.Group()
    group.add(mesh)
    this.stageGroup = group
    this.scene.add(group)
  }

  /** 提前并行加载 8 个模型，避免第一帧集体空白 */
  private preloadAll(): void {
    for (const sp of Object.keys(MODEL_FILE) as PetSpecies[]) this.ensureTemplate(sp)
  }

  private ensureTemplate(sp: PetSpecies): Template | null {
    const hit = this.templates.get(sp)
    if (hit) return hit
    if (this.loading.has(sp)) return null
    this.loading.add(sp)
    const url = this.basePath + MODEL_FILE[sp]
    this.loader.load(
      url,
      (gltf) => {
        const root = gltf.scene
        root.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(root)
        const height = Math.max(1, box.max.y - box.min.y)
        // 归一化：脚底移到 y=0，整体缩放成高度 1，水平居中
        const cx = (box.min.x + box.max.x) / 2
        const s = 1 / height
        root.scale.setScalar(s)
        root.position.set(-cx * s, -box.min.y * s, 0)
        root.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (mesh.isMesh) {
            // 真实自阴影：凸显头颈/躯干/四肢/裙摆等前后遮挡与形体转折
            mesh.castShadow = true
            mesh.receiveShadow = true
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const mat of mats) {
              const m = mat as THREE.MeshStandardMaterial
              if ('emissive' in m && m.emissive) {
                m.emissive.set('#000000')
                m.emissiveIntensity = 0
              }
              m.needsUpdate = true
              // 法线贴图加强一点，让布料/叶片/果实表面的起伏在侧光下更立体
              if (m.normalMap && m.normalScale) m.normalScale.set(VOLUME_NORMAL_SCALE, VOLUME_NORMAL_SCALE)
              // 缩小显示仍要精致：贴图开各向异性过滤 + 三线性 mipmap，避免小尺寸发糊
              const maxAniso = this.renderer.capabilities.getMaxAnisotropy()
              const anyM = m as unknown as Record<string, THREE.Texture | undefined>
              for (const key of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
                const tex = anyM[key]
                if (tex && tex.isTexture) {
                  tex.anisotropy = maxAniso
                  tex.minFilter = THREE.LinearMipmapLinearFilter
                  tex.magFilter = THREE.LinearFilter
                  tex.needsUpdate = true
                }
              }
            }
          }
        })
        const group = new THREE.Group()
        group.add(root)
        this.templates.set(sp, { scene: group, height })
        // 暴露加载进度，便于自动化验证
        ;(window as unknown as { __pet3d?: { loaded: number; total: number; fail: string[] } }).__pet3d = {
          loaded: this.templates.size,
          total: Object.keys(MODEL_FILE).length,
          fail: []
        }
      },
      undefined,
      (err) => {
        console.error(`[Pet3D] 加载失败 ${MODEL_FILE[sp]}`, err)
        this.loading.delete(sp)
        const w = window as unknown as { __pet3d?: { loaded: number; total: number; fail: string[] } }
        w.__pet3d = w.__pet3d ?? { loaded: this.templates.size, total: Object.keys(MODEL_FILE).length, fail: [] }
        w.__pet3d.fail.push(MODEL_FILE[sp])
      }
    )
    return null
  }

  /** 取一只宠物的场景节点，模板就绪时 clone（共享几何体/材质） */
  private ensureNode(draw: PetDraw): THREE.Group {
    let node = this.nodes.get(draw.def.id)
    if (!node) {
      node = new THREE.Group()
      this.scene.add(node)
      this.nodes.set(draw.def.id, node)
    }
    if (node.userData.sp !== draw.def.species) {
      this.disposeRig(draw.def.id)
      node.clear()
      node.userData.sp = draw.def.species
      node.userData.ready = false
    }
    if (!node.userData.ready) {
      const tpl = this.ensureTemplate(draw.def.species)
      if (tpl) {
        // 共享模板的几何体和材质：图生模型贴图很大（每只约 50MB），
        // 逐只 clone 材质会成倍占用显存，导致纹理丢失、手办发白。
        const clone = tpl.scene.clone(true)
        node.add(clone)
        this.addContactShadow(node)
        node.userData.ready = true
        node.userData.clone = clone
      }
    }
    return node
  }

  /** 取得/创建该宠物的植物部件骨架；不依赖模型加载，待机即可显示中性表情层 */
  private ensureRig(node: THREE.Group, draw: PetDraw): StageRig | null {
    const info = draw.plant
    if (!info) return null
    const hit = this.rigs.get(draw.def.id)
    if (hit && hit.species === draw.def.species) {
      // 单宠小窗每帧会重建节点，骨架复用但需要重新挂到新节点上
      if (hit.rig.root.parent !== node) node.add(hit.rig.root)
      return hit.rig
    }
    if (hit) this.disposeRig(draw.def.id)
    const rig = createStageRig(info.petId, info.profile)
    node.add(rig.root)
    this.rigs.set(draw.def.id, { rig, species: draw.def.species })
    return rig
  }

  private disposeRig(id: string): void {
    const rec = this.rigs.get(id)
    if (!rec) return
    rec.rig.root.parent?.remove(rec.rig.root)
    rec.rig.dispose()
    this.rigs.delete(id)
  }

  private disposeAllRigs(): void {
    for (const id of [...this.rigs.keys()]) this.disposeRig(id)
  }

  private applyNode(draw: PetDraw, env: GardenEnv): void {
    const node = this.ensureNode(draw)
    if (!node.userData.ready) {
      node.visible = false
      return
    }
    node.visible = true

    // 位置：脚底接触点屏幕 (x, y-lift) → 世界 (x, (h+20)-(y-lift))；相机上边 h+20、下边 -20
    // 单宠小窗：solo 的 scale 是 1.52~2.1（比花园大号还大），直接给占窗口约 68% 的固定高度。
    // 花园：把 2D 的 scale 从 [0.62,1.36] 线性压缩到 [0.9,1.1]，消除一大一小的参差感。
    const isSolo = this.w < 400
    let modelH: number
    if (isSolo) {
      modelH = this.h * 0.68
    } else {
      const k = Math.max(0, Math.min(1, (draw.scale - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)))
      modelH = BASE_HEIGHT * (SIZE_LOW + (SIZE_HIGH - SIZE_LOW) * k)
    }
    // 待机动作（歪头/东张西望/小跳/晃/伸懒腰/发呆），被互动时自动暂停
    const idle = this.tickIdle(draw, env.time)

    node.position.set(draw.x, (this.h + 20) - (draw.y - (draw.lift + idle.lift)), 0)
    node.scale.set(modelH, modelH * draw.breath * idle.sy, modelH)
    // tilt：2D 屏幕 y 向下时 rotate(tilt) 顺时针为正；世界 y 向上，符号取反
    node.rotation.z = -draw.tilt + idle.tilt
    // 基础 3/4 展示角 + 待机东张西望，让手办厚度与侧面层次始终可见
    node.rotation.y = BASE_YAW + idle.yaw
    node.rotation.x = BASE_PITCH

    // 植物系规则表演：表情层（含翻白眼）+ 物种植物器官部件（尖刺/花瓣/心形叶/草莓/嫩芽/细藤/松果/孢子）
    if (draw.plant) {
      const rig = this.ensureRig(node, draw)
      if (rig) {
        const { petId, reaction, progress, profile, stats } = draw.plant
        const pose = computeOrganPose(petId, reaction, progress, env.time, stats)
        // 表情层正面可见性：绕 y 角度小于约 83° 时面片仍朝向相机
        const faceVisible = Math.cos(node.rotation.y) > 0.12
        rig.update(pose, reaction, progress, env.time, profile, faceVisible)
      }
    }

    // 发光：材质在多只宠物间共享，不能逐只改 emissive（会互相污染且占显存）。
    // 这里不修改材质，保留 env 参数兼容接口；粒子层（2D canvas）已承担发光氛围。
    void env
  }

  /** 待机小动作：没人动它们时轮流摆出，被悬停/互动时平滑淡出而非硬停 */
  private tickIdle(draw: PetDraw, t: number): IdlePose {
    const zero: IdlePose = { tilt: 0, yaw: 0, lift: 0, sy: 1 }
    let st = this.idle.get(draw.def.id)
    if (!st) {
      // 各只错开起始时间，避免一排同时做动作
      st = { kind: 'rest', start: 0, dur: 0, nextAt: t + 1.5 + ((draw.phase % 1) + 1) * 6 }
      this.idle.set(draw.def.id, st)
    }

    // 正在表演规则反应 / 被悬停 / 被拖拽：把进行中的待机动作平滑淡出，让表情与器官看清
    const busy = draw.hovering || draw.dragging || Boolean(draw.plant?.reaction)
    if (busy && st.kind !== 'rest' && !st.fadeFrom) {
      const u = (t - st.start) / st.dur
      if (u >= 0 && u < 1) st.fadeFrom = idlePoseOf(st.kind, u)
      st.kind = 'rest'
      st.nextAt = t + 0.45
      st.fadeAt = t
    }
    // 即使悬停已经结束，也把未完成的淡出收完，避免残留姿势瞬跳
    if (st.fadeFrom) {
      const k = 1 - Math.min(1, Math.max(0, (t - (st.fadeAt ?? t)) / 0.28))
      const e = k * k * (3 - 2 * k)
      if (e <= 0.002) {
        st.fadeFrom = undefined
        st.fadeAt = undefined
        return zero
      }
      const f = st.fadeFrom
      return { tilt: f.tilt * e, yaw: f.yaw * e, lift: f.lift * e, sy: 1 + (f.sy - 1) * e }
    }
    if (busy) return zero

    // 睡着了：轻轻打盹（慢慢歪向一边 + 呼吸下沉）
    if (draw.sleeping) {
      const w = 0.5 + 0.5 * Math.sin(t * 0.8 + draw.phase)
      return { tilt: 0.08 + w * 0.06, yaw: 0, lift: 0, sy: 1 - w * 0.03 }
    }

    if (st.kind === 'rest') {
      if (t < st.nextAt) return zero
      const kinds: Exclude<IdleKind, 'rest'>[] = ['tilt', 'look', 'hop', 'sway', 'stretch', 'doze']
      // 用时间 + 相位稳定挑选，每只不同、也不整齐划一
      const pick = kinds[Math.floor((((t * 3.17 + draw.phase * 9.73) % 1) + 1) * kinds.length) % kinds.length]
      const durMap: Record<Exclude<IdleKind, 'rest'>, number> = {
        tilt: 1.7, look: 2.4, hop: 0.95, sway: 1.9, stretch: 2.0, doze: 2.8
      }
      st.kind = pick
      st.start = t
      st.dur = durMap[pick] ?? 1.6
      return zero
    }

    const u = (t - st.start) / st.dur
    if (u >= 1) {
      st.kind = 'rest'
      // 动作之间留 3~8 秒放空
      st.nextAt = t + 3 + ((((draw.phase * 7.31) % 1) + 1) % 1) * 5
      return zero
    }
    return idlePoseOf(st.kind, u)
  }

  /** 脚底柔和接触阴影：让小手办"坐实"在草坪上，而不是悬浮 */
  private addContactShadow(node: THREE.Group): void {
    const mat = new THREE.MeshBasicMaterial({
      map: this.getShadowTex(),
      transparent: true,
      depthWrite: false
    })
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
    // 投影略向右后偏，与左上斜侧主光一致
    shadow.position.set(0.04, 0.015, -0.045)
    shadow.scale.set(0.64, 0.17, 1)
    shadow.renderOrder = -1
    node.add(shadow)
  }

  /** 生成柔和的椭圆阴影贴图（懒创建，所有宠物共用） */
  private getShadowTex(): THREE.CanvasTexture {
    if (this.shadowTex) return this.shadowTex
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 64
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(64, 32, 2, 64, 32, 60)
    grad.addColorStop(0, 'rgba(26,44,26,0.5)')
    grad.addColorStop(0.55, 'rgba(26,44,26,0.22)')
    grad.addColorStop(1, 'rgba(26,44,26,0)')
    g.fillStyle = grad
    g.save()
    g.translate(64, 32)
    g.scale(1, 0.5)
    g.translate(-64, -32)
    g.beginPath()
    g.arc(64, 32, 60, 0, Math.PI * 2)
    g.fill()
    g.restore()
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    this.shadowTex = tex
    return tex
  }

  /** 阴影相机贴合当前可见宠物，保证自阴影在花园/单宠两种尺度下都清晰 */
  private syncShadow(pets: PetDraw[]): void {
    if (!pets.length || !this.keyLight) return
    const isSolo = this.w < 400
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const pet of pets) {
      const k = Math.max(0, Math.min(1, (pet.scale - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)))
      const modelH = isSolo ? this.h * 0.68 : BASE_HEIGHT * (SIZE_LOW + (SIZE_HIGH - SIZE_LOW) * k)
      const top = (this.h + 20) - (pet.y - pet.lift)
      minX = Math.min(minX, pet.x - modelH * 0.5); maxX = Math.max(maxX, pet.x + modelH * 0.5)
      minY = Math.min(minY, top - modelH); maxY = Math.max(maxY, top)
    }
    fitKeyShadow(this.keyLight, minX, maxX, minY, maxY, 90, 130)
  }

  /** 把 8 只宠物分两组轮换投影，单次阴影深度图只算一半顶点 */
  private applyShadowGroup(group: number): void {
    let i = 0
    for (const node of this.nodes.values()) {
      const root = node.userData.clone as THREE.Object3D | undefined
      const on = (i++ % 2) === group
      root?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = on })
    }
  }

  /** 画整个花园（透明背景，只画宠物；粒子由 pet.ts 用原 2D canvas 叠加） */
  draw(pets: PetDraw[], env: GardenEnv): void {
    this.syncShadow(pets)
    const alive = new Set(pets.map((p) => p.def.id))
    for (const [id, node] of this.nodes) {
      if (!alive.has(id)) {
        this.disposeRig(id)
        this.scene.remove(node)
        this.nodes.delete(id)
      }
    }
    for (const pet of pets) this.applyNode(pet, env)
    tickShadowMap(this.renderer, this.shadowClock, env.time * 1000, (g) => this.applyShadowGroup(g))
    this.renderer.render(this.scene, this.camera)
  }

  /** 单宠小窗：透明背景只画一只 */
  drawSolo(pet: PetDraw, env: GardenEnv): void {
    this.syncShadow([pet])
    for (const [id, node] of this.nodes) {
      if (id !== pet.def.id) this.disposeRig(id)
      this.scene.remove(node)
      this.nodes.delete(id)
    }
    this.applyNode(pet, env)
    tickShadowMap(this.renderer, this.shadowClock, env.time * 1000, (g) => this.applyShadowGroup(g))
    this.renderer.render(this.scene, this.camera)
  }
}
