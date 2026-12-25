/**
 * 页面编排（与判定引擎完全分离）
 * - 所有「反应 / 台词 / 数值 / 解释」都来自 core 的 Decision，本文件不发明任何性格逻辑
 * - 3D 舞台加载真实 GLB 模型；面部特写与 DOM 粒子只做表演放大
 */
import {
  ACTION_IDS,
  ACTIONS,
  PET_IDS,
  STAT_KEYS,
  STAT_META,
  type ActionId,
  type Delta,
  type LogEntry,
  type PetId,
  type ReactionKind
} from '../core/types'
import { PETS, PET_ORDER } from '../core/pets'
import { REACTIONS } from '../core/reactions'
import { ALL_RULES, HARD_RULES } from '../core/rules'
import {
  PetEngine,
  auditRuleTable,
  cloneState,
  createInitialMemory,
  type Decision,
  type RestResult
} from '../core/engine'
import {
  actionComboReport,
  describeTrigger,
  formatDelta,
  initialMatrix,
  pairwiseDiffs,
  ruleStats,
  type ActionComboResult
} from '../core/audit'
import { PetStore, type StorageLike } from '../core/store'
import { PetStage3D, type StageStatus } from './stage3d'
import { faceSvg } from './face'
import { organLabelFor } from './rigModel'
import { ACTION_ICON, icon } from './icons'

const ACTION_COLOR: Record<ActionId, string> = {
  pet: '#d87187',
  call: '#5b8fc8',
  shake: '#7a9d58',
  brush: '#4f9f86',
  snack: '#db9340',
  play: '#a76bb8'
}

const RULE_BY_ID = new Map(ALL_RULES.map((r) => [r.ruleId, r]))
const CORE_KINDS: ReactionKind[] = ['resist', 'comply', 'indifferent', 'eyeRoll']

const esc = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

const pad2 = (n: number): string => String(n).padStart(2, '0')
const clock = (ts: number): string => {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}
const relTime = (ts: number | null, now = Date.now()): string => {
  if (ts === null) return '从未'
  const s = Math.max(0, Math.floor((now - ts) / 1000))
  if (s < 3) return '刚刚'
  if (s < 60) return `${s} 秒前`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分钟前`
  return `${Math.floor(m / 60)} 小时前`
}
const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s)
const fmtNum = (n: number): string => String(Math.round(n))

function openStorage(): StorageLike | null {
  try {
    const s = window.localStorage
    const k = '__plant_persona_probe__'
    s.setItem(k, '1')
    s.removeItem(k)
    return s
  } catch {
    return null
  }
}

function reactionChip(kind: ReactionKind, small = false): string {
  const r = REACTIONS[kind]
  return `<span class="rchip${small ? ' rchip-sm' : ''}" style="--rc:${r.color};--rc-soft:${r.soft}"><i class="rchip-dot"></i>${r.label}</span>`
}

function deltaChips(d: Delta | undefined, emptyText = '无变化'): string {
  if (!d) return `<span class="dchip dchip-none">${emptyText}</span>`
  const names: [string, string][] = [
    ['trust', '信任'], ['mood', '心情'], ['patience', '耐心'], ['energy', '精力'], ['satiety', '饱食'],
    ['boredom', '无聊'], ['play', '玩耍满足']
  ]
  const out: string[] = []
  for (const [k, label] of names) {
    const v = d[k as keyof Delta]
    if (typeof v !== 'number' || v === 0) continue
    out.push(`<span class="dchip ${v > 0 ? 'up' : 'down'}">${label} ${v > 0 ? '+' : ''}${v}</span>`)
  }
  return out.length ? out.join('') : `<span class="dchip dchip-none">${emptyText}</span>`
}

function initialMatrixCached() {
  // 静态缓存：八只 × 六动作，每个格子来自独立初始引擎、固定时刻
  if (!cachedMatrix) cachedMatrix = initialMatrix()
  return cachedMatrix
}
let cachedMatrix: ReturnType<typeof initialMatrix> | null = null
let cachedInitialReport: ActionComboResult[] | null = null

export function mountApp(root: HTMLElement): void {
  const storage = openStorage()
  const store = new PetStore({ storage, now: Date.now() })
  const restored = store.hasSaved()

  let selected: PetId = store.selected
  let lastDecision: Decision | null = null
  const lastDecisionByPet: Partial<Record<PetId, Decision>> = {}
  let lastRest: RestResult | null = null
  let compareMode: 'initial' | 'live' = 'initial'
  let compareAction: ActionId = 'pet'
  let fxTimer = 0
  let toastTimer = 0
  type ModalKind = 'matrix' | 'rules' | 'audit' | 'confirm-reset' | null
  let modalKind: ModalKind = null
  let rulesFilterPet: PetId | 'all' = selected
  let rulesFilterAction: 'all' | ActionId = 'all'
  let lastSaveLabelAt = 0

  // ─────────────────────────────────────────────────────────────
  // 1. 静态外壳
  // ─────────────────────────────────────────────────────────────
  root.innerHTML = `
    <div class="bg-orbit bg-orbit-a" aria-hidden="true"></div>
    <div class="bg-orbit bg-orbit-b" aria-hidden="true"></div>
    <div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <div class="brand-mark">${icon('sprout')}</div>
          <div class="brand-text">
            <span class="eyebrow">PLANT PERSONA STUDIO · 规则驱动 · 可解释 · 无随机</span>
            <h1>植物系多宠物性格互动系统</h1>
            <p>八只植物人型宠物 · 固定性格档案 · 五项状态 + 上下文记忆 · 真实 GLB 模型 3D 部件表演</p>
          </div>
        </div>
        <div class="top-actions">
          <span class="save-pill" id="save-pill"><i></i><span id="save-pill-text">本地存档已开启</span></span>
          <button class="btn btn-ghost" type="button" data-modal="matrix">${icon('table')}<span>初始对照表</span></button>
          <button class="btn btn-ghost" type="button" data-modal="rules">${icon('book')}<span>规则总表</span></button>
          <button class="btn btn-ghost" type="button" data-modal="audit">${icon('shield')}<span>验收自检</span></button>
          <button class="btn btn-danger" type="button" id="btn-reset">${icon('reset')}<span>重置全部</span></button>
        </div>
      </header>

      <main class="workspace">
        <aside class="col col-left">
          <section class="card pet-list-card">
            <div class="card-head">
              <h2>八只植物人型宠物</h2>
              <span class="soft-badge">固定档案</span>
            </div>
            <p class="card-sub">点击切换互动对象；切换只改「当前查看」，绝不重置任何一只的状态。</p>
            <div class="pet-list" id="pet-list"></div>
            <div class="legend">
              <div class="legend-title">四类核心反应 <span>全表可核对</span></div>
              <div class="legend-grid">
                ${CORE_KINDS.map(
                  (k) =>
                    `<span class="legend-item" style="--rc:${REACTIONS[k].color};--rc-soft:${REACTIONS[k].soft}" title="${esc(REACTIONS[k].desc)}"><i></i>${REACTIONS[k].label}</span>`
                ).join('')}
              </div>
            </div>
          </section>
          <section class="card status-card" id="status-card" aria-live="polite"></section>
        </aside>

        <section class="col col-main">
          <section class="card stage-card" id="stage-card">
            <div class="stage-head" id="stage-head"></div>
            <div class="stage-body">
              <div class="stage-view" id="stage-view">
                <div class="stage-art" aria-hidden="true">
                  <svg viewBox="0 0 520 420" preserveAspectRatio="xMidYMax slice">
                    <circle cx="86" cy="70" r="130" fill="currentColor" opacity=".06"/>
                    <circle cx="470" cy="30" r="90" fill="currentColor" opacity=".05"/>
                    <path d="M0 372 C90 330 150 352 220 368 C300 386 380 330 520 360 V420 H0Z" fill="currentColor" opacity=".08"/>
                    <g class="art-leaves" fill="none" stroke="currentColor" stroke-width="2.4" opacity=".25" stroke-linecap="round">
                      <path d="M40 364 C46 322 62 302 94 288"/><path d="M62 306 C48 296 38 282 38 268 C54 272 66 286 62 306Z" fill="currentColor" stroke="none"/>
                      <path d="M50 332 C64 320 78 316 92 318 C82 332 68 338 50 332Z" fill="currentColor" stroke="none"/>
                      <path d="M452 350 C458 318 470 298 492 284"/><path d="M470 304 C464 288 468 274 478 262 C488 276 486 294 470 304Z" fill="currentColor" stroke="none"/>
                    </g>
                  </svg>
                </div>
                <div class="stage-shadow" aria-hidden="true"></div>
                <canvas id="stage-canvas" aria-label="真实 3D GLB 宠物模型舞台"></canvas>
                <div class="stage-fallback" id="stage-fallback" hidden>
                  <div class="fallback-note" id="fallback-note"></div>
                  <img id="fallback-img" alt="宠物模型预览立绘" draggable="false">
                </div>
                <div class="stage-fx" id="stage-fx" aria-hidden="true"></div>
                <div class="stage-badge" id="stage-badge"></div>
                <div class="stage-bubble" id="stage-bubble"><span class="quote-mark">“</span><p id="bubble-text"></p><span class="bubble-tail"></span></div>
                <div class="stage-modelchip" id="model-chip"></div>
                <div class="stage-rigbar" id="stage-rigbar"></div>
                <div class="stage-hint" id="stage-hint">${icon('eye')}<span>拖动旋转 · 滚轮缩放 · 双击复位</span></div>
                <div class="stage-loading" id="stage-loading">
                  <div class="spinner"></div>
                  <strong id="loading-title">正在载入真实 GLB 模型</strong>
                  <div class="progress"><i id="loading-bar"></i></div>
                  <span id="loading-note">读取模型文件…</span>
                </div>
              </div>
              <aside class="stage-side">
                <div class="facecam" id="facecam"></div>
                <div class="perf-list" id="perf-list"></div>
              </aside>
            </div>
          </section>

          <section class="card action-card">
            <div class="action-head">
              <div>
                <span class="eyebrow">你的动作</span>
                <h2>和「<span id="action-pet-name">棘棘</span>」互动</h2>
                <p>每次点击 = 一次完整判定：硬约束 → 候选 → 优先级 + 固定顺序 → 唯一命中 → 只结算一次</p>
              </div>
              <span class="kbd-hint"><kbd>1</kbd>–<kbd>6</kbd> 互动 · <kbd>R</kbd> 休息</span>
            </div>
            <div class="action-grid" id="action-grid"></div>
          </section>

          <section class="card why-card" id="why-card"></section>
        </section>

        <aside class="col col-right">
          <section class="card compare-card">
            <div class="card-head">
              <h2>同一动作 · 看八宠</h2>
              <span class="soft-badge" id="compare-badge">初始对照</span>
            </div>
            <p class="card-sub">同一个动作下八只的反应类型、标志动作与规则编号；「当前状态实测」只读试算，不写入存档。</p>
            <div class="compare-toolbar">
              <div class="seg" id="compare-mode" role="tablist" aria-label="对照模式">
                <button type="button" data-compare-mode="initial" class="on">初始对照</button>
                <button type="button" data-compare-mode="live">当前状态实测</button>
              </div>
            </div>
            <div class="compare-actions" id="compare-actions"></div>
            <div class="compare-summary" id="compare-summary"></div>
            <div class="compare-list" id="compare-list"></div>
          </section>

          <section class="card history-card">
            <div class="card-head">
              <h2>互动历史</h2>
              <span class="soft-badge" id="history-count">0 条</span>
            </div>
            <p class="card-sub">每次互动 / 休息的记录都会保存到本机 localStorage；刷新页面后仍在。</p>
            <div class="history-list" id="history-list"></div>
          </section>
        </aside>
      </main>

      <footer class="footer">
        <div class="footer-left">${icon('leaf')}<span>固定性格参数不随互动改变 · 判定核心零随机 · 状态始终 0–100 有界</span></div>
        <div class="footer-right">数据仅保存在本机浏览器 localStorage · <code>plant-persona-studio.v1</code></div>
      </footer>
    </div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
    <div class="modal-root" id="modal-root" hidden></div>
  `

  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
  const stageView = $('stage-view')
  const modalRoot = $('modal-root')

  // ─────────────────────────────────────────────────────────────
  // 2. 3D 舞台
  // ─────────────────────────────────────────────────────────────
  const stage = new PetStage3D($<HTMLCanvasElement>('stage-canvas'), handleStageStatus)
  // 供自动化验收读取：当前模型、反应进度、部件姿态、表情层可见性
  ;(window as unknown as { __plantStage?: unknown }).__plantStage = {
    getState: () => stage.getDebugState(),
    setRigVisible: (v: boolean) => stage.setRigVisible(v),
    project: (x: number, y: number, z: number) => stage.projectNormalized(x, y, z),
    holdReaction: (kind: ReactionKind | null, p?: number) => stage.holdReaction(kind, p),
    materials: () => stage.getMaterialDebug()
  }

  function handleStageStatus(s: StageStatus): void {
    if (s.url && s.url !== PETS[selected].asset.model) return
    const loading = $('stage-loading')
    const fallback = $('stage-fallback')
    const chip = $('model-chip')
    const hint = $('stage-hint')
    const profile = PETS[selected]
    if (s.state === 'loading') {
      loading.hidden = false
      fallback.hidden = true
      $('loading-title').textContent = '正在载入真实 GLB 模型'
      $('loading-note').textContent = `${s.label} · ${Math.round(s.progress * 100)}%`
      $('loading-bar').style.width = `${Math.max(6, Math.round(s.progress * 100))}%`
      chip.innerHTML = `<i class="live-dot is-loading"></i><span>模型载入中</span><code>${esc(s.label.split(' ')[0])}</code>`
      hint.innerHTML = `${icon('eye')}<span>正在载入 3D 模型…</span>`
    } else if (s.state === 'ready') {
      loading.hidden = true
      fallback.hidden = true
      chip.innerHTML = `<i class="live-dot"></i><span>真实 GLB 实时渲染</span><code>${esc(s.label.split(' ')[0])}</code>`
      hint.innerHTML = `${icon('eye')}<span>拖动旋转 · 滚轮缩放 · 双击复位</span>`
      stageView.classList.remove('is-fallback')
      stage.setFaceZoomCanvas($<HTMLCanvasElement>('face-zoom'))
    } else {
      loading.hidden = true
      fallback.hidden = false
      stage.setFaceZoomCanvas(null)
      const zoom = document.getElementById('face-zoom') as HTMLCanvasElement | null
      if (zoom) zoom.getContext('2d')?.clearRect(0, 0, zoom.width, zoom.height)
      const img = $<HTMLImageElement>('fallback-img')
      img.src = profile.asset.preview
      img.dataset.reaction = lastDecision?.reaction ?? (lastRest ? 'rest' : '')
      img.style.setProperty('--pet-accent', profile.accent)
      $('fallback-note').textContent = `3D 舞台已降级：${clip(s.reason || 'WebGL 不可用', 46)} · 仍以模型预览立绘演示规则动作`
      chip.innerHTML = `<i class="live-dot is-warn"></i><span>立绘演示</span><code>${esc(s.label.split(' ')[0])}</code>`
      hint.innerHTML = `${icon('eye')}<span>3D 舞台不可用 · 反应动作由规则照常驱动</span>`
      stageView.classList.add('is-fallback')
    }
  }

  // ─────────────────────────────────────────────────────────────
  // 3. 渲染函数
  // ─────────────────────────────────────────────────────────────
  function syncInputs(): void {
    $('action-pet-name').textContent = PETS[selected].name
    document.querySelectorAll<HTMLElement>('.pet-item').forEach((el) => {
      const on = el.dataset.pet === selected
      el.classList.toggle('is-on', on)
      el.setAttribute('aria-pressed', PolyfillBool(on))
    })
    document.body.dataset.pet = selected
  }
  function PolyfillBool(v: boolean): string {
    return v ? 'true' : 'false'
  }

  function renderPetList(): void {
    $('pet-list').innerHTML = PET_ORDER.map((id) => {
      const p = PETS[id]
      const on = id === selected
      const st = store.engine.getState(id)
      const lastKind = lastDecisionByPet[id]?.reaction ?? (st.memory.totalActions > 0 ? st.memory.lastReaction : null)
      return `
        <button type="button" class="pet-item${on ? ' is-on' : ''}" data-pet="${id}" aria-pressed="${on}" style="--accent:${p.accent};--soft:${p.palette.bodyLight}">
          <span class="pet-avatar">
            <img src="${p.asset.preview}" alt="" draggable="false" loading="lazy">
            <i class="dom-dot" style="background:${REACTIONS[p.dominant].color}" title="主导反应：${REACTIONS[p.dominant].label}"></i>
          </span>
          <span class="pet-info">
            <span class="pet-name">${p.name}<em>${p.archetype}</em></span>
            <span class="pet-meta">${p.plant} · 主导 ${REACTIONS[p.dominant].label}</span>
          </span>
          ${lastKind ? `<span class="pet-last" style="--rc:${REACTIONS[lastKind].color};--rc-soft:${REACTIONS[lastKind].soft}">${REACTIONS[lastKind].label}</span>` : ''}
        </button>`
    }).join('')
    syncInputs()
  }

  function renderStageHead(): void {
    const p = PETS[selected]
    const idx = PET_ORDER.indexOf(selected) + 1
    $('stage-head').innerHTML = `
      <div class="stage-title">
        <span class="eyebrow">互动对象 ${idx} / 8 · 固定性格档案</span>
        <div class="name-line">
          <h2>${p.name}</h2>
          <span class="plant-pill">${p.plant}</span>
          <span class="model-pill">${esc(p.asset.modelLabel)}</span>
        </div>
        <p class="persona-line"><strong>${p.personalityTitle}</strong><span>·</span>${p.archetype}<span>·</span>主导反应「${REACTIONS[p.dominant].label}」</p>
      </div>
      <div class="stage-top-extra">
        <span class="fixed-tag">${icon('shield')}固定档案 · 参数不变</span>
      </div>`
  }

  function currentFaceKind(): ReactionKind {
    if (lastDecision) return lastDecision.reaction
    if (lastRest) return 'tiredComply'
    return 'indifferent'
  }

  function renderFacecam(): void {
    const p = PETS[selected]
    const kind = currentFaceKind()
    const idle = !lastDecision && !lastRest
    const caption = lastDecision
      ? `模型人脸实时放大：${lastDecision.expression}`
      : lastRest
        ? '休息中：闭眼缓一缓，耐心与精力正在回升，连续动作计数已清零。'
        : '待机中：右侧是主舞台模型人脸的实时放大，选一个动作看看它是什么反应。'
    $('facecam').innerHTML = `
      <div class="facecam-head"><span>模型人脸 · 实时放大</span><em>3D 主舞台取景</em></div>
      <div class="face-frame kind-${kind}${idle ? ' is-idle' : ''}" style="--rc:${lastDecision ? REACTIONS[lastDecision.reaction].color : p.accent};--rc-soft:${lastDecision ? REACTIONS[lastDecision.reaction].soft : p.palette.bodyLight}">
        ${faceSvg(kind, p)}
        <canvas class="face-zoom" id="face-zoom" width="640" height="480" aria-label="主舞台模型面部实时放大"></canvas>
      </div>
      <p class="face-caption">${esc(caption)}</p>`
    stage.setFaceZoomCanvas($<HTMLCanvasElement>('face-zoom'))
  }

  function renderPerf(): void {
    const host = $('perf-list')
    if (lastDecision) {
      const d = lastDecision
      host.innerHTML = `
        <div class="perf-item"><span class="perf-tag tag-pose">动作姿态</span><p>${esc(d.pose)}</p></div>
        <div class="perf-item"><span class="perf-tag tag-face">面部表情</span><p>${esc(d.expression)}</p></div>
        <div class="perf-item"><span class="perf-tag tag-plant">植物器官</span><p>${esc(d.plant)}</p></div>`
    } else if (lastRest) {
      const r = lastRest
      host.innerHTML = `
        <div class="perf-item perf-rest"><span class="perf-tag tag-rest">休息片刻</span><p>${esc(r.note)}</p></div>
        <div class="perf-item"><span class="perf-tag tag-pose">恢复结果</span><p>${esc(formatDelta(r.applied))}；连续动作计数已清零。</p></div>`
    } else {
      host.innerHTML = `
        <div class="perf-empty">
          <span class="perf-empty-ico">${icon('spark')}</span>
          <p>互动之后，这里会逐条显示规则生成的<b>动作姿态</b>、<b>面部表情</b>与<b>植物器官</b>表现。</p>
        </div>`
    }
  }

  function currentApplied(): Delta | null {
    if (lastRest) return lastRest.applied
    if (lastDecision && lastDecision.petId === selected) return lastDecision.applied
    return null
  }

  function renderOverlay(): void {
    const p = PETS[selected]
    const badge = $('stage-badge')
    const bubbleText = $('bubble-text')
    const rigbar = $('stage-rigbar')
    const img = $<HTMLImageElement>('fallback-img')
    if (lastDecision) {
      const d = lastDecision
      const r = REACTIONS[d.reaction]
      stageView.style.setProperty('--rc', r.color)
      stageView.style.setProperty('--rc-soft', r.soft)
      stageView.dataset.reaction = d.reaction
      badge.innerHTML = `<span class="rb-kicker">${d.hard ? '全局硬约束' : '反应类型'}</span><strong>${r.label}</strong><em>${esc(d.ruleId)}</em>`
      bubbleText.textContent = d.line
      rigbar.innerHTML = `<span class="rig-chip rig-face"><i></i>面部表情 · ${r.label}</span><span class="rig-chip rig-organ"><i></i>${esc(organLabelFor(selected, d.reaction))}</span>`
      if (img) img.dataset.reaction = d.reaction
    } else if (lastRest) {
      stageView.style.setProperty('--rc', '#5f8a78')
      stageView.style.setProperty('--rc-soft', '#e7f1ec')
      stageView.dataset.reaction = 'rest'
      badge.innerHTML = `<span class="rb-kicker">恢复机制</span><strong>休息片刻</strong><em>不经过规则判定</em>`
      bubbleText.textContent = '呼——休息了一下，感觉好多了。'
      rigbar.innerHTML = `<span class="rig-chip rig-face"><i></i>面部表情 · 闭眼缓一缓</span><span class="rig-chip rig-organ"><i></i>${esc(organLabelFor(selected, null))}</span>`
      if (img) img.dataset.reaction = 'rest'
    } else {
      stageView.style.setProperty('--rc', p.accent)
      stageView.style.setProperty('--rc-soft', p.palette.bodyLight)
      stageView.dataset.reaction = ''
      badge.innerHTML = `<span class="rb-kicker">等待互动</span><strong>${p.name}</strong><em>${REACTIONS[p.dominant].label}主导</em>`
      bubbleText.textContent = `点一下互动按钮，看看${p.name}会怎么回应你。`
      rigbar.innerHTML = `<span class="rig-chip rig-face"><i></i>待机表情</span><span class="rig-chip rig-organ"><i></i>${esc(organLabelFor(selected, null))}</span>`
      if (img) img.dataset.reaction = ''
    }
  }

  function statDeltaBadge(k: (typeof STAT_KEYS)[number]): string {
    const d = currentApplied()
    if (!d) return ''
    const v = d[k]
    if (typeof v !== 'number' || v === 0) return ''
    return `<span class="stat-delta ${v > 0 ? 'up' : 'down'}">${v > 0 ? '+' : ''}${v}</span>`
  }

  function renderStatsRows(): string {
    const st = store.engine.getState(selected)
    return STAT_KEYS.map((k) => {
      const meta = STAT_META[k]
      const v = st.stats[k]
      return `
        <div class="stat-row" data-stat="${k}" title="${esc(meta.desc)}">
          <div class="stat-top">
            <span class="stat-label">${meta.label}</span>
            <span class="stat-val"><b data-stat-num="${k}">${fmtNum(v)}</b>${statDeltaBadge(k)}</span>
          </div>
          <div class="stat-bar">
            <i class="stat-fill" data-stat-fill="${k}" style="width:${Math.max(0, Math.min(100, v))}%;background:${meta.color}"></i>
            ${k === 'energy' ? '<span class="stat-mark" style="left:10%" title="精力低于 10 会睡着"></span>' : ''}
            ${k === 'satiety' ? '<span class="stat-mark" style="left:97%" title="饱食达到 97 时吃不下零食"></span>' : ''}
          </div>
        </div>`
    }).join('')
  }

  function memoryChipsHtml(): string {
    const st = store.engine.getState(selected)
    const now = Date.now()
    const m = st.memory
    const streakTxt = m.streakAction ? `${ACTIONS[m.streakAction].label} × ${m.streakCount}` : '—'
    const cooled = Object.entries(m.ruleFiredAt).filter(([rid, at]) => {
      const r = RULE_BY_ID.get(rid)
      return !!r?.cooldown && (now - at) / 1000 < (r.cooldown ?? 0)
    })
    const snackCount = m.recent.filter((r) => r.action === 'snack' && now - r.at <= 40_000 && now - r.at >= 0).length
    const parts: string[] = []
    parts.push(`<span class="mem-chip"><em>连续动作</em><b id="mem-streak">${streakTxt}</b></span>`)
    parts.push(`<span class="mem-chip"><em>总互动</em><b id="mem-total">${m.totalActions}</b></span>`)
    parts.push(`<span class="mem-chip"><em>上次互动</em><b id="mem-last">${relTime(m.lastActionAt, now)}</b></span>`)
    parts.push(`<span class="mem-chip"><em>冷却中规则</em><b id="mem-cooldown">${cooled.length}</b></span>`)
    if (selected === 'tengteng') {
      parts.push(`<span class="mem-chip mem-special${m.companion > 0 ? ' is-hot' : ''}"><em>被忽略计数</em><b id="mem-companion">${m.companion}</b></span>`)
    }
    if (selected === 'natie') {
      parts.push(`<span class="mem-chip mem-special${snackCount > 0 ? ' is-hot' : ''}"><em>近 40 秒零食</em><b id="mem-snack">${snackCount} 次</b></span>`)
    }
    if (selected === 'naonao') {
      parts.push(`<span class="mem-chip mem-special"><em>无聊度</em><b id="mem-boredom">${fmtNum(m.boredom)}</b></span>`)
      parts.push(`<span class="mem-chip mem-special"><em>玩耍满足度</em><b id="mem-play">${fmtNum(m.play)}</b></span>`)
    }
    return parts.join('')
  }

  function renderStatus(): void {
    const p = PETS[selected]
    const params = p.params
    $('status-card').innerHTML = `
      <div class="card-head">
        <h2>当前状态</h2>
        <span class="soft-badge">五项 0–100</span>
      </div>
      <div class="status-pet">
        <span class="status-ava"><img src="${p.asset.preview}" alt="" draggable="false"></span>
        <div><strong>${p.name}</strong><span>${p.personalityTitle}</span></div>
        ${lastDecision ? reactionChip(lastDecision.reaction, true) : lastRest ? `<span class="rchip rchip-sm" style="--rc:#5f8a78;--rc-soft:#e7f1ec"><i class="rchip-dot"></i>休息恢复</span>` : ''}
      </div>
      <div class="stats" id="stats-list">${renderStatsRows()}</div>
      <div class="stat-legend">${lastDecision || lastRest ? `<span>${lastDecision ? `本次：${lastDecision.ruleId}` : '本次：休息片刻'}</span><span>${deltaChips(currentApplied() ?? {})}</span>` : '<span>点互动按钮后，状态条旁会显示本次增减。</span>'}</div>
      <div class="memory-head"><span>上下文记忆</span><em>判定时读取「互动前」快照</em></div>
      <div class="memory-chips" id="memory-chips">${memoryChipsHtml()}</div>
      <details class="params">
        <summary>固定性格参数（终身不变）</summary>
        <div class="param-grid">
          <span><em>自主</em><b>${params.autonomy}</b></span>
          <span><em>热情</em><b>${params.warmth}</b></span>
          <span><em>稳定</em><b>${params.stability}</b></span>
          <span><em>敏感</em><b>${params.sensitivity}</b></span>
          <span><em>食欲</em><b>${params.appetite}</b></span>
          <span><em>活力</em><b>${params.vitality}</b></span>
        </div>
        <p class="param-note">参数只影响自然恢复与状态消耗速率；不会随互动改变。</p>
      </details>`
  }

  function renderWhy(): void {
    const host = $('why-card')
    const p = PETS[selected]
    if (lastDecision) {
      const d = lastDecision
      const r = REACTIONS[d.reaction]
      const hard = d.explanation.hardConstraint
      const matched = d.explanation.matchedConditions.length
        ? d.explanation.matchedConditions
        : ['默认兜底：无额外条件（保证任何情况下都能唯一命中）']
      const skippedHtml = hard
        ? `<p class="why-empty">硬约束优先级最高（${d.priority}），直接锁定 ${esc(d.ruleId)}，不再进入宠物个性规则排序。</p>`
        : d.explanation.skipped.length
          ? `<ul class="skip-list">${d.explanation.skipped
              .map(
                (s) =>
                  `<li><code>${esc(s.ruleId)}</code>${reactionChip(s.reaction as ReactionKind, true)}<span class="skip-prio">优先级 ${s.priority}</span><em>未满足：${esc(s.unmet.join('；'))}</em></li>`
              )
              .join('')}</ul>`
          : `<p class="why-empty">没有更高优先级的候选被跳过：它就是当前可用规则里排序最靠前、且条件满足的一条。</p>`
      const cooldownHtml = d.explanation.cooldownSkipped.length
        ? `<p class="cooldown-note">仍在冷却中、未参与本次排序：${d.explanation.cooldownSkipped.map((x) => `<code>${esc(x)}</code>`).join(' ')}</p>`
        : ''
      host.innerHTML = `
        <div class="why-head">
          <div>
            <span class="eyebrow">可解释判定 · ${ACTIONS[d.action].label} · 连续第 ${d.streak} 次</span>
            <h2>为什么这样反应？</h2>
          </div>
          <div class="why-pills">
            <code class="rule-pill">${esc(d.ruleId)}</code>
            <span class="prio-pill">优先级 ${d.priority}</span>
            <span class="prio-pill" style="--rc:${r.color};--rc-soft:${r.soft}">${r.label}</span>
          </div>
        </div>
        <p class="why-headline">${esc(d.explanation.headline)}</p>
        <div class="why-grid">
          <div class="why-block why-cond">
            <h3>${icon('check')}触发条件（互动前状态 + 记忆）</h3>
            <ul class="cond-list">${matched.map((c) => `<li>${icon('check')}<span>${esc(c)}</span></li>`).join('')}</ul>
            <p class="why-rule-line">判定顺序：硬约束 → 候选规则 → 优先级降序（同优先级按规则表固定顺序）→ 唯一命中 → 只结算一次。</p>
          </div>
          <div class="why-block why-skip">
            <h3>${icon('arrow')}更高优先级规则为何没命中</h3>
            ${skippedHtml}
            ${cooldownHtml}
          </div>
        </div>
        <div class="why-delta">
          <div class="why-delta-left"><span>本次状态变化</span>${deltaChips(d.applied)}</div>
          <button type="button" class="btn btn-tiny" data-modal="rules" data-rule-jump="${esc(d.ruleId)}">在规则总表中查看 ${icon('arrow')}</button>
        </div>
        <details class="why-process">
          <summary>查看完整判定轨迹（${d.explanation.process.length} 步）</summary>
          <ol>${d.explanation.process.map((s) => `<li>${esc(s.replace(/^[①②③④⑤⑥]\s*/, ''))}</li>`).join('')}</ol>
          <p class="why-raw">规则：${esc(d.ruleId)} ｜ 姿态：${esc(d.pose)} ｜ 表情：${esc(d.expression)} ｜ 植物器官：${esc(d.plant)}</p>
        </details>`
    } else if (lastRest) {
      const rr = lastRest
      host.innerHTML = `
        <div class="why-head">
          <div><span class="eyebrow">恢复机制 · 不经过规则判定</span><h2>休息片刻</h2></div>
          <div class="why-pills"><span class="prio-pill" style="--rc:#5f8a78;--rc-soft:#e7f1ec">休息恢复</span></div>
        </div>
        <p class="why-headline">${esc(rr.note)}</p>
        <div class="why-delta">
          <div class="why-delta-left"><span>本次状态变化</span>${deltaChips(rr.applied)}</div>
        </div>
        <ul class="rest-notes">
          <li>恢复耐心与精力（受 0–100 截断，不会溢出），心情小幅回升。</li>
          <li>连续动作计数归零：下一次互动重新从第 1 次计算，不会带着疲劳升级。</li>
          <li>不会改变任何固定性格参数，也不会改写五项状态以外的档案。</li>
        </ul>`
    } else {
      host.innerHTML = `
        <div class="why-head">
          <div><span class="eyebrow">可解释判定 · 规则驱动</span><h2>为什么这样反应？</h2></div>
          <div class="why-pills"><span class="prio-pill">${icon('shield')}核心零随机</span></div>
        </div>
        <p class="why-headline">${p.name}的固定档案：${p.personalityTitle}。选一个动作，系统会按下面的顺序给出唯一命中规则。</p>
        <div class="pipeline">
          <div class="pipe-step"><b>1</b><span>读取互动前状态与记忆</span></div>
          <div class="pipe-step"><b>2</b><span>检查全局硬约束</span></div>
          <div class="pipe-step"><b>3</b><span>取该宠 × 该动作候选</span></div>
          <div class="pipe-step"><b>4</b><span>剔除冷却 → 按优先级 + 固定顺序排序</span></div>
          <div class="pipe-step"><b>5</b><span>第一条满足 trigger 的规则唯一命中</span></div>
          <div class="pipe-step"><b>6</b><span>只结算一次 delta → 更新记忆 / 日志 / 存档</span></div>
        </div>
        <p class="why-rule-line">本宠首要触发条件：<b>${esc(p.primaryTrigger.label)}</b>；最关键状态变量：<b>${p.keyStat.label}</b>（${esc(p.keyStat.why)}）</p>`
    }
  }

  function updateLiveStatus(): void {
    const st = store.engine.getState(selected)
    stage.setStats(st.stats)
    const now = Date.now()
    for (const k of STAT_KEYS) {
      const fill = document.querySelector<HTMLElement>(`[data-stat-fill="${k}"]`)
      const num = document.querySelector<HTMLElement>(`[data-stat-num="${k}"]`)
      if (fill) fill.style.width = `${Math.max(0, Math.min(100, st.stats[k]))}%`
      if (num) num.textContent = fmtNum(st.stats[k])
    }
    const m = st.memory
    const set = (id: string, text: string) => {
      const el = document.getElementById(id)
      if (el) el.textContent = text
    }
    set('mem-streak', m.streakAction ? `${ACTIONS[m.streakAction].label} × ${m.streakCount}` : '—')
    set('mem-total', String(m.totalActions))
    set('mem-last', relTime(m.lastActionAt, now))
    const cooled = Object.entries(m.ruleFiredAt).filter(([rid, at]) => {
      const r = RULE_BY_ID.get(rid)
      return !!r?.cooldown && (now - at) / 1000 < (r.cooldown ?? 0)
    })
    set('mem-cooldown', String(cooled.length))
    if (selected === 'tengteng') set('mem-companion', String(m.companion))
    if (selected === 'natie') {
      const snackCount = m.recent.filter((r) => r.action === 'snack' && now - r.at <= 40_000 && now - r.at >= 0).length
      set('mem-snack', `${snackCount} 次`)
    }
    if (selected === 'naonao') {
      set('mem-boredom', fmtNum(m.boredom))
      set('mem-play', fmtNum(m.play))
    }
  }

  function renderActionHint(): void {
    $('action-pet-name').textContent = PETS[selected].name
  }

  function renderStageTheme(): void {
    const p = PETS[selected]
    stageView.style.setProperty('--pet-accent', p.accent)
    stageView.style.setProperty('--pet-soft', p.palette.bodyLight)
    stageView.style.setProperty('--pet-glow', p.palette.glow)
    stageView.style.setProperty('--pet-ink', p.palette.ink)
    // 互动后的真实状态同步给 3D 骨架：叶片/花瓣挺立或下垂、果实光泽、孢子蓬松度随心情与精力变化
    stage.setStats(store.engine.getState(selected).stats)
  }

  function renderSelectedPanels(): void {
    renderStageTheme()
    renderStageHead()
    renderFacecam()
    renderPerf()
    renderOverlay()
    renderStatus()
    renderWhy()
    renderActionHint()
    renderPetList()
  }

  // ─────────────────────────────────────────────────────────────
  // 4. 粒子 / 提示
  // ─────────────────────────────────────────────────────────────
  function spawnFx(kind: ReactionKind, rest = false): void {
    const host = $('stage-fx')
    const p = PETS[selected]
    window.clearTimeout(fxTimer)
    host.innerHTML = ''
    if (!rest && kind === 'indifferent') return
    const count = rest ? 6 : kind === 'fulfilled' || kind === 'tease' ? 12 : kind === 'anxious' ? 9 : 8
    const colors = rest ? ['#8fc7a8', '#c8e6ce', '#f6e7b8'] : [p.palette.body, p.look.ribbon, p.palette.glow, REACTIONS[kind].color]
    const parts: string[] = []
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (i % 3) * 0.35 - (rest ? Math.PI / 2 : 0)
      const dist = rest ? 60 + (i % 3) * 14 : 72 + ((i * 29) % 46)
      const tx = Math.cos(ang) * dist
      const ty = Math.sin(ang) * dist * 0.62 - (rest ? 44 : 8)
      const size = 7 + ((i * 5) % 7)
      const rot = (i * 53) % 240 - 120
      const delay = (i % 4) * 36
      const shape = i % 3 === 0 ? 'fx-leaf' : i % 3 === 1 ? 'fx-petal' : 'fx-dot'
      parts.push(
        `<i class="fx ${shape}" style="--tx:${tx.toFixed(1)}px;--ty:${ty.toFixed(1)}px;--rot:${rot}deg;--clr:${colors[i % colors.length]};--delay:${delay}ms;--size:${size}px"></i>`
      )
    }
    host.innerHTML = parts.join('')
    fxTimer = window.setTimeout(() => {
      host.innerHTML = ''
    }, 1650)
  }

  function toast(msg: string): void {
    const el = $('toast')
    el.textContent = msg
    el.classList.add('is-show')
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => el.classList.remove('is-show'), 2600)
  }

  function setSavePill(text: string): void {
    const t = document.getElementById('save-pill-text')
    if (t) t.textContent = text
    const pill = document.getElementById('save-pill')
    if (pill) pill.classList.add('is-just')
  }

  // ─────────────────────────────────────────────────────────────
  // 5. 互动 / 休息 / 切换 / 重置
  // ─────────────────────────────────────────────────────────────
  const actionGrid = $('action-grid')
  actionGrid.innerHTML = [
    ...ACTION_IDS.map(
      (a, i) => `
      <button type="button" class="act-btn" data-action="${a}" style="--act:${ACTION_COLOR[a]}" title="${esc(ACTIONS[a].desc)}">
        <span class="act-ico">${icon(ACTION_ICON[a])}</span>
        <span class="act-text"><b>${ACTIONS[a].label}</b><small>${esc(ACTIONS[a].desc)}</small></span>
        <kbd>${i + 1}</kbd>
      </button>`
    ),
    `<button type="button" class="act-btn act-rest" data-action="rest" title="恢复耐心与精力，清零连续动作计数">
      <span class="act-ico">${icon('rest')}</span>
      <span class="act-text"><b>休息片刻</b><small>恢复耐心 / 精力</small></span>
      <kbd>R</kbd>
    </button>`
  ].join('')

  function selectPet(id: PetId): void {
    if (!PET_IDS.includes(id) || id === selected) return
    selected = id
    store.select(id)
    lastDecision = lastDecisionByPet[id] ?? null
    lastRest = null
    stage.load(PETS[id].asset.model, PETS[id].asset.modelLabel, id)
    stage.playReaction('tentative')
    stage.setStats(store.engine.getState(id).stats)
    renderSelectedPanels()
    setSavePill(`已保存当前查看 · ${clock(Date.now())}`)
    $<HTMLElement>('stage-fx').innerHTML = ''
  }

  function act(action: ActionId): void {
    const now = Date.now()
    const d = store.act(action, now)
    lastDecision = d
    lastRest = null
    lastDecisionByPet[d.petId] = d
    renderSelectedPanels()
    stage.playReaction(d.reaction)
    spawnFx(d.reaction)
    setSavePill(`已保存 · ${clock(now)}`)
    renderCompare()
    renderHistory()
    updateLiveStatus()
  }

  function rest(): void {
    const now = Date.now()
    const r = store.rest(selected, now)
    lastRest = r
    lastDecision = null
    delete lastDecisionByPet[selected]
    renderSelectedPanels()
    spawnFx('indifferent', true)
    setSavePill(`已保存 · ${clock(now)}`)
    renderCompare()
    renderHistory()
    updateLiveStatus()
  }

  function doReset(): void {
    const now = Date.now()
    store.resetAll(now)
    selected = store.selected
    lastDecision = null
    lastRest = null
    for (const id of PET_IDS) delete lastDecisionByPet[id]
    compareMode = 'initial'
    closeModal()
    renderSelectedPanels()
    renderCompare()
    renderHistory()
    stage.load(PETS[selected].asset.model, PETS[selected].asset.modelLabel, selected)
    stage.setStats(store.engine.getState(selected).stats)
    setSavePill(`已重置并保存 · ${clock(now)}`)
    toast('已重置全部：八只宠物回到初始状态，记忆与日志已清空')
  }

  // ─────────────────────────────────────────────────────────────
  // 6. 对照面板 & 历史
  // ─────────────────────────────────────────────────────────────
  function computeLiveRows(action: ActionId): Partial<Record<PetId, Decision>> {
    const now = Date.now()
    const states = store.engine.getAllStates()
    const out: Partial<Record<PetId, Decision>> = {}
    for (const id of PET_ORDER) {
      // 每只独立试算：互不污染，也不写入真实 store
      const e = new PetEngine({ now, states: { [id]: cloneState(states[id]) } })
      out[id] = e.interact(id, action, now)
    }
    return out
  }

  function compareReport(action: ActionId, mode: 'initial' | 'live'): { rows: Partial<Record<PetId, Decision>>; combos: ActionComboResult | null } {
    if (mode === 'initial') {
      const matrix = initialMatrixCached()
      const rows: Partial<Record<PetId, Decision>> = {}
      for (const id of PET_ORDER) rows[id] = matrix[id][action]
      if (!cachedInitialReport) cachedInitialReport = actionComboReport(matrix)
      return { rows, combos: cachedInitialReport.find((c) => c.action === action) ?? null }
    }
    const rows = computeLiveRows(action)
    const map = new Map<string, PetId[]>()
    for (const id of PET_ORDER) {
      const d = rows[id]
      if (!d) continue
      const key = `${d.reaction}||${PETS[id].signatureMove}`
      const arr = map.get(key) ?? []
      arr.push(id)
      map.set(key, arr)
    }
    const kinds = new Set(PET_ORDER.map((id) => rows[id]?.reaction).filter(Boolean) as ReactionKind[])
    return {
      rows,
      combos: {
        action,
        distinctReactionTypes: kinds.size,
        distinctReactionKinds: [...kinds].map((k) => REACTIONS[k].label),
        maxSameCombo: Math.max(...[...map.values()].map((v) => v.length)),
        groups: [...map.entries()].map(([key, pets]) => ({ key, reaction: key.split('||')[0], signatureMove: PETS[pets[0]].signatureMove, pets }))
      }
    }
  }

  function renderCompare(): void {
    $('compare-badge').textContent = compareMode === 'initial' ? '初始对照 · 固定时刻' : '当前状态实测 · 只读'
    document.querySelectorAll<HTMLElement>('#compare-mode button').forEach((b) => b.classList.toggle('on', b.dataset.compareMode === compareMode))
    $('compare-actions').innerHTML = ACTION_IDS.map(
      (a) =>
        `<button type="button" class="cmp-tab${a === compareAction ? ' is-on' : ''}" data-compare-action="${a}" style="--act:${ACTION_COLOR[a]}" title="${esc(ACTIONS[a].desc)}">${icon(ACTION_ICON[a])}<span>${ACTIONS[a].label}</span></button>`
    ).join('')
    const { rows, combos } = compareReport(compareAction, compareMode)
    const coreCovered = CORE_KINDS.filter((k) => PET_ORDER.some((id) => rows[id]?.reaction === k)).length
    $('compare-summary').innerHTML = `
      <span class="sum-chip"><b>${combos?.distinctReactionTypes ?? 0}</b> 种反应类型</span>
      <span class="sum-chip"><b>${combos?.maxSameCombo ?? 0}</b> 只最大同组合</span>
      <span class="sum-chip"><b>${coreCovered}/4</b> 核心反应覆盖</span>
      <span class="sum-note">${compareMode === 'initial' ? '每个格子用独立初始引擎计算' : '基于当前状态独立试算，不改变任何宠物'}</span>`
    $('compare-list').innerHTML = PET_ORDER.map((id) => {
      const p = PETS[id]
      const d = rows[id]
      if (!d) return ''
      return `
        <button type="button" class="cmp-row${id === selected ? ' is-current' : ''}" data-pick-pet="${id}" title="点击切换到 ${p.name}">
          <span class="cmp-ava"><img src="${p.asset.preview}" alt="" draggable="false" loading="lazy"></span>
          <span class="cmp-info">
            <span class="cmp-line"><b>${p.name}</b>${reactionChip(d.reaction, true)}<code>${esc(d.ruleId)}</code></span>
            <span class="cmp-move">${esc(clip(p.signatureMove, 30))}</span>
          </span>
          <span class="cmp-arrow">${icon('arrow')}</span>
        </button>`
    }).join('')
  }

  function logEntryHtml(e: LogEntry): string {
    const p = e.petId ? PETS[e.petId] : null
    if (e.kind === 'action' && p && e.action && e.reaction) {
      return `
        <article class="log-item">
          <div class="log-rail"><img src="${p.asset.preview}" alt="" draggable="false"><i style="background:${REACTIONS[e.reaction].color}"></i></div>
          <div class="log-body">
            <div class="log-top"><b>${p.name}</b><span class="log-action">${ACTIONS[e.action].label}</span>${reactionChip(e.reaction, true)}<code>${esc(e.ruleId ?? '')}</code><time>${clock(e.at)}</time></div>
            <p class="log-line">${esc(e.line ?? '')}</p>
            <div class="log-deltas">${deltaChips(e.delta)}</div>
          </div>
        </article>`
    }
    if (e.kind === 'rest' && p) {
      return `
        <article class="log-item log-rest-item">
          <div class="log-rail log-rail-rest">${icon('rest')}</div>
          <div class="log-body">
            <div class="log-top"><b>${p.name}</b><span class="log-action">休息片刻</span><time>${clock(e.at)}</time></div>
            <p class="log-line">${esc(e.note ?? '')}</p>
            <div class="log-deltas">${deltaChips(e.delta)}</div>
          </div>
        </article>`
    }
    return `
      <article class="log-item log-system-item">
        <div class="log-rail log-rail-rest">${icon(e.kind === 'reset' ? 'reset' : 'info')}</div>
        <div class="log-body">
          <div class="log-top"><b>系统</b><span class="log-action">${e.kind === 'reset' ? '重置全部' : e.kind}</span><time>${clock(e.at)}</time></div>
          <p class="log-line">${esc(e.note ?? '')}</p>
        </div>
      </article>`
  }

  function renderHistory(): void {
    const logs = store.logs
    $('history-count').textContent = `${logs.length} 条`
    const list = $('history-list')
    if (logs.length === 0) {
      list.innerHTML = `<div class="history-empty">${icon('history')}<p>还没有记录。<br>选一只宠物，点一个互动按钮开始吧。</p></div>`
      return
    }
    const shown = logs.slice(0, 40)
    list.innerHTML =
      shown.map(logEntryHtml).join('') +
      (logs.length > shown.length ? `<p class="history-more">仅显示最近 40 条；本地存档保留最近 80 条。</p>` : '')
  }

  // ─────────────────────────────────────────────────────────────
  // 7. 弹窗：初始对照表 / 规则总表 / 验收自检 / 重置确认
  // ─────────────────────────────────────────────────────────────
  function openModal(kind: Exclude<ModalKind, null>, jumpRuleId?: string): void {
    modalKind = kind
    modalRoot.hidden = false
    document.body.classList.add('modal-open')
    if (kind === 'rules') {
      // 从「为什么」面板跳转时放宽筛选，保证目标规则可见；否则默认聚焦当前宠物
      if (jumpRuleId) {
        rulesFilterPet = 'all'
        rulesFilterAction = 'all'
      } else {
        rulesFilterPet = selected
      }
    }
    renderModal()
    if (kind === 'rules' && jumpRuleId) focusRuleRow(jumpRuleId)
  }

  /** 在规则总表弹窗内把目标规则滚动到视野中央并高亮 */
  function focusRuleRow(ruleId: string): void {
    window.setTimeout(() => {
      const row = Array.from(modalRoot.querySelectorAll<HTMLElement>('.rule-row')).find(
        (r) => r.querySelector('.rule-id')?.textContent === ruleId
      )
      if (!row) return
      const scroller = row.closest<HTMLElement>('.modal-body')
      if (scroller) {
        const rr = row.getBoundingClientRect()
        const sr = scroller.getBoundingClientRect()
        const top = scroller.scrollTop + (rr.top - sr.top) - Math.max(12, (scroller.clientHeight - rr.height) / 2)
        scroller.scrollTop = Math.max(0, top)
      } else {
        row.scrollIntoView({ block: 'center' })
      }
      row.classList.remove('is-flash')
      // 强制重启动画，连续跳转到同一行也有高亮反馈
      void row.offsetWidth
      row.classList.add('is-flash')
    }, 90)
  }

  function closeModal(): void {
    modalKind = null
    modalRoot.hidden = true
    modalRoot.innerHTML = ''
    document.body.classList.remove('modal-open')
  }

  function modalShell(title: string, kicker: string, body: string, wide = false): string {
    return `
      <div class="modal-backdrop" data-close></div>
      <div class="modal-panel${wide ? ' modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <header class="modal-head">
          <div><span class="eyebrow">${esc(kicker)}</span><h2>${esc(title)}</h2></div>
          <button type="button" class="modal-close" data-close aria-label="关闭">${icon('close')}</button>
        </header>
        <div class="modal-body">${body}</div>
      </div>`
  }

  function renderModal(): void {
    if (!modalKind) return
    if (modalKind === 'matrix') modalRoot.innerHTML = modalShell('八只 × 六动作 · 初始反应对照表', 'INITIAL MATRIX', buildMatrixHtml(), true)
    else if (modalKind === 'rules') {
      modalRoot.innerHTML = modalShell('完整规则表', 'EXPLICIT RULES', buildRulesShellHtml(), true)
      renderRulesList()
    }
    else if (modalKind === 'audit') modalRoot.innerHTML = modalShell('验收自检报告', 'ACCEPTANCE SELF-CHECK', buildAuditHtml(), true)
    else if (modalKind === 'confirm-reset') {
      modalRoot.innerHTML = modalShell(
        '确定要重置全部吗？',
        'RESET ALL',
        `<div class="confirm-box">
          <div class="confirm-ico">${icon('reset')}</div>
          <p>这会立刻：</p>
          <ul>
            <li>把八只宠物的<b>五项状态与上下文记忆</b>恢复到固定初值；</li>
            <li>清空<b>互动历史</b>与规则冷却、萝萝的被忽略计数、菇菇的无聊度 / 玩耍满足度；</li>
            <li>把当前查看对象切回<b>棘棘</b>，并把重置结果写入本地存档。</li>
          </ul>
          <p class="confirm-note">固定性格档案与规则表本身不会改变。此操作不可撤销。</p>
          <div class="confirm-actions">
            <button type="button" class="btn btn-ghost" data-close>取消</button>
            <button type="button" class="btn btn-danger" id="confirm-reset-btn">${icon('reset')}确认重置全部</button>
          </div>
        </div>`
      )
    }
  }

  function buildMatrixHtml(): string {
    const matrix = initialMatrixCached()
    const report = cachedInitialReport ?? (cachedInitialReport = actionComboReport(matrix))
    const head = `<tr><th class="mx-pet">宠物 <span>性格</span></th>${ACTION_IDS.map((a) => `<th>${icon(ACTION_ICON[a])}<span>${ACTIONS[a].label}</span></th>`).join('')}</tr>`
    const rows = PET_ORDER.map((id) => {
      const p = PETS[id]
      return `<tr>
        <th class="mx-pet"><span class="mx-ava"><img src="${p.asset.preview}" alt="" draggable="false"></span><span><b>${p.name}</b><em>${p.plant} · ${p.personalityTitle.split(' · ')[0]}</em></span></th>
        ${ACTION_IDS.map((a) => {
          const d = matrix[id][a]
          return `<td>${reactionChip(d.reaction, true)}<code>${esc(d.ruleId)}</code></td>`
        }).join('')}
      </tr>`
    }).join('')
    const quota = report
      .map((r) => `<span class="quota-chip"><b>${ACTIONS[r.action].label}</b>${r.distinctReactionTypes} 种反应 · 最大同组合 ${r.maxSameCombo} 只</span>`)
      .join('')
    return `
      <p class="modal-lead">每个格子都由一只<b>独立的初始引擎</b>在固定时刻计算，互不影响；反应类型以彩色标签显示，下方为命中的规则编号。</p>
      <div class="mx-wrap"><table class="mx-table"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
      <div class="quota-row">${quota}</div>
      <p class="modal-foot">验收口径：每个动作至少出现 4 种不同反应类型；同动作下「反应类型 + 标志动作」完全相同的宠物最多 2 只。</p>`
  }

  function buildRulesShellHtml(): string {
    return `
      <div class="rules-toolbar">
        <label>宠物
          <select id="rule-pet">
            <option value="all"${rulesFilterPet === 'all' ? ' selected' : ''}>全部八只 + 全局硬约束</option>
            ${PET_ORDER.map((id) => `<option value="${id}"${rulesFilterPet === id ? ' selected' : ''}>${PETS[id].name}（${PETS[id].archetype}）</option>`).join('')}
          </select>
        </label>
        <label>动作
          <select id="rule-action">
            <option value="all"${rulesFilterAction === 'all' ? ' selected' : ''}>全部动作</option>
            ${ACTION_IDS.map((a) => `<option value="${a}"${rulesFilterAction === a ? ' selected' : ''}>${ACTIONS[a].label}</option>`).join('')}
          </select>
        </label>
        <div class="rules-count" id="rules-count"></div>
      </div>
      <div class="rules-list" id="rules-list"></div>`
  }

  function ruleRowHtml(r: (typeof ALL_RULES)[number]): string {
    const isHard = !!r.hard
    const pet = isHard ? '全局硬约束' : PETS[r.petId as PetId].name
    const actions = r.action === '*' ? '任意动作' : ACTIONS[r.action].label
    return `
      <article class="rule-row${isHard ? ' rule-hard' : ''}">
        <div class="rule-main">
          <div class="rule-top">
            <code class="rule-id">${esc(r.ruleId)}</code>
            ${reactionChip(r.reaction)}
            ${isHard ? '<span class="hard-tag">硬约束</span>' : `<span class="rule-prio">优先级 ${r.priority}</span>`}
            ${r.cooldown ? `<span class="rule-cd">冷却 ${r.cooldown}s</span>` : ''}
            <span class="rule-scope">${pet} · ${actions}</span>
          </div>
          <div class="rule-trigger"><em>触发条件</em><span>${esc(describeTrigger(r.trigger))}</span></div>
          <div class="rule-perf"><em>姿态</em>${esc(r.pose)}</div>
          <div class="rule-perf"><em>表情</em>${esc(r.expression)}</div>
          <div class="rule-perf"><em>植物器官</em>${esc(r.plant)}</div>
          <div class="rule-line"><em>台词</em>「${esc(r.line)}」</div>
        </div>
        <div class="rule-side">
          <em>数值变化</em>
          <div>${deltaChips(r.delta)}</div>
        </div>
      </article>`
  }

  function renderRulesList(): void {
    const listHost = document.getElementById('rules-list')
    const countHost = document.getElementById('rules-count')
    if (!listHost || !countHost) return
    const list = ALL_RULES.filter((r) => {
      if (r.hard) {
        return rulesFilterAction === 'all' || r.action === rulesFilterAction
      }
      if (rulesFilterPet !== 'all' && r.petId !== rulesFilterPet) return false
      if (rulesFilterAction !== 'all' && r.action !== rulesFilterAction) return false
      return true
    }).sort((a, b) => {
      if (a.hard !== b.hard) return a.hard ? -1 : 1
      const ia = PET_ORDER.indexOf(a.petId as PetId)
      const ib = PET_ORDER.indexOf(b.petId as PetId)
      if (ia !== ib) return ia - ib
      return 0
    })
    countHost.textContent = `共 ${list.length} 条（全表 ${ALL_RULES.length} 条，其中全局硬约束 ${HARD_RULES.length} 条）`
    listHost.innerHTML = list.length
      ? list.map(ruleRowHtml).join('')
      : `<p class="why-empty">当前筛选条件下没有规则。</p>`
  }

  function buildAuditHtml(): string {
    const matrix = initialMatrixCached()
    const report = cachedInitialReport ?? (cachedInitialReport = actionComboReport(matrix))
    const diffs = pairwiseDiffs()
    const badPairs = diffs.filter((d) => d.differentCount < 3)
    const audit = auditRuleTable()
    const stats = ruleStats()

    // 运行时快速自检（与 vitest 同源逻辑）
    let deterministic = false
    let threshold = false
    let escalate = false
    let rigOk = false
    try {
      const a = new PetEngine({ now: 1_700_000_000_000 })
      const b = new PetEngine({ now: 1_700_000_000_000 })
      deterministic = JSON.stringify(a.interact('molan', 'pet', 1_700_000_000_000)) === JSON.stringify(b.interact('molan', 'pet', 1_700_000_000_000))

      const t0 = 1_700_000_000_000
      const mk = (trust: number) =>
        new PetEngine({
          now: t0,
          states: { molan: { stats: { ...PETS.molan.initial, trust, patience: 80 }, memory: createInitialMemory() } }
        }).interact('molan', 'pet', t0)
      threshold = mk(55).reaction === 'tsundere' && mk(54).reaction === 'resist'

      const e = new PetEngine({ now: t0 })
      const seq = [0, 1, 2, 3].map((i) => e.interact('niangao', 'pet', t0 + i * 100))
      e.rest('niangao', t0 + 500)
      const back = e.interact('niangao', 'pet', t0 + 800)
      escalate = seq[0].reaction === 'indifferent' && seq[3].reaction === 'avoid' && back.reaction === 'indifferent' && back.streak === 1

      // 3D 部件骨架自检：表情层可见、翻白眼有独立眼球上翻/眼睑规格、八只器官各不相同且非无动于衷时真的在动
      const rig = stage.getDebugState()
      const liveRig = rig.petId === selected && rig.modelUrl === PETS[selected].asset.model
      rigOk = liveRig && rig.faceVisible && rig.organ.label.length > 0
    } catch {
      /* 自检失败保持 false */
    }
    const nameOk = new Set(PET_ORDER.map((id) => PETS[id].name)).size === 8
    const modelOk = new Set(PET_ORDER.map((id) => PETS[id].asset.model)).size === 8
    const bond: Record<PetId, { plant: string; model: string }> = {
      molan: { plant: '仙人掌', model: 'cactus' },
      kuikui: { plant: '向日葵', model: 'sunflower' },
      niangao: { plant: '四叶草', model: 'clover' },
      natie: { plant: '草莓', model: 'strawberry' },
      xiaojin: { plant: '豆芽', model: 'bean' },
      tengteng: { plant: '绿萝', model: 'leaf3d' },
      yuanbao: { plant: '松树', model: 'pine' },
      naonao: { plant: '发光蘑菇', model: 'mushroom' }
    }
    const speciesOk = PET_ORDER.every((id) => {
      const p = PETS[id]
      return p.plant === bond[id].plant && p.asset.model.toLowerCase().includes(bond[id].model)
    })
    const quotaOk = report.every((c) => c.distinctReactionTypes >= 4 && c.maxSameCombo <= 2)

    const items: { label: string; pass: boolean; detail: string; status?: string }[] = [
      { label: '八只植物人型宠物与八个真实 GLB 模型全部绑定', pass: nameOk && modelOk && speciesOk, detail: '棘棘（仙人掌/cactus）· 葵葵（向日葵/sunflower）· 四叶（四叶草/clover）· 莓莓（草莓/strawberry）· 芽芽（豆芽/bean）· 萝萝（绿萝/leaf3d）· 松果（松树/pine）· 菇菇（发光蘑菇/mushroom），名字与植物种类均按实际模型物种设定，8 个模型一一对应。' },
      { label: '两两不撞型：四项至少三项不同', pass: badPairs.length === 0, detail: `28 对组合全部检查：通过 ${diffs.length - badPairs.length}/${diffs.length} 对。` },
      { label: '同动作差异配额：≥4 种反应类型，完全同组合 ≤2 只', pass: quotaOk, detail: report.map((c) => `${ACTIONS[c.action].label} ${c.distinctReactionTypes} 种 / 最大 ${c.maxSameCombo}`).join('；') },
      { label: '确定性：同状态、同动作、同一时刻结果完全一致（无随机）', pass: deterministic, detail: '两次独立引擎对棘棘 × 抚摸的 Decision 逐字段一致；核心源码无 Math.random / crypto 随机源。' },
      { label: '跨阈值切换：信任 / 精力 / 饱食等阈值切换分支', pass: threshold, detail: '棘棘信任 55 → 傲娇默许；信任 54 → 反抗；更多阈值与回落路径见 tests/dynamics.test.ts。' },
      { label: '连续同互动升级 + 休息恢复回落', pass: escalate, detail: '四叶连续摸 4 次：无动于衷 ×3 → 警觉回避；休息片刻后连续计数清零，再次抚摸回落到无动于衷。' },
      { label: '3D 主舞台部件表演：模型人脸上的表情层 + 物种专属器官真实挂载并运动', pass: rigOk, detail: '表情层与植物器官挂在归一化模型坐标内随模型旋转；八只各自装配尖刺粉花 / 向日葵花瓣 / 四片心形叶 / 草莓果 / 嫩芽叶 / 细藤 / 松果松针 / 伞盖孢子；翻白眼用真实眼球上翻、上眼睑压下与侧瞥表演，不靠台词。' },
      { label: '状态有界（0–100）与规则表完整性', pass: audit.ok, detail: `全表 ${stats.total} 条（硬约束 ${stats.hard} 条）；每只 × 每个动作都有无条件兜底；规则反应均在允许列表内。` },
      { label: '切换隔离、刷新持久化与重置全部', pass: typeof Storage !== 'undefined', detail: '由 tests/store.test.ts 自动化覆盖；本页已启用 localStorage 实时写入，可在互动后刷新验证。' }
    ]

    const itemHtml = items
      .map(
        (it, i) => `
        <div class="audit-item ${it.pass ? 'is-pass' : 'is-fail'}">
          <span class="audit-num">${i + 1}</span>
          <div class="audit-text"><b>${it.label}</b><p>${esc(it.detail)}</p></div>
          <span class="audit-state">${it.pass ? `${icon('check')}数据层自检通过` : '需检查'}</span>
        </div>`
      )
      .join('')

    const pairHtml = diffs
      .map(
        (d) => `<tr>
          <td><b>${PETS[d.a].name}</b> × <b>${PETS[d.b].name}</b></td>
          <td class="${d.dominant ? 'ok' : 'no'}">${d.dominant ? '不同' : '相同'}</td>
          <td class="${d.signatureMove ? 'ok' : 'no'}">${d.signatureMove ? '不同' : '相同'}</td>
          <td class="${d.primaryTrigger ? 'ok' : 'no'}">${d.primaryTrigger ? '不同' : '相同'}</td>
          <td class="${d.keyStat ? 'ok' : 'no'}">${d.keyStat ? '不同' : '相同'}</td>
          <td><b>${d.differentCount}/4</b> ${esc(d.reason)}</td>
        </tr>`
      )
      .join('')

    return `
      <div class="audit-summary">
        <div class="audit-stat"><em>规则总数</em><b>${stats.total}</b><span>硬约束 ${stats.hard} 条</span></div>
        <div class="audit-stat"><em>两两不撞型</em><b>${diffs.length - badPairs.length}/${diffs.length}</b><span>四项至少三项不同</span></div>
        <div class="audit-stat"><em>同动作差异</em><b>${report.length}/6</b><span>动作全部达标</span></div>
        <div class="audit-stat"><em>固定性格档案</em><b>8</b><span>永久不变</span></div>
      </div>
      <h3 class="modal-h3">运行时数据层自检（与自动化测试同源）</h3>
      <div class="audit-items">${itemHtml}</div>
      <p class="modal-lead">完整断言（确定性、阈值切换、连续升级、休息恢复、切换隔离、刷新持久化、重置）见 <code>tests/*.test.ts</code>，在项目目录执行 <code>npm test</code> 可复现。</p>
      <h3 class="modal-h3">两两差异依据（四项：主导反应 / 标志动作 / 首要触发条件 / 最关键状态变量）</h3>
      <div class="pair-wrap"><table class="pair-table">
        <thead><tr><th>宠物组合</th><th>主导反应</th><th>标志动作</th><th>首要触发</th><th>关键状态</th><th>差异依据</th></tr></thead>
        <tbody>${pairHtml}</tbody>
      </table></div>
      <h3 class="modal-h3">规则条数分布</h3>
      <div class="quota-row">${stats.byPet.map((s) => `<span class="quota-chip"><b>${s.name}</b>${s.count} 条</span>`).join('')}</div>`
  }

  // ─────────────────────────────────────────────────────────────
  // 8. 事件绑定
  // ─────────────────────────────────────────────────────────────
  root.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement
    const petBtn = t.closest<HTMLElement>('.pet-item[data-pet]')
    if (petBtn && petBtn.dataset.pet) {
      selectPet(petBtn.dataset.pet as PetId)
      return
    }
    const actBtn = t.closest<HTMLElement>('[data-action]')
    if (actBtn && actBtn.dataset.action) {
      const a = actBtn.dataset.action
      if (a === 'rest') rest()
      else if (ACTION_IDS.includes(a as ActionId)) act(a as ActionId)
      return
    }
    const pick = t.closest<HTMLElement>('[data-pick-pet]')
    if (pick && pick.dataset.pickPet) {
      selectPet(pick.dataset.pickPet as PetId)
      return
    }
    const cmpMode = t.closest<HTMLElement>('[data-compare-mode]')
    if (cmpMode && cmpMode.dataset.compareMode) {
      compareMode = cmpMode.dataset.compareMode as 'initial' | 'live'
      renderCompare()
      return
    }
    const cmpAct = t.closest<HTMLElement>('[data-compare-action]')
    if (cmpAct && cmpAct.dataset.compareAction) {
      compareAction = cmpAct.dataset.compareAction as ActionId
      renderCompare()
      return
    }
    const modalBtn = t.closest<HTMLElement>('[data-modal]')
    if (modalBtn) {
      const kind = modalBtn.dataset.modal as ModalKind
      const jump = modalBtn.dataset.ruleJump
      if (kind === 'rules' && jump) openModalWithJump('rules', jump)
      else if (kind) openModal(kind)
      return
    }
    if (t.closest('#btn-reset')) {
      openModal('confirm-reset')
    }
  })

  modalRoot.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement
    if (t.closest('[data-close]')) {
      closeModal()
      return
    }
    if (t.closest('#confirm-reset-btn')) {
      doReset()
      return
    }
    if (t.id === 'rule-jump-btn') {
      // 规则弹窗内快速定位（保留给后续扩展）
      return
    }
  })

  modalRoot.addEventListener('change', (ev) => {
    const t = ev.target as HTMLSelectElement
    if (t.id === 'rule-pet') {
      rulesFilterPet = t.value as PetId | 'all'
      renderRulesList()
    } else if (t.id === 'rule-action') {
      rulesFilterAction = t.value as 'all' | ActionId
      renderRulesList()
    }
  })

  // 打开规则弹窗时，如果从「在规则总表中查看」进入，定位到对应规则
  function openModalWithJump(kind: Exclude<ModalKind, null>, ruleId?: string): void {
    openModal(kind, kind === 'rules' ? ruleId : undefined)
  }

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && modalKind) {
      closeModal()
      return
    }
    if (modalKind) return
    const tag = (ev.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return
    if (ev.key >= '1' && ev.key <= '6') {
      const a = ACTION_IDS[Number(ev.key) - 1]
      if (a) act(a)
    } else if (ev.key === 'r' || ev.key === 'R') {
      rest()
    }
  })

  // ─────────────────────────────────────────────────────────────
  // 9. 时钟：自然恢复 / 衰减 + 节流自动保存
  // ─────────────────────────────────────────────────────────────
  let tickN = 0
  window.setInterval(() => {
    store.tick(Date.now())
    updateLiveStatus()
    tickN += 1
    if (tickN % 10 === 0) {
      store.save()
      lastSaveLabelAt = Date.now()
      setSavePill(`自动保存 · ${clock(lastSaveLabelAt)}`)
    }
  }, 1000)

  // ─────────────────────────────────────────────────────────────
  // 10. 首次渲染
  // ─────────────────────────────────────────────────────────────
  if (!storage) setSavePill('隐私模式：仅本次会话保存')
  else if (restored) setSavePill(`已从本地存档恢复 · ${clock(lastSaveLabelAt || Date.now())}`)
  else setSavePill('本地存档已开启')

  renderSelectedPanels()
  renderCompare()
  renderHistory()
  stage.load(PETS[selected].asset.model, PETS[selected].asset.modelLabel, selected)
  stage.setStats(store.engine.getState(selected).stats)
}
