import { toDateStr } from './date'

/**
 * 国民の祝日と、銀行の休み。
 *
 * 引き落としは銀行が開いている日に回るので、土日だけを見ていると祝日のぶん
 * 早い日付を出し、前日の知らせも 1 日早くなる。完全オフラインで動かすので
 * 表は持たず、祝日法の決まりから計算する（2022 年以降の決まり。法律が変わったら直す）。
 */

const FIXED = [[1, 1], [2, 11], [2, 23], [4, 29], [5, 3], [5, 4], [5, 5], [8, 11], [11, 3], [11, 23]]

// [月, 第何]。成人の日・海の日・敬老の日・スポーツの日
const MONDAYS = [[1, 2], [7, 3], [9, 3], [10, 2]]

const nthMonday = (year, month, n) =>
  1 + ((8 - new Date(year, month - 1, 1).getDay()) % 7) + (n - 1) * 7

/** 春分・秋分の日付（1980〜2099 年に使える近似式） */
const equinox = (year, base) =>
  Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4))

function buildHolidays(year) {
  const base = [
    ...FIXED,
    ...MONDAYS.map(([month, n]) => [month, nthMonday(year, month, n)]),
    [3, equinox(year, 20.8431)],
    [9, equinox(year, 23.2488)],
  ].map(([month, day]) => new Date(year, month - 1, day))
  const national = new Set(base.map(toDateStr))
  const all = new Set(national)
  const shifted = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n)

  base.forEach((date) => {
    // 振替休日: 日曜の祝日は、その後のいちばん近い祝日でない日が休みになる
    if (date.getDay() === 0) {
      let next = shifted(date, 1)
      while (national.has(toDateStr(next))) next = shifted(next, 1)
      all.add(toDateStr(next))
    }
    // 国民の休日: 祝日に挟まれた平日も休みになる（敬老の日と秋分の日の間）
    if (national.has(toDateStr(shifted(date, 2)))) all.add(toDateStr(shifted(date, 1)))
  })
  return all
}

const cache = new Map()

/** その年の祝日・振替休日・国民の休日（YYYY-MM-DD） */
export function holidaysOf(year) {
  if (!cache.has(year)) cache.set(year, buildHolidays(year))
  return cache.get(year)
}

const isYearEnd = (date) => {
  const m = date.getMonth() + 1
  const d = date.getDate()
  return (m === 12 && d === 31) || (m === 1 && d <= 3)
}

/** 銀行が休みの日か（土日・祝日・12/31〜1/3） */
export const isBankHoliday = (date) =>
  date.getDay() === 0 || date.getDay() === 6 || isYearEnd(date) || holidaysOf(date.getFullYear()).has(toDateStr(date))

/** その日が銀行の休みなら、次に開いている日 */
export function nextBusinessDay(date) {
  const d = new Date(date)
  while (isBankHoliday(d)) d.setDate(d.getDate() + 1)
  return d
}
