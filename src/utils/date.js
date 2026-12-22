/**
 * 日付と年月の部品。どこにも依存しない（相互 import を作らない）。
 *
 * `toISOString().slice(0, 10)` は UTC の日付なので、日本では朝 9 時まで
 * 前日になる。「今日」が要るところは必ず todayStr() を通す。
 */

const pad = (n) => String(n).padStart(2, '0')

export const ymStr = (y, m) => `${y}-${pad(m)}`

export function addMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return ymStr(d.getFullYear(), d.getMonth() + 1)
}

/** from から to までの月数（to のほうが後なら正） */
export function monthsBetween(from, to) {
  const [fy, fm] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  return (ty - fy) * 12 + (tm - fm)
}

/** 画面に出す年月（2026年12月） */
export const ymLabel = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月`

/** 端末の時刻での YYYY-MM-DD */
export const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const todayStr = (now = new Date()) => toDateStr(now)

/** 端末の時刻での YYYY-MM */
export const ymOfDate = (d = new Date()) => ymStr(d.getFullYear(), d.getMonth() + 1)
