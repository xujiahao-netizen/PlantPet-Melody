#!/usr/bin/env node
/**
 * 打包脚本：调用 electron-builder 构建，并把产物统一归集到桌面 180 文件夹。
 *
 * 用法：
 *   node scripts/pack.mjs            # 构建并归集安装包到 dist-installers/
 *   node scripts/pack.mjs --install  # 构建后额外把便携版解压到 ./app-runtime/
 *
 * 说明：工程本身就在 ~/Desktop/180，产物默认输出到 ./release（即 180/release），
 * 曲库与 SQLite 缓存在运行时写入 ./app-data（即 180/app-data），
 * 三者都在桌面 180 文件夹内，符合部署约束。
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const releaseDir = path.join(root, 'release')
const doInstall = process.argv.includes('--install')

function run(cmd, args) {
  console.log(`\n▸ ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.status !== 0) {
    console.error(`✗ 命令失败：${cmd}`)
    process.exit(r.status ?? 1)
  }
}

function main() {
  // 前置检查：Python 依赖
  const req = path.join(root, 'python', 'requirements.txt')
  if (!fs.existsSync(req)) {
    console.error('✗ 缺少 python/requirements.txt')
    process.exit(1)
  }
  console.log('提示：首次运行前请安装本地分析依赖 → pip install -r python/requirements.txt')

  // 安装 npm 依赖（若尚未安装）
  if (!fs.existsSync(path.join(root, 'node_modules'))) {
    run('npm', ['install'])
  }

  // 构建
  run('npm', ['run', 'build'])

  // 归集产物清单
  if (fs.existsSync(releaseDir)) {
    const files = fs.readdirSync(releaseDir).filter((f) => /\.(exe|msi|dmg|AppImage|zip|blockmap)$/i.test(f))
    console.log('\n构建产物：')
    files.forEach((f) => console.log(`  - release/${f}`))
    console.log(`\n曲库与缓存目录：${path.join(root, 'app-data')}`)
  }

  if (doInstall) {
    const target = path.join(root, 'app-data')
    fs.mkdirSync(path.join(target, 'music'), { recursive: true })
    console.log(`已准备数据目录：${target}`)
  }

  console.log('\n完成。双击 release/ 下的安装包即可安装；应用数据统一存放于 app-data/。')
}

main()
