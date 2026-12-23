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

/**
 * PDF を読む部品（ワーカー・文字コード表）を取りにいけなかった。画面を開いたまま
 * 新しい版が公開されると古い版の部品が消えるので、アプリを読み直すまで直らない。
 */
class PartsMissingError extends Error {
  name = 'PartsMissingError'
}

async function fetchPart(url) {
  try {
    const res = await fetch(url)
    if (res.ok) return new Uint8Array(await res.arrayBuffer())
  } catch { /* 下でまとめて扱う */ }
  throw new PartsMissingError(url)
}

async function extractItems(data) {
  // pdf.js は文字コード表が無くても、読めない文字を捨てて先へ進む。
  // 「画像だけの PDF」と取り違えないよう、取れなかったことを覚えておく
  let missing = null
  /** pdf.js が付属データを求めてきたときの窓口。同梱した CMap だけを返す */
  class BundledDataFactory {
    async fetch({ kind, filename }) {
      const url = kind === 'cMapUrl' && CMAPS[`/node_modules/pdfjs-dist/cmaps/${filename}`]
      if (!url) throw new Error(`同梱していないデータです: ${filename}`)
      return fetchPart(url).catch((e) => { missing = e; throw e })
    }
  }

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
    if (missing) throw missing
    return items
      .filter((i) => i.str?.trim())
      .map((i) => ({
        text: i.str,
        x0: i.transform[4],
        top: height - i.transform[5],
        width: i.width,
        height: i.height,
      }))
  } catch (e) {
    // ワーカーの読み込み失敗は、pdf.js が専用の型を持たず文面だけで知らせてくる
    if (/fake worker/i.test(e?.message)) throw new PartsMissingError(e.message)
    throw missing ?? e
  } finally {
    await task.destroy()
  }
}

function reasonOf(e) {
  if (e?.name === 'PasswordException') return 'パスワードで保護されたPDFです。パスワードを解除してから取り込んでください'
  if (e?.name === 'InvalidPDFException') return 'PDFとして開けませんでした'
  // 自前の理由は日本語。pdf.js などの英語の文面は、読んでも次にすることが分からない
  return /[ぁ-ん]/.test(e?.message) ? e.message : '読み取れませんでした'
}

export async function parseSalaryPdf(file) {
  return parseSlipItems(await extractItems(await file.arrayBuffer()), file.name)
}

/**
 * @returns {Promise<{ salaries: object[], withholding: object[], errors: string[], needsReload: boolean }>}
 *   needsReload: 部品が取れず途中でやめた。アプリを読み直せば直る
 */
export async function parseMultiplePdfs(files) {
  const salaries = []
  const withholding = []
  const errors = []
  let needsReload = false

  for (const file of files) {
    try {
      const { type, data } = await parseSalaryPdf(file)
      ;(type === 'withholding' ? withholding : salaries).push(data)
    } catch (e) {
      if (e?.name === 'PartsMissingError') {
        needsReload = true
        break
      }
      console.warn('PDFを読み取れませんでした', e?.name, e?.message)
      errors.push(`${file.name}: ${reasonOf(e)}`)
    }
  }

  salaries.sort((a, b) => a.year - b.year || a.month - b.month)
  withholding.sort((a, b) => a.year - b.year)
  return { salaries, withholding, errors, needsReload }
}
