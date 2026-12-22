import { describe, it, expect } from 'vitest'
import { shares, sumBy, yen } from './expenseTotals'

const byCategory = (x) => x.category

describe('項目別の集計', () => {
  it('返金は引き、振替は数えない', () => {
    expect(sumBy([
      { category: '食費', amount: 5000 },
      { category: '食費', amount: 2000, sign: 1 },
      { category: '交通費', amount: 3000, transfer: true },
      { category: '日用品', amount: 4000 },
      { amount: 100 },
    ], byCategory)).toEqual([
      { label: '日用品', amount: 4000 },
      { label: '食費', amount: 3000 },
      { label: '未分類', amount: 100 },
    ])
  })

  it('返金が上回った項目は割合を持たず、ほかの割合の分母にも入らない', () => {
    expect(shares([{ label: '食費', amount: 3000 }, { label: '交通費', amount: 1000 }, { label: '衣類', amount: -2000 }]))
      .toEqual([
        { label: '食費', amount: 3000, pct: 75 },
        { label: '交通費', amount: 1000, pct: 25 },
        { label: '衣類', amount: -2000, pct: null },
      ])
  })

  it('マイナスの符号は ¥ の前に置く', () => {
    expect([yen(1500), yen(0), yen(-1500)]).toEqual(['¥1,500', '¥0', '−¥1,500'])
  })
})
