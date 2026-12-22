import { describe, it, expect } from 'vitest'
import { addMonth, monthsBetween, todayStr, toDateStr, ymOfDate, ymStr } from './date'

describe('年月の計算', () => {
  it('1 桁の月は 0 で埋める', () => {
    expect(ymStr(2026, 3)).toBe('2026-03')
  })

  it('年をまたいで進む・戻る', () => {
    expect(addMonth('2026-12', 1)).toBe('2027-01')
    expect(addMonth('2026-01', -1)).toBe('2025-12')
    expect(addMonth('2026-05', 0)).toBe('2026-05')
    expect(addMonth('2026-11', -23)).toBe('2024-12')
  })

  it('月数は後ろへ進むほど正', () => {
    expect(monthsBetween('2026-11', '2027-02')).toBe(3)
    expect(monthsBetween('2027-02', '2026-11')).toBe(-3)
    expect(monthsBetween('2026-05', '2026-05')).toBe(0)
  })
})

describe('今日の日付', () => {
  it('端末の時刻で決める（日付が変わった直後でも、夜中の直前でも同じ日）', () => {
    expect(todayStr(new Date(2026, 11, 22, 0, 30))).toBe('2026-12-22')
    expect(todayStr(new Date(2026, 11, 22, 23, 59))).toBe('2026-12-22')
    expect(ymOfDate(new Date(2027, 0, 1, 0, 0))).toBe('2027-01')
    expect(toDateStr(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})
