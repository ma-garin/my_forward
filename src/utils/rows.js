import { readJson } from './storage'

const isRow = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const isSound = (x) => isRow(x) && Number.isFinite(x.amount)

/**
 * 保存された記録の一覧を読む。
 *
 * 手で直したバックアップなどで壊れた行が 1 つ混ざっただけで、画面が丸ごと
 * 開けなくなったり、合計が文字のつなぎ合わせになったりしていた。行でない
 * ものは除き、数でない金額は数に直して、残りの記録は必ず見せる。
 */
export function readRows(key) {
  const list = readJson(key, [])
  if (list.every(isSound)) return list
  return list.filter(isRow).map((x) => (isSound(x) ? x : { ...x, amount: Number(x.amount) || 0 }))
}
