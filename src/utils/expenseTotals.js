import { SPEND_TYPES } from './ccStorage'
import { countsAsSpending, fmt, signedAmount } from './finance'

/** 金額の表記。返金が上回った合計はマイナスになるので、符号は ¥ の前に置く */
export const yen = (n) => (n < 0 ? `−¥${fmt(-n)}` : `¥${fmt(n)}`)

/**
 * 項目別・支払い元別などの集計（多い順）。
 *
 * 返金は引き、振替は数えない。画面ごとに足し方を書いていたときは、
 * カテゴリ別の画面だけ返金を支出として足していて、合計と合わなかった。
 *
 * @param {object[]} items 支出の行
 * @param {(item: object) => string} keyOf まとめる単位
 * @returns {{ label: string, amount: number }[]} 返金が上回った項目は amount がマイナス
 */
export function sumBy(items, keyOf) {
  const map = new Map()
  items.filter(countsAsSpending).forEach((x) => {
    const label = keyOf(x) || '未分類'
    map.set(label, (map.get(label) ?? 0) + signedAmount(x))
  })
  return [...map].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount)
}

/**
 * 割合の分母と計算。返金が上回った項目は「全体の何%」と言えないので null
 * （全額返品して差し引き 0 円なら、上回ってはいないので 0%）。
 * 分母も支出が残っている項目だけで作る（合計で割ると 100% を超える）。
 */
export function shares(rows) {
  const base = rows.reduce((s, r) => s + Math.max(r.amount, 0), 0)
  const pctOf = (amount) => (amount > 0 ? Math.round((amount / base) * 100) : 0)
  return rows.map((r) => ({ ...r, pct: r.amount < 0 ? null : pctOf(r.amount) }))
}

/** 消費・投資・浪費の額と割合。消費分類グラフと家計診断が同じ数字を出すように、ここで数える */
export function spendTypeShares(varList) {
  const sums = new Map(sumBy(varList, (x) => x.spendType ?? '消費').map((r) => [r.label, r.amount]))
  return shares(SPEND_TYPES.map((label) => ({ label, amount: sums.get(label) ?? 0 })))
}
