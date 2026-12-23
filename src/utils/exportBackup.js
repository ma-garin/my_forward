import { useEffect } from 'react'
import { readBackup } from './autoBackup'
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
  saved: '保存しました', downloaded: 'ダウンロードしました', shared: '選択したアプリに受け渡しました',
}
const UNVERIFIED = '書き込みは完了しましたが、内容を確認できませんでした。保存先に、現在の時刻のファイルが'
  + 'あるか確認してください。上書きした場合、元の内容はデータ管理の「自動バックアップ」に保存しています'

/** 結果を知らせる。途中でやめたときは何も出さず false */
function reportSaved(result, fileName, now = new Date()) {
  if (result === 'unverified') toast(UNVERIFIED, { severity: 'warning', duration: null })
  else if (MESSAGES[result]) toast(MESSAGES[result])
  else return false
  // 一部だけの書き出しでは全部は戻せないので、書き出した日に数えない
  if (fileName.startsWith(FILE_NAMES.all)) markExported(now)
  return true
}

// 上書きしたファイルの中身がどこに残っているかまで書いてあることがある。読み終わる前に消さない
const reportFailed = (message) =>
  toast(`書き出せませんでした: ${message ?? ''}`, { severity: 'error', duration: null })

/** 書き出して、結果を知らせる。書き出せたかを返す */
async function deliver(fileName, makeText, { send = saveFile, now } = {}) {
  try {
    const blob = new Blob([await makeText()], { type: 'application/json' })
    return reportSaved(await send(blob, fileName), fileName, now)
  } catch (e) {
    console.error('書き出しに失敗しました', e)
    reportFailed(e?.message)
    return false
  }
}

/**
 * 今のデータを書き出す。
 * @param {object} [opts]
 * @param {string} [opts.group] 一部だけ書き出すときのまとまり
 * @param {typeof saveFile} [opts.send] 渡し方。既定は保存先を選んでもらう
 * @returns {Promise<boolean>} 書き出せたか
 */
export function exportBackup({ group, send } = {}) {
  const now = new Date()
  const makeText = () => JSON.stringify(createBackup({ groups: group && [group], now }), null, 2)
  return deliver(`${FILE_NAMES[group ?? 'all']}_${toDateStr(now)}.json`, makeText, { send, now })
}

/** アプリの中に取ってある控えを 1 つ、そのまま書き出す */
export const exportKeptBackup = (name) => deliver(name, () => readBackup(name))

/** 書き出しの間に端末がアプリを落としても、開き直したあとに結果を知らせる */
export function useRestoredExport() {
  useEffect(() => onRestoredSave(({ result, fileName, error }) => {
    if (error !== undefined) reportFailed(error)
    else reportSaved(result, fileName)
  }), [])
}
