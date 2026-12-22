/**
 * 給与明細・源泉徴収票の PDF を端末の中だけで読む。
 *
 * pdf.js は大きいので、このファイルは取り込むときに動的 import される
 * （起動時の JS に入れない）。文字の読み方は salarySlip.js が持つ。
 *
 * legacy ビルドを使うのは、更新の止まった Android WebView でも動かすため。
 */
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { parseSlipItems } from './salarySlip'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

// 日本語の文字コード表（CMap）。フォントを埋め込んでいない PDF
// （「ＭＳ ゴシック」を名前だけで指定する帳票ソフトのもの）は、これが無いと
// 1 文字も読めない。外から取りに行かず、日本語の分だけアプリに入れる。
const CMAPS = import.meta.glob([
  '/node_modules/pdfjs-dist/cmaps/{H,V,EUC-*,RKSJ-*,78*,83pv-*,90*,Add-*,Ext-*}.bcmap',
  '/node_modules/pdfjs-dist/cmaps/{Adobe-Japan1-*,UniJIS-UCS2-*,UniJIS-UTF16-*,UniJIS2004-UTF16-*}.bcmap',
], { query: '?url', import: 'default', eager: true })

/** pdf.js が付属データを求めてきたときの窓口。同梱した CMap だけを返す */
class BundledDataFactory {
  async fetch({ kind, filename }) {
    const url = kind === 'cMapUrl' && CMAPS[`/node_modules/pdfjs-dist/cmaps/${filename}`]
    if (!url) throw new Error(`同梱していないデータです: ${filename}`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`読み込めませんでした: ${filename}`)
    return new Uint8Array(await res.arrayBuffer())
  }
}

async function extractItems(data) {
  const task = pdfjsLib.getDocument({
    data,
    BinaryDataFactory: BundledDataFactory,
    cMapPacked: true,
    useWorkerFetch: false,
    // 文字を取り出すだけで描かないので、フォントは登録しない
    disableFontFace: true,
  })
  try {
    const doc = await task.promise
    const page = await doc.getPage(1)
    const { height } = page.getViewport({ scale: 1 })
    const { items } = await page.getTextContent()
    return items
      .filter((i) => i.str?.trim())
      .map((i) => ({
        text: i.str,
        x0: i.transform[4],
        top: height - i.transform[5],
        width: i.width,
        height: i.height,
      }))
  } finally {
    await task.destroy()
  }
}

function reasonOf(e) {
  if (e?.name === 'PasswordException') return 'パスワード付きのPDFです。パスワードを外してから取り込んでください'
  if (e?.name === 'InvalidPDFException') return 'PDFとして開けませんでした'
  return e?.message ?? '読めませんでした'
}

export async function parseSalaryPdf(file) {
  return parseSlipItems(await extractItems(await file.arrayBuffer()), file.name)
}

/** @returns {Promise<{ salaries: object[], withholding: object[], errors: string[] }>} */
export async function parseMultiplePdfs(files) {
  const salaries = []
  const withholding = []
  const errors = []

  for (const file of files) {
    try {
      const { type, data } = await parseSalaryPdf(file)
      ;(type === 'withholding' ? withholding : salaries).push(data)
    } catch (e) {
      errors.push(`${file.name}: ${reasonOf(e)}`)
    }
  }

  salaries.sort((a, b) => a.year - b.year || a.month - b.month)
  withholding.sort((a, b) => a.year - b.year)
  return { salaries, withholding, errors }
}
