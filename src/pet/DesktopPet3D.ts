/**
 * 桌面漫游模式的轻量 3D 渲染器：
 *  - 全透明 WebGL 画布，无草坪舞台（宠物直接站在真实桌面上）
 *  - 与 Pet3DRenderer 同一套 GLB 模型与归一化逻辑（脚底 y=0、高度归一为 1）
 *  - 模型高度由调用方按“桌面图标大小”传入（约 60~70px），不再是花园的 160px 基准
 *  - 正面朝向屏幕，左右转向用水平镜像 + 小角度 y 旋转近似（2.5D 浮雕模型背面无贴图）
 */

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { PetSpecies } from './PetRenderer'
import type { PlantDrawInfo } from './PetRenderer'
import { createStageRig, type StageRig } from './plant/stageRig'
import { computeOrganPose } from './plant/rigModel'
import type { PerchPose } from '../desktopPet/iconPerch'
import { turnScale, clamp } from './motion'

const MODEL_FILE: Record<PetSpecies, string> = {
  leaf: 'leaf3d.glb',  flower: 'sunflower.glb',
  sapling: 'pine.glb',
  mushroom: 'mushroom.glb',
  sprout: 'bean.glb',
  berry: 'strawberry.glb',
  clover: 'clover.glb',
  cactus: 'cactus.glb'
}

/** 立体感打光（与花园 / 主舞台同一套）：低环境光 + 暖主光 + 冷轮廓光 + 环境反射 */
const BASE_EXPOSURE = 1.26
const AMBIENT_BASE = 0.52
const ENV_INTENSITY = 0.42
const CAMERA_FOV = 34

export interface DeskPetDraw {  id: string
  species: PetSpecies
  /** 脚底接触点（窗口本地 CSS 像素，x 向右、y 向下） */
  x: number
  y: number
  /** 离地高度（拖拽/蹦跳时 > 0） */
  lift: number
  /** 模型高度（像素） */
  modelH: number
  /** +1 面朝右，-1 面朝左 */
  facing: number
  /** 连续朝向 -1..1（转向时经过侧身压扁，避免瞬间镜像翻转） */
  facingFrac?: number
  tilt: number
  breath: number
  phase: number
  dragging?: boolean
  /** 桌面图标视觉互动姿势（站立/坐下/悬挂/趴着/攀爬/跳跃时的形变与旋转） */
  pose?: PerchPose
  /** 植物系规则视图：反应 + 进度 + 状态（驱动桌面漫游中的表情层与植物器官） */
  plant?: PlantDrawInfo
}

interface Template {
  scene: THREE.Group
}

export class DesktopPet3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private envRT: THREE.WebGLRenderTarget | null = null
  private loader = new GLTFLoader()
  private templates = new Map<PetSpecies, Template>()
  private loading = new Set<PetSpecies>()
  private nodes = new Map<string, THREE.Group>()
  private shadowTex: THREE.CanvasTexture | null = null
  private basePath: string
  private w: number
  private h: number
  private ambient!: THREE.AmbientLight
  /** 模型亮度系数：0.55 ~ 1.9，1 = 默认（见 setBrightness / src/pet/brightness.ts） */
  private brightness = 1
  /** 模型全部就绪后回调（用于截图/自检） */
  onReady?: () => void
  /** 每只宠物挂载的植物部件骨架 */
  private rigs = new Map<string, { rig: StageRig; species: PetSpecies }>()

  constructor(canvasId: string, width: number, height: number) {
    this.w = width
    this.h = height
    const glCanvas = document.getElementById(canvasId) as HTMLCanvasElement | null
    this.renderer = new THREE.WebGLRenderer({
      canvas: glCanvas ?? undefined,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true
    })
    this.renderer.setPixelRatio(Math.min(2, Math.max(1.5, window.devicePixelRatio || 1)))
    this.renderer.setSize(width, height, false)
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    // 基础曝光：比旧版（0.98）略亮，配合 setBrightness 的亮度系数一起生效
    this.renderer.toneMappingExposure = BASE_EXPOSURE

    // 轻透视相机：z=0 平面像素坐标与原正交相机一致，手办自身厚度带出近大远小
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height, 1, 12000)
    this.updateCamera()

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this.envRT = pmrem.fromScene(room, 0.04)
    this.scene.environment = this.envRT.texture
    this.scene.environmentIntensity = ENV_INTENSITY
    room.dispose()
    pmrem.dispose()

    this.ambient = new THREE.AmbientLight(0xffffff, AMBIENT_BASE)
    this.scene.add(this.ambient)
    const hemi = new THREE.HemisphereLight(0xf2f7ff, 0x9db786, 0.48)
    this.scene.add(hemi)
    const key = new THREE.DirectionalLight(0xfff3e2, 2.35)
    key.position.set(-1.4, 1.9, 2.6)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0xd6e9ff, 1.45)
    rim.position.set(1.6, 1.0, -2.2)
    this.scene.add(rim)
    const fill = new THREE.DirectionalLight(0xdfe9ff, 0.36)
    fill.position.set(1.8, -0.2, 1.2)
    this.scene.add(fill)

    const inElectron = typeof window !== 'undefined' && !!(window as unknown as { plantPet?: unknown }).plantPet
    if (inElectron) {
      this.basePath = 'petmodel:///'
    } else {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
      this.basePath = `${base.endsWith('/') ? base : base + '/'}models/`
    }

    for (const sp of Object.keys(MODEL_FILE) as PetSpecies[]) this.ensureTemplate(sp)
  }

  private updateCamera(): void {
    const halfH = this.h / 2
    const dist = halfH / Math.tan((CAMERA_FOV * Math.PI) / 360)
    this.camera.aspect = this.w / this.h
    this.camera.position.set(this.w / 2, this.h / 2, dist)
    this.camera.lookAt(this.w / 2, this.h / 2, 0)
    this.camera.updateProjectionMatrix()
  }

  resize(width: number, height: number): void {
    this.w = Math.max(1, Math.round(width))
    this.h = Math.max(1, Math.round(height))
    this.updateCamera()
    this.renderer.setSize(this.w, this.h, false)
  }

  /**
   * 模型亮度调试（0.55 ~ 1.9，默认 1.0）：
   * 曝光按系数线性缩放，环境光随系数温和联动（避免极端值下局部过曝或发灰）。
   */
  setBrightness(v: number): void {
    const b = Math.min(1.9, Math.max(0.55, Number.isFinite(v) ? v : 1))
    this.brightness = b
    this.renderer.toneMappingExposure = BASE_EXPOSURE * b
    this.ambient.intensity = AMBIENT_BASE * (0.7 + 0.3 * b)
    this.scene.environmentIntensity = ENV_INTENSITY * (0.75 + 0.25 * b)
  }

  getBrightness(): number {
    return this.brightness
  }

  get size(): { w: number; h: number } {
    return { w: this.w, h: this.h }
  }

  private ensureTemplate(sp: PetSpecies): void {
    if (this.templates.has(sp) || this.loading.has(sp)) return
    this.loading.add(sp)
    this.loader.load(
      this.basePath + MODEL_FILE[sp],
      (gltf) => {
        const root = gltf.scene
        root.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(root)
        const height = Math.max(1, box.max.y - box.min.y)
        const cx = (box.min.x + box.max.x) / 2
        const s = 1 / height
        root.scale.setScalar(s)
        root.position.set(-cx * s, -box.min.y * s, 0)
        root.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          mesh.castShadow = false
          mesh.receiveShadow = false
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const mat of mats) {
            const m = mat as THREE.MeshStandardMaterial
            if ('emissive' in m && m.emissive) {
              m.emissive.set('#000000')
              m.emissiveIntensity = 0
            }
            if (m.normalMap && m.normalScale) m.normalScale.set(1.35, 1.35)
            m.needsUpdate = true
            const maxAniso = this.renderer.capabilities.getMaxAnisotropy()
            const anyM = m as unknown as Record<string, THREE.Texture | undefined>
            for (const key of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
              const tex = anyM[key]
              if (tex && tex.isTexture) {
                tex.anisotropy = maxAniso
                // 小尺寸展示时用三线性 + mipmap，避免发糊与闪烁
                tex.minFilter = THREE.LinearMipmapLinearFilter
                tex.magFilter = THREE.LinearFilter
                tex.needsUpdate = true
              }
            }
          }
        })
        const group = new THREE.Group()
        group.add(root)
        this.templates.set(sp, { scene: group })
        const w = window as unknown as { __dpet3d?: { loaded: number; total: number; fail: string[] } }
        w.__dpet3d = { loaded: this.templates.size, total: Object.keys(MODEL_FILE).length, fail: w.__dpet3d?.fail ?? [] }
        if (this.templates.size === Object.keys(MODEL_FILE).length) this.onReady?.()
      },
      undefined,
      (err) => {
        console.error('[DesktopPet3D] 模型加载失败', MODEL_FILE[sp], err)
        this.loading.delete(sp)
        const w = window as unknown as { __dpet3d?: { loaded: number; total: number; fail: string[] } }
        w.__dpet3d = w.__dpet3d ?? { loaded: this.templates.size, total: Object.keys(MODEL_FILE).length, fail: [] }
        if (!w.__dpet3d.fail.includes(MODEL_FILE[sp])) w.__dpet3d.fail.push(MODEL_FILE[sp])
      }
    )
  }

  private ensureNode(draw: DeskPetDraw): THREE.Group {
    let node = this.nodes.get(draw.id)
    if (!node) {
      node = new THREE.Group()
      this.scene.add(node)
      this.nodes.set(draw.id, node)
    }
    if (node.userData.sp !== draw.species) {
      this.disposeRig(draw.id)
      node.clear()
      node.userData.sp = draw.species
      node.userData.ready = false
    }
    if (!node.userData.ready) {
      const tpl = this.templates.get(draw.species)
      if (tpl) {
        const clone = tpl.scene.clone(true)
        node.add(clone)
        this.addContactShadow(node)
        node.userData.ready = true
      }
    }
    return node
  }

  private ensureRig(node: THREE.Group, d: DeskPetDraw): StageRig | null {
    const info = d.plant
    if (!info) return null
    const hit = this.rigs.get(d.id)
    if (hit && hit.species === d.species) {
      if (hit.rig.root.parent !== node) node.add(hit.rig.root)
      return hit.rig
    }
    if (hit) this.disposeRig(d.id)
    const rig = createStageRig(info.petId, info.profile)
    node.add(rig.root)
    this.rigs.set(d.id, { rig, species: d.species })
    return rig
  }

  private disposeRig(id: string): void {
    const rec = this.rigs.get(id)
    if (!rec) return
    rec.rig.root.parent?.remove(rec.rig.root)
    rec.rig.dispose()
    this.rigs.delete(id)
  }

  private addContactShadow(node: THREE.Group): void {
    const mat = new THREE.MeshBasicMaterial({ map: this.getShadowTex(), transparent: true, depthWrite: false })
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
    shadow.position.set(0, 0.015, -0.03)
    shadow.scale.set(0.62, 0.15, 1)
    shadow.renderOrder = -1
    node.add(shadow)
    node.userData.shadow = shadow
  }

  private getShadowTex(): THREE.CanvasTexture {
    if (this.shadowTex) return this.shadowTex
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 64
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(64, 32, 2, 64, 32, 60)
    grad.addColorStop(0, 'rgba(22,36,24,0.46)')
    grad.addColorStop(0.55, 'rgba(22,36,24,0.2)')
    grad.addColorStop(1, 'rgba(22,36,24,0)')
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

  render(list: DeskPetDraw[]): void {
    const alive = new Set(list.map((p) => p.id))
    for (const [id, node] of this.nodes) {
      if (!alive.has(id)) {
        this.disposeRig(id)
        this.scene.remove(node)
        this.nodes.delete(id)
      }
    }
    const time = performance.now() / 1000
    for (const d of list) {
      const node = this.ensureNode(d)
      if (!node.userData.ready) {
        node.visible = false
        continue
      }
      node.visible = true
      const pose = d.pose
      const k = pose?.scale ?? 1
      const f = clamp(d.facingFrac ?? d.facing, -1, 1)
      const sx = d.modelH * k * (pose?.scaleX ?? 1) * turnScale(f)
      const sy = d.modelH * k * (pose?.scaleY ?? 1) * d.breath
      node.position.set(d.x, this.h - (d.y - d.lift), 0)
      node.scale.set(sx, sy, d.modelH * k)
      // 倾斜也随朝向连续过零，避免转向中点 tilt 符号瞬跳
      node.rotation.z = -d.tilt * f + (pose?.rotZ ?? 0)
      // 转向时绕 y 平滑回正，正立时维持原 0.16 弧度浮雕角（外观不变）
      node.rotation.y = f * 0.16
      const shadow = node.userData.shadow as THREE.Mesh | undefined
      if (shadow) {
        shadow.visible = pose?.shadow !== false
        ;(shadow.material as THREE.MeshBasicMaterial).opacity = pose?.shadowAlpha ?? 1
      }
      if (d.plant) {
        const rig = this.ensureRig(node, d)
        if (rig) {
          const pose = computeOrganPose(d.plant.petId, d.plant.reaction, d.plant.progress, time, d.plant.stats)
          rig.update(pose, d.plant.reaction, d.plant.progress, time, d.plant.profile, true)
        }
      }
    }
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.disposeRig(id)
    this.envRT?.dispose()
    this.renderer.dispose()
  }
}
