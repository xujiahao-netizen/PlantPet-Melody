/**
 * 3D 舞台部件骨架：把「动态人脸表情层 + 物种专属植物器官」挂到真实 GLB 模型上。
 *
 * 模型本身是单网格、无骨骼、无表情目标；因此不改动、不替换 GLB，
 * 而是在模型归一化坐标系（高约 1）里叠加可动画部件：
 *   - 表情层：CanvasTexture 平面贴在脸部正前方，画眉毛/眼球/眼睑/嘴（翻白眼真实可见）；
 *   - 植物器官：独立 three.js 网格，由 computeOrganPose() 的姿态值驱动开合、伸缩、晃动、孢子飘散。
 */
import * as THREE from 'three'
import type { PetId, PetProfile, ReactionKind } from './core/types'
import { FACE_CANVAS_H, FACE_CANVAS_W, drawFaceRig } from './faceRigCanvas'
import {
  RIG_SPECS,
  facePlaneSize,
  type OrganKind,
  type OrganPose,
  type RigSpec
} from './rigModel'

interface OrganUpdater {
  update(pose: OrganPose, time: number): void
}

export interface StageRig {
  root: THREE.Group
  update(pose: OrganPose, kind: ReactionKind | null, p: number, time: number, profile: PetProfile, faceVisible: boolean): void
  dispose(): void
}

function makeTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (ctx) draw(ctx)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function leafTexture(light: string, main: string, dark: string): THREE.CanvasTexture {
  return makeTexture(128, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 256, 0, 0)
    g.addColorStop(0, dark)
    g.addColorStop(0.5, main)
    g.addColorStop(1, light)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 256)
    // 主叶脉
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    ctx.lineWidth = 5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(64, 250)
    ctx.lineTo(64, 10)
    ctx.stroke()
    // 侧脉
    ctx.lineWidth = 2.4
    ctx.strokeStyle = 'rgba(255,255,255,0.38)'
    for (let y = 222; y > 34; y -= 34) {
      const k = 1 - y / 280
      ctx.beginPath()
      ctx.moveTo(64, y)
      ctx.lineTo(64 + 40 * k, y - 24)
      ctx.moveTo(64, y)
      ctx.lineTo(64 - 40 * k, y - 24)
      ctx.stroke()
    }
    // 边缘柔光
    const edge = ctx.createLinearGradient(0, 0, 128, 0)
    edge.addColorStop(0, 'rgba(0,0,0,0.16)')
    edge.addColorStop(0.18, 'rgba(255,255,255,0.12)')
    edge.addColorStop(0.82, 'rgba(255,255,255,0.12)')
    edge.addColorStop(1, 'rgba(0,0,0,0.16)')
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, 128, 256)
  })
}

function petalTexture(light: string, main: string, dark: string): THREE.CanvasTexture {
  return makeTexture(128, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 256, 0, 0)
    g.addColorStop(0, dark)
    g.addColorStop(0.45, main)
    g.addColorStop(1, light)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 256)
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(64, 246)
    ctx.quadraticCurveTo(60, 140, 64, 22)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255,255,255,0.24)'
    ctx.lineWidth = 2
    for (const x of [44, 84]) {
      ctx.beginPath()
      ctx.moveTo(64, 220)
      ctx.quadraticCurveTo(x, 150, 64, 60)
      ctx.stroke()
    }
  })
}

function strawberryTexture(): THREE.CanvasTexture {
  return makeTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(52, 38, 6, 66, 68, 78)
    g.addColorStop(0, '#ff8b8e')
    g.addColorStop(0.45, '#ec4f5f')
    g.addColorStop(1, '#b6243a')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    // 草莓籽
    ctx.fillStyle = '#ffe6a0'
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 6; j++) {
        const x = 14 + j * 19 + (i % 2) * 9
        const y = 16 + i * 15
        ctx.beginPath()
        ctx.ellipse(x, y, 2.6, 4.4, 0.35, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.beginPath()
    ctx.ellipse(40, 30, 16, 9, -0.5, 0, Math.PI * 2)
    ctx.fill()
  })
}

function pineconeTexture(): THREE.CanvasTexture {
  return makeTexture(128, 128, (ctx) => {
    ctx.fillStyle = '#8a5a32'
    ctx.fillRect(0, 0, 128, 128)
    // 松果鳞片
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 6; col++) {
        const x = col * 24 + (row % 2) * 12 - 4
        const y = row * 18 + 6
        const g = ctx.createLinearGradient(x, y, x + 20, y + 20)
        g.addColorStop(0, '#d6a26a')
        g.addColorStop(1, '#7c4f2c')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.ellipse(x, y, 12, 9, 0.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(70,40,18,0.55)'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }
  })
}

function sporeTexture(): THREE.CanvasTexture {
  return makeTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30)
    g.addColorStop(0, 'rgba(255,252,220,1)')
    g.addColorStop(0.35, 'rgba(255,236,150,0.9)')
    g.addColorStop(0.7, 'rgba(255,214,110,0.35)')
    g.addColorStop(1, 'rgba(255,214,110,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 64, 64)
  })
}

function remapUV<T extends THREE.BufferGeometry>(geo: T): T {
  geo.computeBoundingBox()
  const bb = geo.boundingBox
  const pos = geo.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  if (bb) {
    const dx = Math.max(1e-5, bb.max.x - bb.min.x)
    const dy = Math.max(1e-5, bb.max.y - bb.min.y)
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) - bb.min.x) / dx
      uv[i * 2 + 1] = (pos.getY(i) - bb.min.y) / dy
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return geo
}

function leafShape(halfWidth = 0.6): THREE.ShapeGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.bezierCurveTo(halfWidth, 0.16, halfWidth * 1.06, 0.74, 0, 1)
  s.bezierCurveTo(-halfWidth * 1.06, 0.74, -halfWidth, 0.16, 0, 0)
  return remapUV(new THREE.ShapeGeometry(s, 18))
}

function petalShape(): THREE.ShapeGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.bezierCurveTo(0.56, 0.2, 0.42, 0.82, 0, 1)
  s.bezierCurveTo(-0.42, 0.82, -0.56, 0.2, 0, 0)
  return remapUV(new THREE.ShapeGeometry(s, 14))
}

/**
 * 植物器官表面材质：保留原有贴图、配色与透明裁剪，但改为参与统一立体光照的受光材质，
 * 并开启深度写入，使花瓣/叶片/果实与 GLB 主体按真实前后关系互相遮挡，不再像不受光的平面贴片。
 */
function flatMat(tex: THREE.Texture, opts: { opacity?: number; blending?: THREE.Blending; color?: string } = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.22,
    color: opts.color ?? '#ffffff',
    roughness: 0.82,
    metalness: 0,
    transparent: true,
    opacity: opts.opacity ?? 1,
    alphaTest: 0.02,
    side: THREE.DoubleSide,
    depthWrite: true,
    toneMapped: true,
    blending: opts.blending ?? THREE.NormalBlending
  })
}

/** 实心小件（花芯/花盘/茎/松针）受光材质：保住原色相与亮度基调，同时带出体块明暗 */
function solidMat(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color)
  return new THREE.MeshStandardMaterial({
    color: c,
    emissive: c.clone(),
    emissiveIntensity: 0.24,
    roughness: 0.78,
    metalness: 0,
    toneMapped: true
  })
}

interface RigParts {
  organ: OrganUpdater
  dispose(): void
}

function buildOrganRig(petId: PetId, organizer: THREE.Group, sharedRoot: THREE.Group, spec: RigSpec): RigParts {
  const root = organizer
  root.position.set(spec.organAnchor[0], spec.organAnchor[1], spec.organAnchor[2])
  const colors = spec.colors
  const disposables: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x)
    return x
  }
  const organ: OrganKind = spec.organ
  const baseY = spec.organAnchor[1]

  // ── 仙人掌：顶生粉花 + 一圈可后压的尖刺 ─────────────────────────
  if (organ === 'cactus') {
    const flower = new THREE.Group()
    root.add(flower)
    const pTex = track(petalTexture(colors.light, colors.main, colors.dark))
    const pMat = track(flatMat(pTex))
    const pGeo = track(petalShape())
    const petals: THREE.Mesh[] = []
    for (let i = 0; i < 5; i++) {
      const pivot = new THREE.Group()
      pivot.rotation.z = (i / 5) * Math.PI * 2
      const m = new THREE.Mesh(pGeo, pMat)
      m.position.y = 0.022
      m.scale.set(0.075, 0.115, 1)
      m.renderOrder = 8
      pivot.add(m)
      flower.add(pivot)
      petals.push(m)
    }
    const core = new THREE.Mesh(track(new THREE.SphereGeometry(0.036, 16, 12)), track(solidMat('#ffd15c')))
    core.position.z = 0.012
    core.renderOrder = 9
    flower.add(core)

    const spines = new THREE.Group()
    root.add(spines)
    const spineGeo = track(new THREE.ConeGeometry(0.008, 0.085, 4))
    const spineMat = track(solidMat('#f4ffe8'))
    for (let i = 0; i < 12; i++) {
      const pivot = new THREE.Group()
      pivot.rotation.z = (i / 12) * Math.PI * 2 + 0.2
      const m = new THREE.Mesh(spineGeo, spineMat)
      m.position.y = 0.055
      pivot.add(m)
      spines.add(pivot)
    }
    spines.position.z = -0.02

    root.scale.setScalar(1.15)
    return {
      organ: {
        update(pose, time) {
          const open = pose.open
          flower.scale.setScalar(0.6 + 0.42 * open + 0.03 * pose.pulse)
          flower.rotation.z = pose.shake * 0.26 + Math.sin(time * 1.1) * 0.05
          flower.rotation.x = -(1 - open) * 0.45
          for (const m of petals) m.rotation.x = -(1 - open) * 0.9
          core.scale.setScalar(0.85 + 0.25 * pose.glow)
          spines.scale.set(1 + 0.2 * Math.abs(pose.shake), 1 - 0.18 * Math.abs(pose.shake) + 0.08 * pose.lift, 1)
          spines.rotation.z = pose.shake * 0.2
          root.position.y = baseY + pose.lift * 0.022 + Math.sin(time * 1.35) * 0.006
          root.rotation.x = pose.droop * 0.22 - pose.lift * 0.2
        }
      },
      dispose() {
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 向日葵：花盘 + 12 片可张合的金色花瓣 ────────────────────────
  if (organ === 'sunflower') {
    const flower = new THREE.Group()
    root.add(flower)
    const pTex = track(petalTexture(colors.light, colors.main, colors.dark))
    const pMat = track(flatMat(pTex))
    const pGeo = track(petalShape())
    const petals: { pivot: THREE.Group; mesh: THREE.Mesh; base: number }[] = []
    for (let i = 0; i < 12; i++) {
      const pivot = new THREE.Group()
      const base = (i / 12) * Math.PI * 2
      pivot.rotation.z = base
      const mesh = new THREE.Mesh(pGeo, pMat)
      mesh.position.y = 0.078
      mesh.scale.set(0.07, 0.135, 1)
      mesh.rotation.x = -0.08
      mesh.renderOrder = 8
      pivot.add(mesh)
      flower.add(pivot)
      petals.push({ pivot, mesh, base })
    }
    const disk = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.056, 0.056, 0.026, 24)),
      track(solidMat('#8a5625'))
    )
    disk.rotation.x = Math.PI / 2
    disk.position.z = 0.018
    disk.renderOrder = 10
    flower.add(disk)
    const diskInner = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 20)),
      track(solidMat('#ffcf58'))
    )
    diskInner.rotation.x = Math.PI / 2
    diskInner.position.z = 0.028
    diskInner.renderOrder = 11
    flower.add(diskInner)

    root.scale.setScalar(1.12)
    return {
      organ: {
        update(pose, time) {
          const open = pose.open
          for (const p of petals) {
            p.mesh.scale.y = 0.135 * (0.56 + 0.46 * open + 0.05 * Math.abs(pose.shake) + 0.02 * pose.pulse)
            p.mesh.scale.x = 0.07 * (0.82 + 0.18 * open)
            p.mesh.rotation.x = -(1 - open) * 0.95
            p.pivot.rotation.z = p.base + pose.shake * 0.07 * Math.sin(p.base * 2.3 + time * 9)
          }
          flower.rotation.z = pose.shake * 0.16
          flower.rotation.x = -(1 - open) * 0.25
          disk.scale.setScalar(0.9 + 0.12 * pose.glow)
          diskInner.scale.setScalar(0.86 + 0.24 * pose.glow + 0.05 * pose.pulse)
          root.position.y = baseY + pose.lift * 0.03 + Math.sin(time * 1.3) * 0.006
          root.rotation.x = pose.droop * 0.4 - pose.lift * 0.24
        }
      },
      dispose() {
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 四叶草：四片心形叶，无动于衷时纹丝不动 ──────────────────────
  if (organ === 'clover') {
    const leaves = new THREE.Group()
    root.add(leaves)
    const lTex = track(leafTexture(colors.light, colors.main, colors.dark))
    const lMat = track(flatMat(lTex))
    const lGeo = track(leafShape(0.62))
    const items: { pivot: THREE.Group; mesh: THREE.Mesh; base: number }[] = []
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group()
      const base = Math.PI / 4 + (i / 4) * Math.PI * 2
      pivot.rotation.z = base
      const mesh = new THREE.Mesh(lGeo, lMat)
      mesh.position.y = 0.022
      mesh.scale.set(0.13, 0.16, 1)
      mesh.rotation.x = -0.06
      mesh.renderOrder = 8
      pivot.add(mesh)
      leaves.add(pivot)
      items.push({ pivot, mesh, base })
    }
    const stem = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.01, 0.014, 0.11, 8)),
      track(solidMat(colors.dark))
    )
    stem.position.y = -0.055
    root.add(stem)

    root.scale.setScalar(1.08)
    return {
      organ: {
        update(pose, time) {
          const open = pose.open
          const still = 1 - Math.min(1, Math.abs(pose.shake) * 3)
          for (const it of items) {
            it.mesh.scale.y = 0.16 * (0.52 + 0.48 * open + 0.04 * pose.pulse)
            it.mesh.scale.x = 0.13 * (0.72 + 0.28 * open)
            it.mesh.rotation.x = -(1 - open) * 0.95
            it.pivot.rotation.z = it.base + pose.shake * 0.11 + (1 - still) * 0.05 * Math.sin(it.base * 3 + time * 8) * (1 - still)
          }
          leaves.rotation.z = pose.shake * 0.06
          root.position.y = baseY + pose.lift * 0.012 + Math.sin(time * 1.2) * 0.004 * (1 - still * 0.3)
          root.rotation.x = pose.droop * 0.28
        }
      },
      dispose() {
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 草莓：发侧垂下的草莓果 + 五片绿叶萼 ──────────────────────────
  if (organ === 'strawberry') {
    const charm = new THREE.Group()
    root.add(charm)
    const calyx = new THREE.Group()
    charm.add(calyx)
    const lTex = track(leafTexture(colors.light, '#7bbf6a', '#3f7a45'))
    const lMat = track(flatMat(lTex))
    const lGeo = track(leafShape(0.7))
    const leaves: THREE.Mesh[] = []
    for (let i = 0; i < 5; i++) {
      const pivot = new THREE.Group()
      pivot.rotation.z = (i / 5) * Math.PI * 2
      const mesh = new THREE.Mesh(lGeo, lMat)
      mesh.position.y = 0.012
      mesh.scale.set(0.06, 0.075, 1)
      mesh.renderOrder = 9
      pivot.add(mesh)
      calyx.add(pivot)
      leaves.push(mesh)
    }
    const fruit = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.075, 24, 18)),
      track(flatMat(track(strawberryTexture())))
    )
    fruit.scale.set(1, 1.18, 0.86)
    fruit.position.y = -0.09
    fruit.renderOrder = 8
    charm.add(fruit)
    const stem = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.008, 0.01, 0.06, 8)),
      track(solidMat('#4f8a4c'))
    )
    stem.position.y = 0.01
    charm.add(stem)

    // 发侧发饰尺寸：比头饰小一圈，贴在头发侧边而不是盖住整张脸
    root.scale.setScalar(0.72)

    return {
      organ: {
        update(pose, time) {
          charm.position.y = pose.lift * 0.02 + pose.droop * -0.015
          charm.rotation.z = 0.16 + pose.shake * 0.24 + Math.sin(time * 1.2) * 0.03
          charm.rotation.x = Math.sin(time * 1.5) * 0.04
          for (const m of leaves) m.rotation.x = -(1 - pose.open) * 0.8
          calyx.rotation.z = -pose.shake * 0.18
          fruit.scale.set(1 + 0.06 * pose.glow, 1.18 + 0.06 * pose.glow, 0.86 + 0.05 * pose.glow)
          fruit.position.y = -0.09 - pose.droop * 0.012 + 0.008 * Math.sin(time * 2 + pose.shake)
          root.rotation.x = pose.droop * 0.12
        }
      },
      dispose() {
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 豆芽：两片可唰地合拢 / 舒展的嫩芽叶 ───────────────────────────
  if (organ === 'sprout') {
    const lTex = track(leafTexture(colors.light, colors.main, colors.dark))
    const lMat = track(flatMat(lTex))
    const lGeo = track(leafShape(0.58))
    const pivots: THREE.Group[] = []
    const leaves: THREE.Mesh[] = []
    for (let k = 0; k < 2; k++) {
      const pivot = new THREE.Group()
      const m = new THREE.Mesh(lGeo, lMat)
      m.position.y = 0.018
      m.scale.set(0.12, 0.185, 1)
      m.renderOrder = 8
      pivot.add(m)
      root.add(pivot)
      pivots.push(pivot)
      leaves.push(m)
    }
    const stem = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.011, 0.015, 0.075, 8)),
      track(solidMat(colors.dark))
    )
    stem.position.y = -0.015
    root.add(stem)

    return {
      organ: {
        update(pose, time) {
          const open = pose.open
          const spread = 0.08 + 0.78 * open
          const quiver = pose.shake * 0.16
          pivots[0].rotation.z = spread + quiver + Math.sin(time * 1.25) * 0.03
          pivots[1].rotation.z = -spread + quiver - Math.sin(time * 1.25) * 0.03
          for (const m of leaves) {
            m.scale.y = 0.185 * (0.66 + 0.34 * open + 0.03 * pose.pulse)
            m.scale.x = 0.12 * (0.8 + 0.2 * open)
            m.rotation.x = -(1 - open) * 0.5
          }
          stem.scale.y = 1 + 0.12 * open
          root.position.y = baseY + pose.lift * 0.02 + Math.sin(time * 1.3) * 0.005
          root.rotation.x = pose.droop * 0.35 - pose.lift * 0.16
          root.rotation.z = pose.shake * 0.08
        }
      },
      dispose() {
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 绿萝：头顶三片心形叶 + 腕部可伸长的细藤 ───────────────────────
  if (organ === 'ivy') {
    const head = new THREE.Group()
    root.add(head)
    const lTex = track(leafTexture(colors.light, colors.main, colors.dark))
    const lMat = track(flatMat(lTex))
    const lGeo = track(leafShape(0.64))
    const leaves: { pivot: THREE.Group; mesh: THREE.Mesh; base: number }[] = []
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group()
      const base = -0.55 + i * 0.55
      pivot.rotation.z = base + Math.PI / 2
      const mesh = new THREE.Mesh(lGeo, lMat)
      mesh.position.y = 0.02
      mesh.scale.set(0.115, 0.15, 1)
      mesh.renderOrder = 8
      pivot.add(mesh)
      head.add(pivot)
      leaves.push({ pivot, mesh, base: base + Math.PI / 2 })
    }

    // 腕部细藤（挂在共享根上，用模型坐标直接贴住手腕）
    const vine = new THREE.Group()
    vine.position.set(spec.vineAnchor?.[0] ?? 0.185, spec.vineAnchor?.[1] ?? 0.36, spec.vineAnchor?.[2] ?? 0.13)
    sharedRoot.add(vine)
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.055, 0.02, 0.035),
      new THREE.Vector3(0.105, 0.015, 0.07),
      new THREE.Vector3(0.14, 0.07, 0.095),
      new THREE.Vector3(0.115, 0.125, 0.1),
      new THREE.Vector3(0.15, 0.165, 0.08)
    ])
    const vineMesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(curve, 36, 0.012, 6, false)),
      track(solidMat(colors.main))
    )
    vineMesh.renderOrder = 9
    vine.add(vineMesh)
    // 藤上的两片小叶与藤尖心形叶
    const vineLeaves: THREE.Mesh[] = []
    for (const pt of [
      [0.1, 0.02, 0.07],
      [0.12, 0.12, 0.1],
      [0.15, 0.165, 0.08]
    ]) {
      const vl = new THREE.Mesh(lGeo, lMat)
      vl.position.set(pt[0], pt[1], pt[2])
      vl.scale.set(0.075, 0.095, 1)
      vl.rotation.z = -0.65
      vl.renderOrder = 10
      vine.add(vl)
      vineLeaves.push(vl)
    }
    const vineObj = { group: vine, leaves: vineLeaves }

    return {
      organ: {
        update(pose, time) {
          const open = pose.open
          head.rotation.z = pose.shake * 0.12
          for (const it of leaves) {
            it.mesh.scale.y = 0.15 * (0.58 + 0.42 * open + 0.03 * pose.pulse)
            it.mesh.scale.x = 0.115 * (0.76 + 0.24 * open)
            it.mesh.rotation.x = -(1 - open) * 0.85
            it.pivot.rotation.z = it.base + pose.shake * 0.12
          }
          root.position.y = baseY + pose.lift * 0.015 + Math.sin(time * 1.2) * 0.005
          root.rotation.x = pose.droop * 0.3

          const v = pose.vine
          vineObj.group.visible = v > 0.04
          const ext = 0.18 + 0.82 * v
          vineObj.group.scale.set(ext, ext, 1)
          vineObj.group.rotation.z = -0.1 + clampShake(pose) * 0.5 + Math.sin(time * 2.1) * 0.08
          for (let i = 0; i < vineObj.leaves.length; i++) {
            vineObj.leaves[i].rotation.z = -0.65 + Math.sin(time * 2.4 + i * 1.3) * 0.14 * (0.4 + pose.shake)
          }
        }
      },
      dispose() {
        vine.parent?.remove(vine)
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 松树：松果 + 三束松针枝，有零食时一下竖起 ─────────────────────
  if (organ === 'pine') {
    const cone = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.072, 20, 16)),
      track(flatMat(track(pineconeTexture())))
    )
    cone.scale.set(0.95, 1.22, 0.9)
    cone.position.set(0.02, 0.055, 0.005)
    root.add(cone)

    const sprigs: { pivot: THREE.Group; base: number; needles: THREE.Mesh[] }[] = []
    const needleGeo = track(new THREE.ConeGeometry(0.007, 0.11, 4))
    const needleMat = track(solidMat(colors.main))
    const needleLight = track(solidMat(colors.light))
    for (let s = 0; s < 3; s++) {
      const pivot = new THREE.Group()
      const base = -0.85 + s * 0.85
      pivot.rotation.z = base
      const needles: THREE.Mesh[] = []
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(needleGeo, i % 2 === 0 ? needleMat : needleLight)
        m.position.y = 0.055
        m.rotation.z = (i - 2) * 0.3
        pivot.add(m)
        needles.push(m)
      }
      root.add(pivot)
      sprigs.push({ pivot, base, needles })
    }

    return {
      organ: {
        update(pose, time) {
          const open = pose.open
          root.position.y = baseY + pose.lift * 0.032 + Math.sin(time * 1.25) * 0.006
          root.rotation.z = pose.shake * 0.2 + pose.lift * 0.08
          root.rotation.x = pose.droop * 0.45 - pose.lift * 0.3
          cone.scale.set(0.95 + 0.05 * pose.glow, 1.22 + 0.06 * pose.pulse, 0.9)
          for (const sp of sprigs) {
            sp.pivot.rotation.z = sp.base * (0.62 + 0.38 * open) + pose.shake * 0.18
            for (let i = 0; i < sp.needles.length; i++) {
              sp.needles[i].rotation.z = (i - 2) * (0.2 + 0.18 * open) + pose.shake * 0.1 * Math.sin(time * 8 + i)
              sp.needles[i].scale.y = 0.85 + 0.25 * open
            }
          }
          for (const needle of [needleMat, needleLight]) {
            const c = pose.glow > 0.6 ? colors.light : colors.main
            needle.color.set(c)
            needle.emissive.set(c)
          }
        }
      },
      dispose() {
        for (const d of disposables) d.dispose()
      }
    }
  }

  // ── 发光蘑菇：伞盖光晕 + 环绕旋转的发光孢子 ────────────────────────
  const N = 30
  const positions = new Float32Array(N * 3)
  const seed: { a: number; r: number; y: number; sp: number; ph: number }[] = []
  for (let i = 0; i < N; i++) {
    const a = i * 2.399963
    const r = 0.075 + 0.085 * (((i * 37) % 17) / 16)
    seed.push({ a, r, y: 0.04 + 0.075 * Math.sin(i * 1.7), sp: 0.5 + 0.6 * (((i * 11) % 7) / 6), ph: i * 0.7 })
  }
  const sporeGeo = track(new THREE.BufferGeometry())
  sporeGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const sporeMat = track(
    new THREE.PointsMaterial({
      map: track(sporeTexture()),
      color: new THREE.Color(colors.glow),
      size: 0.07,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false
    })
  )
  const spores = new THREE.Points(sporeGeo, sporeMat)
  spores.frustumCulled = false
  root.add(spores)

  const aura = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.15, 20, 14)),
    track(
      new THREE.MeshBasicMaterial({
        color: colors.glow,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      })
    )
  )
  aura.scale.set(1.2, 0.72, 0.9)
  aura.position.y = 0.06
  root.add(aura)

  return {
    organ: {
      update(pose, time) {
        const k = 0.35 + 0.95 * pose.spores
        for (let i = 0; i < N; i++) {
          const sd = seed[i]
          const ang = sd.a + time * sd.sp * (0.35 + 1.0 * pose.spores)
          const rad = sd.r * k
          positions[i * 3] = Math.cos(ang) * rad + pose.shake * 0.02 * Math.sin(time * 3 + i)
          positions[i * 3 + 1] = sd.y * (0.6 + 0.8 * pose.spores) + Math.sin(time * 1.6 + sd.ph) * 0.018 + pose.lift * 0.03
          positions[i * 3 + 2] = Math.sin(ang) * rad * 0.72 + 0.02
        }
        sporeGeo.attributes.position.needsUpdate = true
        sporeMat.opacity = 0.28 + 0.68 * pose.spores
        sporeMat.size = 0.045 + 0.055 * pose.spores
        aura.material.opacity = 0.05 + 0.2 * pose.spores * (0.6 + 0.4 * pose.pulse)
        aura.scale.set(1.12 + 0.28 * pose.spores + 0.05 * pose.pulse, 0.66 + 0.16 * pose.spores, 0.86)
        root.position.y = baseY + pose.lift * 0.03 + Math.sin(time * 1.3) * 0.005
        root.rotation.z = pose.shake * 0.1
        root.rotation.x = pose.droop * 0.24 - pose.lift * 0.2
      }
    },
    dispose() {
      for (const d of disposables) d.dispose()
    }
  }
}

/** 局部小工具：把 -1..1 的抖动收敛到 ±1 */
function clampShake(pose: OrganPose): number {
  return Math.max(-1, Math.min(1, pose.shake))
}

export function createStageRig(petId: PetId, profile: PetProfile): StageRig {
  const spec = RIG_SPECS[petId]
  const root = new THREE.Group()
  root.name = `stage-rig-${petId}`

  // 植物器官骨架：容器定位到器官挂点，内部网格用模型归一化坐标
  const organRoot = new THREE.Group()
  organRoot.name = `organ-${spec.organ}`
  root.add(organRoot)
  const parts = buildOrganRig(petId, organRoot, root, spec)

  // ── 表情层 ────────────────────────────────────────────────────
  const canvas = document.createElement('canvas')
  canvas.width = FACE_CANVAS_W
  canvas.height = FACE_CANVAS_H
  const ctx = canvas.getContext('2d')
  const faceTex = new THREE.CanvasTexture(canvas)
  faceTex.colorSpace = THREE.SRGBColorSpace
  faceTex.anisotropy = 4
  const { width, height } = facePlaneSize(spec)
  // 柱面弯曲的表情层：随脸部曲面包覆，在斜侧光下产生真实明暗过渡，不再像正面纸片
  const faceGeo = new THREE.PlaneGeometry(width, height, 16, 2)
  const fpos = faceGeo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < fpos.count; i++) {
    const xn = fpos.getX(i) / (width * 0.5)
    fpos.setZ(i, -0.032 * xn * xn)
  }
  fpos.needsUpdate = true
  faceGeo.computeVertexNormals()
  // 完全参与立体光照（仅保留极轻自发光让瞳孔不发死），消除贴纸感
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    emissiveMap: faceTex,
    emissive: new THREE.Color(0x1c1c1c),
    emissiveIntensity: 0.08,
    roughness: 0.86,
    metalness: 0,
    transparent: true,
    // 参与真实深度遮挡：模型转到侧/背面时表情不会像贴纸一样穿透浮在最前
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  })
  const faceMesh = new THREE.Mesh(faceGeo, faceMat)
  faceMesh.name = 'face-layer'
  faceMesh.position.set(spec.face.x, spec.face.y, spec.face.z)
  faceMesh.renderOrder = 60
  faceMesh.frustumCulled = false
  root.add(faceMesh)

  let lastDraw = -1
  let lastKind: ReactionKind | null | undefined = undefined
  let lastP = -1

  return {
    root,
    update(pose, kind, p, time, prof, faceVisible) {
      faceMesh.visible = faceVisible
      if (faceVisible && ctx) {
        // 性能：反应表演时按进度/时间节流重绘（~25fps）；待机只低频刷新用于眨眼
        const active = kind !== null
        const due =
          lastKind !== kind ||
          lastDraw < 0 ||
          (active ? Math.abs(p - lastP) > 0.02 || time - lastDraw > 0.05 : time - lastDraw > 0.22)
        if (due) {
          drawFaceRig(ctx, kind, p, time, prof)
          faceTex.needsUpdate = true
          lastDraw = time
          lastKind = kind
          lastP = p
        }
      }
      parts.organ.update(pose, time)
    },
    dispose() {
      parts.dispose()
      faceGeo.dispose()
      faceMat.dispose()
      faceTex.dispose()
    }
  }
}
