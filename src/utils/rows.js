import { parseAmount } from './amount'
import { readJson } from './storage'

const isRow = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const isSound = (x) => isRow(x) && Number.isFinite(x.amount)
// 「1,200」や「￥１，２００」も読む。0 にすると、次の保存で元の金額が消える
const toYen = (v) => parseAmount(String(v ?? '').normalize('NFKC').replace(/[¥円]/g, ''))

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
  return list.filter(isRow).map((x) => (isSound(x) ? x : { ...x, amount: toYen(x.amount) }))
}
