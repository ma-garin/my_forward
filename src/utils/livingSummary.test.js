import { describe, it, expect, beforeEach } from 'vitest'
import { weeklyLivingSummary } from './livingSummary'
import { CARDS, getBillingYmForDate, getThisWeekRange, saveLivingUnit } from './ccStorage'

beforeEach(() => localStorage.clear())

// 「今週」は実行日によって変わるので、範囲そのものを基準に組み立てる
const { weekStartStr, weekEndStr } = getThisWeekRange()

const shift = (dateStr, days) => {
  const [y, m, d] = dateStr.split('-').map(Number)
  const t = new Date(y, m - 1, d + days)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

/** JCB の、その日付が属する請求月に変動費を 1 件置く */
const putJcb = (date, item) => {
  const ym = getBillingYmForDate(date, CARDS.jcb.cutoffDay)
  const key = `cc_var_jcb_${ym}`
  const list = JSON.parse(localStorage.getItem(key) ?? '[]')
  list.push({ id: `${date}-${item.amount}`, date, ...item })
  localStorage.setItem(key, JSON.stringify(list))
}

describe('今週の生活費', () => {
  it('週の中の生活費だけを数える', () => {
    putJcb(weekStartStr, { amount: 1200, category: '食費' })
    putJcb(weekEndStr,   { amount: 800,  category: '日用品' })
    putJcb(shift(weekStartStr, -1), { amount: 5000, category: '食費' })   // 先週
    putJcb(shift(weekEndStr, 1),    { amount: 5000, category: '食費' })   // 来週

    expect(weeklyLivingSummary().used).toBe(2000)
  })

  it('生活費以外の分類は数えない', () => {
    putJcb(weekStartStr, { amount: 1000, category: '食費' })
    putJcb(weekStartStr, { amount: 9000, category: '交際費' })

    expect(weeklyLivingSummary().used).toBe(1000)
  })

  it('予算と残りを出す', () => {
    saveLivingUnit(10000)
    putJcb(weekStartStr, { amount: 2500, category: '生活費' })

    const s = weeklyLivingSummary()
    expect(s.budget).toBe(10000)
    expect(s.remain).toBe(7500)
    expect(s.pct).toBe(25)
  })

  it('未設定なら既定の週予算 10,000 を使う', () => {
    expect(weeklyLivingSummary().budget).toBe(10000)
  })

  it('予算 0 でも割合は 0（0 除算にしない）', () => {
    saveLivingUnit(0)
    putJcb(weekStartStr, { amount: 2500, category: '生活費' })

    const s = weeklyLivingSummary()
    expect(s.budget).toBe(0)
    expect(s.pct).toBe(0)
    expect(Number.isFinite(s.pct)).toBe(true)
  })

  it('週の範囲を返す（ウィジェットが古さの判定に使う）', () => {
    const s = weeklyLivingSummary()
    expect(s.from).toBe(weekStartStr)
    expect(s.to).toBe(weekEndStr)
    expect(s.from <= s.to).toBe(true)
  })

  it('カードをまたいで合算する', () => {
    putJcb(weekStartStr, { amount: 1000, category: '食費' })
    const smbcYm = getBillingYmForDate(weekStartStr, CARDS.smbc.cutoffDay)
    localStorage.setItem(`cc_var_smbc_${smbcYm}`, JSON.stringify([
      { id: 's1', date: weekStartStr, amount: 400, category: '日用品' },
    ]))

    expect(weeklyLivingSummary().used).toBe(1400)
  })
})

// 締め日をまたぐ週は、記録が 2 つの請求月に分かれて入っている。上の検査は「今週」で
// 組み立てるので、またぐ週に走らせたときしかここを通らない。日付を固定して必ず通す
describe('請求月をまたぐ週', () => {
  it('締め日（15 日）の前と後、どちらの記録も数える', () => {
    putJcb('2026-12-14', { amount: 1200, category: '食費' })     // 11 月の請求
    putJcb('2026-12-18', { amount: 800,  category: '日用品' })   // 12 月の請求
    expect(JSON.parse(localStorage.getItem('cc_var_jcb_2026-11'))).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem('cc_var_jcb_2026-12'))).toHaveLength(1)

    const s = weeklyLivingSummary(new Date(2026, 11, 16))
    expect([s.from, s.to]).toEqual(['2026-12-13', '2026-12-19'])
    expect(s.used).toBe(2000)
    expect(s.list).toHaveLength(2)
  })

  it('月末締めのカードは、月（年）をまたぐ週で両方の月を数える', () => {
    localStorage.setItem('cc_var_smbc_2026-12', JSON.stringify([
      { id: 'a', date: '2026-12-30', amount: 700, category: '食費' },
    ]))
    localStorage.setItem('cc_var_smbc_2027-01', JSON.stringify([
      { id: 'b', date: '2027-01-02', amount: 300, category: '食費' },
    ]))

    expect(weeklyLivingSummary(new Date(2027, 0, 1)).used).toBe(1000)
  })

  it('またがない週は、同じ記録を 2 回数えない', () => {
    putJcb('2026-12-21', { amount: 500, category: '食費' })

    const s = weeklyLivingSummary(new Date(2026, 11, 22))
    expect(s.used).toBe(500)
    expect(s.list).toHaveLength(1)
  })
})
