// 拍合約或收據自動填入：在瀏覽器裡用 Tesseract.js 辨識文字，再從文字找出堂數、金額、日期。
// 辨識引擎與語言檔由網站自己提供（public/ocr），照片不會上傳到任何地方。
import type { Worker } from 'tesseract.js'
import { isCalendarDate, pad } from './util'

export type Scanned = { sessions?: number; amount?: number; date?: string; text: string }

export type OcrProgress = { status: string; progress: number }

const STATUS_LABEL: Record<string, string> = {
  'loading tesseract core': '載入辨識引擎',
  'initializing tesseract': '準備辨識引擎',
  'loading language traineddata': '載入繁體中文資料',
  'loading language traineddata (from cache)': '載入繁體中文資料',
  'initializing api': '準備辨識',
  'recognizing text': '辨識文字中',
}
export const progressLabel = (p: OcrProgress) => STATUS_LABEL[p.status] ?? '處理中'

let workerP: Promise<Worker> | null = null
let listener: ((p: OcrProgress) => void) | null = null

function getWorker() {
  if (!workerP) {
    // 在 blob worker 裡要用絕對網址；base 是 './'，所以用目前頁面的位置組出來
    const dir = new URL('ocr/', document.baseURI).href
    workerP = import('tesseract.js')
      .then(({ createWorker }) =>
        createWorker('chi_tra', 1, {
          workerPath: dir + 'worker.min.js',
          corePath: dir,
          langPath: dir.replace(/\/$/, ''),
          gzip: true,
          logger: (m: OcrProgress) => listener?.(m),
        }),
      )
      .catch((e) => {
        workerP = null // 失敗就讓下次重新建立
        throw e
      })
  }
  return workerP
}

/** 太大的照片先縮小，辨識比較快；文字仍保持清楚 */
async function prepare(file: File): Promise<HTMLCanvasElement | File> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    return c
  } catch {
    return file
  }
}

export async function scanReceipt(file: File, onProgress?: (p: OcrProgress) => void): Promise<Scanned> {
  listener = onProgress ?? null
  try {
    const worker = await getWorker()
    const { data } = await worker.recognize(await prepare(file))
    return parseReceipt(data.text)
  } finally {
    listener = null
  }
}

// ---------------- 從文字找出欄位 ----------------

const FULL_WIDTH: Record<string, string> = { '＄': '$', '，': ',', '．': '.', '／': '/', '：': ':', '－': '-', '。': '.' }

/** 全形轉半形、拿掉字與字之間的空白（中文辨識常在每個字中間插空白） */
export function normalize(text: string) {
  let t = text
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/[＄，．／：－。]/g, (c) => FULL_WIDTH[c])
    .replace(/[ \t\u3000]+/g, '')
  // 數字被認成長得像的字母：O → 0、l／I／i／| → 1（只換緊貼數字或千分位逗號的）。
  // 連續好幾個（例如 2O,OOO）要重複套用到不再變動為止
  for (let prev = ''; prev !== t; ) {
    prev = t
    t = t.replace(/[Oo](?=,?\d)|(?<=\d,?)[Oo]/g, '0').replace(/[lIi|](?=,?\d)|(?<=\d,?)[lIi|]/g, '1')
  }
  return t
}

const toNum = (s: string) => Number(s.replace(/,/g, ''))

function findSessions(t: string) {
  // 先找明確寫「堂數」「共 N 堂」的，再找一般的「N 堂」；排除「第 N 堂」「每堂」
  const explicit = /(?:總?堂數)[:]?(\d{1,3})(?!\d)/.exec(t) ?? /(?:共計?|購買)[:]?(\d{1,3})堂/.exec(t)
  if (explicit) return Number(explicit[1])
  const all = [...t.matchAll(/(?<!第)(\d{1,3})堂(?!費)/g)].map((m) => Number(m[1])).filter((n) => n > 0 && n <= 500)
  return all.length ? Math.max(...all) : undefined
}

function findAmount(t: string) {
  const num = String.raw`(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?`
  const wan = /(\d+(?:\.\d+)?)萬/.exec(t)
  // 關鍵字後面的金額：總計、合計、實收等通常就是要的數字，取最大的那個
  const keyed = [...t.matchAll(new RegExp(String.raw`(?:總計|合計|總金額|總額|總價|實收|實付|應付|應收|金額|費用|價格|新[台臺]幣|NT\$?|\$)[:]?(?:NT\$?|\$)?` + num, 'gi'))]
    .map((m) => toNum(m[1]))
    .filter((n) => n >= 100)
  if (keyed.length) return Math.max(...keyed)
  if (wan) return Math.round(Number(wan[1]) * 10000)
  const yuan = [...t.matchAll(new RegExp(num + '元', 'g'))].map((m) => toNum(m[1])).filter((n) => n >= 100)
  return yuan.length ? Math.max(...yuan) : undefined
}

function findDate(t: string) {
  for (const m of t.matchAll(/(?<!\d)(\d{2,4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})(?!\d)/g)) {
    let y = Number(m[1])
    if (y < 1000) y += 1911 // 民國年
    const iso = `${y}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`
    if (y >= 2000 && y <= 2100 && isCalendarDate(iso)) return iso
  }
  return undefined
}

export function parseReceipt(raw: string): Scanned {
  const t = normalize(raw)
  return { sessions: findSessions(t), amount: findAmount(t), date: findDate(t), text: raw.trim() }
}
