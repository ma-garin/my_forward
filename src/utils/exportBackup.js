import { useEffect } from 'react'
import { createBackup, markExported } from './backup'
import { toDateStr } from './date'
import { onRestoredSave, saveFile } from './saveFile'
import { toast } from './toast'

/**
 * データの書き出しと、その結果の知らせ。
 * 設定・画面が落ちたときの受け皿・開き直したあとのどこから来ても、同じ名前で書き、同じ言葉で知らせる。
 */

// all = 全部。ほかは一部だけのまとまり（backup.js の GROUPS の id）
const FILE_NAMES = {
  all: 'myforward_backup', card: 'myforward_card', history: 'myforward_salary_history', salary: 'myforward_salary',
}

const MESSAGES = {
  saved: '保存しました', downloaded: 'ダウンロードしました', shared: '選んだアプリに渡しました',
}

/** 結果を知らせる。途中でやめたときは何も出さず false */
export function reportSaved(result, fileName, now = new Date()) {
  if (!MESSAGES[result]) return false
  toast(MESSAGES[result])
  // 一部だけの書き出しでは全部は戻せないので、書き出した日に数えない
  if (fileName.startsWith(FILE_NAMES.all)) markExported(now)
  return true
}

const reportFailed = (message) => toast(`書き出せませんでした: ${message ?? ''}`, { severity: 'error' })

/**
 * 書き出して、結果を知らせる。
 * @param {object} [opts]
 * @param {string} [opts.group] 一部だけ書き出すときのまとまり
 * @param {typeof saveFile} [opts.send] 渡し方。既定は保存先を選んでもらう
 * @returns {Promise<boolean>} 書き出せたか
 */
export async function exportBackup({ group, send = saveFile } = {}) {
  try {
    const now = new Date()
    const fileName = `${FILE_NAMES[group ?? 'all']}_${toDateStr(now)}.json`
    const body = JSON.stringify(createBackup({ groups: group && [group], now }), null, 2)
    return reportSaved(await send(new Blob([body], { type: 'application/json' }), fileName), fileName, now)
  } catch (e) {
    console.error('書き出しに失敗しました', e)
    reportFailed(e?.message)
    return false
  }
}

/** 保存先を選んでいる間に端末がアプリを落としても、開き直したあとに結果を知らせる */
export function useRestoredExport() {
  useEffect(() => onRestoredSave(({ result, fileName, error }) => {
    if (error !== undefined) reportFailed(error)
    else reportSaved(result, fileName)
  }), [])
}
