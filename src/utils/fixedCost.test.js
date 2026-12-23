import { describe, it, expect } from 'vitest'
import {
  activeFixed, amountChanges, applyFixedEdit, changeAmountFrom, endFixedAt, fixedAmountFor, fixedEditChanges,
  isActiveForYm, isUnscheduled, mergeFixedEdit, tidyFixed,
} from './fixedCost'

const gym = (over = {}) => ({ id: 'a', name: 'ジム', amount: 5000, category: 'その他', ...over })
/** その月にいくら払ったか（払っていない月は 0） */
const paid = (item, ym) => activeFixed([item], ym)[0]?.amount ?? 0
const paidIn = (item, yms) => yms.map((ym) => paid(item, ym))

describe('効いている月', () => {
  it('終了月までは効き、その次の月から効かない', () => {
    const x = gym({ startYm: '2026-03', endYm: '2026-08' })
    expect(isActiveForYm(x, '2026-02')).toBe(false)
    expect(isActiveForYm(x, '2026-03')).toBe(true)
    expect(isActiveForYm(x, '2026-08')).toBe(true)
    expect(isActiveForYm(x, '2026-09')).toBe(false)
  })

  it('N ヶ月ごとは基準月から数え、終了月で止まる', () => {
    const x = gym({ recurrence: 'interval', intervalMonths: 3, baseYm: '2026-11', endYm: '2027-05' })
    expect(['2026-08', '2026-11', '2026-12', '2027-02', '2027-05', '2027-08'].map((ym) => isActiveForYm(x, ym)))
      .toEqual([false, true, false, true, true, false])
  })
})

describe('途中の月から金額を変える', () => {
  it('その月から先だけが変わり、前の月は前の金額のまま', () => {
    const x = changeAmountFrom(gym(), 8000, '2026-11')
    expect(x.amount).toBe(8000)
    expect(x.amountHistory).toEqual([{ until: '2026-10', amount: 5000 }])
    expect(paidIn(x, ['2025-01', '2026-10', '2026-11', '2027-03'])).toEqual([5000, 5000, 8000, 8000])
  })

  it('同じ月に 2 回直しても、途中の金額は残らない', () => {
    const x = changeAmountFrom(changeAmountFrom(gym(), 8000, '2026-11'), 7000, '2026-11')
    expect(x.amount).toBe(7000)
    expect(x.amountHistory).toEqual([{ until: '2026-10', amount: 5000 }])
  })

  it('同じ月のうちに元の金額へ戻せば、変えなかったことになる', () => {
    expect(changeAmountFrom(changeAmountFrom(gym(), 8000, '2026-11'), 5000, '2026-11')).toEqual(gym())
  })

  it('2 回の値上げは両方残る', () => {
    const x = changeAmountFrom(changeAmountFrom(gym(), 6000, '2026-04'), 8000, '2026-11')
    expect(paidIn(x, ['2026-03', '2026-04', '2026-10', '2026-11'])).toEqual([5000, 6000, 6000, 8000])
    expect(amountChanges(x)).toEqual([
      { ym: '2026-04', from: 5000, to: 6000 },
      { ym: '2026-11', from: 6000, to: 8000 },
    ])
  })

  it('もっと前の月から直すと、その月より後はすべて新しい金額になる', () => {
    const x = changeAmountFrom(changeAmountFrom(gym(), 8000, '2026-11'), 6000, '2026-04')
    expect(paidIn(x, ['2026-03', '2026-04', '2026-10', '2026-11'])).toEqual([5000, 6000, 6000, 6000])
    expect(x.amountHistory).toEqual([{ until: '2026-03', amount: 5000 }])
  })

  it('始めた月から直すなら、前の金額だった月は無い', () => {
    expect(changeAmountFrom(gym({ startYm: '2026-11' }), 8000, '2026-11').amountHistory).toBeUndefined()
    // 開始月が後にあっても同じ
    expect(changeAmountFrom(gym({ startYm: '2027-01' }), 8000, '2026-11').amountHistory).toBeUndefined()
    // 開始月の翌月からなら、開始月は前の金額
    expect(paidIn(changeAmountFrom(gym({ startYm: '2026-10' }), 8000, '2026-11'), ['2026-09', '2026-10', '2026-11']))
      .toEqual([0, 5000, 8000])
  })

  it('N ヶ月ごとも、払った月の金額が残る', () => {
    const x = changeAmountFrom(gym({ recurrence: 'interval', intervalMonths: 6, baseYm: '2026-01' }), 9000, '2026-07')
    expect(paidIn(x, ['2026-01', '2026-07', '2027-01'])).toEqual([5000, 9000, 9000])
  })

  it('1 回きりは前の金額を持たない', () => {
    const x = changeAmountFrom(gym({ recurrence: 'once', targetYm: '2026-07' }), 9000, '2026-07')
    expect(x).toEqual(gym({ recurrence: 'once', targetYm: '2026-07', amount: 9000 }))
  })

  it('元の項目は書き換えない', () => {
    const before = changeAmountFrom(gym(), 8000, '2026-11')
    const copy = structuredClone(before)
    changeAmountFrom(before, 9000, '2027-02')
    expect(before).toEqual(copy)
  })
})

describe('画面で直した内容を重ねる', () => {
  const raised = changeAmountFrom(gym(), 8000, '2026-11') // 〜10 月 5,000 / 11 月〜 8,000

  it('過去の月で名前だけ直しても、今の金額は変わらない', () => {
    const x = mergeFixedEdit(raised, { ...raised, name: '新ジム', amount: 5000 }, '2026-09')
    expect(x.name).toBe('新ジム')
    expect(paidIn(x, ['2026-09', '2026-11'])).toEqual([5000, 8000])
  })

  it('過去も直すを選べば全部の月が変わり、値上げの記録も消える', () => {
    const x = mergeFixedEdit(raised, { ...raised, amount: 7000 }, '2026-11', 'all')
    expect(paidIn(x, ['2025-01', '2026-11'])).toEqual([7000, 7000])
    expect(amountChanges(x)).toEqual([])
  })

  it('画面が古い金額の控えを持っていても、保存済みの控えを使う', () => {
    const x = mergeFixedEdit(raised, { ...raised, amount: 8000, amountHistory: [] }, '2026-12')
    expect(x.amountHistory).toEqual([{ until: '2026-10', amount: 5000 }])
  })

  it('金額を渡さなければ金額は変えない', () => {
    const x = mergeFixedEdit(raised, { id: 'a', name: '新ジム' }, '2026-09')
    expect(paidIn(x, ['2026-09', '2026-11'])).toEqual([5000, 8000])
  })

  it('値上げ前の月で 1 回きりに変更すると、画面に出ていた金額のまま残る', () => {
    const x = mergeFixedEdit(raised, { amount: 5000, recurrence: 'once', targetYm: '2026-12' }, '2026-09')
    expect(x.amountHistory).toBeUndefined()
    expect(paidIn(x, ['2026-09', '2026-12'])).toEqual([0, 5000])
  })

  it('解約したものを 1 回きりに変えても、対象月に出てくる', () => {
    const x = mergeFixedEdit(gym({ endYm: '2026-08' }), { amount: 5000, recurrence: 'once', targetYm: '2026-12' }, '2026-08')
    expect(paid(x, '2026-12')).toBe(5000)
  })

  it('終了月を外すと、また続く', () => {
    const x = mergeFixedEdit(gym({ endYm: '2026-08' }), { ...gym(), endYm: undefined }, '2026-08')
    expect(paid(x, '2027-01')).toBe(5000)
    expect(x).toEqual(gym())
  })
})

describe('過去の月まで変えてしまう変更', () => {
  const NOV = '2026-11'
  const monthly = gym({ startYm: '2026-03' })
  const quarterly = gym({ recurrence: 'interval', intervalMonths: 3, baseYm: '2026-01' })

  it.each([
    ['何も変えない', monthly, {}, []],
    ['名前だけ', monthly, { name: '新ジム' }, []],
    ['金額', monthly, { amount: 8000 }, ['amount']],
    ['毎月から 3 ヶ月ごと', monthly, { recurrence: 'interval', intervalMonths: 3, baseYm: NOV }, ['schedule']],
    ['3 ヶ月ごとから毎月', quarterly, { recurrence: 'monthly' }, ['schedule']],
    ['間隔', quarterly, { intervalMonths: 6 }, ['schedule']],
    ['払う月の並びをずらす', quarterly, { baseYm: '2026-02' }, ['schedule']],
    ['並びは同じまま基準月だけ書き換える', quarterly, { baseYm: '2026-04' }, []],
    ['これからの 1 回だけにする', monthly, { recurrence: 'once', targetYm: '2026-12' }, ['schedule']],
    ['この月より後から始まることにして金額も直す', monthly, { startYm: NOV, amount: 8000 }, []],
    // 過去の間違いを直している。今月から先だけに効かせると直らない
    ['前の月の 1 回だったことにする', monthly, { recurrence: 'once', targetYm: '2026-05' }, []],
    ['前の月で終わっていたことにする', monthly, { endYm: '2026-08', amount: 8000 }, []],
  ])('%s', (_, stored, edited, changes) => {
    expect(fixedEditChanges(stored, { ...stored, ...edited }, NOV)).toEqual(changes)
  })

  it('支払い元を変えるときは、金額が同じでも聞く', () => {
    expect(fixedEditChanges(monthly, monthly, NOV, true)).toEqual(['card'])
    expect(fixedEditChanges(monthly, { ...monthly, amount: 8000 }, NOV, true)).toEqual(['card', 'amount'])
  })

  it('一度も払っていないもの・月が決まっていないものは、過去が無いので聞かない', () => {
    const later = gym({ startYm: NOV })
    expect(fixedEditChanges(later, { ...later, amount: 8000 }, NOV, true)).toEqual([])
    const lost = gym({ recurrence: 'once', targetYm: '' })
    expect(fixedEditChanges(lost, { ...lost, targetYm: NOV }, NOV, true)).toEqual([])
  })
})

describe('途中の月で 2 件に分ける', () => {
  it('支払い元を変えると、前の月で終わる 1 件と、その月から始まる 1 件になる', () => {
    const { past, current } = applyFixedEdit(gym({ startYm: '2026-03' }), gym({ startYm: '2026-03', amount: 8000 }), '2026-11', { movesCard: true })
    expect(paidIn(past, ['2026-02', '2026-03', '2026-10', '2026-11'])).toEqual([0, 5000, 5000, 0])
    expect(paidIn(current, ['2026-10', '2026-11', '2027-01'])).toEqual([0, 8000, 8000])
    // 新しいほうは、その月より前の金額を持たない
    expect(current.amountHistory).toBeUndefined()
  })

  it('毎月から年払いに変えても、払い終えた月は残る', () => {
    const edited = gym({ recurrence: 'interval', intervalMonths: 12, baseYm: '2026-12', amount: 50000 })
    const { past, current } = applyFixedEdit(gym(), edited, '2026-12')
    expect(paidIn(past, ['2026-06', '2026-11', '2026-12'])).toEqual([5000, 5000, 0])
    expect(paidIn(current, ['2026-11', '2026-12', '2027-01', '2027-12'])).toEqual([0, 50000, 0, 50000])
  })

  it('N ヶ月ごとの払う月は、分けた後もずれない', () => {
    const stored = gym({ recurrence: 'interval', intervalMonths: 3, baseYm: '2026-01' })
    const { past, current } = applyFixedEdit(stored, stored, '2026-11', { movesCard: true })
    expect(['2026-07', '2026-10', '2027-01'].map((ym) => isActiveForYm(past, ym))).toEqual([true, true, false])
    expect(['2026-10', '2026-11', '2027-01', '2027-04'].map((ym) => isActiveForYm(current, ym)))
      .toEqual([false, false, true, true])
  })

  it('画面で後ろにずらした開始月は、そのまま使う', () => {
    const { current } = applyFixedEdit(gym({ startYm: '2026-03' }), gym({ startYm: '2027-01' }), '2026-11', { movesCard: true })
    expect(current.startYm).toBe('2027-01')
  })

  it('済んだ 1 回きりの支払いを毎月に変えても、済んだ 1 回は残る', () => {
    const stored = gym({ recurrence: 'once', targetYm: '2026-03' })
    const { past, current } = applyFixedEdit(stored, gym({ recurrence: 'monthly' }), '2026-11')
    expect(past).toEqual({ ...stored, seriesId: 'a' })
    expect(paidIn(current, ['2026-03', '2026-10', '2026-11'])).toEqual([0, 0, 5000])
  })

  it('変えた月から先に払う月が残らなければ、前の月で終わる（終了月を延ばさない）', () => {
    const stored = gym({ startYm: '2026-01', endYm: '2026-12' })
    const yearly = { ...stored, recurrence: 'interval', intervalMonths: 12, baseYm: '2026-01' }
    const { past, current } = applyFixedEdit(stored, yearly, '2026-06')
    expect(current).toBeNull()
    expect(paidIn(past, ['2026-05', '2026-06', '2027-01'])).toEqual([5000, 0, 0])
  })

  it.each([
    ['過去も直すを選んだとき', gym(), { scope: 'all', movesCard: true }],
    ['まだ払っていないとき', gym({ startYm: '2026-11' }), { movesCard: true }],
    ['支払い元も繰り返しも変えないとき', gym(), {}],
  ])('%sは分けない', (_, stored, opts) => {
    expect(applyFixedEdit(stored, { ...stored, amount: 8000 }, '2026-11', opts).past).toBeNull()
  })
})

it('対象月・基準月・間隔が空のものは、どの月にも出てこない', () => {
  expect(isUnscheduled(gym({ recurrence: 'once', targetYm: '' }))).toBe(true)
  expect(isUnscheduled(gym({ recurrence: 'interval', intervalMonths: 3, baseYm: '' }))).toBe(true)
  expect(isUnscheduled(gym({ recurrence: 'interval', baseYm: '2026-01' }))).toBe(true)
  expect(isUnscheduled(gym())).toBe(false)
  expect(isUnscheduled(gym({ recurrence: 'once', targetYm: '2026-01' }))).toBe(false)
})

describe('期間のつじつま', () => {
  it('開始月より前に終わる固定費は開始月までにする（どの月にも出ないと直せなくなる）', () => {
    const x = tidyFixed(gym({ startYm: '2026-10', endYm: '2026-08' }))
    expect(paidIn(x, ['2026-09', '2026-10', '2026-11'])).toEqual([0, 5000, 0])
    const y = tidyFixed(gym({ recurrence: 'interval', intervalMonths: 2, baseYm: '2026-10', endYm: '2026-08' }))
    expect(paid(y, '2026-10')).toBe(5000)
  })

  it('開始月を後ろにずらしたら、払っていない月の値上げは数えない', () => {
    const raised = changeAmountFrom(gym(), 8000, '2026-11')
    const x = mergeFixedEdit(raised, { ...raised, startYm: '2027-01' }, '2026-12')
    expect(amountChanges(x)).toEqual([])
    expect(paid(x, '2027-01')).toBe(8000)
  })
})

describe('やめる', () => {
  it('最後に払った月までは残る', () => {
    expect(paidIn(endFixedAt(gym(), '2026-10'), ['2026-10', '2026-11'])).toEqual([5000, 0])
  })

  it('一度も払っていなければ残さない', () => {
    expect(endFixedAt(gym({ startYm: '2026-11' }), '2026-10')).toBe(null)
    expect(endFixedAt(gym({ startYm: '2026-10' }), '2026-10')).toMatchObject({ endYm: '2026-10' })
    expect(endFixedAt(gym({ recurrence: 'interval', intervalMonths: 2, baseYm: '2026-12' }), '2026-10')).toBe(null)
    expect(endFixedAt(gym({ recurrence: 'once', targetYm: '2026-05' }), '2026-10')).toBe(null)
  })

  it('もう解約したものの終了月は延ばさない', () => {
    expect(endFixedAt(gym({ endYm: '2026-08' }), '2026-10').endYm).toBe('2026-08')
    expect(endFixedAt(gym({ endYm: '2026-08' }), '2026-06').endYm).toBe('2026-06')
  })

  it('解約した後の月に予定していた値上げは、起きなかったことにする', () => {
    const x = endFixedAt(changeAmountFrom(gym(), 8000, '2026-12'), '2026-10')
    expect(amountChanges(x)).toEqual([])
    expect(fixedAmountFor(x, '2026-10')).toBe(5000)
  })
})

it('開始月にだけ効いていた前の金額を捨てない', () => {
  // 1 月だけ 500 円、2 月から 800 円
  const x = { id: 'a', amount: 800, startYm: '2026-01', amountHistory: [{ until: '2026-01', amount: 500 }] }
  expect(fixedAmountFor(tidyFixed(x), '2026-01')).toBe(500)
  expect(fixedAmountFor(tidyFixed(x), '2026-02')).toBe(800)
})
