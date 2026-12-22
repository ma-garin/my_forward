import { CARD_LIST, loadVar, removeVarItem, upsertVarItem, varMonths, billingYmForCard } from './ccStorage'
import { addMonth, todayStr, ymOfDate } from './date'
import { defaultExpenseCategory, loadCategories, newId, signedAmount } from './finance'
import { readJson, removeItem, writeJson } from './storage'
import { isTransitCard, transferTargetCard } from './transfer'

/**
 * 交通系 IC・電子マネーの「チャージした額」と「使った記録」の差。
 *
 * チャージはカードの利用通知で自動的に残るが、使った側（改札・物販）は
 * 取り込む口が無く手入力なので、抜けても気づけない。
 *   未記録 = チャージの累計 − 使った記録の累計 − 今の残高
 * チャージした月と使う月はずれるので、月ごとではなく最初の記録からの通算で見る。
 */

const MONTHS = 6

const balanceKey = (cardId) => `cc_ic_balance_${cardId}`

/** 今の残高。入れていなければ null（残高 0 円と区別する） */
export function loadIcBalance(cardId) {
  const v = readJson(balanceKey(cardId), null)
  return Number.isFinite(v?.balance) ? v : null
}

/** @returns {boolean} 保存できたか */
export const saveIcBalance = (cardId, balance, now = new Date()) =>
  writeJson(balanceKey(cardId), { balance, at: now.toISOString() })

export const clearIcBalance = (cardId) => removeItem(balanceKey(cardId))

// 全カードの全期間から、このカードへのチャージと、このカードで使った記録を集める。
// 月は請求月ではなく日付で決める（JCB は 15 日締めなので、9/2 の
// チャージは 8 月請求に入っている）
function collect(cardId, today) {
  const rows = []
  for (const card of CARD_LIST) {
    for (const billingYm of varMonths(card.id)) {
      for (const x of loadVar(card.id, billingYm)) {
        if (x.date > today) continue
        const ym = x.date ? x.date.slice(0, 7) : billingYm
        if (x.transfer) {
          if (transferTargetCard(x.payee, x.name) !== cardId) continue
          // 振替は signedAmount が 0 になる。ここでは移した額そのものが要る
          rows.push({ ym, date: x.date ?? '', charged: signedAmount({ ...x, transfer: false }), recorded: 0 })
        } else if (card.id === cardId) {
          rows.push({ ym, date: x.date ?? '', charged: 0, recorded: signedAmount(x) })
        }
      }
    }
  }
  return rows
}

const sum = (rows, key) => rows.reduce((s, r) => s + r[key], 0)

/**
 * @returns {{
 *   charged: number, recorded: number, balance: number|null, balanceAt: string|null,
 *   gap: number,             // 残高を入れていなければ チャージ − 記録
 *   stale: boolean,          // 残高を入れた日より後にチャージがある（差は当てにならない）
 *   since: string|null,      // 通算の始まり（YYYY-MM）
 *   months: { ym: string, charged: number, recorded: number }[], // 直近 6 ヶ月（古い順）
 * }}
 */
export function icGap(cardId, now = new Date()) {
  const rows = collect(cardId, todayStr(now))
  const charged = sum(rows, 'charged')
  const recorded = sum(rows, 'recorded')
  const saved = loadIcBalance(cardId)
  const balanceDate = saved?.at ? todayStr(new Date(saved.at)) : null
  const thisYm = ymOfDate(now)
  return {
    charged,
    recorded,
    balance: saved?.balance ?? null,
    balanceAt: saved?.at ?? null,
    gap: charged - recorded - (saved?.balance ?? 0),
    stale: balanceDate !== null && rows.some((r) => r.charged > 0 && r.date > balanceDate),
    since: rows.reduce((min, r) => (min === null || r.ym < min ? r.ym : min), null),
    months: Array.from({ length: MONTHS }, (_, i) => {
      const ym = addMonth(thisYm, i - MONTHS + 1)
      const inMonth = rows.filter((r) => r.ym === ym)
      return { ym, charged: sum(inMonth, 'charged'), recorded: sum(inMonth, 'recorded') }
    }),
  }
}

/** 未記録分をまとめて登録するときの項目名と分類。交通系でなければ使い道は決められない */
export function unrecordedLabel(cardId) {
  return isTransitCard(cardId)
    ? { name: '交通費（未記録分）', category: '交通費' }
    : { name: '未記録分', category: defaultExpenseCategory(loadCategories()) }
}

/**
 * 未記録分を今日の日付で 1 件登録する。
 * @throws {SaveFailedError}
 * @returns {{ item: object, undo: () => void }}
 */
export function registerUnrecorded(cardId, amount, now = new Date()) {
  const date = todayStr(now)
  const item = { id: newId(), ...unrecordedLabel(cardId), spendType: '消費', date, amount }
  const { ym } = upsertVarItem({ item, fromCard: cardId, fromYm: billingYmForCard(date, cardId) })
  return { item, undo: () => { removeVarItem({ id: item.id, cardId, ym }) } }
}
