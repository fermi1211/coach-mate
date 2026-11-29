/** 由 vite.config.ts 在打包時注入，用來在「設定 → 關於」顯示目前是哪一版 */
declare const __BUILD_INFO__: {
  /** 完整 commit SHA；取不到時是空字串 */
  sha: string
  /** 打包時間（ISO 8601，UTC） */
  time: string
  /** GitHub repo 網址；只有在 GitHub Actions 打包時才有 */
  repoUrl: string
  /** 是否由 GitHub Actions 打包（也就是正式發布的版本） */
  ci: boolean
}
