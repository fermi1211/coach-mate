// 載入時發現舊版留下的不完整資料：說明狀況，並提供確認補齊、下載原始資料、移除等復原方式
import { useStore } from './store'
import { today } from './util'

// 只顯示中文名稱，提示比較好讀
const FIELD_LABEL_SHORT: Record<string, string> = {
  phone: '電話', pricePerLesson: '每堂費用', owner: '學生歸屬', tags: '標籤', fields: '自訂欄位', note: '備註',
  archived: '封存狀態', createdAt: '建立日期（以今天代替）', kind: '類型', status: '狀態', method: '付款方式',
  sessions: '堂數（0）', source: '來源',
}

const LABEL = { students: '學生', lessons: '課程', payments: '收費', leads: '名單' } as const

const nameOf = (doc: unknown) => {
  const d = doc as { name?: unknown; date?: unknown; id?: unknown }
  return typeof d?.name === 'string' ? d.name : typeof d?.date === 'string' ? d.date : typeof d?.id === 'string' ? d.id : '（無法辨識）'
}

export default function DataIssuesBanner() {
  const { issues, acceptRepairs, dropBroken, toast } = useStore()
  const { repaired, broken } = issues
  if (!repaired.length && !broken.length) return null

  const downloadBroken = () => {
    const payload = { exportedAt: new Date().toISOString(), note: '教練小幫手載入時隔離的原始紀錄', records: broken.map(({ col, raw, reason }) => ({ col, reason, raw })) }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `coach-isolated-records-${today()}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="banner warn-box data-issues" role="region" aria-label="舊版資料需要處理">
      {repaired.length > 0 && (
        <div>
          <strong>有 {repaired.length} 筆舊版資料缺少部分欄位，已先用預設值補上</strong>
          <ul className="small">
            {repaired.slice(0, 5).map((r) => (
              <li key={`${r.col}-${r.doc.id}`}>{LABEL[r.col]}「{nameOf(r.doc)}」：補上 {r.filled.map((k) => FIELD_LABEL_SHORT[k] ?? k).join('、')}</li>
            ))}
            {repaired.length > 5 && <li>…還有 {repaired.length - 5} 筆</li>}
          </ul>
          <p className="muted small">請檢查這些資料（例如學生的電話、每堂費用）。確認後會把補齊的內容存起來，這個提示就不再出現。</p>
          <button type="button" className="sm primary" onClick={async () => { if (await acceptRepairs()) toast('已儲存補齊後的資料') }}>確認並儲存</button>
        </div>
      )}
      {broken.length > 0 && (
        <div>
          <strong>有 {broken.length} 筆舊版資料缺少關鍵內容，已暫時隱藏</strong>
          <ul className="small">
            {broken.slice(0, 5).map((r, i) => <li key={i}>{r.reason}</li>)}
            {broken.length > 5 && <li>…還有 {broken.length - 5} 筆</li>}
          </ul>
          <p className="muted small">其他資料不受影響。原始內容仍保留在儲存裡，可以先下載保存；如果有之前的正常備份，也可以到「設定 → 資料」匯入還原。</p>
          <div className="row wrap">
            <button type="button" className="sm" onClick={downloadBroken}>下載原始資料</button>
            <button
              type="button"
              className="sm danger ghost"
              onClick={async () => {
                if (!confirm(`從儲存中移除這 ${broken.length} 筆無法使用的舊資料？移除後無法復原，建議先下載原始資料。`)) return
                if (await dropBroken()) toast('已移除無法使用的舊資料')
              }}
            >
              移除這些資料
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
