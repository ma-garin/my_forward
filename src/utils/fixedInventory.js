import { CARD_LIST, loadFixed } from './ccStorage'
import { addMonth } from './date'
import { fixedAmountFor, isActiveForYm } from './fixedCost'
import { recentIncreases } from './priceLog'

/**
 * 固定費の棚卸し。
 *
 * 月額で見ていると 500 円の積み重ねが軽く見えるが、年で見ると
 * 解約する / しないの判断ができる金額になる。年額に直して並べる。
 *
 * 値上げは直近 3 ヶ月のものだけを出す（priceLog.recentIncreases）。
 * 一度上がったものをいつまでも出していると、見慣れて読まなくなる。
 */

/**
 * 年額換算。「今後 12 ヶ月のうち、その項目が効いている月の合計」で出す。
 * 毎月・N ヶ月ごと・1 回きり を同じ数え方で扱える。
 */
export function annualAmount(item, fromYm) {
  let total = 0
  for (let i = 0; i < 12; i++) {
    const ym = addMonth(fromYm, i)
    if (isActiveForYm(item, ym)) total += fixedAmountFor(item, ym)
  }
  return total
}

/** 支払いの間隔を人が読む形にする */
export function intervalLabel(item) {
  if (item.recurrence === 'once') return `${item.targetYm ?? ''} のみ`
  if (item.recurrence === 'interval') return `${item.intervalMonths ?? 2}ヶ月ごと`
  return '毎月'
}

/**
 * @param {string} fromYm 数え始める請求月（YYYY-MM）
 * @returns {{ rows: object[], annualTotal: number, monthlyAverage: number, increases: object[] }}
 *   rows は年額の大きい順。amount は fromYm の金額。item に _cardId / _annual / _interval を付ける
 */
export function fixedInventory(fromYm) {
  const rows = []
  for (const card of CARD_LIST) {
    for (const item of loadFixed(card.id)) {
      const annual = annualAmount(item, fromYm)
      if (annual <= 0) continue
      rows.push({ ...item, amount: fixedAmountFor(item, fromYm), _cardId: card.id, _annual: annual, _interval: intervalLabel(item) })
    }
  }
  rows.sort((a, b) => b._annual - a._annual)

  const annualTotal = rows.reduce((s, r) => s + r._annual, 0)
  return {
    rows,
    annualTotal,
    monthlyAverage: Math.round(annualTotal / 12),
    increases: recentIncreases(rows, fromYm),
  }
}
