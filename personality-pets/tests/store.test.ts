import { describe, expect, it } from 'vitest'
import { PetStore, STORAGE_KEY, explainDecision, type StorageLike } from '../src/core/store'
import { PetEngine } from '../src/core/engine'
import { PETS, PET_ORDER } from '../src/core/pets'
import { PET_IDS } from '../src/core/types'

class MemoryStorage implements StorageLike {
  map = new Map<string, string>()
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v)
  }
  removeItem(k: string): void {
    this.map.delete(k)
  }
}

const T0 = 1_700_000_000_000

describe('验收 6：刷新持久化、切换隔离与重置全部', () => {
  it('互动 / 休息后自动写入 localStorage；刷新（新建 store）后八只状态、日志、当前宠物完整恢复', () => {
    const ls = new MemoryStorage()
    const s1 = new PetStore({ storage: ls, now: T0 })
    s1.act('pet', T0)
    s1.select('natie')
    s1.act('call', T0 + 1000)
    s1.select('naonao')
    s1.act('play', T0 + 2000)
    s1.select('tengteng')
    s1.act('call', T0 + 3000)
    s1.rest('kuikui', T0 + 4000)

    expect(ls.getItem(STORAGE_KEY)).toBeTruthy()
    const raw = JSON.parse(ls.getItem(STORAGE_KEY) as string)
    expect(raw.version).toBe(1)
    expect(Object.keys(raw.states).sort()).toEqual(PET_IDS.slice().sort())
    expect(raw.selected).toBe('tengteng')

    // 模拟刷新：同一份 localStorage，新建 store
    const s2 = new PetStore({ storage: ls, now: T0 + 5000 })
    expect(s2.hasSaved()).toBe(true)
    expect(s2.selected).toBe('tengteng')
    expect(s2.engine.getAllStates()).toEqual(s1.engine.getAllStates())
    expect(s2.logs).toEqual(s1.logs)
    expect(s2.logs.length).toBe(5)
    // 关掉再开一次，仍然一致（恢复后再保存不丢数据）
    s2.save()
    const s3 = new PetStore({ storage: ls, now: T0 + 6000 })
    expect(s3.engine.getAllStates()).toEqual(s1.engine.getAllStates())
    expect(s3.logs).toEqual(s1.logs)
  })

  it('切换宠物只改「当前查看对象」，不重置、不修改任何一只宠物的状态或记忆', () => {
    const s = new PetStore({ storage: new MemoryStorage(), now: T0 })
    s.act('pet', T0) // molan
    s.select('natie')
    s.act('snack', T0 + 1000)
    const snapshot = s.engine.getAllStates()
    const logCount = s.logs.length

    for (const id of PET_ORDER) s.select(id)
    expect(s.engine.getAllStates()).toEqual(snapshot)
    expect(s.logs.length).toBe(logCount)
    expect(s.selected).toBe('naonao')

    // 选中的是谁，act 就作用在谁身上
    const d = s.act('call', T0 + 1000)
    expect(d.petId).toBe('naonao')
    expect(s.engine.getState('molan')).toEqual(snapshot.molan)
    expect(s.engine.getState('natie')).toEqual(snapshot.natie)
    // 其余未选中的宠物统计状态不变（只有藤藤 companion 按设计 +1）
    for (const id of PET_ORDER) {
      if (id === 'naonao' || id === 'tengteng') continue
      expect(s.engine.getState(id).stats).toEqual(snapshot[id].stats)
    }
  })

  it('「重置全部」：八只状态回到固定初值、记忆/日志清空、当前回到棘棘，并且重置结果本身被持久化', () => {
    const ls = new MemoryStorage()
    const s = new PetStore({ storage: ls, now: T0 })
    s.act('pet', T0)
    s.select('natie')
    s.act('snack', T0 + 1000)
    s.act('play', T0 + 2000)
    s.rest('natie', T0 + 3000)
    // 弄脏一些状态
    expect(s.engine.getState('natie').stats).not.toEqual(PETS.natie.initial)

    const T_RESET = T0 + 10_000
    s.resetAll(T_RESET)
    const fresh = new PetEngine({ now: T_RESET }).getAllStates()
    expect(s.engine.getAllStates()).toEqual(fresh)
    expect(s.selected).toBe('molan')
    expect(s.logs.length).toBe(1)
    expect(s.logs[0].kind).toBe('reset')

    // 刷新后仍然是重置后的干净状态
    const s2 = new PetStore({ storage: ls, now: T_RESET })
    expect(s2.engine.getAllStates()).toEqual(fresh)
    expect(s2.logs.length).toBe(1)
    expect(s2.logs[0].kind).toBe('reset')
    expect(s2.selected).toBe('molan')

    // 重置后立即可正常互动（初始矩阵第一格恢复）
    const d = s2.act('pet', T_RESET)
    expect(d.petId).toBe('molan')
    expect(d.ruleId).toBe('MOLAN-PET-01')
    expect(d.before).toEqual(PETS.molan.initial)
  })

  it('日志同时承载互动与休息，按最新在前排列，最多保留 80 条', () => {
    const s = new PetStore({ storage: new MemoryStorage(), now: T0 })
    s.act('pet', T0)
    s.rest('molan', T0 + 1000)
    expect(s.logs[0].kind).toBe('rest')
    expect(s.logs[1].kind).toBe('action')
    expect(s.logs[1].ruleId).toBe('MOLAN-PET-01')
    for (let i = 0; i < 90; i++) s.act('call', T0 + 2000 + i * 100)
    expect(s.logs.length).toBe(80)
    expect(s.logs[0].at).toBeGreaterThan(s.logs[79].at)
  })

  it('损坏 / 版本不符的存档不会阻塞启动，回退到初始状态', () => {
    const ls = new MemoryStorage()
    ls.setItem(STORAGE_KEY, '{not valid json')
    const s = new PetStore({ storage: ls, now: T0 })
    expect(s.engine.getAllStates()).toEqual(new PetEngine({ now: T0 }).getAllStates())
    expect(s.hasSaved()).toBe(false)
    expect(s.logs).toEqual([])

    ls.setItem(STORAGE_KEY, JSON.stringify({ version: 99, states: {} }))
    const s2 = new PetStore({ storage: ls, now: T0 })
    expect(s2.hasSaved()).toBe(false)
    expect(s2.engine.getState('molan').stats).toEqual(PETS.molan.initial)
  })

  it('存档中的越界数值与缺失字段会被归一化（状态始终在 0..100）', () => {
    const ls = new MemoryStorage()
    ls.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        states: {
          molan: { stats: { trust: 999, mood: -5, patience: 'bad' }, memory: { companion: 999, boredom: 200, play: -3 } }
        },
        logs: [{ at: 1, kind: 'action', note: '旧日志' }, { bad: true }],
        selected: 'no-such-pet'
      })
    )
    const s = new PetStore({ storage: ls, now: T0 })
    const st = s.engine.getState('molan')
    expect(st.stats.trust).toBe(100)
    expect(st.stats.mood).toBe(0)
    expect(st.stats.patience).toBe(PETS.molan.initial.patience)
    expect(st.memory.companion).toBeLessThanOrEqual(99)
    expect(st.memory.boredom).toBe(100)
    expect(st.memory.play).toBe(0)
    expect(s.selected).toBe('molan')
    expect(s.logs.length).toBe(1) // 缺 kind 的坏日志被丢弃，合法旧日志保留并补上 id
    expect(s.logs[0].id).toBe('log-0')
  })

  it('localStorage 写入抛错（隐私模式 / 配额满）时应用仍可继续互动', () => {
    const broken: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => undefined
    }
    const s = new PetStore({ storage: broken, now: T0 })
    expect(() => s.act('pet', T0)).not.toThrow()
    expect(s.logs.length).toBe(1)
    expect(s.engine.getState('molan').memory.totalActions).toBe(1)
  })

  it('「为什么这样反应」文本包含规则编号、触发条件与状态变化', () => {
    const s = new PetStore({ storage: new MemoryStorage(), now: T0 })
    const d = s.act('pet', T0)
    const text = explainDecision(d)
    expect(text).toContain('MOLAN-PET-01')
    expect(text).toContain('触发条件：')
    expect(text).toContain('信任 32 < 55')
    expect(text).toContain('信任 -4')
    expect(text).toContain('耐心 -10')
    expect(text).toContain('心情 -5')
  })
})
