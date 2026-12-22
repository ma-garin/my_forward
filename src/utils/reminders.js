import { yen } from './expenseTotals'
import { getCCTotal } from './finance'
import { CARD_LIST, getBillingYmForDate } from './ccStorage'
import { cycleDatesForYm, daysUntil, fmtCycleDate } from './billingCycle'
import { addMonth, toDateStr } from './date'
import { paymentCoverage } from './payability'
import { writeItem } from './storage'

/**
 * 締め日・支払日のリマインダー。
 *
 * どちらも日付が先に決まっていて、金額も締め日の時点で確定するので、
 * 前もって組んでおく通知に向いている。逆に週予算のような後から動く数字は、
 * 通知にすると古い値が届くのでここでは扱わない（ホーム画面ウィジェットの役目）。
 *
 * 予定はアプリを開くたびに組み直す。手で入れた支出で金額が変わるため、
 * 一度組んだきりにすると古い金額が届く。
 */

export const REMINDERS_KEY = 'cc_reminders_enabled'

// 通知 ID はカードと月から決める。組み直すたびに同じ ID を上書きするので、
// 消し忘れた予定が二重に残らない
const ID_BASE = 7100
const MONTHS_BACK = 2      // 締めたあとの支払いが残りうる月数
const MONTHS_AHEAD = 2     // 今の請求月から何ヶ月先まで組むか
const CYCLES = MONTHS_BACK + MONTHS_AHEAD + 1
const ID_RANGE = 1000      // このリマインダーが使う ID の幅

const CUTOFF_HOUR = 9      // 締め日当日の朝
const PAY_EVE_HOUR = 20    // 支払日の前日の夜（残高を用意する時間を取る）

export function loadRemindersEnabled() {
  try {
    return localStorage.getItem(REMINDERS_KEY) === '1'
  } catch {
    return false
  }
}

/** @returns {boolean} 保存できたか */
export const saveRemindersEnabled = (on) =>
  writeItem(REMINDERS_KEY, on ? '1' : '0', { bump: false })

/** このリマインダーが登録した通知か。他の用途の予定を消さないために使う */
export function isReminderId(id) {
  return Number.isInteger(id) && id >= ID_BASE && id < ID_BASE + ID_RANGE
}

const at = (date, hour) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0, 0)

const dayBefore = (date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1)

/** 引き落としに足りないときだけ、本文に足す一言 */
function shortageNote(coverage, card, ym) {
  for (const { balance, rows } of coverage) {
    const row = rows.find((r) => r.card.id === card.id && r.ym === ym)
    if (row && row.after < 0) return `。口座残高 ${yen(balance)}・不足 ${yen(-row.after)}`
  }
  return ''
}

/**
 * これから届く予定を組み立てる。通知を出さずに一覧を作れるので、
 * 設定画面のプレビューとテストの両方から同じものを使える。
 *
 * @param {Date} now 基準時刻
 * @returns {{ id: number, at: Date, title: string, body: string }[]} 早い順
 */
export function buildSchedule(now = new Date()) {
  const out = []
  const coverage = paymentCoverage(now)

  CARD_LIST.forEach((card, cardIndex) => {
    // 現金など請求サイクルを持たないものに締め日・支払日は無い
    if (card.noBilling) return
    // 締めたぶんの支払いがまだ残っていることがある。支払日が締め日より後ろの
    // カード（15 日締め 28 日払い）では、2 つ前の請求がまだ引き落とされていない
    const startYm = addMonth(getBillingYmForDate(toDateStr(now), card.cutoffDay), -MONTHS_BACK)

    for (let i = 0; i < CYCLES; i++) {
      const ym = addMonth(startYm, i)
      const { cutoffDate, payDate } = cycleDatesForYm(card, ym)
      const total = getCCTotal(card.id, ym).total
      const slot = ID_BASE + (cardIndex * CYCLES + i) * 2

      if (daysUntil(cutoffDate, now) >= 0) {
        out.push({
          id: slot,
          at: at(cutoffDate, CUTOFF_HOUR),
          title: `${card.shortName} 今日が締め日`,
          body: `ここまでの利用 ${yen(total)}。今日を過ぎた分は翌月の請求になります。`,
        })
      }

      const eve = dayBefore(payDate)
      // 使っていないカードや返金が上回った月は、引き落とし自体が無い
      if (total > 0 && daysUntil(eve, now) >= 0) {
        out.push({
          id: slot + 1,
          at: at(eve, PAY_EVE_HOUR),
          title: `${card.shortName} 明日が引き落とし`,
          body: `${yen(total)}（${fmtCycleDate(payDate)}）${shortageNote(coverage, card, ym)}`,
        })
      }
    }
  })

  // 時刻まで見ると過ぎているものは届かないので落とす
  return out
    .filter((n) => n.at.getTime() > now.getTime())
    .sort((a, b) => a.at - b.at)
}
