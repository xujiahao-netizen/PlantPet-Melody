import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import electron from 'vite-plugin-electron'
import renderer from 'vite-plugin-electron-renderer'
import { resolve } from 'node:path'

// Vite 同时负责三件事：
// 1. 构建 Vue 主窗口与宠物窗口两个 HTML 入口
// 2. 通过 vite-plugin-electron 把 electron/*.ts 编译到 dist-electron/
// 3. 开发模式下自动重启 Electron 主进程
export default defineConfig({
  plugins: [
    vue(),
    electron([
      {
        entry: 'electron/main.ts',
        // 主进程改动后重启整个应用
        onstart(options) {
          options.startup()
        },
        vite: {
          build: { outDir: 'dist-electron', emptyOutDir: false }
        }
      },
      {
        entry: 'electron/preload.ts',
        onstart(options) {
          // preload 改动后只需刷新渲染进程
          options.reload()
        },
        vite: {
          build: { outDir: 'dist-electron', emptyOutDir: false }
        }
      }
    ]),
    renderer()
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        pet: resolve(__dirname, 'pet.html')
      }
    }
  },
  // 开发服务器固定端口，避免主进程 loadURL 时端口漂移
  server: { port: 5173, strictPort: true }
})
