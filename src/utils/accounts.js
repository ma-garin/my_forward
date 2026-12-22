import { daysUntil } from './billingCycle'
import { readJson, writeJson, SaveFailedError } from './storage'

/**
 * 口座残高の記録と、純資産の推移。
 *
 * 完全オフラインなので銀行とはつながらない。残高は自分で入れて、
 * アプリは「口座残高の合計 − カードの未払い」を純資産として見せる。
 *
 * 口座ごとの残高は今の値だけを持つ。増えたか減ったかを見るために、
 * 月に 1 度だけ純資産の値を snapshot として別に残す（口座単位では
 * 残さない。口座の増減より、合計がどう動いたかが知りたいため）。
 */

const KEY = 'cc_accounts'

/** @typedef {{ id: string, name: string, balance: number, updatedAt?: string }} Account */

/** @returns {Account[]} */
export const loadAccounts = () => readJson(KEY, []).filter((a) => a && a.id)

/**
 * 口座を保存する。残高が変わったものと新しく足したものには、いつの値かを書く。
 *
 * 呼ぶ側が updatedAt を付け替えていれば（同じ残高を確かめ直したとき）それを使う。
 * 名前だけ直したときに今日の残高だったことにはしない。
 *
 * @param {Account[]} list
 * @returns {boolean} 保存できたか
 */
export function saveAccounts(list, now = new Date()) {
  const stored = new Map(loadAccounts().map((a) => [a.id, a]))
  return writeJson(KEY, list.map((a) => {
    const prev = stored.get(a.id)
    const unchanged = prev ? prev.balance === a.balance : !!a.updatedAt
    const dated = a.updatedAt && a.updatedAt !== prev?.updatedAt
    return unchanged || dated ? a : { ...a, updatedAt: now.toISOString() }
  }))
}

/**
 * 口座を消す。
 * カードの引き落とし口座の指定は残しておく（無い口座は指定なしとして扱われ、
 * 元に戻せば指定も元どおりになる）。
 *
 * @throws {SaveFailedError}
 * @returns {{ undo: () => void }}
 */
export function removeAccount(id) {
  const list = loadAccounts()
  const index = list.findIndex((a) => a.id === id)
  if (index < 0) return { undo: () => {} }
  if (!saveAccounts(list.filter((a) => a.id !== id))) throw new SaveFailedError()
  return {
    undo: () => {
      const rest = loadAccounts().filter((a) => a.id !== id)
      if (!saveAccounts([...rest.slice(0, index), list[index], ...rest.slice(index)])) throw new SaveFailedError()
    },
  }
}

export function totalBalance(list = loadAccounts()) {
  return list.reduce((s, a) => s + (Number(a.balance) || 0), 0)
}

// ─── いつの残高か ────────────────────────────────────────

// 1 週間たてば引き落としや買い物で動いている。これより古い値は添えて見せる
const STALE_DAYS = 7

/**
 * 残高がいつの値かを、画面に出す形で返す。
 * @param {string} [updatedAt] ISO。日付を持たない頃に入れた残高には無い
 * @returns {{ label: string, stale: boolean }|null} 分からなければ null
 */
export function balanceDate(updatedAt, now = new Date()) {
  const at = new Date(updatedAt ?? NaN)
  if (Number.isNaN(at.getTime())) return null
  const day = `${at.getMonth() + 1}/${at.getDate()}`
  return {
    label: at.getFullYear() === now.getFullYear() ? day : `${at.getFullYear()}/${day}`,
    stale: daysUntil(now, at) >= STALE_DAYS,
  }
}

// ─── 純資産の推移 ────────────────────────────────────────

const SNAPSHOT_KEY = 'cc_networth_history'

// 5 年ぶん。これ以上は折れ線に載せても読めない
const MAX_SNAPSHOTS = 60

/** @returns {{ ym: string, value: number }[]} 古い順 */
export const loadNetWorthHistory = () => readJson(SNAPSHOT_KEY, [])

/**
 * その月の純資産を記録する。同じ月に何度呼んでも最後の値で上書きするだけで、
 * 点が増えることはない（残高を直すたびに折れ線が階段にならない）。
 *
 * 画面を開くたびに呼ばれる控えなので、同じ値なら書かず、版数も上げない
 * （上げると、家計タブを見ただけでほかのタブが全部作り直しになる）。
 *
 * @param {number} value 純資産
 * @param {string} ym    記録する月（YYYY-MM）
 * @returns {{ ym: string, value: number }[]} 更新後の履歴（古い順）
 */
export function recordNetWorth(value, ym) {
  const history = loadNetWorthHistory()
  if (!ym || !Number.isFinite(value)) return history
  const rounded = Math.round(value)
  if (history.some((s) => s.ym === ym && s.value === rounded)) return history
  const next = [...history.filter((s) => s.ym !== ym), { ym, value: rounded }]
    .sort((a, b) => (a.ym < b.ym ? -1 : 1))
    .slice(-MAX_SNAPSHOTS)
  writeJson(SNAPSHOT_KEY, next, { bump: false, quiet: true })
  return next
}

/** 直近の変化額（1 つ前の記録との差）。比べる相手がなければ null */
export function netWorthChange(history = loadNetWorthHistory()) {
  if (history.length < 2) return null
  return history[history.length - 1].value - history[history.length - 2].value
}
