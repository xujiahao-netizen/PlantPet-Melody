/**
 * Preload 安全桥接层（contextIsolation=true，nodeIntegration=false）。
 * 只暴露白名单 API，渲染进程拿不到 Node/Electron 原生能力。
 * 主窗口与宠物窗口共用此 preload，通过 window.plantPet 访问。
 */

import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/types'

export interface PlantPetApi {
  // 曲库
  listTracks(): Promise<unknown[]>
  removeTrack(id: string): Promise<boolean>
  importFolder(): Promise<number>
  onLibraryChanged(cb: () => void): () => void

  // 搜索与下载
  search(keyword: string, instrument: string): Promise<unknown[]>
  download(result: unknown): Promise<{ ok: boolean; track?: unknown; message?: string }>
  cancelDownload(key: string): void
  onDownloadProgress(cb: (p: unknown) => void): () => void

  // 宠物窗口
  petHitTest(hovering: boolean): void
  petDrag(dx: number, dy: number): void
  setClickThrough(enabled: boolean): void
  petToggle(): void
  petHide(): void
  emitPlayerState(s: unknown): void
  onPetPlayerState(cb: (s: unknown) => void): () => void
  showContextMenu(payload?: unknown): void
  showMiniPanel(): void
  openSolo(spec: unknown): void
  onPetCommand(cmd: string, cb: (detail: unknown) => void): () => void

  // 桌面图标互动（桌面漫游模式）
  desktopHitTest(hovering: boolean): void
  getDesktopIcons(): Promise<unknown>
  refreshDesktopIcons(): Promise<unknown>
  desktopOpenItem(idOrPath: string): Promise<{ ok: boolean; error?: string; icon?: unknown }>
  onDesktopIcons(cb: (payload: unknown) => void): () => void
  onDesktopLayout(cb: (rect: { x: number; y: number; width: number; height: number }) => void): () => void

  // 模型亮度调试（0.55 ~ 1.9，默认 1.0；所有宠物窗口实时同步）
  setModelBrightness(v: number): void
  onModelBrightness(cb: (v: number) => void): () => void

  // 应用
  minimize(): void
  closeToTray(): void
  quit(): void
  getPaths(): Promise<{ data: string; music: string }>
  openExternal(url: string): void
}

const api: PlantPetApi = {
  listTracks: () => ipcRenderer.invoke(IPC.LIBRARY_LIST),
  removeTrack: (id) => ipcRenderer.invoke(IPC.LIBRARY_REMOVE, id),
  importFolder: () => ipcRenderer.invoke(IPC.LIBRARY_IMPORT_FOLDER),
  onLibraryChanged: (cb) => {
    const fn = () => cb()
    ipcRenderer.on(IPC.LIBRARY_CHANGED, fn)
    return () => ipcRenderer.removeListener(IPC.LIBRARY_CHANGED, fn)
  },

  search: (keyword, instrument) => ipcRenderer.invoke(IPC.SEARCH, keyword, instrument),
  download: (result) => ipcRenderer.invoke(IPC.DOWNLOAD_START, result),
  cancelDownload: (key) => ipcRenderer.send(IPC.DOWNLOAD_CANCEL, key),
  onDownloadProgress: (cb) => {
    const fn = (_e: unknown, p: unknown) => cb(p)
    ipcRenderer.on(IPC.DOWNLOAD_PROGRESS, fn)
    return () => ipcRenderer.removeListener(IPC.DOWNLOAD_PROGRESS, fn)
  },

  petHitTest: (hovering) => ipcRenderer.send(IPC.PET_HIT_TEST, hovering),
  petDrag: (dx, dy) => ipcRenderer.send(IPC.PET_DRAG, dx, dy),
  setClickThrough: (enabled) => ipcRenderer.send(IPC.PET_SET_CLICKTHROUGH, enabled),
  petToggle: () => ipcRenderer.send(IPC.PET_TOGGLE),
  petHide: () => ipcRenderer.send(IPC.PET_HIDE),
  emitPlayerState: (s) => ipcRenderer.send(IPC.PET_PLAYER_STATE, s),
  onPetPlayerState: (cb) => {
    const fn = (_e: unknown, s: unknown) => cb(s)
    ipcRenderer.on(IPC.PET_PLAYER_STATE, fn)
    return () => ipcRenderer.removeListener(IPC.PET_PLAYER_STATE, fn)
  },
  showContextMenu: (payload) => ipcRenderer.send(IPC.PET_CONTEXT_MENU, payload),
  showMiniPanel: () => ipcRenderer.send(IPC.PET_MINI_PANEL),
  openSolo: (spec) => ipcRenderer.send(IPC.PET_SOLO, spec),
  onPetCommand: (cmd, cb) => {
    const fn = (_e: unknown, detail: unknown) => cb(detail)
    ipcRenderer.on(cmd, fn)
    return () => ipcRenderer.removeListener(cmd, fn)
  },

  desktopHitTest: (hovering) => ipcRenderer.send(IPC.DESKTOP_HIT_TEST, hovering),
  getDesktopIcons: () => ipcRenderer.invoke(IPC.DESKTOP_GET_ICONS),
  refreshDesktopIcons: () => ipcRenderer.invoke(IPC.DESKTOP_REFRESH_ICONS),
  desktopOpenItem: (idOrPath) => ipcRenderer.invoke(IPC.DESKTOP_OPEN_ITEM, idOrPath),
  onDesktopIcons: (cb) => {
    const fn = (_e: unknown, payload: unknown) => cb(payload)
    ipcRenderer.on(IPC.DESKTOP_ICONS_UPDATE, fn)
    return () => ipcRenderer.removeListener(IPC.DESKTOP_ICONS_UPDATE, fn)
  },
  onDesktopLayout: (cb) => {
    const fn = (_e: unknown, rect: { x: number; y: number; width: number; height: number }) => cb(rect)
    ipcRenderer.on('desktop:relayout', fn)
    return () => ipcRenderer.removeListener('desktop:relayout', fn)
  },

  setModelBrightness: (v) => ipcRenderer.send(IPC.PET_SET_BRIGHTNESS, v),
  onModelBrightness: (cb) => {
    const fn = (_e: unknown, v: unknown) => cb(typeof v === 'number' ? v : 1)
    ipcRenderer.on(IPC.PET_BRIGHTNESS, fn)
    return () => ipcRenderer.removeListener(IPC.PET_BRIGHTNESS, fn)
  },

  minimize: () => ipcRenderer.send(IPC.APP_MINIMIZE),
  closeToTray: () => ipcRenderer.send(IPC.APP_CLOSE_TO_TRAY),
  quit: () => ipcRenderer.send(IPC.APP_QUIT),
  getPaths: () => ipcRenderer.invoke(IPC.APP_GET_PATHS),
  openExternal: (url) => ipcRenderer.send('shell:open-external', url)
}

contextBridge.exposeInMainWorld('plantPet', api)
