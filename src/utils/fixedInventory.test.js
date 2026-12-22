import { describe, it, expect, beforeEach } from 'vitest'
import { fixedInventory, annualAmount, intervalLabel } from './fixedInventory'
import { loadFixed, upsertFixedItem } from './ccStorage'

beforeEach(() => localStorage.clear())

const putFixed = (cardId, list) =>
  localStorage.setItem(`cc_fixed_${cardId}`, JSON.stringify(list))

describe('年額換算', () => {
  it('毎月は 12 倍', () => {
    expect(annualAmount({ amount: 1590 }, '2026-08')).toBe(19080)
  })

  it('2 ヶ月ごとは 6 回ぶん', () => {
    const item = { amount: 3000, recurrence: 'interval', intervalMonths: 2, baseYm: '2026-08' }
    expect(annualAmount(item, '2026-08')).toBe(18000)
  })

  it('1 回きりは、その月が 12 ヶ月に入っていれば 1 回ぶん', () => {
    const item = { amount: 12000, recurrence: 'once', targetYm: '2026-12' }
    expect(annualAmount(item, '2026-08')).toBe(12000)
    // 数え始めより前の月なら 0
    expect(annualAmount(item, '2027-01')).toBe(0)
  })

  it('開始月より前は数えない', () => {
    const item = { amount: 1000, recurrence: 'monthly', startYm: '2026-11' }
    // 2026-08 から 12 ヶ月（〜2027-07）のうち、11 月以降の 9 ヶ月ぶん
    expect(annualAmount(item, '2026-08')).toBe(9000)
  })
})

describe('間隔の表示', () => {
  it('繰り返しの種類ごとに読める形にする', () => {
    expect(intervalLabel({})).toBe('毎月')
    expect(intervalLabel({ recurrence: 'interval', intervalMonths: 3 })).toBe('3ヶ月ごと')
    expect(intervalLabel({ recurrence: 'once', targetYm: '2026-12' })).toBe('2026-12 のみ')
  })
})

describe('棚卸し', () => {
  it('年額の大きい順に並べ、合計と月平均を出す', () => {
    putFixed('jcb', [
      { id: 'a', name: 'Netflix', amount: 1590, category: '遊興費' },
      { id: 'b', name: 'サーバー', amount: 12000, recurrence: 'once', targetYm: '2026-10' },
    ])
    putFixed('smbc', [{ id: 'c', name: '保険', amount: 5000, category: 'その他' }])

    const { rows, annualTotal, monthlyAverage } = fixedInventory('2026-08')
    expect(rows.map((r) => r.name)).toEqual(['保険', 'Netflix', 'サーバー'])
    expect(rows[0]._annual).toBe(60000)
    expect(rows[0]._cardId).toBe('smbc')
    expect(annualTotal).toBe(60000 + 19080 + 12000)
    expect(monthlyAverage).toBe(Math.round(91080 / 12))
  })

  it('年額が 0 の項目は載せない（もう効いていない）', () => {
    putFixed('jcb', [{ id: 'a', name: '解約済み', amount: 500, recurrence: 'once', targetYm: '2020-01' }])
    expect(fixedInventory('2026-08').rows).toHaveLength(0)
  })
})

describe('終わった固定費・金額の変わった固定費', () => {
  it('解約した月より先は数えない', () => {
    // 2026-08〜10 の 3 回ぶん
    expect(annualAmount({ amount: 1000, endYm: '2026-10' }, '2026-08')).toBe(3000)
    putFixed('jcb', [{ id: 'a', name: '解約', amount: 1000, endYm: '2026-07' }])
    expect(fixedInventory('2026-08').rows).toEqual([])
  })

  it('途中の月から変わる金額は、月ごとの金額で足す', () => {
    // 2026-08・09 は 1,000 円、10 月から 10 ヶ月は 1,500 円
    const item = { id: 'a', name: 'ジム', amount: 1500, amountHistory: [{ until: '2026-09', amount: 1000 }] }
    expect(annualAmount(item, '2026-08')).toBe(17000)
    // 1 件の金額は数え始めの月のもの
    putFixed('jcb', [item])
    expect(fixedInventory('2026-08').rows[0].amount).toBe(1000)
    expect(fixedInventory('2026-10').rows[0].amount).toBe(1500)
  })
})

describe('支払い元や繰り返し方を途中の月から変えた固定費', () => {
  const sub = { id: 'n', name: 'Netflix', amount: 1000, category: '遊興費', recurrence: 'monthly', startYm: '2026-01' }
  const change = (fields, viewYm, toCard = 'smbc') => {
    putFixed('jcb', [sub])
    upsertFixedItem({ item: { ...sub, ...fields }, fromCard: 'jcb', toCard, viewYm, scope: 'from' })
    expect([...loadFixed('jcb'), ...loadFixed('smbc')]).toHaveLength(2)
  }

  it('変えた月より後は、新しい支払い元の 1 行だけ', () => {
    change({}, '2026-12')
    expect(fixedInventory('2026-12').rows).toMatchObject([{ _cardId: 'smbc', _annual: 12000, _note: '' }])
  })

  it('変える前の月から見ても 1 行で、年額は通しで数える', () => {
    change({}, '2026-12')
    const { rows } = fixedInventory('2026-10')
    expect(rows).toMatchObject([{ _cardId: 'jcb', amount: 1000, _annual: 12000, _note: '2026/12からVISA' }])
  })

  it('一緒に値上げされていれば知らせる', () => {
    change({ amount: 1500 }, '2026-12')
    expect(fixedInventory('2026-12').increases).toMatchObject([{ name: 'Netflix', ym: '2026-12', from: 1000, to: 1500 }])
  })

  it('年払いに変えたのは値上げではない', () => {
    change({ amount: 10000, recurrence: 'interval', intervalMonths: 12, baseYm: '2026-12', startYm: undefined }, '2026-12', 'jcb')
    const { rows, increases } = fixedInventory('2026-10')
    expect(rows).toMatchObject([{ _annual: 12000, _note: '2026/12から12ヶ月ごと' }])
    expect(increases).toEqual([])
  })

  it('途中で始まるもの・終わるものは、その月を添える', () => {
    putFixed('jcb', [{ ...sub, startYm: '2027-02' }, { ...sub, id: 'x', name: 'ジム', endYm: '2027-01' }])
    expect(fixedInventory('2026-12').rows.map((r) => r._note)).toEqual(['2027/02から', '2027/01まで'])
  })
})

describe('値上げのお知らせ', () => {
  const item = (amount) => ({ id: 'a', name: 'Netflix', amount, category: '遊興費' })
  const raise = (from, to, viewYm) => {
    putFixed('jcb', [item(from)])
    upsertFixedItem({ item: item(to), fromCard: 'jcb', viewYm })
  }

  it('固定費の金額を上げて保存すると出る', () => {
    raise(1000, 1590, '2026-07')
    expect(fixedInventory('2026-08').increases)
      .toEqual([{ id: 'a', name: 'Netflix', ym: '2026-07', from: 1000, to: 1590 }])
  })

  it('3 ヶ月たったら出さない', () => {
    raise(1000, 1590, '2026-07')
    expect(fixedInventory('2026-09').increases).toHaveLength(1)
    expect(fixedInventory('2026-10').increases).toEqual([])
  })

  it('新規追加・値下げ・入れ間違いの訂正では出さない', () => {
    upsertFixedItem({ item: item(1000), fromCard: 'jcb', viewYm: '2026-08' })
    expect(fixedInventory('2026-08').increases).toEqual([])
    raise(1590, 1000, '2026-08')
    expect(fixedInventory('2026-08').increases).toEqual([])
    putFixed('jcb', [item(1000)])
    upsertFixedItem({ item: item(1590), fromCard: 'jcb', viewYm: '2026-08', scope: 'all' })
    expect(fixedInventory('2026-08').increases).toEqual([])
  })

  it('以前の控えは、まだある固定費のものだけ出す', () => {
    localStorage.setItem('cc_fixed_price_log', JSON.stringify([
      { id: 'a', name: 'Netflix', from: 1000, to: 1590, ym: '2026-08' },
      { id: 'gone', name: '消した', from: 1000, to: 1590, ym: '2026-08' },
    ]))
    putFixed('jcb', [item(1590)])
    expect(fixedInventory('2026-08').increases.map((x) => x.id)).toEqual(['a'])
  })
})
