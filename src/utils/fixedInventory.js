import { CARDS, CARD_LIST, loadFixed } from './ccStorage'
import { addMonth } from './date'
import { firstYmOf, fixedAmountFor, isActiveForYm } from './fixedCost'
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

const intervalOf = (item) => (item.recurrence === 'interval' ? item.intervalMonths : 1)
const isOnce = (item) => item.recurrence === 'once'

/** next が before の続きか（同じ名前で、終わったすぐ次の支払いから始まっている） */
function continues(before, next) {
  const first = firstYmOf(next)
  return !isOnce(before) && !isOnce(next) && !!before.endYm && !!first
    && before.name === next.name && (before.payee ?? '') === (next.payee ?? '')
    && before.endYm < first && first <= addMonth(before.endYm, Math.max(intervalOf(before), intervalOf(next)))
}

/**
 * 固定費を契約ごとにまとめる。支払い元や繰り返し方を途中の月から変えると、
 * 保存上は「終わった 1 件」と「始まる 1 件」に分かれる。別々に並べると、
 * 同じ契約を 2 つ払っているように見える。
 *
 * @returns {object[][]} 契約ごとの並び（古い順）
 */
function contractsOf(items) {
  const before = new Map()
  const used = new Set()
  for (const x of items) {
    const prev = items.find((y) => y !== x && !used.has(y) && continues(y, x))
    if (prev) { before.set(x, prev); used.add(prev) }
  }
  return items.filter((x) => !used.has(x)).map((last) => {
    const parts = [last]
    while (before.has(parts[0])) parts.unshift(before.get(parts[0]))
    return parts
  })
}

/** 分かれた契約を、金額の移り変わりを持つ 1 件に戻す。値上げを見るのに使う */
function withWholeHistory(parts) {
  const last = parts[parts.length - 1]
  let history = last.amountHistory ?? []
  for (let i = parts.length - 1; i > 0; i--) {
    // 年払いに変えたときなど、1 回の額を比べても値上げとは言えない
    if (intervalLabel(parts[i - 1]) !== intervalLabel(parts[i])) break
    history = [
      ...(parts[i - 1].amountHistory ?? []),
      { until: addMonth(firstYmOf(parts[i]), -1), amount: parts[i - 1].amount },
      ...history,
    ]
  }
  return { ...last, amountHistory: history }
}

const slash = (ym) => ym.replace('-', '/')

/** この 12 ヶ月の途中で変わること。無ければ空 */
function changeNote(now, next, fromYm) {
  if (isOnce(now)) return ''
  const first = firstYmOf(now)
  if (first > fromYm) return `${slash(first)}から`
  if (next) {
    return `${slash(firstYmOf(next))}から${next._cardId === now._cardId ? intervalLabel(next) : CARDS[next._cardId]?.shortName ?? ''}`
  }
  return now.endYm && now.endYm < addMonth(fromYm, 11) ? `${slash(now.endYm)}まで` : ''
}

/**
 * @param {string} fromYm 数え始める請求月（YYYY-MM）
 * @returns {{ rows: object[], annualTotal: number, monthlyAverage: number, increases: object[] }}
 *   rows は年額の大きい順で、1 契約 1 行。amount は fromYm の金額。item に
 *   _cardId / _annual / _interval / _note（途中で始まる・終わる・変わるとき）を付ける。
 *   もう終わったものは載せない
 */
export function fixedInventory(fromYm) {
  const all = CARD_LIST.flatMap((card) => loadFixed(card.id).map((x) => ({ ...x, _cardId: card.id })))
  const rows = []
  const alive = []
  for (const parts of contractsOf(all)) {
    const annual = parts.reduce((s, x) => s + annualAmount(x, fromYm), 0)
    if (annual <= 0) continue
    alive.push(withWholeHistory(parts))
    // 見ている月に効いている（まだ終わっていない）ほうを、その契約の 1 行にする
    const at = parts.findIndex((x) => !x.endYm || x.endYm >= fromYm)
    const now = parts[at]
    rows.push({
      ...now, amount: fixedAmountFor(now, fromYm),
      _annual: annual, _interval: intervalLabel(now), _note: changeNote(now, parts[at + 1], fromYm),
    })
  }
  rows.sort((a, b) => b._annual - a._annual)

  const annualTotal = rows.reduce((s, r) => s + r._annual, 0)
  return {
    rows,
    annualTotal,
    monthlyAverage: Math.round(annualTotal / 12),
    increases: recentIncreases(alive, fromYm),
  }
}
