/**
 * 本地音频分析桥接层。
 * 下载入库后调用 Python/Librosa 提取真实特征，交给评分器做二次修正，
 * 生成最终“温馨舒适度评分”，并把特征 JSON 缓存进 SQLite 避免重复分析。
 *
 * 分叉点（与需求一致）：
 *  - 检索阶段：searchAll 用元数据初筛（scoreTrack）
 *  - 下载之后：本模块 analyzeTrack 用真实特征二次评分（rescoreWithFeatures）
 */

import { spawn, execFileSync } from 'node:child_process'
import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { AudioFeatures, HealingScore } from '../shared/types'
import { rescoreWithFeatures } from './healingScorer'
import { getCachedFeatures, putCachedFeatures } from './db'

/** Python 脚本返回的原始特征（键名与 analyze.py 的 JSON 输出严格一致） */
interface RawFeatures {
  bpm: number
  energy: number
  valence_proxy: number
  acousticness_proxy: number
  instrumentalness_proxy: number
  speechiness_proxy: number
  spectral_centroid: number
  zcr: number
  harmonic_ratio: number
  percussive_ratio: number
  major_ratio: number
  duration: number
  error?: string
}

/**
 * 探测可用的 Python 启动方式：Windows 上优先 `python`，退回 `py -3`；
 * 其它平台用 `python3`。缓存结果避免每首歌都探测一次。
 */
let pythonLaunch: { cmd: string; args: string[] } | null = null
function pythonCommand(): { cmd: string; args: string[] } {
  if (pythonLaunch) return pythonLaunch
  const candidates: Array<{ cmd: string; args: string[] }> =
    process.platform === 'win32'
      ? [{ cmd: 'python', args: [] }, { cmd: 'py', args: ['-3'] }]
      : [{ cmd: 'python3', args: [] }, { cmd: 'python', args: [] }]
  for (const c of candidates) {
    try {
      execFileSync(c.cmd, [...c.args, '--version'], { stdio: 'ignore', timeout: 3000 })
      pythonLaunch = c
      return c
    } catch { /* 试下一个 */ }
  }
  // 都没找到：返回默认，spawn 会报错并由 error 事件兜底
  pythonLaunch = candidates[0]
  return pythonLaunch
}

/** 打包后脚本位于 resources/python，开发期位于项目根 python/ */
function scriptPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'python', 'analyze.py')
  }
  return path.join(process.cwd(), 'python', 'analyze.py')
}

/** 调用 Python 子进程提取特征，返回 null 表示环境未就绪或解析失败（不阻断主流程） */
export function extractFeatures(filePath: string): Promise<RawFeatures | null> {
  return new Promise((resolve) => {
    const script = scriptPath()
    if (!fs.existsSync(script)) {
      console.warn('[featureAnalyzer] 未找到 analyze.py，跳过本地分析')
      return resolve(null)
    }
    const py = pythonCommand()
    const child = spawn(py.cmd, [...py.args, script, filePath], {
      windowsHide: true
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d.toString()))
    child.stderr.on('data', (d) => (stderr += d.toString()))
    // 超时保护：单曲分析上限 120 秒
    const timer = setTimeout(() => child.kill(), 120_000)
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        console.warn('[featureAnalyzer] 分析失败:', stderr.slice(-500))
        return resolve(null)
      }
      try {
        const parsed = JSON.parse(stdout.trim()) as RawFeatures
        if (parsed.error) {
          console.warn('[featureAnalyzer] 分析器错误:', parsed.error)
          return resolve(null)
        }
        resolve(parsed)
      } catch {
        console.warn('[featureAnalyzer] 输出解析失败:', stdout.slice(-200))
        resolve(null)
      }
    })
    child.on('error', (e) => {
      clearTimeout(timer)
      console.warn('[featureAnalyzer] 无法启动 Python，请先安装依赖:', e.message)
      resolve(null)
    })
  })
}

/** 把 RawFeatures 归一化为共享的 AudioFeatures 结构 */
function toAudioFeatures(raw: RawFeatures): AudioFeatures {
  return {
    bpm: raw.bpm,
    energy: raw.energy,
    valence: raw.valence_proxy,
    acousticness: raw.acousticness_proxy,
    instrumentalness: raw.instrumentalness_proxy,
    speechiness: raw.speechiness_proxy
  }
}

/**
 * 对已入库曲目做真实特征分析 + 二次评分。
 * @param filePath 本地音频绝对路径
 * @param baseScore 检索阶段的元数据评分
 * @param fileKey 用于缓存的唯一键（路径 + size + mtime）
 */
export async function analyzeAndRescore(
  filePath: string,
  baseScore: HealingScore,
  fileKey: string
): Promise<HealingScore> {
  // 命中缓存：跳过 Python 调用
  const cached = getCachedFeatures(fileKey)
  let raw: RawFeatures | null
  if (cached) {
    raw = cached as RawFeatures
  } else {
    raw = await extractFeatures(filePath)
    if (raw) putCachedFeatures(fileKey, raw)
  }

  if (!raw) return baseScore // 环境未就绪时退回元数据分，主流程不中断

  const features = toAudioFeatures(raw)
  // providerDefined=true：让评分器应用声学特征修正（energy中低/valence中高/BPM区间等）
  const rescored = await rescoreWithFeatures(baseScore, features, true)
  return rescored
}

/** 生成缓存键：路径 + 大小 + 修改时间，文件内容变化即失效 */
export function makeFileKey(filePath: string): string {
  try {
    const st = fs.statSync(filePath)
    return `${filePath}|${st.size}|${Math.floor(st.mtimeMs)}`
  } catch {
    return filePath
  }
}
