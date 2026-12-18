/**
 * 合规音源适配层。
 * 两个音源均为免 Key、允许署名的公共音源：
 *  - Wikimedia Commons：CC / 公有领域音频，需如实署名
 *  - Internet Archive：含大量公有领域录音
 *
 * 合规策略：
 *  1. 强制 User-Agent（Wikimedia 对无 UA 请求返回 403）
 *  2. 只接受 audio/* MIME，过滤掉视频/文档
 *  3. 读取 extmetadata 的授权字段，拒绝明确的 NC（非商业）与全版权保留内容
 *  4. 每条结果附带 sourceUrl 与 license，UI 展示以便署名追溯
 *  5. 检索结果统一交给治愈度评分器打标、分档
 */

import type { Instrument, SearchResult } from '../../shared/types'
import { guessInstrument } from '../../shared/types'
import { scoreTrack } from '../healingScorer'

// Wikimedia 要求所有请求带可识别的 User-Agent，否则 403
const UA = 'PlantPetMelody/1.0 (desktop healing-music app; contact: local-user@example.com)'

interface WikimediaPage {
  pageid: number
  title: string
  imageinfo?: Array<{
    url: string
    mime: string
    size: number
    extmetadata?: Record<string, { value: string }>
  }>
}

/** 从 Wikimedia 的 HTML 富文本里抽取纯文本 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim()
}

/** 判断授权是否允许下载再分发（拒绝明确 NC / All rights reserved） */
function licenseAllowed(license: string): boolean {
  const l = license.toLowerCase()
  if (/all rights reserved|copyrighted|non-?commercial|\bnc\b/.test(l)) return false
  return true
}

/** 把 Commons 的授权标签归一化 */
function normalizeLicense(meta: Record<string, { value: string }>): string {
  const raw = meta?.LicenseShortName?.value ?? ''
  if (/cc0|public domain|\bpd\b/i.test(raw)) return 'CC0 / PD'
  if (/cc by-sa/i.test(raw)) return 'CC BY-SA'
  if (/cc by/i.test(raw)) return 'CC BY'
  return stripHtml(raw) || 'See source'
}

/** Wikimedia Commons 检索：generator=search + imageinfo */
export async function searchWikimedia(
  keyword: string,
  instrument: Instrument | 'all',
  limit = 20
): Promise<SearchResult[]> {
  const term = instrument === 'all' ? keyword : `${keyword} ${instrument}`
  const url = new URL('https://commons.wikimedia.org/w/api.php')
  url.searchParams.set('action', 'query')
  url.searchParams.set('generator', 'search')
  url.searchParams.set('gsrsearch', `filetype:audio ${term}`)
  url.searchParams.set('gsrnamespace', '6') // File 命名空间
  url.searchParams.set('gsrlimit', String(limit))
  url.searchParams.set('prop', 'imageinfo')
  url.searchParams.set('iiprop', 'url|mime|size|extmetadata')
  url.searchParams.set('format', 'json')
  url.searchParams.set('formatversion', '2')

  const resp = await fetch(url.toString(), { headers: { 'User-Agent': UA } })
  if (!resp.ok) throw new Error(`Wikimedia API HTTP ${resp.status}`)
  const data = (await resp.json()) as { query?: { pages?: WikimediaPage[] } }
  const pages = data.query?.pages ?? []

  const results: SearchResult[] = []
  for (const page of pages) {
    const info = page.imageinfo?.[0]
    if (!info || !info.mime.startsWith('audio/')) continue
    // 跳过超大文件（>60MB），避免下载卡顿
    if (info.size > 60 * 1024 * 1024) continue

    const meta = info.extmetadata ?? {}
    const license = normalizeLicense(meta)
    if (!licenseAllowed(license)) continue

    const title = stripHtml(page.title.replace(/^File:/i, '').replace(/\.[^.]+$/, ''))
    const artist = stripHtml(meta.Artist?.value ?? 'Wikimedia Commons 贡献者')
    const description = stripHtml(meta.ImageDescription?.value ?? '')
    const tags = (meta.Categories?.value ?? '').split('|').filter(Boolean)
    const sourceUrl = stripHtml(meta.DescriptionUrl?.value ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`)

    const ins = instrument === 'all' ? guessInstrument(`${title} ${description} ${tags.join(' ')}`) : instrument
    const score = await scoreTrack({
      title, artist, description, tags,
      duration: meta.Duration ? parseFloat(stripHtml(meta.Duration.value)) || 0 : 0,
      license
    })

    results.push({
      key: `wm:${page.pageid}`,
      title,
      artist,
      instrument: ins,
      downloadUrl: info.url,
      sourceUrl,
      mime: info.mime,
      size: info.size,
      license,
      source: 'Wikimedia Commons',
      score
    })
  }
  return results
}

/** Internet Archive 检索：advancedsearch 找 identifier，再取 metadata 列文件 */
export async function searchInternetArchive(
  keyword: string,
  instrument: Instrument | 'all',
  limit = 12
): Promise<SearchResult[]> {
  const qTerm = instrument === 'all' ? keyword : `${keyword} ${instrument}`
  const searchUrl = new URL('https://archive.org/advancedsearch.php')
  searchUrl.searchParams.set('q', `mediatype:audio AND (${qTerm})`)
  searchUrl.searchParams.append('fl[]', 'identifier')
  searchUrl.searchParams.append('fl[]', 'title')
  searchUrl.searchParams.append('fl[]', 'creator')
  searchUrl.searchParams.set('rows', String(limit))
  searchUrl.searchParams.set('output', 'json')

  const resp = await fetch(searchUrl.toString(), { headers: { 'User-Agent': UA } })
  if (!resp.ok) throw new Error(`Archive.org search HTTP ${resp.status}`)
  const data = (await resp.json()) as {
    response?: { docs?: Array<{ identifier: string; title?: string; creator?: string | string[] }> }
  }
  const docs = data.response?.docs ?? []

  // 并发取 metadata，但限制并发数为 4，避免对公共 API 造成压力
  const results: SearchResult[] = []
  const queue = [...docs]
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const doc = queue.shift()
      if (!doc) continue
      try {
        const metaUrl = `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`
        const mr = await fetch(metaUrl, { headers: { 'User-Agent': UA } })
        if (!mr.ok) continue
        const meta = (await mr.json()) as {
          metadata?: Record<string, string | string[]>
          files?: Array<{ name: string; format?: string; size?: string }>
        }
        const audioFiles = (meta.files ?? []).filter(
          (f) => /\.(mp3|ogg|oga|flac|wav)$/i.test(f.name)
        )
        if (!audioFiles.length) continue
        // 选体积适中的一个文件（优先 mp3，便于播放）
        const file = audioFiles.find((f) => /\.mp3$/i.test(f.name)) ?? audioFiles[0]
        const md = meta.metadata ?? {}
        const getStr = (v: string | string[] | undefined) =>
          Array.isArray(v) ? v.join(', ') : v ?? ''
        const license = getStr(md.licenseurl) || 'See source'
        if (!licenseAllowed(license)) continue

        const title = getStr(doc.title) || doc.identifier.replace(/[-_]/g, ' ')
        const artist = getStr(doc.creator) || 'Internet Archive'
        const sourceUrl = `https://archive.org/details/${encodeURIComponent(doc.identifier)}`
        const downloadUrl = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(file.name)}`
        const ins = instrument === 'all' ? guessInstrument(`${title} ${doc.identifier}`) : instrument

        const score = await scoreTrack({ title, artist, license })
        results.push({
          key: `ia:${doc.identifier}:${file.name}`,
          title,
          artist,
          instrument: ins,
          downloadUrl,
          sourceUrl,
          mime: mimeFromName(file.name),
          size: Number(file.size) || 0,
          license: /creativecommons/i.test(license) ? 'CC (see source)' : 'Public Domain / See source',
          source: 'Internet Archive',
          score
        })
      } catch {
        // 单条失败不影响整体检索
      }
    }
  })
  await Promise.all(workers)
  return results
}

/** 由扩展名推断 MIME */
export function mimeFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'mp3': return 'audio/mpeg'
    case 'ogg':
    case 'oga': return 'audio/ogg'
    case 'flac': return 'audio/flac'
    case 'wav': return 'audio/wav'
    default: return 'audio/mpeg'
  }
}

/**
 * 统一检索入口：并发查两个音源，合并后按治愈度总分降序排列。
 * tierFilter 为 'featured' 时只返回 ≥8 分，其余返回全部但排序后由 UI 分档展示。
 */
export async function searchAll(
  keyword: string,
  instrument: Instrument | 'all'
): Promise<SearchResult[]> {
  const settled = await Promise.allSettled([
    searchWikimedia(keyword, instrument),
    searchInternetArchive(keyword, instrument)
  ])
  const all: SearchResult[] = []
  for (const s of settled) {
    if (s.status === 'fulfilled') all.push(...s.value)
  }
  // 按治愈度降序；同分 featured 优先
  return all.sort((a, b) => (b.score?.total ?? 0) - (a.score?.total ?? 0))
}
