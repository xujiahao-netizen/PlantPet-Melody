<script setup lang="ts">
/**
 * 主窗口「宠物 · 性格」面板内嵌的主舞台（小尺寸 3D 预览）：
 *  - 与花园 / 单宠小窗 / 桌面漫游同一套真实 GLB 模型、物种器官骨架（stageRig）与表情层
 *  - 待机时：轻微呼吸、缓慢张望，器官随心情 / 精力挺立或下垂（computeOrganPose 基线）
 *  - 规则反应时：按反应类型做身体表演（后撤 / 蹦跳 / 歪头 / 缩肩……），同时器官开合、表情层变化（翻白眼为真实眼球上翻）
 *  - 只渲染当前选中的一只，切宠即换模型；模板按物种缓存克隆，避免重复请求
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { PetSpecies } from '../pet/PetRenderer'
import { PETS } from '../pet/plant/core/pets'
import { REACTIONS } from '../pet/plant/core/reactions'
import { computeOrganPose } from '../pet/plant/rigModel'
import { createStageRig, type StageRig } from '../pet/plant/stageRig'
import type { PetId, ReactionKind, Stats } from '../pet/plant/core/types'

const props = defineProps<{
  petId: PetId
  species: PetSpecies
  accent?: string
  stats: Stats
  /** 最近一次要演出的反应（配合 seq 递增触发重播） */
  reaction?: ReactionKind | null
  seq?: number
  duration?: number
}>()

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

/** 与花园 / 桌面漫游同一套立体感打光 */
const BASE_EXPOSURE = 1.26
const AMBIENT_BASE = 0.52
const ENV_INTENSITY = 0.42
const CAMERA_FOV = 24

const boxEl = ref<HTMLDivElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const barEl = ref<HTMLElement | null>(null)
const playing = ref<ReactionKind | null>(null)
const modelOk = ref(false)
const failed = ref(false)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let envRT: THREE.WebGLRenderTarget | null = null
let node: THREE.Group | null = null
let rig: StageRig | null = null
let shadowTex: THREE.CanvasTexture | null = null
let raf = 0
let ro: ResizeObserver | null = null
let disposed = false
let reactStart = 0
let reactDur = 2500
let currentReact: ReactionKind | null = null

const loader = new GLTFLoader()
const templates = new Map<PetSpecies, THREE.Group>()
const loadingTemplates = new Set<PetSpecies>()

const basePath = (() => {
  const inElectron = typeof window !== 'undefined' && !!(window as unknown as { plantPet?: unknown }).plantPet
  if (inElectron) return 'petmodel:///'
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return `${base.endsWith('/') ? base : base + '/'}models/`
})()

function requestTemplate(sp: PetSpecies): void {
  if (templates.has(sp) || loadingTemplates.has(sp)) return
  loadingTemplates.add(sp)
  loader.load(
    basePath + MODEL_FILE[sp],
    (gltf) => {
      loadingTemplates.delete(sp)
      if (disposed) return
      const root = gltf.scene
      root.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(root)
      const height = Math.max(1e-4, box.max.y - box.min.y)
      const cx = (box.min.x + box.max.x) / 2
      const s = 1 / height
      // 归一化：脚底 y=0、整体高度 1、水平居中
      root.scale.setScalar(s)
      root.position.set(-cx * s, -box.min.y * s, 0)
      root.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const mat of mats) {
          const m = mat as THREE.MeshStandardMaterial
          if ('emissive' in m && m.emissive) {
            m.emissive.set('#000000')
            m.emissiveIntensity = 0
          }
          if (m.normalMap && m.normalScale) m.normalScale.set(1.35, 1.35)
          m.needsUpdate = true
          if (renderer) {
            const maxAniso = renderer.capabilities.getMaxAnisotropy()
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
      templates.set(sp, group)
      if (props.species === sp) rebuildNode()
    },
    undefined,
    (err) => {
      loadingTemplates.delete(sp)
      console.error('[PetStage] 模型加载失败', MODEL_FILE[sp], err)
      if (props.species === sp) failed.value = true
    }
  )
}

function getShadowTex(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 32, 2, 64, 32, 60)
  grad.addColorStop(0, 'rgba(26,44,26,0.5)')
  grad.addColorStop(0.55, 'rgba(26,44,26,0.22)')
  grad.addColorStop(1, 'rgba(26,44,26,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 64)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  shadowTex = tex
  return tex
}

function rebuildNode(): void {
  if (!scene) return
  failed.value = false
  if (rig) {
    rig.root.parent?.remove(rig.root)
    rig.dispose()
    rig = null
  }
  if (node) {
    scene.remove(node)
    node = null
  }
  modelOk.value = false
  const tpl = templates.get(props.species)
  if (!tpl) {
    requestTemplate(props.species)
    return
  }
  node = new THREE.Group()
  scene.add(node)
  node.add(tpl.clone(true))
  // 脚底柔和接触阴影
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: getShadowTex(), transparent: true, depthWrite: false })
  )
  shadow.position.set(0, 0.012, -0.03)
  shadow.scale.set(0.62, 0.15, 1)
  shadow.renderOrder = -1
  node.add(shadow)
  // 物种专属器官 + 表情层（与花园 / 桌面漫游同一套骨架）
  rig = createStageRig(props.petId, PETS[props.petId])
  node.add(rig.root)
  modelOk.value = true
}

/** 身体表演：待机呼吸 + 各反应类型的可辨认动作（与器官 / 表情表演叠加） */
function bodyPose(kind: ReactionKind | null, p: number, t: number): { dx: number; lift: number; tilt: number; yaw: number; sx: number; sy: number } {
  let dx = 0
  let lift = 0
  let tilt = Math.sin(t * 0.9) * 0.012
  let yaw = Math.sin(t * 0.5) * 0.06
  let sx = 1
  let sy = 1 + Math.sin(t * 1.7) * 0.01
  if (!kind) return { dx, lift, tilt, yaw, sx, sy }
  const c = Math.min(1, Math.max(0, p))
  const w = Math.sin(Math.PI * c)
  // 平滑双跳弧：起止与触地一阶导数为 0，避免 abs(sin) 的折角
  const bounce = Math.sin(c * Math.PI * 2) ** 2 * (1 - c)
  switch (kind) {
    case 'resist':
      dx = -0.06 * w
      tilt -= 0.035 * w
      yaw += 0.14 * w
      break
    case 'comply':
      lift = 0.07 * bounce
      tilt += 0.02 * w
      break
    case 'indifferent':
      // 不回应：身体几乎不改变，只保留极缓慢的呼吸
      break
    case 'eyeRoll':
      yaw += 0.2 * w
      tilt -= 0.03 * w
      break
    case 'avoid':
      dx = -0.09 * w
      tilt -= 0.05 * w
      sy -= 0.03 * w
      break
    case 'anxious':
      dx = 0.03 * w
      tilt += Math.sin(c * Math.PI * 10) * 0.012 * (1 - c)
      break
    case 'conditional':
      lift = 0.05 * bounce
      tilt += 0.015 * w
      break
    case 'tease':
      lift = 0.08 * bounce
      yaw += Math.sin(c * Math.PI * 3) * 0.18 * (1 - c)
      break
    case 'tsundere':
      yaw -= 0.12 * w
      tilt += 0.025 * w
      break
    case 'tiredComply':
      sy -= 0.035 * w
      lift = 0.02 * bounce
      break
    case 'tentative':
      dx = 0.04 * w
      yaw += 0.08 * w
      break
    case 'reluctant':
      yaw -= 0.16 * w
      dx = 0.02 * w
      break
    case 'closeComply':
      dx = 0.045 * w
      tilt += 0.02 * w
      break
    case 'fulfilled':
      lift = 0.06 * bounce
      sy -= 0.01 * w
      break
  }
  return { dx, lift, tilt, yaw, sx, sy }
}

let smoothBody: ReturnType<typeof bodyPose> | null = null
let lastFrameMs = 0

function frame(now: number): void {
  if (disposed || !renderer || !scene || !camera) return
  raf = requestAnimationFrame(frame)
  const t = now / 1000
  const dt = Math.min(0.05, Math.max(0, (now - lastFrameMs) / 1000))
  lastFrameMs = now
  let p = 0
  let kind: ReactionKind | null = null
  if (currentReact) {
    p = (now - reactStart) / reactDur
    if (p >= 1) {
      currentReact = null
      playing.value = null
      p = 0
    } else {
      kind = currentReact
    }
  }
  if (node) {
    const target = bodyPose(kind, p, t)
    // 反应切换 / 收尾的帧间阻尼，避免旧动作峰值瞬间归零
    if (!smoothBody) smoothBody = { ...target }
    const k = 1 - Math.exp(-dt / (kind ? 0.055 : 0.14))
    const b = {
      dx: smoothBody.dx + (target.dx - smoothBody.dx) * k,
      lift: smoothBody.lift + (target.lift - smoothBody.lift) * k,
      tilt: smoothBody.tilt + (target.tilt - smoothBody.tilt) * k,
      yaw: smoothBody.yaw + (target.yaw - smoothBody.yaw) * k,
      sx: smoothBody.sx + (target.sx - smoothBody.sx) * k,
      sy: smoothBody.sy + (target.sy - smoothBody.sy) * k
    }
    smoothBody = b
    node.position.set(b.dx, b.lift, 0)
    node.rotation.z = b.tilt
    node.rotation.y = b.yaw
    node.scale.set(b.sx, b.sy, 1)
    if (rig) {
      const pose = computeOrganPose(props.petId, kind, p, t, props.stats)
      const faceVisible = Math.cos(b.yaw) > 0.12
      rig.update(pose, kind, p, t, PETS[props.petId], faceVisible)
    }
  }
  renderer.render(scene, camera)
  if (barEl.value) barEl.value.style.width = currentReact ? `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%` : '0%'
}

function resize(): void {
  const el = boxEl.value
  if (!el || !renderer || !camera) return
  const w = Math.max(60, Math.round(el.clientWidth))
  const h = Math.max(60, Math.round(el.clientHeight))
  renderer.setSize(w, h, false)
  const aspect = w / h
  const half = 0.61
  const dist = half / Math.tan((CAMERA_FOV * Math.PI) / 360)
  camera.aspect = aspect
  camera.position.set(0, 0.49, dist)
  camera.lookAt(0, 0.49, 0)
  camera.updateProjectionMatrix()
}

onMounted(() => {
  const canvas = canvasEl.value
  if (!canvas) return
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true })
    // 小尺寸舞台也清晰：至少 2 倍超采样
    renderer.setPixelRatio(Math.max(2, Math.min(window.devicePixelRatio || 1, 3)))
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = BASE_EXPOSURE
  } catch (err) {
    console.error('[PetStage] WebGL 初始化失败', err)
    failed.value = true
    return
  }
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.01, 100)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  envRT = pmrem.fromScene(room, 0.04)
  scene.environment = envRT.texture
  scene.environmentIntensity = ENV_INTENSITY
  room.dispose()
  pmrem.dispose()
  const ambient = new THREE.AmbientLight(0xffffff, AMBIENT_BASE)
  scene.add(ambient)
  scene.add(new THREE.HemisphereLight(0xf2f7ff, 0x9db786, 0.48))
  const key = new THREE.DirectionalLight(0xfff3e2, 2.35)
  key.position.set(-1.4, 1.9, 2.6)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xd6e9ff, 1.45)
  rim.position.set(1.6, 1.0, -2.2)
  scene.add(rim)
  const fill = new THREE.DirectionalLight(0xdfe9ff, 0.36)
  fill.position.set(1.8, -0.2, 1.2)
  scene.add(fill)

  resize()
  rebuildNode()
  ro = new ResizeObserver(resize)
  if (boxEl.value) ro.observe(boxEl.value)
  raf = requestAnimationFrame(frame)

  // 调试 / 自动化检查用
  const dbg = window as unknown as { __petStage?: Record<string, unknown> }
  dbg.__petStage = {
    get ready() { return modelOk.value },
    get petId() { return props.petId },
    get reaction() { return playing.value },
    get failed() { return failed.value }
  }
})

watch(
  () => props.petId,
  () => {
    currentReact = null
    playing.value = null
    rebuildNode()
  }
)

watch(
  () => props.seq,
  () => {
    if (!props.reaction) return
    currentReact = props.reaction
    reactStart = performance.now()
    reactDur = Math.max(900, props.duration ?? 2500)
    playing.value = props.reaction
  }
)

onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(raf)
  ro?.disconnect()
  if (rig) {
    rig.root.parent?.remove(rig.root)
    rig.dispose()
    rig = null
  }
  if (shadowTex) {
    shadowTex.dispose()
    shadowTex = null
  }
  envRT?.dispose()
  envRT = null
  renderer?.dispose()
  renderer = null
  scene = null
  node = null
})

const reactionLabel = () => (playing.value ? REACTIONS[playing.value]?.label ?? playing.value : '')
</script>

<template>
  <div ref="boxEl" class="pet-stage" :style="{ '--accent': accent || '#7FA37C' }">
    <canvas ref="canvasEl" class="stage-canvas" />
    <div v-if="playing" class="stage-chip">{{ reactionLabel() }}</div>
    <div v-if="!modelOk" class="stage-loading">{{ failed ? '预览加载失败' : '模型加载中…' }}</div>
    <div class="stage-cap" title="实际 GLB 模型 + 物种器官骨架 + 表情层（与花园 / 桌面漫游同源）">主舞台 · 真实模型实时表演</div>
    <div class="stage-bar"><i ref="barEl" /></div>
  </div>
</template>

<style scoped>
.pet-stage {
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--border, #dfe6d8);
  background:
    radial-gradient(90% 70% at 50% 8%, rgba(255, 252, 236, 0.95) 0%, rgba(244, 249, 234, 0.9) 46%, rgba(224, 240, 212, 0.95) 100%);
  box-shadow: inset 0 -14px 24px rgba(126, 165, 116, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.pet-stage::before {
  /* 脚下草坪弧线 */
  content: '';
  position: absolute;
  left: -12%;
  right: -12%;
  bottom: -34%;
  height: 46%;
  border-radius: 50%;
  background: radial-gradient(closest-side, rgba(190, 222, 172, 0.55), rgba(190, 222, 172, 0));
  pointer-events: none;
}
.pet-stage::after {
  /* 右上角小太阳光晕 */
  content: '';
  position: absolute;
  right: 12px;
  top: 10px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 236, 170, 0.9) 0%, rgba(255, 236, 170, 0) 70%);
  pointer-events: none;
}
.stage-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  z-index: 1;
}
.stage-chip {
  position: absolute;
  left: 7px;
  top: 7px;
  z-index: 2;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 999px;
  color: #fff;
  background: var(--accent);
  box-shadow: 0 2px 6px rgba(60, 90, 60, 0.25);
  animation: chip-pop 0.22s ease-out;
}
@keyframes chip-pop {
  from { transform: scale(0.8); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.stage-loading {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10.5px;
  color: var(--text-soft, #8a9587);
}
.stage-cap {
  position: absolute;
  left: 8px;
  bottom: 5px;
  z-index: 2;
  font-size: 9.5px;
  color: var(--text-soft, #8a9587);
  letter-spacing: 0.2px;
  pointer-events: none;
}
.stage-sub { opacity: 0.75; }
.stage-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  z-index: 2;
  background: rgba(255, 255, 255, 0.4);
}
.stage-bar i {
  display: block;
  height: 100%;
  width: 0;
  background: var(--accent);
  border-radius: 0 2px 2px 0;
  transition: width 0.08s linear;
}
</style>
