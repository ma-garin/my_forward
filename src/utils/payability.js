import { loadAccounts, totalBalance } from './accounts'
import { cycleDatesForYm, daysUntil, isCycleClosed } from './billingCycle'
import { CARD_LIST } from './ccStorage'
import { addMonth } from './date'
import { currentBillingYm, getCCTotal } from './finance'

/**
 * カードの引き落としと口座残高の突き合わせ。
 *
 * 引き落とし予定のカード・純資産の「未払い」・支払日の前日の通知が、
 * どれもここの結果を使う（同じ請求の額が画面によって違わないように）。
 */

/**
 * まだ引き落とされていない請求。締めたものも、今のサイクルの途中のものも含む。
 *
 * 支払日が締め日より後ろのカード（15 日締め 28 日払い）では、締めた請求が
 * 2 つ同時に残る日がある。1〜3 日締め・月末払いなら、年末年始の休みで 1/4 に
 * 延びた請求が 3 つ前の請求月になる。
 */
export const UNPAID_MONTHS_BACK = 3
const CYCLE_OFFSETS = Array.from({ length: UNPAID_MONTHS_BACK + 1 }, (_, i) => i - UNPAID_MONTHS_BACK)

function unpaidCycles(now) {
  return CARD_LIST.filter((c) => !c.noBilling).flatMap((card) => {
    const current = currentBillingYm(card.cutoffDay, now)
    return CYCLE_OFFSETS.map((n) => {
      const ym = addMonth(current, n)
      const { payDate } = cycleDatesForYm(card, ym)
      return { card, ym, payDate, closed: isCycleClosed(card, ym, now), amount: getCCTotal(card.id, ym).total }
    }).filter((p) => daysUntil(p.payDate, now) >= 0)
  })
}

/** カードで使って、まだ口座から引かれていない額（今のサイクルの分を含む） */
export const unpaidTotal = (now = new Date()) =>
  unpaidCycles(now).reduce((s, p) => s + p.amount, 0)

/**
 * これから引き落とされる請求。締め日の翌日から支払日の当日まで出す。
 *
 * 締め前のものは額が動くので入れない。「支払日まで何日以内」では絞らない——
 * 締めから支払いまで 25 日ほどあるので、絞ると用意する時間のある時期に出ない。
 *
 * @returns {{ card: object, ym: string, payDate: Date, amount: number, accountId: string|null }[]} 支払日順
 */
export function upcomingPayments(now = new Date()) {
  return unpaidCycles(now)
    .filter((p) => p.closed && p.amount > 0)
    .map(({ card, ym, payDate, amount }) => ({ card, ym, payDate, amount, accountId: card.accountId ?? null }))
    .sort((a, b) => a.payDate - b.payDate)
}

// 残高を日付順に減らしていく。10 日に足りても 26 日に足りないことがある
function runDown(balance, payments) {
  let after = balance
  return payments.map(({ payDate, card, ym, amount }) => {
    after -= amount
    return { payDate, card, ym, amount, after }
  })
}

// 合計で見るときは、いちばん古い残高の日付に合わせる。日付の無い口座が
// 混ざっていれば、合計もいつの値か言えない
const oldest = (accounts) =>
  accounts.every((a) => a.updatedAt) ? accounts.map((a) => a.updatedAt).sort()[0] : undefined

/**
 * 口座ごとに、引き落としで残高がどう減るか。口座が 1 つも無ければ空。
 *
 * 引き落とし口座を選んでいないカード（消した口座を指したままのものも）は
 * accountId: null の 1 組にまとめ、全口座の合計と比べる。
 *
 * @returns {{
 *   accountId: string|null, name: string, balance: number, updatedAt?: string,
 *   rows: { payDate: Date, card: object, ym: string, amount: number, after: number }[],
 *   short: number,
 * }[]} short は、いちばん足りなくなる時点の不足額（足りていれば 0）
 */
export function paymentCoverage(now = new Date()) {
  const accounts = loadAccounts()
  if (accounts.length === 0) return []
  const payments = upcomingPayments(now)
  const known = new Set(accounts.map((a) => a.id))

  const groups = [
    ...accounts.map((a) => ({
      accountId: a.id, name: a.name, balance: totalBalance([a]), updatedAt: a.updatedAt,
      payments: payments.filter((p) => p.accountId === a.id),
    })),
    {
      accountId: null, name: '全口座の合計', balance: totalBalance(accounts), updatedAt: oldest(accounts),
      payments: payments.filter((p) => !known.has(p.accountId)),
    },
  ]
  return groups.filter((g) => g.payments.length > 0).map(({ payments: list, ...g }) => {
    const rows = runDown(g.balance, list)
    return { ...g, rows, short: Math.max(0, -Math.min(...rows.map((r) => r.after))) }
  })
}
