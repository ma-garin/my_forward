import { describe, expect, it } from 'vitest'
import { getBillingYmForDate } from './ccStorage'
import { cyclePeriodFor } from './cyclePeriod'
import { toDateStr } from './date'

const range = (ym, cutoff) => {
  const { from, to } = cyclePeriodFor(ym, cutoff)
  return [toDateStr(from), toDateStr(to)]
}

describe('請求月に入る利用日の範囲', () => {
  it('締め日の翌日から翌月の締め日まで（年をまたぐ）', () => {
    expect(range('2026-12', 15)).toEqual(['2026-12-16', '2027-01-15'])
    expect(cyclePeriodFor('2026-12', 15).label).toBe('12/16〜1/15')
  })

  it('月末締めは暦月', () => {
    expect(range('2028-02', 0)).toEqual(['2028-02-01', '2028-02-29'])
  })

  it('締め日の無い月は月末で締まる', () => {
    expect(range('2026-01', 30)).toEqual(['2026-01-31', '2026-02-28'])
    expect(range('2026-02', 30)).toEqual(['2026-03-01', '2026-03-30'])
  })

  it('両端とも、記録を振り分ける計算と同じ請求月になる', () => {
    for (const cutoff of [0, 5, 15, 28]) {
      for (const ym of ['2026-01', '2026-02', '2026-11', '2026-12']) {
        for (const d of range(ym, cutoff)) expect(getBillingYmForDate(d, cutoff)).toBe(ym)
      }
    }
  })

  it('締め日を渡さなければ家計の区切りのカードで決める', () => {
    expect(cyclePeriodFor('2026-12').label).toBe('12/16〜1/15')
  })
})
