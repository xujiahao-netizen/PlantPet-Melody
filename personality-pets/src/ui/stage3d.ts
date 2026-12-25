/**
 * 真实 GLB 模型舞台（three.js）
 * - 直接加载主工程提供的 8 个原始 GLB（经 Vite 中间件映射到 ../public/models）
 * - 每个模型只归一化一次并缓存；切换宠物时只替换当前展示的模型
 * - 反应表演：由固定性格规则命中的 reaction 驱动根骨姿态（后撤 / 靠近 / 跳开 / 仰头侧转 / 缩肩 等）
 * - 支持鼠标拖动旋转、滚轮缩放、双击复位
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { ReactionKind } from '../core/types'
import { REACTIONS } from '../core/reactions'

export type StageStatus =
  | { state: 'loading'; url: string; label: string; progress: number }
  | { state: 'ready'; url: string; label: string }
  | { state: 'fallback'; url: string; label: string; reason: string }

export interface PoseOffset {
  x: number; y: number; z: number
  rx: number; ry: number; rz: number
  scale: number
}

const ZERO: PoseOffset = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 }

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
  private templates = new Map<string, THREE.Group>()
  private loader = new GLTFLoader()
  private raf = 0
  private token = 0
  private ready = false

  private reactKind: ReactionKind | null = null
  private reactStart = 0
  private reactDur = 1200

  private idleT0 = 0
  private userYaw = 0
  private targetYaw = 0
  private camDist = 5.0
  private dragging = false
  private lastPointerX = 0
  private ro: ResizeObserver | null = null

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
    this.camera = new THREE.PerspectiveCamera(28, 1.2, 0.1, 80)
    this.camera.position.set(0, 0.28, this.camDist)
    this.camera.lookAt(0, 0.02, 0)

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
  load(url: string, label: string): void {
    if (!this.ready || !this.pivot) {
      this.onStatus({ state: 'fallback', url, label, reason: 'WebGL 不可用' })
      return
    }
    const myToken = ++this.token
    const cached = this.templates.get(url)
    if (cached) {
      this.showTemplate(cached)
      this.onStatus({ state: 'ready', url, label })
      return
    }
    this.onStatus({ state: 'loading', url, label, progress: 0 })
    this.loader.load(
      url,
      (gltf) => {
        if (this.token !== myToken) return
        try {
          const holder = this.normalizeModel(gltf.scene)
          this.templates.set(url, holder)
          this.showTemplate(holder)
          this.onStatus({ state: 'ready', url, label })
        } catch (err) {
          this.onStatus({ state: 'fallback', url, label, reason: err instanceof Error ? err.message : '模型解析失败' })
        }
      },
      (xhr) => {
        if (this.token !== myToken) return
        const progress = xhr.total ? Math.min(1, xhr.loaded / xhr.total) : 0
        this.onStatus({ state: 'loading', url, label, progress })
      },
      (err) => {
        if (this.token !== myToken) return
        const msg = err instanceof Error ? err.message : '模型加载失败（请确认开发服务器可读取 ../public/models）'
        this.onStatus({ state: 'fallback', url, label, reason: msg })
      }
    )
  }

  private normalizeModel(src: THREE.Object3D): THREE.Group {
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
    const holder = new THREE.Group()
    holder.add(inner)
    holder.scale.setScalar(2.1)
    holder.position.y = -0.92
    return holder
  }

  private showTemplate(holder: THREE.Group): void {
    if (!this.pivot) return
    if (this.modelHolder) {
      this.pivot.remove(this.modelHolder)
    }
    // 缓存里的 holder 可能仍挂在别处（正常不会）；确保只作为当前模型加入
    if (holder.parent && holder.parent !== this.pivot) holder.parent.remove(holder)
    this.modelHolder = holder
    holder.visible = true
    this.pivot.add(holder)
    this.idleT0 = performance.now()
  }

  /** 播放一次反应表演（由判定结果中的 reaction 驱动） */
  playReaction(kind: ReactionKind): void {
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
        this.camDist = Math.min(6.4, Math.max(3.6, this.camDist + e.deltaY * 0.0022))
      },
      { passive: false }
    )
    this.canvas.addEventListener('dblclick', () => {
      this.targetYaw = 0
      this.camDist = 5.0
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
      if (p >= 1) {
        this.reactKind = null
        p = 0
      }
    }
    const react = this.reactKind ? reactionPose(this.reactKind, Math.max(0, p)) : ZERO
    // 无动于衷时几乎不动（呼吸幅度也压低到 15%）；其余动作保留轻微待机呼吸
    const idleAmp = this.reactKind === 'indifferent' ? 0.15 : this.reactKind ? 0.45 : 1
    const bob = Math.sin(t * 1.35) * 0.024 * idleAmp
    const sway = Math.sin(t * 0.8) * 0.022 * idleAmp
    const yaw = this.userYaw + Math.sin(t * 0.55) * 0.075 * idleAmp + react.ry
    const tilt = Math.sin(t * 0.9 + 0.6) * 0.016 * idleAmp + react.rz

    this.pivot.position.set(react.x, bob + react.y, react.z + sway * 0.5)
    this.pivot.rotation.set(react.rx, yaw, tilt)
    const baseScale = 1 + Math.sin(t * 1.35) * 0.008 * idleAmp
    this.pivot.scale.setScalar(baseScale * react.scale)

    // 相机随缩放距离平滑移动
    const targetZ = this.camDist
    this.camera.position.z += (targetZ - this.camera.position.z) * 0.14
    this.camera.lookAt(0, 0.02, 0)

    this.renderer.render(this.scene, this.camera)
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.ro?.disconnect()
    this.renderer?.dispose()
  }
}
