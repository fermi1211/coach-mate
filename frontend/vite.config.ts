import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 開發時把 /api 轉給 Go 後端 (localhost:8787)，不必處理 CORS
export default defineConfig({
  // 相對路徑：放在 GitHub Pages 的子路徑（/repo 名稱/）也能正常載入
  base: './',
  plugins: [react()],
  server: {
    proxy: { '/api': process.env.API_TARGET ?? 'http://localhost:8787' },
  },
})
