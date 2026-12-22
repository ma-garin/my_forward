import { addMonth } from './date'
import { amountChanges } from './fixedCost'
import { readJson } from './storage'

/**
 * 固定費の金額が変わった記録。
 *
 * 前の金額は固定費そのもの（amountHistory）が持っている。以前は金額を
 * 書き換えると前の値が残らなかったので `cc_fixed_price_log` に控えていた。
 * その頃の控えは読むだけ使い、もう書かない（同じ事実を 2 箇所に持たない）。
 */

const LEGACY_KEY = 'cc_fixed_price_log'

// 「最近の値上げ」として見せる月数。棚卸しと家計診断で同じ長さにする
const RECENT_MONTHS = 3

/**
 * 金額が変わった記録。新しい順。
 * @param {object[]} items 今ある固定費。消したものの記録は返さない
 * @returns {{ id: string, name: string, ym: string, from: number, to: number }[]}
 */
export function priceChanges(items) {
  const alive = new Set(items.map((x) => x.id))
  const own = items.flatMap((x) => amountChanges(x).map((c) => ({ id: x.id, name: x.name, ...c })))
  const known = new Set(own.map((c) => `${c.id}|${c.ym}`))
  const legacy = readJson(LEGACY_KEY, [])
    .filter((c) => alive.has(c.id) && !known.has(`${c.id}|${c.ym}`))
  return [...own, ...legacy].sort((a, b) => (a.ym < b.ym ? 1 : a.ym > b.ym ? -1 : 0))
}

/**
 * ym から見て最近（ym を含む 3 ヶ月）に上がり、ym の時点でもまだ高いもの。新しい順。
 *
 * もう解約したものは出さない。上がったあとに下がっていれば、いちばん下がった額までの差で
 * 出す（元の額まで戻したものは出ない。戻してからまた上げても、同じ値上げを 2 回数えない）。
 */
export function recentIncreases(items, ym) {
  const since = addMonth(ym, -(RECENT_MONTHS - 1))
  const alive = items.filter((x) => !x.endYm || x.endYm >= ym)
  const changes = priceChanges(alive).filter((c) => c.ym >= since && c.ym <= ym)
  return changes
    .map((c) => ({
      ...c,
      to: Math.min(...changes.filter((x) => x.id === c.id && x.ym >= c.ym).map((x) => x.to)),
    }))
    .filter((c) => c.to > c.from)
}
