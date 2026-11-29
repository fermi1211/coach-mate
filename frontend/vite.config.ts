import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 建置資訊：GitHub Actions 會提供 GITHUB_SHA 等環境變數；本機打包時改讀 git
function gitSha() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

const repoUrl = process.env.GITHUB_REPOSITORY
  ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}`
  : ''

// 開發時把 /api 轉給 Go 後端 (localhost:8787)，不必處理 CORS
export default defineConfig({
  // 相對路徑：放在 GitHub Pages 的子路徑（/repo 名稱/）也能正常載入
  base: './',
  plugins: [react()],
  define: {
    __BUILD_INFO__: JSON.stringify({
      sha: gitSha(),
      time: new Date().toISOString(),
      repoUrl,
      ci: !!process.env.GITHUB_ACTIONS,
    }),
  },
  server: {
    proxy: { '/api': process.env.API_TARGET ?? 'http://localhost:8787' },
  },
})
