/**
 * 真实 GLB 模型舞台（three.js）
 * - 直接加载主工程提供的 8 个原始 GLB（经 Vite 中间件映射到 ../public/models）
 * - 每个模型只归一化一次并缓存；切换宠物时只替换当前展示的模型
 * - 反应表演：由固定性格规则命中的 reaction 驱动根骨姿态（后撤 / 靠近 / 跳开 / 仰头侧转 / 缩肩 等）
 * - 支持鼠标拖动旋转、滚轮缩放、双击复位
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { PetId, ReactionKind, Stats } from '../core/types'
import { PETS, PET_ORDER } from '../core/pets'
import { REACTIONS } from '../core/reactions'
import { computeOrganPose, facePlaneSize, RIG_SPECS, type OrganPose } from './rigModel'
import { createStageRig, type StageRig } from './stageRig'

export type StageStatus =
  | { state: 'loading'; url: string; label: string; progress: number }
  | { state: 'ready'; url: string; label: string }
  | { state: 'fallback'; url: string; label: string; reason: string }

export interface PoseOffset {
  x: number; y: number; z: number
  rx: number; ry: number; rz: number
  scale: number
}

/**
 * 构造 GLTFLoader：让贴图解码走 HTMLImageElement（GLTFLoader 的 TextureLoader 分支），
 * 而不是 ImageBitmapLoader。无 GPU / 软件渲染 / 内存偏紧的环境里，createImageBitmap 批量解码
 * 4096² 贴图常整批失败，且 GLTFLoader 会静默降级成无贴图材质（灰模）；改用 Image 解码稳定得多。
 * 本应用其余部分不依赖 createImageBitmap，因此构造时将其置空并保持，确保加载全程走 Image 路径。
 */
function createGltfLoader(): GLTFLoader {
  try {
    Object.defineProperty(window, 'createImageBitmap', { value: undefined, configurable: true, writable: true })
  } catch {
    /* 某些环境不可重定义时保持原样 */
  }
  return new GLTFLoader()
}

const ZERO: PoseOffset = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 }
const DEFAULT_CAM_DIST = 5.4
const MIN_CAM_DIST = 3.8
const MAX_CAM_DIST = 6.9

function reactionPose(kind: ReactionKind, p: number): PoseOffset {
  // env: 0 → 1 → 0，表演结束后自动回到待机
  const env = p <= 0 || p >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, p * 1.02))
  const o: PoseOffset = { ...ZERO }
  const s = (n: number) => Math.sin(n * Math.PI)
  switch (kind) {
    case 'resist':
      o.z = -0.34 * env; o.x = -0.1 * env; o.ry = 0.45 * env; o.rz = -0.09 * s(p * 2) * env
      break
    case 'comply':
      o.z = 0.2 * env; o.y = 0.025 * s(p * 2) * env; o.rz = 0.07 * s(p * 2) * env; o.scale = 1 + 0.02 * s(p) * env
      break
    case 'indifferent':
      o.ry = 0.025 * s(p) * env
      break
    case 'eyeRoll':
      o.z = -0.08 * env; o.rx = -0.16 * env; o.ry = 0.42 * s(p) * env + 0.12 * s(p * 2) * env
      o.rz = 0.07 * s(p * 2) * env; o.y = 0.03 * s(p) * env
      break
    case 'avoid':
      o.z = -0.38 * env; o.y = -0.24 * env; o.x = 0.12 * env; o.scale = 1 - 0.1 * env; o.rz = -0.06 * env
      break
    case 'anxious':
      o.z = 0.2 * env; o.x = 0.055 * Math.sin(p * Math.PI * 6) * env; o.rz = 0.05 * Math.sin(p * Math.PI * 6) * env
      o.y = 0.03 * Math.abs(Math.sin(p * Math.PI * 4)) * env
      break
    case 'conditional':
      o.z = 0.16 * env; o.y = 0.11 * Math.abs(Math.sin(p * Math.PI * 3)) * env; o.rz = 0.035 * s(p * 4) * env
      o.scale = 1 + 0.025 * Math.abs(Math.sin(p * Math.PI * 3)) * env
      break
    case 'tease':
      o.x = 0.3 * s(p * 2) * env; o.y = 0.13 * Math.abs(Math.sin(p * Math.PI * 3)) * env
      o.ry = 0.55 * s(p * 2) * env; o.z = -0.06 * env; o.rz = 0.05 * s(p * 2) * env
      break
    case 'tsundere':
      o.ry = 0.52 * s(p) * env; o.z = -0.1 * env; o.x = -0.05 * env; o.y = 0.025 * s(p * 2) * env
      break
    case 'tiredComply':
      o.z = 0.16 * s(p) * env; o.y = -0.07 * s(p) * env; o.rz = 0.06 * s(p) * env; o.rx = 0.06 * s(p) * env
      break
    case 'tentative':
      o.z = 0.17 * s(p) * env; o.x = 0.08 * s(p) * env; o.scale = 1 - 0.05 * s(p) * env; o.y = 0.02 * s(p * 2) * env
      break
    case 'reluctant':
      o.ry = -0.22 * s(p) * env; o.z = 0.06 * s(p) * env; o.rz = 0.055 * s(p * 2) * env; o.x = -0.04 * s(p) * env
      break
    case 'closeComply':
      o.z = 0.24 * env; o.y = 0.035 * s(p * 2) * env; o.rz = 0.075 * s(p) * env; o.x = 0.04 * s(p) * env
      o.scale = 1 + 0.02 * s(p) * env
      break
    case 'fulfilled':
      o.y = 0.17 * Math.abs(Math.sin(p * Math.PI * 4)) * env; o.ry = 0.26 * s(p * 2) * env
      o.scale = 1 + 0.04 * Math.abs(Math.sin(p * Math.PI * 2)) * env; o.z = 0.06 * env
      break
  }
  return o
}

export class PetStage3D {
  private canvas: HTMLCanvasElement
  private onStatus: (s: StageStatus) => void
  private renderer: THREE.WebGLRenderer | null = null
  private scene: THREE.Scene | null = null
  private camera: THREE.PerspectiveCamera | null = null
  private pivot: THREE.Group | null = null
  private modelHolder: THREE.Group | null = null
  private templates = new Map<string, { holder: THREE.Group; rig: StageRig }>()
  private loader = createGltfLoader()
  private raf = 0
  private token = 0
  private ready = false

  private reactKind: ReactionKind | null = null
  private reactStart = 0
  private reactDur = 1200

  private idleT0 = 0
  private userYaw = 0
  private targetYaw = 0
  private camDist = DEFAULT_CAM_DIST
  private dragging = false
  private lastPointerX = 0
  private ro: ResizeObserver | null = null

  private currentPetId: PetId = 'molan'
  private currentUrl = ''
  private pendingUrl = ''
  private currentRig: StageRig | null = null
  private stats: Stats = { ...PETS.molan.initial }
  private lastOrganPose: OrganPose = computeOrganPose('molan', null, 0, 0, PETS.molan.initial)
  private lastFaceVisible = true
  private lastP = 0
  private rigVisible = true
  private holdKind: ReactionKind | null = null
  private holdP = 0.45
  private zoomCanvas: HTMLCanvasElement | null = null
  private zoomCtx: CanvasRenderingContext2D | null = null
  private lastZoomPaint = 0

  constructor(canvas: HTMLCanvasElement, onStatus: (s: StageStatus) => void) {
    this.canvas = canvas
    this.onStatus = onStatus
    try {
      this.init()
    } catch (err) {
      this.ready = false
      this.onStatus({ state: 'fallback', url: '', label: '', reason: err instanceof Error ? err.message : 'WebGL 初始化失败' })
      return
    }
    this.bindPointer()
    this.loop(performance.now())
  }

  private init(): void {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance'
    })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.98
    this.renderer.setPixelRatio(Math.min(2, Math.max(1.5, window.devicePixelRatio || 1)))

    this.scene = new THREE.Scene()
    // 给头顶植物器官留出空间：模型略缩、镜头略退，脚底仍有完整留白
    this.camera = new THREE.PerspectiveCamera(28, 1.2, 0.1, 80)
    this.camera.position.set(0, 0.3, this.camDist)
    this.camera.lookAt(0, 0.06, 0)

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.45))
    const key = new THREE.DirectionalLight(0xffffff, 0.9)
    key.position.set(-1, 1.4, 2.2)
    this.scene.add(key)
    const fill = new THREE.DirectionalLight(0xdfe9ff, 0.34)
    fill.position.set(1.6, 0.4, 1.2)
    this.scene.add(fill)

    this.pivot = new THREE.Group()
    this.scene.add(this.pivot)
    this.idleT0 = performance.now()

    this.resize()
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(this.canvas.parentElement ?? this.canvas)
    this.ready = true
  }

  private resize(): void {
    if (!this.renderer || !this.camera) return
    const parent = this.canvas.parentElement
    const w = Math.max(1, parent?.clientWidth ?? this.canvas.clientWidth ?? 640)
    const h = Math.max(1, parent?.clientHeight ?? this.canvas.clientHeight ?? 360)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** 加载并展示某个宠物的原始 GLB 模型；相同模型再次切换走缓存 */
  load(url: string, label: string, petId?: PetId): void {
    if (!this.ready || !this.pivot) {
      this.onStatus({ state: 'fallback', url, label, reason: 'WebGL 不可用' })
      return
    }
    const pid = petId ?? PET_ORDER.find((id) => PETS[id].asset.model === url) ?? 'molan'
    this.currentPetId = pid
    this.currentUrl = url
    this.stats = { ...PETS[pid].initial }
    const cached = this.templates.get(url)
    if (cached) {
      // 切回已加载过的模型：作废仍在途的其它加载，避免后到的响应把舞台换回去
      this.token++
      this.pendingUrl = ''
      this.showTemplate(cached)
      this.onStatus({ state: 'ready', url, label })
      return
    }
    // 同一模型已在加载中（例如初始加载未完成时又点了同一只）：复用这次加载，不重复下载 / 解码
    if (this.pendingUrl === url) return
    this.pendingUrl = url
    const myToken = ++this.token
    this.startLoad(url, label, pid, myToken, 0)
  }

  /** 模型是否真的带上了基础色贴图（GLTFLoader 在贴图解码失败时会静默降级成无贴图材质，需要识别后重试） */
  private sceneHasBaseMap(src: THREE.Object3D): boolean {
    let has = false
    src.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || has) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      if (mats.some((mat) => !!(mat as THREE.MeshStandardMaterial).map?.isTexture)) has = true
    })
    return has
  }

  private disposeScene(src: THREE.Object3D): void {
    src.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry?.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        const anyM = mat as unknown as Record<string, { dispose?: () => void } | undefined>
        for (const key of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
          const tex = anyM[key]
          if (tex && typeof tex.dispose === 'function') tex.dispose()
        }
        mat.dispose?.()
      }
    })
  }

  /** 实际发起 GLB 加载；若贴图因解码失败丢失，释放后最多重试 2 次，避免舞台出现灰模 */
  private startLoad(url: string, label: string, pid: PetId, myToken: number, attempt: number): void {
    if (!this.ready || !this.pivot) return
    if (attempt === 0) this.onStatus({ state: 'loading', url, label, progress: 0 })
    this.loader.load(
      url,
      (gltf) => {
        if (this.token !== myToken) return
        try {
          if (!this.sceneHasBaseMap(gltf.scene) && attempt < 2) {
            this.disposeScene(gltf.scene)
            const wait = window.setTimeout(() => {
              if (this.token === myToken) this.startLoad(url, label, pid, myToken, attempt + 1)
            }, 600 + attempt * 400)
            void wait
            return
          }
          const built = this.normalizeModel(gltf.scene, pid)
          this.templates.set(url, built)
          if (this.pendingUrl === url) this.pendingUrl = ''
          this.showTemplate(built)
          this.onStatus({ state: 'ready', url, label })
        } catch (err) {
          if (this.pendingUrl === url) this.pendingUrl = ''
          this.onStatus({ state: 'fallback', url, label, reason: err instanceof Error ? err.message : '模型解析失败' })
        }
      },
      (xhr) => {
        if (this.token !== myToken || attempt > 0) return
        const progress = xhr.total ? Math.min(1, xhr.loaded / xhr.total) : 0
        this.onStatus({ state: 'loading', url, label, progress })
      },
      (err) => {
        if (this.token !== myToken) return
        if (this.pendingUrl === url) this.pendingUrl = ''
        const msg = err instanceof Error ? err.message : '模型加载失败（请确认开发服务器可读取 ../public/models）'
        this.onStatus({ state: 'fallback', url, label, reason: msg })
      }
    )
  }

  private normalizeModel(src: THREE.Object3D, petId: PetId): { holder: THREE.Group; rig: StageRig } {
    // 归一化：脚底落在 y=0、水平居中、高度约 1；外层 holder 统一放大到舞台尺寸
    src.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(src)
    const size = box.getSize(new THREE.Vector3())
    const height = Math.max(0.0001, size.y)
    // 预览图里有的模型是一对角色（较宽），用 max(高, 宽/1.12) 统一尺度，避免左右被裁切
    const basis = Math.max(height, size.x / 1.12)
    const s = 1 / basis
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2

    const root = src
    root.scale.setScalar(s)
    root.position.set(-cx * s, -box.min.y * s, -cz * s)
    root.updateMatrixWorld(true)

    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.frustumCulled = false
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        const m = mat as THREE.MeshStandardMaterial
        if ('emissive' in m && m.emissive) {
          m.emissive.set('#000000')
          m.emissiveIntensity = 0
        }
        m.needsUpdate = true
        const anyM = m as unknown as Record<string, THREE.Texture | undefined>
        for (const key of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
          const tex = anyM[key]
          if (tex && tex.isTexture) {
            // 原始 GLB 内嵌 3 张 4096×4096 PNG（单模型解码约 192MB）：舞台实际显示尺寸约 450–660px，
            // 逐张缩到 1024 再上传，避免连续切换八只时贴图内存累积导致解码失败 / 灰模。
            this.shrinkTexture(tex)
            tex.anisotropy = this.renderer?.capabilities.getMaxAnisotropy() ?? 4
            tex.minFilter = THREE.LinearMipmapLinearFilter
            tex.magFilter = THREE.LinearFilter
            tex.needsUpdate = true
          }
        }
      }
    })

    const inner = new THREE.Group()
    inner.add(root)

    // 部件表演骨架：表情层 + 物种专属植物器官，挂在同一归一化坐标系内，随模型整体旋转/缩放
    const rig = createStageRig(petId, PETS[petId])
    inner.add(rig.root)

    const holder = new THREE.Group()
    holder.add(inner)
    holder.scale.setScalar(2.1)
    holder.position.y = -1.0
    return { holder, rig }
  }

  /** 把超出舞台需要的贴图缩到最长边 1024，并释放原始 4K 位图占用的内存 */
  private shrinkTexture(tex: THREE.Texture): void {
    const MAX = 1024
    const img = tex.image as { width?: number; height?: number; close?: () => void } | null | undefined
    if (!img || !img.width || !img.height) return
    if (img.width <= MAX && img.height <= MAX) return
    const scale = Math.min(MAX / img.width, MAX / img.height)
    const w = Math.max(1, Math.round(img.width * scale))
    const h = Math.max(1, Math.round(img.height * scale))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')
    if (!g) return
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    try {
      g.drawImage(img as unknown as CanvasImageSource, 0, 0, w, h)
    } catch {
      return
    }
    if (typeof img.close === 'function') img.close()
    tex.image = c
  }

  private showTemplate(entry: { holder: THREE.Group; rig: StageRig }): void {
    if (!this.pivot) return
    if (this.modelHolder) {
      this.pivot.remove(this.modelHolder)
    }
    // 缓存里的 holder 可能仍挂在别处（正常不会）；确保只作为当前模型加入
    if (entry.holder.parent && entry.holder.parent !== this.pivot) entry.holder.parent.remove(entry.holder)
    this.modelHolder = entry.holder
    this.currentRig = entry.rig
    entry.holder.visible = true
    this.pivot.add(entry.holder)
    this.idleT0 = performance.now()
  }

  /** 更新当前宠物的五项状态（驱动待机时叶片挺立/下垂、花瓣开合、孢子蓬松度） */
  setStats(stats: Stats): void {
    this.stats = { trust: stats.trust, mood: stats.mood, patience: stats.patience, energy: stats.energy, satiety: stats.satiety }
  }

  /** 让「模型人脸实时放大」画布持续截取主舞台真实模型的脸部区域（含 3D 表情层） */
  setFaceZoomCanvas(canvas: HTMLCanvasElement | null): void {
    this.zoomCanvas = canvas
    this.zoomCtx = canvas ? canvas.getContext('2d') : null
    this.lastZoomPaint = 0
  }

  private paintFaceZoom(now: number): void {
    if (!this.zoomCanvas || !this.zoomCtx || !this.currentRig || !this.camera || !this.renderer) return
    if (!this.lastFaceVisible || this.modelHolder?.visible === false) return
    if (now - this.lastZoomPaint < 42) return
    this.lastZoomPaint = now
    const src = this.renderer.domElement
    const W = src.width
    const H = src.height
    if (W < 8 || H < 8) return
    const spec = RIG_SPECS[this.currentPetId]
    const fw = facePlaneSize(spec).width
    const m = this.currentRig.root.matrixWorld
    const proj = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyMatrix4(m).project(this.camera as THREE.PerspectiveCamera)
    const c = proj(spec.face.x, spec.face.y + 0.012, spec.face.z)
    const l = proj(spec.face.x - fw * 1.5, spec.face.y + 0.012, spec.face.z)
    const r = proj(spec.face.x + fw * 1.5, spec.face.y + 0.012, spec.face.z)
    const cx = (c.x * 0.5 + 0.5) * W
    const cy = (-c.y * 0.5 + 0.5) * H
    const fullPx = Math.abs(r.x - l.x) * 0.5 * W
    const zw = this.zoomCanvas.width
    const zh = this.zoomCanvas.height
    let sw = Math.min(W, Math.max(48, fullPx * 0.82))
    let sh = sw * (zh / zw)
    if (sh > H) {
      sh = H
      sw = sh * (zw / zh)
    }
    const sx = Math.max(0, Math.min(W - sw, cx - sw / 2))
    const sy = Math.max(0, Math.min(H - sh, cy - sh / 2 - sh * 0.05))
    this.zoomCtx.drawImage(src, sx, sy, sw, sh, 0, 0, zw, zh)
  }

  /** 供页面与自动化验收读取的舞台实时状态（3D 部件表演是否真实在动） */
  getDebugState(): {
    petId: PetId
    modelUrl: string
    reaction: ReactionKind | null
    progress: number
    faceVisible: boolean
    pending: boolean
    organ: OrganPose
  } {
    return {
      petId: this.currentPetId,
      modelUrl: this.currentUrl,
      reaction: this.reactKind,
      progress: this.lastP,
      faceVisible: this.lastFaceVisible,
      pending: this.pendingUrl !== '',
      organ: { ...this.lastOrganPose }
    }
  }

  /** QA / 调试：查看当前模型材质与贴图的实际加载状态（贴图是否缺失 / 尺寸 / 是否已上传） */
  getMaterialDebug(): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = []
    const tl = (this.loader as unknown as { textureLoader?: { isImageBitmapLoader?: boolean } }).textureLoader
    out.push({ loaderHint: tl?.isImageBitmapLoader ? 'ImageBitmapLoader' : 'TextureLoader' })
    this.modelHolder?.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        const m = mat as THREE.MeshStandardMaterial & { map?: THREE.Texture | null }
        const img = m.map?.image as { width?: number; height?: number } | undefined
        out.push({
          name: mesh.name,
          type: mat.type,
          hasMap: !!m.map,
          imgW: img?.width ?? 0,
          imgH: img?.height ?? 0,
          mapVersion: m.map?.version ?? -1,
          mapUuid: m.map?.uuid ?? '',
          color: m.color ? m.color.getHexString() : '',
          transparent: !!m.transparent,
          opacity: m.opacity
        })
      }
    })
    return out
  }

  /** QA / 调试：临时隐藏 / 显示部件表演骨架（表情层 + 植物器官），用于核对模型原始五官位置 */
  setRigVisible(visible: boolean): void {
    this.rigVisible = visible
    if (this.currentRig) this.currentRig.root.visible = visible
  }

  /** QA / 调试：把归一化模型坐标投影到舞台画布的 CSS 像素坐标，用于校准表情层与器官挂点 */
  projectNormalized(nx: number, ny: number, nz: number): [number, number] | null {
    if (!this.currentRig || !this.camera) return null
    const v = new THREE.Vector3(nx, ny, nz).applyMatrix4(this.currentRig.root.matrixWorld).project(this.camera)
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    return [Math.round((v.x * 0.5 + 0.5) * w), Math.round((-v.y * 0.5 + 0.5) * h)]
  }

  /**
   * QA / 调试：把某次反应定格在指定进度（0..1）上，便于无头环境逐帧核对表情与器官；
   * 传 null 恢复实时播放。定格期间仍走与实时表演完全相同的姿态 / 表情计算。
   */
  holdReaction(kind: ReactionKind | null, p = 0.45): void {
    this.holdKind = kind
    this.holdP = Math.max(0, Math.min(1, p))
    if (kind) {
      this.reactKind = kind
      this.reactStart = performance.now() - this.holdP * REACTIONS[kind].animMs
    } else {
      this.reactKind = null
    }
  }

  /** 播放一次反应表演（由判定结果中的 reaction 驱动） */
  playReaction(kind: ReactionKind): void {
    this.holdKind = null
    this.reactKind = kind
    this.reactStart = performance.now()
    this.reactDur = REACTIONS[kind].animMs
    this.idleT0 = this.reactStart
  }

  private bindPointer(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true
      this.lastPointerX = e.clientX
      this.canvas.setPointerCapture?.(e.pointerId)
      this.canvas.classList.add('is-dragging')
    })
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return
      const dx = e.clientX - this.lastPointerX
      this.lastPointerX = e.clientX
      this.targetYaw += dx * 0.011
    })
    const end = (e: PointerEvent) => {
      if (!this.dragging) return
      this.dragging = false
      this.canvas.releasePointerCapture?.(e.pointerId)
      this.canvas.classList.remove('is-dragging')
    }
    this.canvas.addEventListener('pointerup', end)
    this.canvas.addEventListener('pointercancel', end)
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.camDist = Math.min(MAX_CAM_DIST, Math.max(MIN_CAM_DIST, this.camDist + e.deltaY * 0.0022))
      },
      { passive: false }
    )
    this.canvas.addEventListener('dblclick', () => {
      this.targetYaw = 0
      this.camDist = DEFAULT_CAM_DIST
    })
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop)
    if (!this.ready || !this.renderer || !this.scene || !this.camera || !this.pivot) return

    // 拖动惯性：平滑贴近目标角度
    this.userYaw += (this.targetYaw - this.userYaw) * 0.12
    const t = (now - this.idleT0) / 1000
    let p = 0
    if (this.reactKind) {
      p = (now - this.reactStart) / Math.max(1, this.reactDur)
      if (this.holdKind) {
        p = this.holdP
      } else if (p >= 1) {
        this.reactKind = null
        p = 0
      }
    }
    const react = this.reactKind ? reactionPose(this.reactKind, Math.max(0, p)) : ZERO
    const activeKind = this.reactKind
    const activeP = activeKind ? Math.max(0, Math.min(1, p)) : 0
    this.lastP = activeP
    // 无动于衷时几乎不动（呼吸幅度也压低到 15%）；其余动作保留轻微待机呼吸
    const idleAmp = activeKind === 'indifferent' ? 0.15 : activeKind ? 0.45 : 1
    const bob = Math.sin(t * 1.35) * 0.024 * idleAmp
    const sway = Math.sin(t * 0.8) * 0.022 * idleAmp
    const yaw = this.userYaw + Math.sin(t * 0.55) * 0.075 * idleAmp + react.ry
    const tilt = Math.sin(t * 0.9 + 0.6) * 0.016 * idleAmp + react.rz

    this.pivot.position.set(react.x, bob + react.y, react.z + sway * 0.5)
    this.pivot.rotation.set(react.rx, yaw, tilt)
    const baseScale = 1 + Math.sin(t * 1.35) * 0.008 * idleAmp
    this.pivot.scale.setScalar(baseScale * react.scale)

    // 部件表演：表情层（仅正脸可见）+ 物种植物器官（随反应与状态运动）
    if (this.currentRig) {
      const pose = computeOrganPose(this.currentPetId, activeKind, activeP, now / 1000, this.stats)
      this.lastOrganPose = pose
      const faceVisible = Math.cos(yaw) > 0.12 && this.rigVisible
      this.lastFaceVisible = faceVisible
      this.currentRig.update(pose, activeKind, activeP, now / 1000, PETS[this.currentPetId], faceVisible)
    }

    // 相机随缩放距离平滑移动
    const targetZ = this.camDist
    this.camera.position.z += (targetZ - this.camera.position.z) * 0.14
    this.camera.lookAt(0, 0.06, 0)

    this.renderer.render(this.scene, this.camera)
    this.paintFaceZoom(now)
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.ro?.disconnect()
    for (const entry of this.templates.values()) {
      entry.rig.dispose()
      entry.holder.removeFromParent()
    }
    this.templates.clear()
    this.currentRig = null
    this.renderer?.dispose()
  }
}
