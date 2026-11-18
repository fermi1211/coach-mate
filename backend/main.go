// 教練小幫手 API
//
// 資料以「集合 (collection) + JSON 文件」的方式存在 SQLite：
// 前端 (網頁) 與未來的 iOS App 共用同一套 REST API。
//
//	GET    /api/health
//	GET    /api/data                      一次取回全部資料（啟動時載入）
//	GET    /api/{collection}              列出某集合
//	POST   /api/{collection}              新增（id 可由前端給，沒給就自動產生）
//	PUT    /api/{collection}/{id}         整筆覆寫
//	DELETE /api/{collection}/{id}         刪除
//	GET    /api/settings                  取得設定
//	PUT    /api/settings                  覆寫設定
//	POST   /api/import                    以備份檔整個取代資料
//	DELETE /api/data                      清除所有資料
package main

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
)

func main() {
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "coach.db"
	}
	st, err := openStore(dbPath)
	if err != nil {
		log.Fatalf("open db: %v", err)
	}
	defer st.Close()

	port := os.Getenv("PORT")
	if port == "" {
		port = "8787"
	}
	log.Printf("API listening on :%s (db: %s)", port, dbPath)
	log.Fatal(http.ListenAndServe(":"+port, withFrontend(newServer(st))))
}

// withFrontend 讓同一個程式也提供打包好的前端（npm run build 產生的 dist），
// 這樣只要跑一個程式就能用。STATIC_DIR 可指定路徑；找不到 dist 就只提供 API。
func withFrontend(api http.Handler) http.Handler {
	dir := os.Getenv("STATIC_DIR")
	if dir == "" {
		dir = filepath.Join("..", "frontend", "dist")
	}
	if _, err := os.Stat(filepath.Join(dir, "index.html")); err != nil {
		log.Printf("前端未打包（找不到 %s/index.html），只提供 API", dir)
		return api
	}
	log.Printf("前端檔案：%s", dir)
	mux := http.NewServeMux()
	mux.Handle("/api/", api)
	mux.Handle("/", http.FileServer(http.Dir(dir)))
	return mux
}
