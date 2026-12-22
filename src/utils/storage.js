import { bumpDataVersion } from './dataVersion'

/**
 * localStorage への書き込みの入口。
 *
 * 以前は保存関数ごとに try/catch で握りつぶして console.warn だけを出して
 * いたため、容量不足で保存できていなくても画面は「追加しました」と言っていた。
 * 書き込みはここを通し、
 *   ・書けたかどうかを必ず返す
 *   ・書けなかったら onSaveFailed の購読者（ToastHost）に知らせる
 *   ・書けたときだけ版数を上げる（呼び忘れると他のタブに反映されない）
 */

const listeners = new Set()

/** 保存に失敗したときに呼ばれる。戻り値は購読の解除 */
export function onSaveFailed(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 複数のキーにまたがる保存の途中で失敗したことを伝える */
export class SaveFailedError extends Error {
  constructor(message = '保存できませんでした') {
    super(message)
    this.name = 'SaveFailedError'
  }
}

/**
 * @param {string} key
 * @param {string} value
 * @param {{ bump?: boolean, quiet?: boolean }} [opts]
 *   bump:  集計に影響しない表示の好みなら false
 *   quiet: 失敗しても知らせない（補助的な記録）
 * @returns {boolean} 書けたか
 */
export function writeItem(key, value, { bump = true, quiet = false } = {}) {
  try {
    localStorage.setItem(key, value)
  } catch (e) {
    console.warn(`保存できませんでした: ${key}`, e)
    if (!quiet) listeners.forEach((fn) => fn(key, e))
    return false
  }
  if (bump) bumpDataVersion()
  return true
}

export const writeJson = (key, value, opts) => writeItem(key, JSON.stringify(value), opts)

export function removeItem(key, { bump = true } = {}) {
  localStorage.removeItem(key)
  if (bump) bumpDataVersion()
}

/** 壊れた値・無い値・fallback と種類（配列 / オブジェクト）の違う値は fallback */
export function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return fallback
    const v = JSON.parse(raw)
    if (v == null) return fallback
    if (Array.isArray(fallback)) return Array.isArray(v) ? v : fallback
    if (typeof fallback === 'object' && fallback && (typeof v !== 'object' || Array.isArray(v))) return fallback
    return v
  } catch {
    return fallback
  }
}
