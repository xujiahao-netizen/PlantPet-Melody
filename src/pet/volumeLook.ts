/**
 * 统一三处 3D 舞台（花园 / 单宠 / 桌面漫游 / 主窗口小舞台）的立体塑形参数。
 *
 * 纸片感的根因不是模型没有厚度（8 只 GLB 深度/宽度 0.58~0.99），而是
 * 正面死视角 + 过强平铺环境光把受光面/背光面压成同一亮度。
 * 这里用「低平光 + 斜侧主光 + 背后冷轮廓光 + 轻 3/4 展示角」把真实体积显出来，
 * 不改动贴图与配色，只改变明暗分布与观察角度。
 */
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * 立体塑形参数：把整体曝光从过曝区压回中间调，大幅收掉平铺光，
 * 由斜侧主光与背后轮廓光负责亮面/暗面/边缘层次（配色与贴图完全不变）。
 */
export const VOLUME_EXPOSURE = 1.04
export const VOLUME_AMBIENT = 0.08
export const VOLUME_ENV = 0.24
export const VOLUME_HEMI = 0.18
export const VOLUME_KEY = 3.30
export const VOLUME_RIM = 2.60
export const VOLUME_FILL = 0.10
export const VOLUME_NORMAL_SCALE = 2.25

/** 基础展示角：约 21° 侧转 + 5° 俯视，让厚度、侧脸与结构层次更清晰 */
export const BASE_YAW = 0.36
export const BASE_PITCH = -0.085

/** 斜侧主光方向（更偏左上侧，让发丝/手臂/裙摆的遮挡影落在正面可见处） */
export const KEY_DIR = new THREE.Vector3(-2.6, 2.2, 0.9).normalize()

export interface VolumeLighting {
  ambient: THREE.AmbientLight
  key: THREE.DirectionalLight
  envRT: THREE.WebGLRenderTarget
}

/**
 * 每帧把主光的阴影正交相机贴合到当前可见宠物的范围：
 * 覆盖区越紧，同样 1024 阴影贴图下的投影越细腻，手臂/头发/裙摆的前后遮挡越清楚。
 */
export function fitKeyShadow(
  key: THREE.DirectionalLight,
  minX: number, maxX: number, minY: number, maxY: number,
  pad = 90, minHalf = 90
): void {
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const half = Math.max(minHalf, (Math.max(maxX - minX, maxY - minY) / 2 + pad) * 1.12)
  const dist = half * 4
  key.target.position.set(cx, cy, 0)
  key.target.updateMatrixWorld()
  key.position.set(cx + KEY_DIR.x * dist, cy + KEY_DIR.y * dist, KEY_DIR.z * dist)
  const cam = key.shadow.camera
  cam.left = -half
  cam.right = half
  cam.top = half
  cam.bottom = -half
  cam.near = dist * 0.5
  cam.far = dist * 1.7
  cam.updateProjectionMatrix()
  // 按场景尺度自适应偏移，避免阴影粉刺（acne）与悬浮感（peter-panning）
  key.shadow.bias = -(half * 0.003) / (cam.far - cam.near)
  key.shadow.normalBias = half * 0.006
}

/** 按亮度滑块系数同步曝光 / 环境光 / 环境反射（保持原有 0.55~1.9 语义） */
export function volumeExposure(brightness: number): number {
  return VOLUME_EXPOSURE * brightness
}

export function volumeAmbient(brightness: number): number {
  return VOLUME_AMBIENT * (0.7 + 0.3 * brightness)
}

export function volumeEnv(brightness: number): number {
  return VOLUME_ENV * (0.75 + 0.25 * brightness)
}

export interface ShadowClock { last: number; group: number }

/**
 * 阴影贴图分组轮换更新（约 20Hz，每次只让一半宠物投影）：
 * 保留真实自阴影与清晰度，同时把单次深度图渲染顶点数减半，消除掉帧尖峰。
 */
export function tickShadowMap(
  renderer: THREE.WebGLRenderer,
  state: ShadowClock,
  nowMs: number,
  applyGroup: (group: number) => void,
  intervalMs = 50
): void {
  if (nowMs - state.last < intervalMs) return
  state.last = nowMs
  state.group = 1 - state.group
  applyGroup(state.group)
  renderer.shadowMap.needsUpdate = true
}

export function applyVolumeLighting(scene: THREE.Scene, renderer: THREE.WebGLRenderer): VolumeLighting {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const envRT = pmrem.fromScene(room, 0.04)
  scene.environment = envRT.texture
  scene.environmentIntensity = VOLUME_ENV
  room.dispose()
  pmrem.dispose()

  const ambient = new THREE.AmbientLight(0xffffff, VOLUME_AMBIENT)
  scene.add(ambient)
  // 上冷下暖的柔和天光，托住暗部而不把它压平
  scene.add(new THREE.HemisphereLight(0xf2f7ff, 0xb4c89b, VOLUME_HEMI))

  // 主光从左上方斜侧打入，形成清晰的亮面/暗面过渡，并开启真实自阴影
  const key = new THREE.DirectionalLight(0xfff3e2, VOLUME_KEY)
  key.position.set(KEY_DIR.x * 900, KEY_DIR.y * 900, KEY_DIR.z * 900)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.near = 1
  key.shadow.camera.far = 4000
  scene.add(key)
  scene.add(key.target)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  // 阴影贴图按节流标记更新，避免每帧重算 8 只高精度模型的深度图造成掉帧
  renderer.shadowMap.autoUpdate = false

  // 背后右侧的冷轮廓光，把花瓣/叶缘/发梢从背景与暗面中勾出来
  const rim = new THREE.DirectionalLight(0xd6e9ff, VOLUME_RIM)
  rim.position.set(1.8, 1.2, -2.4)
  scene.add(rim)

  // 低强度补光，只避免右侧死黑，不抹平主光塑形
  const fill = new THREE.DirectionalLight(0xe4efff, VOLUME_FILL)
  fill.position.set(2.2, -0.4, 0.9)
  scene.add(fill)

  return { ambient, key, envRT }
}
