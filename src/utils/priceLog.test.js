import { describe, it, expect, beforeEach } from 'vitest'
import { changeAmountFrom, endFixedAt } from './fixedCost'
import { priceChanges, recentIncreases } from './priceLog'

beforeEach(() => localStorage.clear())

const item = (id, amount) => ({ id, name: id, amount, category: 'その他' })
const putLegacy = (list) => localStorage.setItem('cc_fixed_price_log', JSON.stringify(list))

describe('金額が変わった記録', () => {
  it('新しい順に並ぶ', () => {
    const a = changeAmountFrom(changeAmountFrom(item('a', 1000), 1200, '2026-03'), 1500, '2026-09')
    const b = changeAmountFrom(item('b', 500), 400, '2026-06')
    expect(priceChanges([a, b])).toEqual([
      { id: 'a', name: 'a', ym: '2026-09', from: 1200, to: 1500 },
      { id: 'b', name: 'b', ym: '2026-06', from: 500, to: 400 },
      { id: 'a', name: 'a', ym: '2026-03', from: 1000, to: 1200 },
    ])
  })

  it('以前の控えも読むが、消した固定費と、同じ月の重複は出さない', () => {
    putLegacy([
      { id: 'a', name: 'a', ym: '2026-09', from: 1, to: 2 },
      { id: 'a', name: 'a', ym: '2026-01', from: 800, to: 1000 },
      { id: 'gone', name: 'gone', ym: '2026-09', from: 1, to: 2 },
    ])
    const a = changeAmountFrom(item('a', 1000), 1200, '2026-09')
    expect(priceChanges([a]).map((c) => [c.ym, c.from, c.to])).toEqual([
      ['2026-09', 1000, 1200],
      ['2026-01', 800, 1000],
    ])
  })
})

describe('最近の値上げ', () => {
  const raised = changeAmountFrom(item('a', 1000), 1200, '2026-09')

  it('上がった月を含む 3 ヶ月だけ出す', () => {
    const count = (ym) => recentIncreases([raised], ym).length
    expect(['2026-08', '2026-09', '2026-11', '2026-12'].map(count)).toEqual([0, 1, 1, 0])
  })

  it('値下げは出さない', () => {
    expect(recentIncreases([changeAmountFrom(item('a', 1000), 900, '2026-09')], '2026-09')).toEqual([])
  })

  it('元の額に戻したら、戻した月から出さない', () => {
    const back = changeAmountFrom(raised, 1000, '2026-10')
    expect(recentIncreases([back], '2026-09')).toHaveLength(1)
    expect(recentIncreases([back], '2026-10')).toEqual([])
    // もとより下げたときも同じ
    expect(recentIncreases([changeAmountFrom(raised, 800, '2026-10')], '2026-10')).toEqual([])
  })

  it('途中まで戻したら、今の額までの差で出す', () => {
    const partly = changeAmountFrom(raised, 1100, '2026-10')
    expect(recentIncreases([partly], '2026-10')).toMatchObject([{ ym: '2026-09', from: 1000, to: 1100 }])
  })

  it('戻してからまた上げても、同じ値上げを 2 回数えない', () => {
    const again = changeAmountFrom(changeAmountFrom(raised, 1000, '2026-10'), 1200, '2026-11')
    expect(recentIncreases([again], '2026-11').map((c) => [c.ym, c.from, c.to])).toEqual([['2026-11', 1000, 1200]])
  })

  it('続けて上がったら、それぞれ出す', () => {
    const twice = changeAmountFrom(raised, 1500, '2026-10')
    expect(recentIncreases([twice], '2026-10').map((c) => [c.from, c.to])).toEqual([[1200, 1500], [1000, 1200]])
  })

  it('解約したものは、次の月から出さない', () => {
    const ended = endFixedAt(raised, '2026-09')
    expect(recentIncreases([ended], '2026-09')).toHaveLength(1)
    expect(recentIncreases([ended], '2026-10')).toEqual([])
  })
})
