import './styles/main.css'
import { mountApp } from './ui/app'

const root = document.getElementById('app')

if (root) {
  try {
    mountApp(root)
  } catch (err) {
    console.error(err)
    root.innerHTML = `<div class="fatal"><h1>页面初始化失败</h1><p>${String(err)}</p><p>请刷新重试；若仍失败，请在项目目录运行 <code>npm run dev</code> 或查看控制台。</p></div>`
  }
}
