<script setup lang="ts">
/**
 * 主窗口「宠物 · 性格」面板
 *  - 与花园 / 单宠 / 桌面漫游共用同一份植物系性格规则引擎（快照聚合同步 + 判定详情广播）
 *  - 展示八只固定档案的五项状态、主导反应与最近互动记录
 *  - 每次互动后展示「判定详情」：规则编号 / 反应类型 / 姿态 / 表情 / 植物器官 / 台词 / 状态前后变化 / 为什么
 *  - 右栏三视图：互动记录 · 同一动作看八宠 · 八只 × 六动作 初始反应对照表
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { PETS } from '../pet/plant/core/pets'
import { REACTIONS } from '../pet/plant/core/reactions'
import { PetEngine, auditRuleTable, createInitialMemory, type Decision } from '../pet/plant/core/engine'
import { actionComboReport, initialMatrix as buildInitialMatrix, pairwiseDiffs, ruleStats } from '../pet/plant/core/audit'
import { FACE_LAYERS, ORGAN_NAMES, RIG_SPECS } from '../pet/plant/rigModel'
import {
  ACTIONS,
  ACTION_IDS,
  PET_IDS,
  STAT_KEYS,
  STAT_META,
  type ActionId,
  type Delta,
  type PetId,
  type ReactionKind,
  type Stats
} from '../pet/plant/core/types'
import { PET_SPECIES, PlantRulesSession, reactionDurationMs } from '../pet/plant/session'
import PetStage from './PetStage.vue'

const api = window.plantPet

type DecisionBroadcast =
  | { kind: 'interact'; petId: PetId; decision: Decision }
  | { kind: 'rest'; petId: PetId; at: number; applied: Delta; before: Stats; after: Stats; note: string }
  | { kind: 'reset'; at: number }

const session = new PlantRulesSession()
const states = ref(session.getAllStates())
const selected = ref<PetId>('molan')
const applyAll = ref(false)
const sideView = ref<'history' | 'compare' | 'matrix'>('history')
const compareAction = ref<ActionId>('pet')
const lastDecision = ref<DecisionBroadcast | null>(null)
const showAudit = ref(false)
/** 主舞台表演脉冲：每次收到互动判定就递增 seq，触发 PetStage 播放对应反应的器官 / 表情 / 身体表演 */
const stagePulse = ref<{ reaction: ReactionKind; seq: number; duration: number } | null>(null)
let pulseSeq = 0
const hint = ref('')
let hintTimer: number | undefined
let refreshTimer: number | undefined
let offDecision: (() => void) | null = null

function refresh(): void {
  // 触发一次同步：其它窗口若把新快照写进了共享存储，这里会重建引擎
  session.getState(PET_SPECIES[selected.value])
  states.value = session.getAllStates()
}

const profile = computed(() => PETS[selected.value])
const state = computed(() => states.value[selected.value])
const stats = computed(() => state.value.stats)
const history = computed(() => [...state.value.memory.recent].reverse().slice(0, 10))

function reactionMeta(kind: ReactionKind | null): { label: string; color: string; soft: string } {
  if (!kind) return { label: '待机', color: '#7A8577', soft: '#EEF1EC' }
  const def = REACTIONS[kind]
  return def
    ? { label: def.label, color: def.color, soft: def.soft }
    : { label: kind, color: '#7A8577', soft: '#EEF1EC' }
}

const lastReaction = computed(() => reactionMeta(state.value.memory.lastReaction))

function fmtTime(at: number): string {
  return new Date(at).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function flash(text: string): void {
  hint.value = text
  if (hintTimer) window.clearTimeout(hintTimer)
  hintTimer = window.setTimeout(() => { hint.value = '' }, 2800)
}

function act(action: ActionId | 'rest' | 'resetAll'): void {
  if (action === 'resetAll') {
    lastDecision.value = null
    stagePulse.value = null
    api.panelPetAction({ action: 'resetAll' })
    flash('已重置全部八只的状态与记忆')
    window.setTimeout(refresh, 400)
    return
  }
  const targetName = applyAll.value ? '全部八只' : profile.value.name
  if (action === 'rest') {
    api.panelPetAction(applyAll.value ? { action: 'rest', all: true } : { action: 'rest', species: PET_SPECIES[selected.value] })
    flash(`让${targetName}休息片刻……`)
  } else {
    api.panelPetAction(applyAll.value ? { action, all: true } : { action, species: PET_SPECIES[selected.value] })
    flash(`对${targetName}「${ACTIONS[action].label}」——看它的反应`)
  }
  window.setTimeout(refresh, 260)
  window.setTimeout(refresh, 700)
}

// —— 判定详情（由宠物窗口判定后广播过来） ——
interface DecisionView {
  kind: 'interact' | 'rest'
  petId: PetId
  petName: string
  accent: string
  time: string
  actionLabel: string
  ruleId: string
  reactionLabel: string
  reactionColor: string
  reactionSoft: string
  pose: string
  expression: string
  plant: string
  line: string
  statsDelta: Array<{ label: string; color: string; from: number; to: number; delta: number }>
  whyHeadline: string
  whyConditions: string[]
}

function deltaPairs(before: Stats, after: Stats, applied: Delta): DecisionView['statsDelta'] {
  return STAT_KEYS.filter((k) => Math.round(round1(applied[k] ?? 0) * 10) !== 0 || Math.abs(before[k] - after[k]) > 0.05).map((k) => ({
    label: STAT_META[k].label,
    color: STAT_META[k].color,
    from: Math.round(before[k]),
    to: Math.round(after[k]),
    delta: round1(applied[k] ?? 0)
  }))
}

const decisionView = computed<DecisionView | null>(() => {
  const d = lastDecision.value
  if (!d || d.kind === 'reset') return null
  const p = PETS[d.petId]
  if (d.kind === 'interact') {
    const dec = d.decision
    const meta = reactionMeta(dec.reaction)
    return {
      kind: 'interact',
      petId: d.petId,
      petName: p.name,
      accent: p.accent,
      time: fmtTime(dec.at),
      actionLabel: ACTIONS[dec.action]?.label ?? dec.action,
      ruleId: dec.ruleId,
      reactionLabel: meta.label,
      reactionColor: meta.color,
      reactionSoft: meta.soft,
      pose: dec.pose,
      expression: dec.expression,
      plant: dec.plant,
      line: dec.line,
      statsDelta: deltaPairs(dec.before, dec.after, dec.applied),
      whyHeadline: dec.explanation?.headline ?? '',
      whyConditions: dec.explanation?.matchedConditions ?? []
    }
  }
  return {
    kind: 'rest',
    petId: d.petId,
    petName: p.name,
    accent: p.accent,
    time: fmtTime(d.at),
    actionLabel: '休息片刻',
    ruleId: 'REST',
    reactionLabel: '休息片刻',
    reactionColor: '#7a6a4a',
    reactionSoft: '#f5efe2',
    pose: '舒舒服服坐好，伸了个小懒腰',
    expression: '闭眼放松，缓慢呼吸',
    plant: '叶片 / 花瓣 / 孢子慢慢舒展开',
    line: '呼……歇一会儿，攒点力气。',
    statsDelta: deltaPairs(d.before, d.after, d.applied),
    whyHeadline: '主动休息片刻，恢复耐心与精力',
    whyConditions: d.note ? [d.note] : []
  }
})

function applyDecisionPayload(raw: string): void {
  if (!raw) return
  try {
    const parsed = JSON.parse(raw) as DecisionBroadcast
    if (!parsed || (parsed.kind !== 'interact' && parsed.kind !== 'rest' && parsed.kind !== 'reset')) return
    lastDecision.value = parsed
    if (parsed.kind !== 'reset') selected.value = parsed.petId
    if (parsed.kind === 'interact') {
      pulseSeq += 1
      stagePulse.value = {
        reaction: parsed.decision.reaction,
        seq: pulseSeq,
        duration: reactionDurationMs(parsed.decision.reaction)
      }
    } else if (parsed.kind === 'reset') {
      stagePulse.value = null
    }
    refresh()
  } catch {
    /* 忽略非法载荷 */
  }
}

// —— 八只 × 六动作 初始反应对照表：每次都用全新引擎从初始档案推演，保证确定性 ——
interface MatrixCell {
  reaction: ReactionKind
  label: string
  color: string
  ruleId: string
}
const initialMatrix = computed<Array<{ id: PetId; name: string; accent: string; cells: MatrixCell[] }>>(() => {
  const T0 = 0
  return PET_IDS.map((id) => ({
    id,
    name: PETS[id].name,
    accent: PETS[id].accent,
    cells: ACTION_IDS.map((action) => {
      const eng = new PetEngine({ now: T0 })
      const d = eng.interact(id, action, T0)
      const meta = reactionMeta(d.reaction)
      return { reaction: d.reaction, label: meta.label, color: meta.color, ruleId: d.ruleId }
    })
  }))
})

// —— 同一动作看八宠：每只宠物对该动作的最近一次真实反应；没互动过则显示初始推演并标注「初始」 ——
const compareRows = computed(() => {
  const action = compareAction.value
  const col = ACTION_IDS.indexOf(action)
  return PET_IDS.map((id, idx) => {
    const rec = [...states.value[id].memory.recent].reverse().find((r) => r.action === action)
    if (rec) {
      const meta = reactionMeta(rec.reaction)
      return {
        petId: id,
        name: PETS[id].name,
        accent: PETS[id].accent,
        label: meta.label,
        color: meta.color,
        soft: meta.soft,
        ruleId: rec.ruleId,
        at: fmtTime(rec.at),
        live: true
      }
    }
    const cell = initialMatrix.value[idx].cells[col]
    const meta = reactionMeta(cell.reaction)
    return {
      petId: id,
      name: PETS[id].name,
      accent: PETS[id].accent,
      label: meta.label,
      color: meta.color,
      soft: meta.soft,
      ruleId: cell.ruleId,
      at: '初始',
      live: false
    }
  })
})

// —— 验收自检（与网页版同源逻辑，在桌面端现场推演；只在打开弹窗时计算） ——
interface AuditItem { label: string; pass: boolean; detail: string }

const SPECIES_BOND: Record<PetId, { plant: string; model: string }> = {
  molan: { plant: '仙人掌', model: 'cactus' },
  kuikui: { plant: '向日葵', model: 'sunflower' },
  niangao: { plant: '四叶草', model: 'clover' },
  natie: { plant: '草莓', model: 'strawberry' },
  xiaojin: { plant: '豆芽', model: 'bean' },
  tengteng: { plant: '绿萝', model: 'leaf3d' },
  yuanbao: { plant: '松树', model: 'pine' },
  naonao: { plant: '发光蘑菇', model: 'mushroom' }
}

const auditResult = computed(() => {
  if (!showAudit.value) return null
  const T0 = 1_700_000_000_000
  const matrix = buildInitialMatrix()
  const report = actionComboReport(matrix)
  const diffs = pairwiseDiffs()
  const badPairs = diffs.filter((d) => d.differentCount < 3)
  const audit = auditRuleTable()
  const stats = ruleStats()

  let deterministic = false
  let threshold = false
  let escalate = false
  let isolate = false
  let persist = false
  let reset = false
  try {
    const a = new PetEngine({ now: T0 })
    const b = new PetEngine({ now: T0 })
    deterministic = JSON.stringify(a.interact('molan', 'pet', T0)) === JSON.stringify(b.interact('molan', 'pet', T0))

    const mk = (trust: number) =>
      new PetEngine({
        now: T0,
        states: { molan: { stats: { ...PETS.molan.initial, trust, patience: 80 }, memory: createInitialMemory() } }
      }).interact('molan', 'pet', T0)
    threshold = mk(55).reaction === 'tsundere' && mk(54).reaction === 'resist'

    const e = new PetEngine({ now: T0 })
    const seq = [0, 1, 2, 3].map((i) => e.interact('niangao', 'pet', T0 + i * 100))
    e.rest('niangao', T0 + 500)
    const back = e.interact('niangao', 'pet', T0 + 800)
    escalate = seq[0].reaction === 'indifferent' && seq[3].reaction === 'avoid' && back.reaction === 'indifferent' && back.streak === 1

    // 切宠不污染：与「只走时间流逝、不互动」的对照引擎在同一时刻逐字段比较，
    // 除被互动的那只外，其余七只状态与记忆必须完全一致（时间自然流逝双方相同，不算污染）；
    // 唯一允许的跨宠联动是萝萝的 companion 计数，仅写在萝萝自己的记忆里
    const stripCompanion = (s: string) => {
      const o = JSON.parse(s) as { memory?: { companion?: number } }
      if (o.memory) o.memory.companion = 0
      return JSON.stringify(o)
    }
    isolate = PET_IDS.every((id) => {
      const e = new PetEngine({ now: T0 })
      const ctrl = new PetEngine({ now: T0 })
      ctrl.tick(T0 + 10)
      e.interact(id, 'pet', T0 + 10)
      const okState = PET_IDS.every(
        (k) => k === id || stripCompanion(JSON.stringify(e.getState(k))) === stripCompanion(JSON.stringify(ctrl.getState(k)))
      )
      const compOk = id === 'tengteng' ? e.getState('tengteng').memory.companion === 0 : e.getState('tengteng').memory.companion === 1
      return okState && compOk
    })
    // 关注别的宠物（抚摸棘棘 + 呼唤莓莓）只让萝萝的 companion 恰好 +2，其余六只与对照引擎逐字段一致
    if (isolate) {
      const e2 = new PetEngine({ now: T0 })
      const ctrl2 = new PetEngine({ now: T0 })
      ctrl2.tick(T0 + 10)
      ctrl2.tick(T0 + 20)
      e2.interact('molan', 'pet', T0 + 10)
      e2.interact('natie', 'call', T0 + 20)
      const untouched = PET_IDS.filter((k) => k !== 'tengteng' && k !== 'molan' && k !== 'natie')
      isolate =
        e2.getState('tengteng').memory.companion === 2 &&
        stripCompanion(JSON.stringify(e2.getState('tengteng'))) === stripCompanion(JSON.stringify(ctrl2.getState('tengteng'))) &&
        untouched.every((k) => JSON.stringify(e2.getState(k)) === JSON.stringify(ctrl2.getState(k)))
    }
    const eSnap = new PetEngine({ now: T0 })
    eSnap.interact('molan', 'pet', T0 + 10)
    const snap = eSnap.exportSnapshot()
    const e3 = new PetEngine({ now: T0, states: snap.states })
    persist = JSON.stringify(e3.getAllStates()) === JSON.stringify(eSnap.getAllStates())
    // 重置全部：互动三只 + 休息一只后 resetAll，须与全新引擎的初始档案完全一致
    const eReset = new PetEngine({ now: T0 })
    eReset.interact('molan', 'snack', T0 + 10)
    eReset.interact('niangao', 'pet', T0 + 20)
    eReset.interact('naonao', 'play', T0 + 30)
    eReset.rest('tengteng', T0 + 40)
    eReset.resetAll(T0 + 50)
    reset = JSON.stringify(eReset.getAllStates()) === JSON.stringify(new PetEngine({ now: T0 + 50 }).getAllStates())
  } catch {
    /* 自检失败保持 false */
  }

  const nameOk = new Set(PET_IDS.map((id) => PETS[id].name)).size === 8
  const modelOk = new Set(PET_IDS.map((id) => PETS[id].asset.model)).size === 8
  const speciesOk = PET_IDS.every((id) => PETS[id].plant === SPECIES_BOND[id].plant && PETS[id].asset.model.toLowerCase().includes(SPECIES_BOND[id].model))
  const quotaOk = report.every((c) => c.distinctReactionTypes >= 4 && c.maxSameCombo <= 2)
  const rigOk =
    Object.keys(RIG_SPECS).length === 8 &&
    new Set(Object.values(RIG_SPECS).map((r) => r.organ)).size === 8 &&
    FACE_LAYERS.eyeRoll?.eye === 'roll' &&
    FACE_LAYERS.eyeRoll?.roll === true

  const items: AuditItem[] = [
    {
      label: '八只植物人型宠物与八个真实 GLB 模型全部绑定',
      pass: nameOk && modelOk && speciesOk,
      detail: '棘棘（仙人掌/cactus）· 葵葵（向日葵/sunflower）· 四叶（四叶草/clover）· 莓莓（草莓/strawberry）· 芽芽（豆芽/bean）· 萝萝（绿萝/leaf3d）· 松果（松树/pine）· 菇菇（发光蘑菇/mushroom），名字与植物种类均按实际模型物种设定。'
    },
    { label: '两两不撞型：四项至少三项不同', pass: badPairs.length === 0, detail: `28 对组合全部检查：通过 ${diffs.length - badPairs.length}/${diffs.length} 对。` },
    {
      label: '同动作差异配额：≥4 种反应类型，完全同组合 ≤2 只',
      pass: quotaOk,
      detail: report.map((c) => `${ACTIONS[c.action].label} ${c.distinctReactionTypes} 种 / 最大 ${c.maxSameCombo}`).join('；')
    },
    { label: '确定性：同状态、同动作、同一时刻结果完全一致（无随机）', pass: deterministic, detail: '两次独立引擎对棘棘 × 抚摸的 Decision 逐字段一致；核心规则引擎不含随机源。' },
    { label: '跨阈值切换：信任 / 精力 / 饱食等阈值切换分支', pass: threshold, detail: '棘棘信任 55 → 傲娇默许；信任 54 → 反抗；其它阈值与回落路径由规则表与测试覆盖。' },
    { label: '连续同互动升级 + 休息恢复回落', pass: escalate, detail: '四叶连续摸 4 次：无动于衷 ×3 → 警觉回避；休息片刻后连续计数清零，再次抚摸回落到无动于衷。' },
    {
      label: '物种部件与表情层规格：八套器官 + 翻白眼真实眼球上翻',
      pass: rigOk,
      detail: `八套专属器官规格：${Object.values(RIG_SPECS).map((r) => ORGAN_NAMES[r.organ as keyof typeof ORGAN_NAMES]).join(' / ')}；表情层 14 种，翻白眼 eye=roll + 眼球上翻 + 侧瞥。`
    },
    {
      label: '状态有界（0–100）与规则表完整性',
      pass: audit.ok,
      detail: `全表 ${stats.total} 条（硬约束 ${stats.hard} 条）；每只 × 每个动作都有无条件兜底；规则反应均在允许列表内。`
    },
    {
      label: '切宠隔离、刷新恢复与重置全部',
      pass: isolate && persist && reset,
      detail: '以「只走时间流逝、不互动」的对照引擎在同一时刻逐字段比较：八只逐一互动时，除被互动的本人外其余七只的状态与各项记忆完全一致（唯一允许的跨宠联动是萝萝的「被忽略计数 companion」只写进萝萝自己：关注别的宠物两次后恰好为 2，其余六只与对照引擎完全一致）；快照导出再导入（等价刷新恢复）后八只状态完全一致；三只互动 + 一只休息后 resetAll，八只恢复为与全新引擎逐字段相同的初始档案。'
    }
  ]

  return {
    items,
    diffs,
    summary: [
      { k: '规则总数', v: String(stats.total) },
      { k: '硬约束', v: String(stats.hard) },
      { k: '两两不撞型', v: `${diffs.length - badPairs.length}/${diffs.length}` },
      { k: '同动作达标', v: `${report.filter((c) => c.distinctReactionTypes >= 4 && c.maxSameCombo <= 2).length}/${report.length}` },
      { k: '固定性格档案', v: '8' }
    ],
    allPass: items.every((i) => i.pass)
  }
})

onMounted(() => {
  refresh()
  offDecision = api.onPlantDecision?.(applyDecisionPayload) ?? null
  void api.getPlantDecision?.().then((raw) => { if (raw) applyDecisionPayload(raw) }).catch(() => {})
  void api.getPlantRulesSnapshot?.().then((raw) => {
    if (raw) {
      session.applySnapshot(raw)
      refresh()
    }
  }).catch(() => { /* 读取失败时按本地状态显示 */ })
  refreshTimer = window.setInterval(refresh, 800)
})

onUnmounted(() => {
  if (refreshTimer) window.clearInterval(refreshTimer)
  if (hintTimer) window.clearTimeout(hintTimer)
  offDecision?.()
})
</script>

<template>
  <div class="pet-panel">
    <!-- 八只固定档案 -->
    <div class="pet-tabs">
      <button
        v-for="id in PET_IDS"
        :key="id"
        class="pet-tab"
        :class="{ active: id === selected }"
        :style="{ '--accent': PETS[id].accent }"
        @click="selected = id"
      >
        <span class="dot" />
        <span class="tab-name">{{ PETS[id].name }}</span>
        <span class="tab-plant">{{ PETS[id].plant }}</span>
      </button>
    </div>

    <div class="panel-body">
      <!-- 左：当前对象档案 + 状态 + 互动 + 本次判定详情 -->
      <section class="card hero">
        <div class="hero-top">
          <div class="hero-info">
            <header class="hero-head">
              <div class="hero-title">
                <span class="hero-name" :style="{ color: profile.accent }">{{ profile.name }}</span>
                <span class="hero-plant">{{ profile.plant }}</span>
                <span class="hero-arch">{{ profile.archetype }}</span>
              </div>
            </header>
            <div class="hero-sub">
              <p class="hero-title2">{{ profile.personalityTitle }}</p>
              <div class="hero-last" :style="{ color: lastReaction.color, background: lastReaction.soft }">
                最近反应 · {{ lastReaction.label }}
              </div>
            </div>
            <p class="hero-sum" :title="profile.summary">{{ profile.summary }}</p>
            <div class="meta-line hero-meta">
              <span>主导反应：<b :style="{ color: reactionMeta(profile.dominant).color }">{{ reactionMeta(profile.dominant).label }}</b></span>
              <span>最关键状态：<b>{{ profile.keyStat.label }}</b></span>
              <span>植物器官：{{ profile.asset.motif }}</span>
            </div>
          </div>
          <!-- 主舞台：实际 GLB 模型 + 物种器官 + 表情层，随判定实时表演 -->
          <PetStage
            class="hero-stage"
            :pet-id="selected"
            :species="PET_SPECIES[selected]"
            :accent="profile.accent"
            :stats="stats"
            :reaction="stagePulse?.reaction ?? null"
            :seq="stagePulse?.seq ?? 0"
            :duration="stagePulse?.duration ?? 2500"
          />
        </div>

        <div class="stats">
          <div v-for="k in STAT_KEYS" :key="k" class="stat-row">
            <span class="stat-name">{{ STAT_META[k].label }}</span>
            <div class="stat-track">
              <div class="stat-fill" :style="{ width: Math.round(stats[k]) + '%', background: STAT_META[k].color }" />
            </div>
            <span class="stat-num">{{ Math.round(stats[k]) }}</span>
          </div>
        </div>

        <div class="actions">
          <button v-for="action in ACTION_IDS" :key="action" class="act-btn" @click="act(action)">
            {{ ACTIONS[action].label }}
          </button>
          <button class="act-btn rest" @click="act('rest')">休息片刻</button>
        </div>
        <div class="actions-foot">
          <label class="all-toggle">
            <input v-model="applyAll" type="checkbox" />
            对全部八只生效
          </label>
          <button class="link-btn" @click="act('resetAll')">↺ 重置全部状态与记忆</button>
          <button class="link-btn" @click="showAudit = true">🛡 验收自检</button>
        </div>
        <div v-if="hint" class="hint show">{{ hint }}</div>

        <details class="growth">
          <summary>成长分支 · 阈值切换与回落</summary>
          <ul>
            <li v-for="(g, i) in profile.growth" :key="i">{{ g }}</li>
          </ul>
        </details>
      </section>

      <!-- 右：本次判定详情 + 互动记录 / 同一动作看八宠 / 初始对照表 -->
      <section class="card side">
        <!-- 本次判定详情：规则编号 / 反应类型 / 姿态 / 表情 / 植物器官 / 台词 / 状态变化 / 为什么 -->
        <div v-if="decisionView" class="decision" :class="{ other: decisionView.petId !== selected }" :style="{ '--dc': decisionView.accent }">
          <header class="dec-head">
            <button
              class="dec-scope"
              :class="{ other: decisionView.petId !== selected }"
              :title="decisionView.petId === selected ? '当前选中对象的判定' : '这是另一只宠物最近的判定，点击切回它'"
              @click="selected = decisionView.petId"
            >{{ decisionView.petId === selected ? '本次判定' : '最近一次 · 点此切回' }}</button>
            <span class="dec-who">{{ decisionView.petName }} · {{ decisionView.actionLabel }}</span>
            <span class="dec-badge" :style="{ color: decisionView.reactionColor, background: decisionView.reactionSoft }">{{ decisionView.reactionLabel }}</span>
            <span class="dec-rule">{{ decisionView.ruleId }}</span>
            <span class="dec-time">{{ decisionView.time }}</span>
          </header>
          <dl class="dec-list">
            <dt>姿态</dt>
            <dd>{{ decisionView.pose }}</dd>
            <dt>表情</dt>
            <dd>{{ decisionView.expression }}</dd>
            <dt>植物</dt>
            <dd>{{ decisionView.plant }}</dd>
            <dt>台词</dt>
            <dd class="dec-line">「{{ decisionView.line }}」</dd>
            <dt>状态</dt>
            <dd class="dec-deltas">
              <span v-for="d in decisionView.statsDelta" :key="d.label" class="dec-delta">
                {{ d.label }} {{ d.from }}→{{ d.to }}
                <b :class="d.delta >= 0 ? 'up' : 'down'">{{ d.delta >= 0 ? '+' : '' }}{{ d.delta }}</b>
              </span>
              <span v-if="!decisionView.statsDelta.length" class="dec-none">状态无变化</span>
            </dd>
            <template v-if="decisionView.whyHeadline || decisionView.whyConditions.length">
              <dt>为什么</dt>
              <dd>{{ decisionView.whyHeadline }}<span v-if="decisionView.whyConditions.length">｜{{ decisionView.whyConditions.join(' 且 ') }}</span></dd>
            </template>
          </dl>
        </div>

        <header class="side-head">
          <div class="side-tabs">
            <button :class="{ on: sideView === 'history' }" @click="sideView = 'history'">互动记录</button>
            <button :class="{ on: sideView === 'compare' }" @click="sideView = 'compare'">同一动作看八宠</button>
            <button :class="{ on: sideView === 'matrix' }" @click="sideView = 'matrix'">初始对照表</button>
          </div>
          <span class="side-sub">{{ sideView === 'history' ? profile.name : sideView === 'compare' ? '实测 / 初始' : '八只 × 六动作' }}</span>
        </header>

        <div class="side-body">
        <!-- 视图 1：互动记录 -->
        <template v-if="sideView === 'history'">
          <ul v-if="history.length" class="history">
            <li v-for="(r, i) in history" :key="r.at + '-' + i" class="hist-row">
              <span class="hist-time">{{ fmtTime(r.at) }}</span>
              <span class="hist-act">{{ ACTIONS[r.action]?.label ?? r.action }}</span>
              <span class="hist-arrow">→</span>
              <span class="hist-reaction" :style="{ color: reactionMeta(r.reaction).color, background: reactionMeta(r.reaction).soft }">
                {{ reactionMeta(r.reaction).label }}
              </span>
              <span class="hist-rule">{{ r.ruleId }}</span>
            </li>
          </ul>
          <div v-else class="empty-hist">
            <div class="empty-ill">🌱</div>
            <div>还没有互动记录</div>
            <div class="empty-tip">点左侧互动按钮，或直接在桌面上点它 / 右键互动</div>
          </div>
        </template>

        <!-- 视图 2：同一动作看八宠 —— 选一个动作，看八只各自的反应 -->
        <template v-else-if="sideView === 'compare'">
          <div class="cmp-chips">
            <button
              v-for="a in ACTION_IDS"
              :key="a"
              class="cmp-chip"
              :class="{ on: a === compareAction }"
              @click="compareAction = a"
            >{{ ACTIONS[a].label }}</button>
          </div>
          <ul class="cmp-list">
            <li
              v-for="row in compareRows"
              :key="row.petId"
              class="cmp-row"
              :class="{ sel: row.petId === selected }"
              @click="selected = row.petId"
            >
              <span class="cmp-dot" :style="{ background: row.accent }" />
              <span class="cmp-name">{{ row.name }}</span>
              <span class="cmp-reaction" :style="{ color: row.color, background: row.soft }">{{ row.label }}</span>
              <span class="cmp-rule">{{ row.ruleId }}</span>
              <span class="cmp-tag" :class="{ live: row.live }">{{ row.at }}</span>
            </li>
          </ul>
        </template>

        <!-- 视图 3：八只 × 六动作 初始反应对照表 -->
        <template v-else>
          <div class="matrix-wrap">
            <table class="matrix">
              <thead>
                <tr>
                  <th>宠物</th>
                  <th v-for="a in ACTION_IDS" :key="a">{{ ACTIONS[a].label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in initialMatrix" :key="row.id">
                  <th class="m-pet">{{ row.name }}</th>
                  <td v-for="(c, i) in row.cells" :key="i" :title="c.ruleId">
                    <span class="m-cell" :style="{ color: c.color, background: reactionMeta(c.reaction).soft }">{{ c.label }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="matrix-note">按初始档案从 0 时刻确定性推演；实际互动后状态与记忆会改变后续反应。</p>
        </template>
        </div>
      </section>
    </div>


    <!-- 验收自检报告弹窗 -->
    <Teleport to="body">
      <div v-if="showAudit && auditResult" class="audit-mask" @click.self="showAudit = false">
        <div class="audit-dialog">
          <header class="audit-head">
            <div class="audit-title">
              <h3>验收自检报告 <span class="audit-pass" :class="{ bad: !auditResult.allPass }">{{ auditResult.allPass ? '全部通过' : '有未通过项' }}</span></h3>
              <p>与网页版同源逻辑，在桌面端现场推演：初始矩阵 / 两两不撞型 / 确定性 / 阈值切换 / 连续升级 / 持久化</p>
            </div>
            <div class="audit-sum">
              <span v-for="s in auditResult.summary" :key="s.k" class="audit-pill"><b>{{ s.v }}</b>{{ s.k }}</span>
            </div>
            <button class="audit-close" title="关闭" @click="showAudit = false">✕</button>
          </header>
          <div class="audit-body">
            <ul class="audit-list">
              <li v-for="(it, i) in auditResult.items" :key="i" class="audit-item" :class="{ fail: !it.pass }">
                <span class="audit-num">{{ i + 1 }}</span>
                <div class="audit-text"><b>{{ it.label }}</b><p>{{ it.detail }}</p></div>
                <span class="audit-state">{{ it.pass ? '✓ 通过' : '需检查' }}</span>
              </li>
            </ul>
            <h4 class="audit-h4">两两差异依据（28 对：主导反应 / 标志动作 / 首要触发条件 / 最关键状态变量）</h4>
            <table class="audit-pairs">
              <thead>
                <tr><th>宠物组合</th><th>主导反应</th><th>标志动作</th><th>首要触发</th><th>关键状态</th><th>差异依据</th></tr>
              </thead>
              <tbody>
                <tr v-for="d in auditResult.diffs" :key="d.a + d.b">
                  <td><b>{{ PETS[d.a].name }}</b> × <b>{{ PETS[d.b].name }}</b></td>
                  <td :class="d.dominant ? 'ok' : 'no'">{{ d.dominant ? '不同' : '相同' }}</td>
                  <td :class="d.signatureMove ? 'ok' : 'no'">{{ d.signatureMove ? '不同' : '相同' }}</td>
                  <td :class="d.primaryTrigger ? 'ok' : 'no'">{{ d.primaryTrigger ? '不同' : '相同' }}</td>
                  <td :class="d.keyStat ? 'ok' : 'no'">{{ d.keyStat ? '不同' : '相同' }}</td>
                  <td><b>{{ d.differentCount }}/4</b> {{ d.reason }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.pet-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* —— 八只标签 —— */
.pet-tabs {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.pet-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px 5px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-soft);
  transition: all 0.15s;
}
.pet-tab .dot {
  width: 9px; height: 9px; border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9);
}
.pet-tab .tab-name { color: var(--text); font-weight: 600; }
.pet-tab .tab-plant { font-size: 11px; opacity: 0.85; }
.pet-tab:hover { background: #fff; border-color: #cfdcc9; }
.pet-tab.active {
  background: #fff;
  border-color: var(--accent);
  box-shadow: 0 2px 10px rgba(92, 122, 94, 0.14);
}

/* —— 两栏主体 —— */
.panel-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.04fr) minmax(0, 0.96fr);
  gap: 12px;
}
.card {
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px 14px;
  min-height: 0;
  overflow: auto;
  box-shadow: 0 4px 18px rgba(92, 122, 94, 0.07);
}

/* —— 左栏 —— */
.hero { display: flex; flex-direction: column; gap: 8px; }
.hero-top { display: grid; grid-template-columns: minmax(0, 1fr) 186px; gap: 10px; align-items: stretch; }
.hero-info { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.hero-stage { height: 152px; }
.hero-head { display: flex; align-items: center; justify-content: space-between; gap: 6px 8px; flex-wrap: wrap; }
.hero-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex-wrap: wrap; }
.hero-name { font-size: 22px; font-weight: 800; letter-spacing: 1px; }
.hero-plant { font-size: 12px; color: var(--text-soft); }
.hero-arch { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--surface-2); color: var(--text-soft); white-space: nowrap; }
.hero-sub { display: flex; align-items: center; justify-content: space-between; gap: 4px 6px; flex-wrap: wrap; }
.hero-last { font-size: 10.5px; padding: 2px 8px; border-radius: 999px; white-space: nowrap; font-weight: 600; }
.hero-title2 { margin: 0; font-size: 12px; color: var(--text-soft); }
.hero-sum { margin: 0; font-size: 11px; line-height: 1.6; color: var(--text-soft); opacity: 0.92;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.stats { display: flex; flex-direction: column; gap: 5px; margin-top: 2px; }
.stat-row { display: grid; grid-template-columns: 34px 1fr 28px; align-items: center; gap: 8px; }
.stat-name { font-size: 11px; color: var(--text-soft); }
.stat-track { height: 9px; border-radius: 999px; background: #EDF0E8; overflow: hidden; }
.stat-fill { height: 100%; border-radius: 999px; transition: width 0.35s ease; }
.stat-num { font-size: 12px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; }

.meta-line { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11px; color: var(--text-soft); }
.hero-meta { margin-top: auto; gap: 4px 10px; }
.meta-line b { font-weight: 700; color: var(--text); }

.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.act-btn {
  padding: 6px 11px;
  border-radius: 9px;
  font-size: 12px;
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid transparent;
  transition: all 0.15s;
}
.act-btn:hover { background: var(--primary-soft); border-color: #c2d6bd; }
.act-btn:active { transform: translateY(1px); }
.act-btn.rest { background: #f5efe2; color: #7a6a4a; }
.act-btn.rest:hover { background: #efe4cc; }

.actions-foot { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--text-soft); }
.all-toggle { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.link-btn {
  font-size: 11px;
  color: var(--primary-dark);
  padding: 2px 4px;
  border-radius: 6px;
  text-decoration: underline dotted;
  text-underline-offset: 2px;
}
.link-btn:hover { background: var(--surface-2); }
.hint { min-height: 16px; font-size: 11px; color: var(--primary-dark); opacity: 0; transition: opacity 0.2s; }
.hint.show { opacity: 1; }

/* —— 本次判定详情卡 —— */
.decision {
  border-left: 3px solid var(--dc, var(--primary));
  background: rgba(241, 244, 234, 0.72);
  border-radius: 0 10px 10px 0;
  padding: 7px 10px 8px 10px;
  margin-bottom: 9px;
  flex: none;
  transition: opacity 0.2s;
}
.decision.other { opacity: 0.82; }
.dec-scope {
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--primary-soft);
  color: var(--primary-dark);
  white-space: nowrap;
  font-weight: 600;
  border: 1px solid transparent;
}
.dec-scope.other { background: #f5efe2; color: #8a744e; border-color: #e7d9bf; }
.dec-scope:hover { border-color: currentColor; }
.dec-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 4px; }
.dec-who { font-size: 12px; font-weight: 700; color: var(--text); }
.dec-badge { font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 999px; }
.dec-rule { font-size: 10px; color: var(--text-soft); font-family: Consolas, "SF Mono", monospace; }
.dec-time { font-size: 10px; color: var(--text-soft); margin-left: auto; font-variant-numeric: tabular-nums; }
.dec-list { margin: 0; display: grid; grid-template-columns: 34px 1fr; gap: 3px 8px; font-size: 11px; line-height: 1.5; }
.dec-list dt { color: var(--text-soft); font-size: 10.5px; white-space: nowrap; padding-top: 1px; }
.dec-list dd { margin: 0; color: var(--text); }
.dec-line { color: var(--primary-dark); }
.dec-deltas { display: flex; flex-wrap: wrap; gap: 2px 10px; }
.dec-delta { white-space: nowrap; color: var(--text-soft); font-size: 10.5px; }
.dec-delta b { font-weight: 700; margin-left: 2px; }
.dec-delta b.up { color: #3f8f62; }
.dec-delta b.down { color: #c0654f; }
.dec-none { color: var(--text-soft); font-size: 10.5px; }

.growth { margin-top: 2px; font-size: 11px; color: var(--text-soft); }
.growth summary { cursor: pointer; color: var(--primary-dark); font-size: 11px; user-select: none; }
.growth ul { margin: 6px 0 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; line-height: 1.55; }
.growth li::marker { color: var(--primary); }

/* —— 右栏 —— */
.side { display: flex; flex-direction: column; overflow: hidden; }
.side-body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; padding-right: 2px; }
.side-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.side-tabs { display: inline-flex; gap: 2px; background: var(--surface-2); border-radius: 9px; padding: 2px; }
.side-tabs button {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 7px;
  color: var(--text-soft);
  white-space: nowrap;
  transition: all 0.15s;
}
.side-tabs button:hover { color: var(--text); }
.side-tabs button.on { background: #fff; color: var(--primary-dark); font-weight: 700; box-shadow: 0 1px 4px rgba(92, 122, 94, 0.15); }
.side-sub { font-size: 10px; color: var(--text-soft); white-space: nowrap; }

.history { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.hist-row {
  display: grid;
  grid-template-columns: 56px 46px 10px 68px 1fr;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  padding: 4px 6px;
  border-radius: 8px;
  background: rgba(241, 244, 234, 0.55);
}
.hist-time { color: var(--text-soft); font-variant-numeric: tabular-nums; font-size: 10px; }
.hist-act { color: var(--text); }
.hist-arrow { color: var(--text-soft); }
.hist-reaction { text-align: center; padding: 1px 0; border-radius: 6px; font-weight: 600; font-size: 11px; }
.hist-rule { color: var(--text-soft); font-size: 10px; font-family: Consolas, "SF Mono", monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.empty-hist { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--text-soft); font-size: 12px; }
.empty-ill { font-size: 26px; }
.empty-tip { font-size: 11px; opacity: 0.8; }

/* —— 同一动作看八宠 —— */
.cmp-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
.cmp-chip {
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-soft);
  border: 1px solid transparent;
}
.cmp-chip:hover { color: var(--text); }
.cmp-chip.on { background: #fff; border-color: var(--primary); color: var(--primary-dark); font-weight: 700; }
.cmp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.cmp-row {
  display: grid;
  grid-template-columns: 10px 38px 66px 1fr 46px;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  padding: 5px 6px;
  border-radius: 8px;
  background: rgba(241, 244, 234, 0.55);
  cursor: pointer;
}
.cmp-row:hover { background: rgba(221, 233, 220, 0.7); }
.cmp-row.sel { background: rgba(221, 233, 220, 0.85); }
.cmp-dot { width: 8px; height: 8px; border-radius: 50%; }
.cmp-name { font-weight: 700; color: var(--text); }
.cmp-reaction { text-align: center; padding: 1px 0; border-radius: 6px; font-weight: 600; font-size: 11px; }
.cmp-rule { color: var(--text-soft); font-size: 10px; font-family: Consolas, "SF Mono", monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cmp-tag { text-align: right; font-size: 10px; color: var(--text-soft); font-variant-numeric: tabular-nums; }
.cmp-tag.live { color: var(--primary-dark); font-weight: 700; }

/* —— 初始对照表 —— */
.matrix-wrap { overflow: auto; }
.matrix { width: 100%; border-collapse: collapse; font-size: 11px; }
.matrix th, .matrix td { padding: 3px 2px; text-align: center; }
.matrix thead th { color: var(--text-soft); font-weight: 500; font-size: 10px; border-bottom: 1px solid var(--border); padding-bottom: 4px; }
.matrix .m-pet { text-align: left; font-weight: 700; color: var(--text); white-space: nowrap; padding-right: 4px; }
.m-cell { display: inline-block; padding: 2px 5px; border-radius: 6px; font-weight: 600; white-space: nowrap; font-size: 10.5px; }
.matrix-note { margin: 8px 0 0; font-size: 10px; color: var(--text-soft); opacity: 0.85; }

/* —— 验收自检弹窗 —— */
.audit-mask {
  position: fixed; inset: 0; z-index: 9999;
  background: rgba(40, 52, 40, 0.32);
  backdrop-filter: blur(3px);
  display: flex; align-items: center; justify-content: center;
  padding: 22px;
}
.audit-dialog {
  width: min(920px, 100%); max-height: 100%;
  display: flex; flex-direction: column;
  background: #FBFCF7; border-radius: 16px;
  border: 1px solid var(--border);
  box-shadow: 0 24px 70px rgba(40, 60, 44, 0.28);
  overflow: hidden;
}
.audit-head {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; border-bottom: 1px solid var(--border);
  background: linear-gradient(135deg, #F2F6EA, #FBF8EF);
}
.audit-title { flex: 1; min-width: 0; }
.audit-title h3 { margin: 0; font-size: 15px; color: var(--primary-dark); display: flex; align-items: center; gap: 8px; }
.audit-title p { margin: 2px 0 0; font-size: 10.5px; color: var(--text-soft); }
.audit-pass { font-size: 10.5px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: #E1F0DF; color: #2F6B45; }
.audit-pass.bad { background: #FBE5DF; color: #A64B3C; }
.audit-sum { display: flex; gap: 8px; }
.audit-pill { display: flex; flex-direction: column; align-items: center; font-size: 9.5px; color: var(--text-soft); line-height: 1.25; }
.audit-pill b { font-size: 13px; color: var(--text); font-variant-numeric: tabular-nums; }
.audit-close { width: 28px; height: 28px; border-radius: 8px; color: var(--text-soft); font-size: 14px; }
.audit-close:hover { background: rgba(0, 0, 0, 0.06); }
.audit-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 16px 16px; }
.audit-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.audit-item {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 7px 10px; border-radius: 10px;
  background: rgba(255, 255, 255, 0.8); border: 1px solid var(--border);
}
.audit-item.fail { border-color: #E6B7AA; background: #FDF3EF; }
.audit-num {
  width: 20px; height: 20px; border-radius: 50%; flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--primary-soft); color: var(--primary-dark); font-size: 11px; font-weight: 700;
}
.audit-item.fail .audit-num { background: #F6D5CB; color: #A64B3C; }
.audit-text { flex: 1; min-width: 0; }
.audit-text b { font-size: 12px; color: var(--text); display: block; }
.audit-text p { margin: 2px 0 0; font-size: 10.5px; line-height: 1.55; color: var(--text-soft); }
.audit-state { font-size: 11px; font-weight: 700; color: #2F6B45; white-space: nowrap; padding-top: 2px; }
.audit-item.fail .audit-state { color: #A64B3C; }
.audit-h4 { margin: 14px 0 6px; font-size: 12px; color: var(--primary-dark); }
.audit-pairs { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.audit-pairs th { text-align: left; color: var(--text-soft); font-weight: 500; padding: 4px 6px; border-bottom: 1px solid var(--border); white-space: nowrap; }
.audit-pairs td { padding: 3px 6px; border-bottom: 1px dashed #EDF0E8; color: var(--text); white-space: nowrap; }
.audit-pairs td.ok { color: #3F8F62; }
.audit-pairs td.no { color: #C0654F; font-weight: 700; }
</style>
