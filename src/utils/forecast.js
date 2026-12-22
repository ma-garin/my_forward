import { cutoffDateForYm, daysUntil, startOfDay } from './billingCycle'

/**
 * 請求サイクルの途中で「締め日にいくらになりそうか」を出す。
 *
 * 経過日数で割って延ばす（1 日のペース × 日数）と、月の頭にまとまった
 * 買い物があっただけで 3 倍に膨らむ（9 日で 4 万円 → 17 万円と出た）。
 * 月の支出は日々均等ではないので、ペースは根拠にしない。
 *
 * 根拠は過去のサイクルの実績。直近 3 サイクルの変動費の中央値を「いつも
 * どおり使ったときの額」とし、今月がそれを既に超えていれば今月の実績を
 * 使う。過去が無ければ今までの分だけ（延ばさない）。
 *
 * 固定費は日割りしない（その月に必ず出ていく額として分かっている）。
 */

// 数日ぶんの実績で月末を当てても外れるだけなので、それまでは出さない
const MIN_DAYS = 3

/**
 * 請求月の期間（締め日まで）。締め日を持たない支払い元（現金・PayPay）は暦月。
 */
export function cycleRange(card, ym) {
  const [y, m] = ym.split('-').map(Number)
  const end = cutoffDateForYm(card, ym)
  const start = card.cutoffDay === 0
    ? new Date(y, m - 1, 1)
    : new Date(y, m - 1, card.cutoffDay + 1)
  return { start, end }
}

/**
 * 残りの額を締め日までの残り日数で割った「1 日あたり、あといくら使えるか」。
 *
 * forecastCycle と違って過去の実績を使わない割り算だけなので、サイクルの
 * 初日から出せる。残り日数は今日を数えない（画面の「締め日まで あと N 日」と
 * 同じ数え方）。
 *
 * 割る元は、そのカードの月間上限（basis: 'limit'）。上限を決めていなければ
 * 生活費予算（basis: 'living'）。どちらも無ければ根拠が無いので出さない。
 * 生活費予算は家計全体で 1 つなので、期間も主に使うカードの締め日で数える。
 *
 * @param {object} p
 * @param {object} p.card  CARDS の 1 件
 * @param {string} p.ym    請求月（YYYY-MM）
 * @param {number} [p.varTotal]   変動費の実績
 * @param {number} [p.fixedTotal] 固定費（上限から先に引いておく）
 * @param {number} [p.limit]      月間上限。0 なら未設定
 * @param {{ card: object, budget: number, spent: number }} [p.living]
 *   生活費予算。card は primaryCard()、budget / spent は monthly.js の
 *   livingBudgetFor(ym) / livingSpentFor(ym)
 * @param {Date} [p.now]
 * @returns {null | {
 *   basis: 'limit'|'living', remaining: number, remainingDays: number, perDay: number, over: boolean,
 * }} perDay は使い切ったとき・締め日当日（remainingDays が 0）は 0
 */
export function dailyAllowance({ card, ym, varTotal = 0, fixedTotal = 0, limit = 0, living, now = new Date() }) {
  const base = limit > 0
    ? { basis: 'limit', card, remaining: limit - fixedTotal - varTotal }
    : living?.card && living.budget > 0
      ? { basis: 'living', card: living.card, remaining: living.budget - living.spent }
      : null
  if (!base) return null

  const { start, end } = cycleRange(base.card, ym)
  const today = startOfDay(now)
  // 今のサイクルでなければ「あと使える額」は意味を持たない
  if (today < start || today > end) return null

  const { basis, remaining } = base
  const remainingDays = daysUntil(end, today)
  const perDay = remainingDays > 0 ? Math.max(0, Math.round(remaining / remainingDays)) : 0
  return { basis, remaining, remainingDays, perDay, over: remaining < 0 }
}

function median(nums) {
  const a = [...nums].sort((x, y) => x - y)
  if (a.length === 0) return null
  const mid = Math.floor(a.length / 2)
  return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2)
}

/**
 * @param {object} p
 * @param {object} p.card    CARDS の 1 件
 * @param {string} p.ym      請求月（YYYY-MM）
 * @param {number} p.varTotal   変動費の実績
 * @param {number} p.fixedTotal 固定費（日割りしない）
 * @param {number[]} [p.pastVarTotals] 直近の過去サイクルの変動費（記録のある月だけ）
 * @param {number} [p.limit]    月間上限。0 なら超過の判定をしない
 * @param {Date}   [p.now]
 * @returns {null | {
 *   start: Date, end: Date, totalDays: number, elapsedDays: number, remainingDays: number,
 *   typicalVar: number | null, forecast: number, overBy: number, safePerDay: number,
 * }}
 */
export function forecastCycle({ card, ym, varTotal = 0, fixedTotal = 0, pastVarTotals = [], limit = 0, now = new Date() }) {
  const { start, end } = cycleRange(card, ym)
  const today = startOfDay(now)

  // 表示中の月が今のサイクルでなければ予測しない
  // （終わった月は実績が確定、これからの月は割る材料がない）
  if (today < start || today > end) return null

  const totalDays = daysUntil(end, start) + 1
  const elapsedDays = Math.min(daysUntil(today, start) + 1, totalDays)
  if (elapsedDays < MIN_DAYS) return null

  const typicalVar = median(pastVarTotals)
  const forecast = Math.round(fixedTotal + Math.max(varTotal, typicalVar ?? 0))
  const remainingDays = totalDays - elapsedDays
  const overBy = limit > 0 ? Math.max(0, forecast - limit) : 0

  // 残り日数で上限に収めるには 1 日いくらまでか（上限が無ければ 0）
  const safePerDay = dailyAllowance({ card, ym, varTotal, fixedTotal, limit, now })?.perDay ?? 0

  return { start, end, totalDays, elapsedDays, remainingDays, typicalVar, forecast, overBy, safePerDay }
}
