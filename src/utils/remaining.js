import { CARDS, LIVING_CATEGORIES, loadLimit } from './ccStorage'
import { currentBillingYm, getCCTotal, signedAmount } from './finance'
import { weeklyLivingSummary } from './livingSummary'

/**
 * この支出を入れると、週の生活費とカードの上限があといくら残るか。
 *
 * 記録の読み出し（livingBase / limitBase）と計算（remainingAfter）を分けてある。
 * 金額は 1 キーごとに変わるので、そのたびに記録を読み直さないため。
 */

/** 今週の生活費の残り */
export function livingBase(now = new Date()) {
  const { remain, from, to } = weeklyLivingSummary(now)
  return { remain, from, to }
}

/** その請求月のカード上限の残り。上限を決めていなければ null */
export function limitBase(cardId, ym) {
  const limit = loadLimit(cardId)
  if (!cardId || !ym || !(limit > 0)) return null
  return { remain: limit - getCCTotal(cardId, ym).total }
}

/** 上限の行の見出し。今の請求月でなければ何月ぶんかを出す */
export function limitLabel(cardId, ym, now = new Date()) {
  const card = CARDS[cardId]
  const month = ym === currentBillingYm(card?.cutoffDay ?? 0, now) ? '今月' : `${Number(ym.slice(5))}月`
  return `${card?.shortName ?? ''} ${month}の上限`.trim()
}

/**
 * @param {object} p
 * @param {string} p.cardId @param {string} p.ym 保存先の請求月
 * @param {string} p.category @param {number} p.amount 画面の金額
 * @param {number} [p.delta] 使用分に新しく足す額。同じ場所にある記録を直すときは差だけを渡す
 * @param {object} [p.original] 直す前の記録（cardId・ym つき）。カードや分類を変えたときに、
 *   元の額がどの使用分に入っているかを見分ける
 * @param {string} [p.date] 今週の支出でなければ、今週の残りは変わらないので生活費の行を出さない
 * @param {object} [p.living] @param {object|null} [p.limit] 先に読んでおいた残り
 * @returns {{ living?: { before: number, after: number }, limit?: { before: number, after: number } }}
 */
export function remainingAfter({
  cardId, ym, category, amount, delta = amount, original, sign, transfer, date, now,
  living = LIVING_CATEGORIES.includes(category) ? livingBase(now) : null,
  limit = limitBase(cardId, ym),
}) {
  if (transfer) return {}

  const inWeek = (d) => !d || (d >= living.from && d <= living.to)
  const added = signedAmount({ amount: delta, sign })
  const row = (base, countedNow) => {
    const already = original && countedNow ? signedAmount(original) : 0
    return { before: base.remain, after: amount > 0 ? base.remain - (added - already) : base.remain }
  }

  const out = {}
  if (living && LIVING_CATEGORIES.includes(category) && inWeek(date)) {
    out.living = row(living, LIVING_CATEGORIES.includes(original?.category) && inWeek(original?.date))
  }
  if (limit) out.limit = row(limit, original?.cardId === cardId && original?.ym === ym)
  return out
}
