import { beforeEach, describe, expect, it } from 'vitest'
import { saveLimit, saveLivingUnit, saveVar } from './ccStorage'
import { limitLabel, remainingAfter } from './remaining'

// 2026-12-22（火）。この週は 12/20〜12/26
const now = new Date(2026, 11, 22)
const row = (x) => ({ id: 'a', name: 'x', category: '食費', spendType: '消費', date: '2026-12-21', amount: 0, ...x })
const base = { cardId: 'cash', ym: '2026-12', category: '食費', now }

beforeEach(() => localStorage.clear())

describe('登録後の残額 — 今週の生活費', () => {
  beforeEach(() => {
    saveLivingUnit(20000)
    saveVar('cash', '2026-12', [row({ amount: 12300 })])
  })

  it('1. 残り 7,700 から 1,980 引く', () => {
    expect(remainingAfter({ ...base, amount: 1980 })).toEqual({ living: { before: 7700, after: 5720 } })
  })

  it('2. 足りなければマイナス', () => {
    expect(remainingAfter({ ...base, amount: 9000 })).toEqual({ living: { before: 7700, after: -1300 } })
  })

  it('3. 生活費でないカテゴリは行を出さない', () => {
    expect(remainingAfter({ ...base, category: '医療', amount: 1980 })).toEqual({})
  })

  it('6. 金額が無ければ残りだけ', () => {
    expect(remainingAfter({ ...base, amount: 0 })).toEqual({ living: { before: 7700, after: 7700 } })
  })

  it('7. 返金は増える向き、振替は行を出さない', () => {
    expect(remainingAfter({ ...base, amount: 1000, sign: 1 })).toEqual({ living: { before: 7700, after: 8700 } })
    expect(remainingAfter({ ...base, amount: 1000, transfer: true })).toEqual({})
  })

  it('今週でない日付の支出は、今週の残りに関係しない', () => {
    expect(remainingAfter({ ...base, amount: 1980, date: '2026-12-26' }).living).toEqual({ before: 7700, after: 5720 })
    expect(remainingAfter({ ...base, amount: 1980, date: '2026-12-19' })).toEqual({})
  })
})

describe('登録後の残額 — カードの上限', () => {
  it('4. 残り 16,000 から 20,000 引く。上限が無いカードは行を出さない', () => {
    saveLimit('jcb', 100000)
    saveVar('jcb', '2026-12', [row({ amount: 84000, category: '衣類' })])
    const jcb = { cardId: 'jcb', ym: '2026-12', category: '医療', amount: 20000, now }
    expect(remainingAfter(jcb)).toEqual({ limit: { before: 16000, after: -4000 } })
    expect(remainingAfter({ ...jcb, cardId: 'smbc' })).toEqual({})
    expect(limitLabel('jcb', '2026-12', now)).toBe('JCB 今月の上限')
    expect(limitLabel('jcb', '2026-11', now)).toBe('JCB 11月の上限')
  })
})

describe('登録後の残額 — 編集', () => {
  const original = { ...row({ amount: 1000 }), cardId: 'cash', ym: '2026-12' }
  beforeEach(() => {
    saveLivingUnit(20000)
    saveLimit('cash', 50000)
    saveLimit('smbc', 30000)
    saveVar('cash', '2026-12', [original])
  })

  it('5. 1,000 → 3,000 は差の 2,000 だけ引く', () => {
    const want = { living: { before: 19000, after: 17000 }, limit: { before: 49000, after: 47000 } }
    expect(remainingAfter({ ...base, amount: 3000, original })).toEqual(want)
    expect(remainingAfter({ ...base, amount: 3000, delta: 2000 })).toEqual(want)
  })

  it('別のカードに移すなら、移した先からは全額を引く', () => {
    expect(remainingAfter({ ...base, cardId: 'smbc', amount: 3000, original }))
      .toEqual({ living: { before: 19000, after: 17000 }, limit: { before: 30000, after: 27000 } })
  })

  it('生活費でない分類から移すなら、生活費からは全額を引く', () => {
    saveVar('cash', '2026-12', [{ ...original, category: '医療' }])
    expect(remainingAfter({ ...base, amount: 1000, original: { ...original, category: '医療' } }))
      .toEqual({ living: { before: 20000, after: 19000 }, limit: { before: 49000, after: 49000 } })
  })
})
