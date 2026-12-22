import { readJson, writeJson } from './storage'

// 税の概算に使う本人の設定。1 つのキーに項目が並ぶので、書くときは
// ほかの項目を必ず残す（読み書きをここに集め、画面ごとに書かない）
const PROFILE_KEY = 'cc_tax_profile'

/** 年額の設定を読む。未設定・おかしな値は 0 */
export function loadProfileAmount(field) {
  const v = Number(readJson(PROFILE_KEY, {})[field])
  return Number.isFinite(v) && v > 0 ? v : 0
}

/** @returns {boolean} 保存できたか */
export const saveProfileAmount = (field, amount) =>
  writeJson(PROFILE_KEY, { ...readJson(PROFILE_KEY, {}), [field]: amount })
