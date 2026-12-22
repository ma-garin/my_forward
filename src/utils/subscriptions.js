import { addMonth } from './date'
import { countsAsSpending } from './finance'
import { loadFixed, loadVar } from './ccStorage'
import { readJson, writeJson } from './storage'

/**
 * サブスクらしい変動費の検出。
 *
 * 毎月同じ相手に同じ金額を払っているなら、それは固定費として扱うほうが
 * 集計も入力も楽になる。直近の請求月を遡って「毎月・同じ相手・同額」の
 * 変動費を見つけ、固定費化を提案する。
 *
 * 提案するだけで勝手に変換はしない。断られたものは記録して二度と出さない。
 */

// 直近何ヶ月そろっていたら提案するか。2 だと偶然の一致（同じ店で同額）を拾いすぎる
const REQUIRED_MONTHS = 3

const DISMISSED_KEY = 'cc_subs_dismissed'

/** 同じ支払いかどうかの識別子。支払先（無ければ項目名）と金額で決める */
export function subscriptionKey(item) {
  return `${(item.payee || item.name || '').trim()}|${item.amount}`
}

const loadDismissed = () => readJson(DISMISSED_KEY, [])

/** @returns {boolean} 保存できたか。できなくても提案がまた出るだけなので知らせない */
export const dismissSubscription = (key) =>
  writeJson(DISMISSED_KEY, [...new Set([...loadDismissed(), key])], { quiet: true })

/** 「非表示」の取り消し。次からまた提案に出る */
export const restoreSubscription = (key) =>
  writeJson(DISMISSED_KEY, loadDismissed().filter((k) => k !== key))

/**
 * 固定費化の候補を返す。
 *
 * @param {string} cardId
 * @param {string} ym 表示中の請求月。ここから REQUIRED_MONTHS ヶ月遡って見る
 * @returns {{ key, name, payee, amount, category, day, months }[]}
 */
export function detectSubscriptions(cardId, ym) {
  const months = Array.from({ length: REQUIRED_MONTHS }, (_, i) => addMonth(ym, -i))

  // 月ごとに「この識別子が現れたか」を数える。同月の複数回は 1 回と数える
  // （毎週のスーパーはサブスクではない。月をまたいで同額が続くものだけ拾う）
  const seen = new Map() // key -> { item, monthsHit }
  months.forEach((m) => {
    const perMonth = new Map()
    loadVar(cardId, m).forEach((item) => {
      // 返金と、毎月のチャージ（振替）は対象外。振替を固定費にすると支出に化ける
      if (item.sign === 1 || !countsAsSpending(item)) return
      if (!(item.payee || item.name)) return
      perMonth.set(subscriptionKey(item), item)
    })
    perMonth.forEach((item, key) => {
      // 新しい月から見ているので、最初に見つけたものが最新（項目名・支払日を使う）
      const entry = seen.get(key) ?? { item, monthsHit: 0 }
      entry.monthsHit += 1
      seen.set(key, entry)
    })
  })

  const dismissed = new Set(loadDismissed())
  const fixedKeys = new Set(loadFixed(cardId).flatMap((f) => [
    subscriptionKey(f),
    `${(f.name || '').trim()}|${f.amount}`,
  ]))

  const out = []
  seen.forEach(({ item, monthsHit }, key) => {
    if (monthsHit < REQUIRED_MONTHS) return
    if (dismissed.has(key)) return
    if (fixedKeys.has(key)) return         // すでに固定費として持っている
    out.push({
      key,
      name: item.name,
      payee: item.payee ?? '',
      amount: item.amount,
      category: item.category,
      day: item.date ? parseInt(item.date.slice(8), 10) : undefined,
      months: monthsHit,
    })
  })
  return out.sort((a, b) => b.amount - a.amount)
}
