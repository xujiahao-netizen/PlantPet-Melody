/**
 * 下载器：支持 Range 断点续传、进度反馈、失败重试、取消、文件名清洗。
 * 下载完成后自动写入曲库索引（由调用方注入 onComplete）。
 *
 * 实现要点：
 *  - 每个任务一个 AbortController，支持取消
 *  - 已存在 .part 文件时从断点继续：Range: bytes=N-
 *  - 服务端返回 200 而非 206 时说明不支持断点，从头写
 *  - 指数退避重试（默认 3 次）
 *  - 边下载边把数据块写入文件流，不占用大内存
 */

import { createWriteStream, existsSync, statSync, renameSync, mkdirSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import type { DownloadProgress, SearchResult } from '../shared/types'

const UA = 'PlantPetMelody/1.0 (desktop healing-music app; contact: local-user@example.com)'

/** Windows 非法文件名字符 + 控制字符 */
const ILLEGAL = /[<>:"/\\|?*\x00-\x1F]/g

/** 清洗文件名为 Windows 可用名，长度上限 120 */
export function sanitizeFileName(name: string): string {
  return name
    .replace(ILLEGAL, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'untitled'
}

/** 由 MIME 推断扩展名 */
function extFromMime(mime: string): string {
  const map: Record<string, string> = {
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/ogg': '.ogg',
    'audio/flac': '.flac',
    'audio/x-flac': '.flac',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav'
  }
  return map[mime] ?? '.mp3'
}

export class Downloader {
  private controllers = new Map<string, AbortController>()
  private musicDir: string

  constructor(musicDir: string) {
    this.musicDir = musicDir
    mkdirSync(musicDir, { recursive: true })
  }

  cancel(key: string): void {
    this.controllers.get(key)?.abort()
    this.controllers.delete(key)
  }

  /**
   * 下载单个结果。
   * @param result 候选曲目
   * @param onProgress 进度回调（节流后调用）
   */
  async download(
    result: SearchResult,
    onProgress: (p: DownloadProgress) => void
  ): Promise<{ filePath: string; title: string }> {
    const controller = new AbortController()
    this.controllers.set(result.key, controller)

    const fileName = sanitizeFileName(`${result.title} - ${result.artist}`) + extFromMime(result.mime)
    const finalPath = path.join(this.musicDir, fileName)
    const partPath = `${finalPath}.part`

    const MAX_RETRY = 3
    let lastError: unknown

    for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
      if (controller.signal.aborted) break
      try {
        // 断点：读取 .part 已有字节
        let start = 0
        if (existsSync(partPath)) start = statSync(partPath).size

        const headers: Record<string, string> = { 'User-Agent': UA }
        if (start > 0) headers.Range = `bytes=${start}-`

        const resp = await fetch(result.downloadUrl, {
          headers,
          signal: controller.signal
        })

        if (!resp.ok && resp.status !== 206) {
          throw new Error(`HTTP ${resp.status} ${resp.statusText}`)
        }

        // 服务端忽略 Range 返回 200：从头开始，清掉旧 .part
        const supportsRange = resp.status === 206
        if (start > 0 && !supportsRange) {
          await fs.unlink(partPath).catch(() => {})
          start = 0
        }

        const total =
          start + (Number(resp.headers.get('content-length')) || result.size || 0)
        let received = start
        let lastEmit = 0

        onProgress({
          key: result.key,
          title: result.title,
          percent: total > 0 ? Math.round((received / total) * 100) : 0,
          received,
          total,
          status: attempt > 0 ? 'retrying' : 'downloading',
          attempt
        })

        if (!resp.body) throw new Error('响应无数据体')

        // 用 Readable.fromWeb 转 Node 流，按块写入 .part
        const reader = (Readable as unknown as {
          fromWeb(stream: ReadableStream<Uint8Array>): NodeJS.ReadableStream
        }).fromWeb(resp.body)

        const writeStream = createWriteStream(partPath, {
          flags: supportsRange && start > 0 ? 'a' : 'w'
        })

        // 逐块累计进度，避免用 transform 增加复杂度
        reader.on('data', (chunk: Buffer | Uint8Array) => {
          received += chunk.length
          const now = Date.now()
          if (now - lastEmit > 120 || received >= total) {
            lastEmit = now
            onProgress({
              key: result.key,
              title: result.title,
              percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0,
              received,
              total,
              status: 'downloading',
              attempt
            })
          }
        })

        await pipeline(reader, writeStream)

        // 校验：至少拿到一些数据
        if (statSync(partPath).size === 0) throw new Error('下载文件为空')

        renameSync(partPath, finalPath)
        this.controllers.delete(result.key)
        onProgress({
          key: result.key,
          title: result.title,
          percent: 100,
          received: statSync(finalPath).size,
          total,
          status: 'done',
          attempt
        })
        return { filePath: finalPath, title: result.title }
      } catch (err) {
        if (controller.signal.aborted) {
          this.controllers.delete(result.key)
          onProgress({
            key: result.key, title: result.title,
            percent: 0, received: 0, total: 0,
            status: 'cancelled', attempt
          })
          throw err
        }
        lastError = err
        if (attempt < MAX_RETRY) {
          onProgress({
            key: result.key, title: result.title,
            percent: 0, received: 0, total: 0,
            status: 'retrying', attempt: attempt + 1,
            message: `第 ${attempt + 1} 次重试`
          })
          // 指数退避：1s, 2s, 4s
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
        }
      }
    }

    this.controllers.delete(result.key)
    onProgress({
      key: result.key, title: result.title,
      percent: 0, received: 0, total: 0,
      status: 'error', attempt: MAX_RETRY,
      message: lastError instanceof Error ? lastError.message : String(lastError)
    })
    throw lastError instanceof Error ? lastError : new Error('下载失败')
  }
}
