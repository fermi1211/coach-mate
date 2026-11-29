# 教練小幫手

給健身教練用的管理工具：學生、課表、收費、薪資試算、客群分析。
第一階段是網頁版（電腦與手機兩種尺寸），之後會推出 iOS 版，共用同一套後端 API。

- 前端：React + TypeScript（Vite），`frontend/`
- 後端：Go + SQLite（純 Go 驅動 `modernc.org/sqlite`，不需要 cgo），`backend/`

## 本機開發

需要：Go 1.23+、Node 20+

```bash
# 終端機 1：後端 (http://localhost:8787)，資料存在 backend/coach.db
cd backend
go run .

# 終端機 2：前端 (http://localhost:5173)
cd frontend
npm install
npm run dev
```

前端的 `/api/*` 請求會由 Vite proxy 轉到 Go 後端。後端換 port 的話：`PORT=9000 go run .`，前端用 `API_TARGET=http://localhost:9000 npm run dev`。
手機測試：`npm run dev -- --host`，再用手機開電腦的區網 IP:5173。

第一次打開可以在總覽頁按「載入示範資料」，每個功能都會有東西可以看。

測試：`cd backend && go test ./...`

## 只跑一個程式（日常使用）

先把前端打包，後端就會順便提供網頁，只要開一個程式：

```bash
cd frontend && npm run build   # 改過前端才需要重跑
cd ../backend && go run .      # 打開 http://localhost:8787
```

後端會找 `../frontend/dist`，也可以用 `STATIC_DIR=/路徑 go run .` 指定。找不到就只提供 API。

在外面用手機連：電腦和手機都裝 [Tailscale](https://tailscale.com) 並登入同一個帳號，
手機開 `http://電腦的 Tailscale IP:8787`。只有你自己的裝置連得到，電腦要開著不能休眠。

## 靜態版（GitHub Pages）

不需要後端的線上試用版：資料存在使用者自己瀏覽器的 localStorage，不會上傳到任何地方。
換裝置或清除瀏覽器資料就會不見，所以設定頁的「匯出備份」很重要。

```bash
cd frontend
npm run build:static   # 輸出到 frontend/dist-static
```

推上 `main` 分支後，`.github/workflows/pages.yml` 會自動打包並發佈到 GitHub Pages。
第一次要到 repo 的 Settings → Pages，把 Source 設成「GitHub Actions」。

同一份前端程式碼，差別只在 `frontend/.env.static` 的 `VITE_STORAGE=local`：
`src/api.ts` 依這個設定決定要呼叫 Go 後端，還是讀寫瀏覽器。

## 功能

| 頁面 | 內容 |
|---|---|
| 總覽 | 本週課堂、本月實拿／收到、今天的課、堂數快用完、成交率、太久沒上課 |
| 學生 | 搜尋、在檔／待續約／封存、顏色標籤篩選、剩餘堂數、續約、自訂欄位、介紹人與關係人、代課標記；詳情裡有 InBody 量測（含照片與趨勢圖）與訓練菜單 |
| 課表 | 週檢視、排課（1／1.5 小時／自訂、每週重複、撞時段提醒）、出席狀態（已出席／遲到／缺席／扣課／取消）、檢測與成交回報、個人行程（可重複，撞課只提醒不阻擋） |
| 收費 | 收費紀錄（主約、加購自動綁主約、期限制包月、依堂數自動算到期日、拍合約／收據自動帶入堂數金額日期）、場地成本與淨收（自己接案）、公司教練薪資試算（課程收入依上課當天的合約單價計算） |
| 分析 | 月度回顧（可往前翻、跟上月比較、出缺勤含已取消）、銷售、成交率（依來源）、潛在客群名單、客群分佈、排行榜、年度比較、關鍵指標 |
| 設定 | 工作型態、計費方式、場館、預設時長、照時數扣堂、提醒門檻、外觀、自訂欄位、課程方案、薪資規則、標籤、匯出／匯入備份 |

## 程式結構

```
backend/
  main.go      進入點（PORT、DB_PATH、STATIC_DIR 環境變數），順便提供打包好的前端
  server.go    HTTP 路由
  store.go     SQLite 存取（集合 + JSON 文件）
frontend/src/
  types.ts     資料模型（iOS 版沿用同一份 JSON 結構）
  calc.ts      商業邏輯：剩餘堂數、薪資、統計
  store.tsx    資料載入與樂觀更新
  forms.tsx    共用表單（學生、排課、收費、名單）
  pages/       六個頁面
  ocr.ts       拍照辨識（Tesseract.js，在瀏覽器裡跑，辨識檔由 scripts/copy-ocr.mjs 複製到 public/ocr）
  demo.ts      示範資料
```

## API

資料以「集合 + JSON 文件」存放，集合有 `students`、`lessons`、`payments`、`leads`、`measurements`（InBody）、`workouts`（訓練菜單）、`events`（個人行程）。

| Method | Path | 說明 |
|---|---|---|
| GET | /api/health | 健康檢查 |
| GET | /api/data | 一次取回全部資料與設定 |
| GET | /api/{collection} | 列出某集合 |
| POST | /api/{collection} | 新增（沒給 id 會自動產生） |
| PUT | /api/{collection}/{id} | 新增或覆寫 |
| DELETE | /api/{collection}/{id} | 刪除 |
| GET / PUT | /api/settings | 讀取／覆寫設定 |
| POST | /api/import | 用備份檔取代全部資料 |
| DELETE | /api/data | 清除全部資料 |

## 之後

- 帳號登入（多位教練各自的資料）— 目前是單人使用，沒有驗證，不要直接放到公開網路上
- iOS App（SwiftUI）接同一套 API
