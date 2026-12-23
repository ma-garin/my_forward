import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  CARD_LIST, DEFAULT_CARD_LIST, billingYmForCard, cardHasRecords, countRebucket, fixedForYm, fixedPaidBefore,
  loadBilled, loadFixed,
  loadLivingOverride, loadLivingUnit, loadSalaryOverride, loadSummaryFixed, loadVar, primaryCard, primaryCutoffDay,
  rebucketVar, removeFixedItem, removeSummaryItem, removeVarItem, saveBilled, saveCards, saveFixed, saveLivingOverride,
  saveSalaryOverride, saveSummaryFixed, saveVar, sumLiving, sumLivingByCategory, summaryFixedForYm, unscheduledFixed,
  upsertFixedItem, upsertSummaryItem, upsertVarItem, varMonths,
} from './ccStorage'
import { ymOfDate } from './date'
import { getDataVersion } from './dataVersion'
import { getCCTotal } from './finance'
import { SaveFailedError } from './storage'

beforeEach(() => {
  localStorage.clear()
  // 初回だけの印。書き込みの回数を数えるテストの邪魔になるので先に付けておく
  localStorage.setItem('cc_init_v4', '1')
  saveCards(DEFAULT_CARD_LIST)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

const snapshot = () => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]))
const usedChars = () => Object.entries(snapshot()).reduce((s, [k, v]) => s + k.length + v.length, 0)

const realSetItem = Storage.prototype.setItem
/** 合計が limit 文字を超える書き込みを断る（実機の容量不足と同じ動き） */
function limitStorageTo(limit) {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    const old = this.getItem(key)
    const after = usedChars() - (old == null ? 0 : key.length + old.length) + key.length + value.length
    if (after > limit) throw new DOMException('full', 'QuotaExceededError')
    realSetItem.call(this, key, value)
  })
}
/** n 回目の書き込みだけ失敗させる */
function failWriteNo(n) {
  let count = 0
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    count += 1
    if (count === n) throw new DOMException('full', 'QuotaExceededError')
    realSetItem.call(this, key, value)
  })
}

const gym = (over = {}) => ({ id: 'f1', name: 'ジム', amount: 5000, category: 'その他', ...over })
const buy = (id, date, over = {}) =>
  ({ id, name: id, amount: 1000, category: '食費', spendType: '消費', date, ...over })
const ids = (cardId, ym) => loadVar(cardId, ym).map((x) => x.id)

describe('固定費の保存', () => {
  it('金額を変えても、前の月の合計は変わらない', () => {
    saveFixed('jcb', [gym()])
    upsertFixedItem({ item: gym({ amount: 8000 }), fromCard: 'jcb', viewYm: '2026-11' })
    expect(getCCTotal('jcb', '2026-10').fixed).toBe(5000)
    expect(getCCTotal('jcb', '2026-11').fixed).toBe(8000)
    expect(fixedForYm('jcb', '2026-10')[0].amount).toBe(5000)
  })

  it('過去も直すなら全部の月が変わる', () => {
    saveFixed('jcb', [gym()])
    upsertFixedItem({ item: gym({ amount: 8000 }), fromCard: 'jcb', viewYm: '2026-11', scope: 'all' })
    expect(getCCTotal('jcb', '2025-01').fixed).toBe(8000)
  })

  it('カードを変えると、その月から先だけが新しいカードに移る', () => {
    saveFixed('jcb', [gym(), gym({ id: 'f2', amount: 100 })])
    const totals = () => ['2026-10', '2026-11', '2026-12'].map((ym) => [getCCTotal('jcb', ym).fixed, getCCTotal('smbc', ym).fixed])
    upsertFixedItem({ item: gym({ amount: 8000 }), fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-11' })
    expect(totals()).toEqual([[5100, 0], [100, 8000], [100, 8000]])
    // 同じ固定費が 1 つの月に 2 回出てこない
    expect(new Set([...loadFixed('jcb'), ...loadFixed('smbc')].map((x) => x.id)).size).toBe(3)
  })

  it('引き落とし済みのチェックは、移った月のぶんだけ新しいカードへ移る', () => {
    saveFixed('jcb', [gym(), gym({ id: 'f2' })])
    ;['2026-10', '2026-11', '2026-12'].forEach((ym) => saveBilled('jcb', ym, ['f1', 'f2']))
    const [moved] = upsertFixedItem({ item: gym(), fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-11' })
    expect(['2026-10', '2026-11', '2026-12'].map((ym) => loadBilled('jcb', ym))).toEqual([['f1', 'f2'], ['f2'], ['f2']])
    expect(['2026-10', '2026-11', '2026-12'].map((ym) => loadBilled('smbc', ym))).toEqual([[], [moved.id], [moved.id]])
  })

  it('繰り返し方を変えても、払い終えた月の合計とチェックは変わらない', () => {
    saveFixed('jcb', [gym({ id: 'f0', amount: 1 }), gym(), gym({ id: 'f2', amount: 2 })])
    saveBilled('jcb', '2026-10', ['f1'])
    saveBilled('jcb', '2026-12', ['f1'])
    const list = upsertFixedItem({
      item: gym({ amount: 50000, recurrence: 'interval', intervalMonths: 12, baseYm: '2026-12' }), fromCard: 'jcb', viewYm: '2026-12',
    })
    expect(['2026-10', '2026-11', '2026-12', '2027-01'].map((ym) => getCCTotal('jcb', ym).fixed)).toEqual([5003, 5003, 50003, 3])
    // 並びも元の場所のまま
    expect(list.map((x) => x.amount)).toEqual([1, 5000, 50000, 2])
    expect(loadBilled('jcb', '2026-10')).toEqual(['f1'])
    expect(loadBilled('jcb', '2026-12')).toEqual([list[2].id])
  })

  it('過去の月もまとめて移すと、金額の履歴とチェックも一緒に移る', () => {
    const raised = gym({ amount: 8000, amountHistory: [{ until: '2026-08', amount: 5000 }] })
    saveFixed('jcb', [raised, gym({ id: 'f2' })])
    saveFixed('smbc', [gym({ id: 'f3' })])
    saveBilled('jcb', '2026-10', ['f1', 'f2'])
    const list = upsertFixedItem({ item: raised, fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-11', scope: 'all' })
    expect(list.map((x) => x.id)).toEqual(['f3', 'f1'])
    expect(loadFixed('jcb').map((x) => x.id)).toEqual(['f2'])
    expect(fixedForYm('smbc', '2026-08').find((x) => x.id === 'f1').amount).toBe(5000)
    expect(loadBilled('jcb', '2026-10')).toEqual(['f2'])
    expect(loadBilled('smbc', '2026-10')).toEqual(['f1'])
  })

  it.each([
    [1, 'from'], [2, 'from'], [1, 'all'], [2, 'all'],
  ])('移動の途中（%i 回目の書き込み・%s）で失敗しても、項目は消えも増えもしない', (n, scope) => {
    saveFixed('jcb', [gym()])
    saveFixed('smbc', [])
    const before = snapshot()
    failWriteNo(n)
    expect(() => upsertFixedItem({ item: gym({ name: '新' }), fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-11', scope }))
      .toThrow(SaveFailedError)
    expect(snapshot()).toEqual(before)
  })

  it('チェックの移し替えだけ失敗したら、チェックは元のカードに残る', () => {
    saveFixed('jcb', [gym()])
    saveBilled('jcb', '2026-12', ['f1'])
    failWriteNo(3)
    upsertFixedItem({ item: gym(), fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-11' })
    expect(loadBilled('jcb', '2026-12')).toEqual(['f1'])
  })

  it('月が決まっていない固定費は、月の一覧とは別に取り出せる', () => {
    saveFixed('jcb', [gym(), gym({ id: 'lost', recurrence: 'once', targetYm: '' })])
    expect(unscheduledFixed('jcb').map((x) => x.id)).toEqual(['lost'])
    upsertFixedItem({ item: gym({ id: 'lost', recurrence: 'once', targetYm: '2026-12' }), fromCard: 'jcb', viewYm: '2026-12' })
    expect(unscheduledFixed('jcb')).toEqual([])
    expect(fixedForYm('jcb', '2026-12').map((x) => x.id)).toEqual(['f1', 'lost'])
  })

  it('開始月より前に終わる内容で足しても、どこかの月には出てくる', () => {
    upsertFixedItem({ item: gym({ startYm: '2026-10', endYm: '2026-08' }), fromCard: 'jcb' })
    expect(fixedForYm('jcb', '2026-10')).toHaveLength(1)
  })
})

describe('固定費をやめる', () => {
  it('解約した月より前の合計は残り、元に戻せる', () => {
    saveFixed('jcb', [gym({ id: 'f0' }), gym(), gym({ id: 'f2' })])
    const before = loadFixed('jcb')
    const { undo } = removeFixedItem({ id: 'f1', cardId: 'jcb', lastYm: '2026-10' })
    expect(getCCTotal('jcb', '2026-10').fixed).toBe(15000)
    expect(getCCTotal('jcb', '2026-11').fixed).toBe(10000)
    expect(undo()).toEqual(before)
    expect(loadFixed('jcb')).toEqual(before)
  })

  it('lastYm を省くと丸ごと消え、元の位置に戻せる', () => {
    saveFixed('jcb', [gym({ id: 'f0' }), gym(), gym({ id: 'f2' })])
    const { list, undo } = removeFixedItem({ id: 'f1', cardId: 'jcb' })
    expect(list.map((x) => x.id)).toEqual(['f0', 'f2'])
    expect(undo().map((x) => x.id)).toEqual(['f0', 'f1', 'f2'])
  })
})

describe('途中の月で分けた固定費は、同じ契約として扱う', () => {
  const plan = { id: 'a', name: '保険', amount: 1000, category: '保険', recurrence: 'monthly', startYm: '2026-01' }
  const MONTHS = ['2026-02', '2026-03', '2026-05', '2026-06', '2026-07']
  /** 月ごとの [JCB, VISA] */
  const paid = (months = MONTHS) => months.map((ym) => ['jcb', 'smbc'].map((c) =>
    fixedForYm(c, ym).reduce((s, x) => s + x.amount, 0)))
  const shown = (cardId, ym) => fixedForYm(cardId, ym)[0]

  // 6 月から JCB → VISA に変えてある
  beforeEach(() => {
    saveFixed('jcb', [plan])
    saveBilled('jcb', '2026-03', ['a'])
    upsertFixedItem({ item: plan, fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-06' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [1000, 0], [0, 1000], [0, 1000]])
  })

  it('「過去の月もすべて」直すと、前のカードで払った月も直る', () => {
    upsertFixedItem({ item: { ...shown('smbc', '2026-07'), amount: 1500 }, fromCard: 'smbc', viewYm: '2026-07', scope: 'all' })
    expect(paid()).toEqual([[1500, 0], [1500, 0], [1500, 0], [0, 1500], [0, 1500]])
  })

  it('前の月から金額を変えると、続きの月も新しい金額になる。払ったカードは変わらない', () => {
    upsertFixedItem({ item: { ...shown('jcb', '2026-03'), amount: 1500 }, fromCard: 'jcb', viewYm: '2026-03' })
    expect(paid()).toEqual([[1000, 0], [1500, 0], [1500, 0], [0, 1500], [0, 1500]])
  })

  it('過去もすべて同じカードに移すと、引き落とし済みの印も付いてくる', () => {
    const item = shown('smbc', '2026-07')
    upsertFixedItem({ item, fromCard: 'smbc', toCard: 'jcb', viewYm: '2026-07', scope: 'all' })
    expect(paid()).toEqual(MONTHS.map(() => [1000, 0]))
    upsertFixedItem({ item: shown('jcb', '2026-03'), fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-07', scope: 'all' })
    expect(paid()).toEqual(MONTHS.map(() => [0, 1000]))
    expect(loadBilled('smbc', '2026-03')).toEqual([shown('smbc', '2026-03').id])
  })

  it('前の月以降を削除と、続きの月にも出てこない。元に戻すと全部戻る', () => {
    const before = snapshot()
    const { undo } = removeFixedItem({ id: 'a', cardId: 'jcb', lastYm: '2026-02' })
    expect(paid()).toEqual([[1000, 0], [0, 0], [0, 0], [0, 0], [0, 0]])
    undo()
    expect(snapshot()).toEqual(before)
  })

  it('過去の月も含めて削除と、前のカードの月からも消える。元に戻すと全部戻る', () => {
    const before = snapshot()
    const { undo } = removeFixedItem({ id: shown('smbc', '2026-07').id, cardId: 'smbc' })
    expect(paid()).toEqual(MONTHS.map(() => [0, 0]))
    undo()
    expect(snapshot()).toEqual(before)
  })

  it('カードを変えた月からやめても、前のカードで払った月は残る', () => {
    const item = shown('smbc', '2026-06')
    expect(fixedPaidBefore(item, '2026-06')).toBe(true)
    removeFixedItem({ id: item.id, cardId: 'smbc', lastYm: '2026-05' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [1000, 0], [0, 0], [0, 0]])
  })

  it('編集画面で終了月を決めたときも、続きの月は残らない', () => {
    upsertFixedItem({ item: { ...shown('jcb', '2026-03'), endYm: '2026-03' }, fromCard: 'jcb', viewYm: '2026-03' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [0, 0], [0, 0], [0, 0]])
  })

  it.each([
    ['1 回きり', { recurrence: 'once', targetYm: '2026-03' }, [[1000, 0], [1000, 0], [0, 0], [0, 0], [0, 0]]],
    ['2 ヶ月ごと', { recurrence: 'interval', intervalMonths: 2, baseYm: '2026-03' }, [[1000, 0], [1000, 0], [1000, 0], [0, 0], [0, 1000]]],
  ])('前の月から%sに変更すると、続きの月もその払い方になる', (_, fields, expected) => {
    const item = { ...shown('jcb', '2026-03'), startYm: undefined, ...fields }
    upsertFixedItem({ item, fromCard: 'jcb', viewYm: '2026-03' })
    expect(paid()).toEqual(expected)
  })

  it('続きの開始月を早めると、前のカードはその手前で終わる', () => {
    upsertFixedItem({ item: { ...shown('smbc', '2026-06'), startYm: '2026-05' }, fromCard: 'smbc', viewYm: '2026-06' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [0, 1000], [0, 1000], [0, 1000]])
  })

  it('前の期間の終了月を延ばすと、続きのカードはその次の月から始まる', () => {
    upsertFixedItem({ item: { ...shown('jcb', '2026-03'), endYm: '2026-06' }, fromCard: 'jcb', viewYm: '2026-03' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [1000, 0], [1000, 0], [0, 1000]])
  })

  it('続きの開始月を空にしても、前のカードで払った月と重ならない', () => {
    upsertFixedItem({ item: { ...shown('smbc', '2026-06'), startYm: undefined }, fromCard: 'smbc', viewYm: '2026-06' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [1000, 0], [0, 1000], [0, 1000]])
  })

  it('過去の月もすべて 2 ヶ月ごとに直しても、前のカードで払った月は前のカードに残る', () => {
    const item = { ...shown('smbc', '2026-07'), startYm: undefined, recurrence: 'interval', intervalMonths: 2, baseYm: '2026-07' }
    upsertFixedItem({ item, fromCard: 'smbc', viewYm: '2026-07', scope: 'all' })
    expect(paid()).toEqual([[0, 0], [1000, 0], [1000, 0], [0, 0], [0, 1000]])
  })

  it('開始月の無い昔の項目を分けてから 2 ヶ月ごとに直しても、前の月が消えない', () => {
    saveFixed('smbc', [])
    saveFixed('jcb', [{ ...plan, startYm: undefined }])
    upsertFixedItem({ item: loadFixed('jcb')[0], fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-06' })
    const item = { ...shown('smbc', '2026-07'), startYm: undefined, recurrence: 'interval', intervalMonths: 2, baseYm: '2026-07' }
    upsertFixedItem({ item, fromCard: 'smbc', viewYm: '2026-07', scope: 'all' })
    expect(paid(['2025-01', '2025-02', ...MONTHS])).toEqual(
      [[1000, 0], [0, 0], [0, 0], [1000, 0], [1000, 0], [0, 0], [0, 1000]])
  })

  it('前の期間の終了月を空に戻しても、続きの月と重ならない', () => {
    upsertFixedItem({ item: { ...shown('jcb', '2026-03'), endYm: undefined }, fromCard: 'jcb', viewYm: '2026-03' })
    expect(paid()).toEqual([[1000, 0], [1000, 0], [1000, 0], [0, 1000], [0, 1000]])
  })

  it('途中で書けなければ、どのカードも元のまま', () => {
    const before = snapshot()
    for (let n = 1; n <= 2; n++) {
      failWriteNo(n)
      expect(() => upsertFixedItem({
        item: { ...shown('smbc', '2026-07'), amount: 1500 }, fromCard: 'smbc', viewYm: '2026-07', scope: 'all',
      })).toThrow(SaveFailedError)
      vi.restoreAllMocks()
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(snapshot()).toEqual(before)
    }
  })
})

describe('途中の月から払い方を変えた固定費', () => {
  const plan = { id: 'a', name: '保険', amount: 1000, category: '保険', recurrence: 'monthly', startYm: '2026-01' }
  const amounts = (months) => months.map((ym) => fixedForYm('jcb', ym).map((x) => x.amount))
  const shown = (ym) => fixedForYm('jcb', ym)[0]

  // 毎月 1,000 円を、6 月から年 1 回 10,000 円に変えてある
  beforeEach(() => {
    saveFixed('jcb', [plan])
    const yearly = { ...plan, amount: 10000, startYm: undefined, recurrence: 'interval', intervalMonths: 12, baseYm: '2026-06' }
    upsertFixedItem({ item: yearly, fromCard: 'jcb', viewYm: '2026-06' })
  })

  it('毎月だった頃の額を直しても、年払いの額は変わらない', () => {
    upsertFixedItem({ item: { ...shown('2026-03'), amount: 1100 }, fromCard: 'jcb', viewYm: '2026-03' })
    expect(amounts(['2026-02', '2026-03', '2026-05', '2026-06', '2026-07', '2027-06']))
      .toEqual([[1000], [1100], [1100], [10000], [], [10000]])
  })

  it('年払いの額を過去の月も直しても、毎月だった頃の額は変わらない', () => {
    upsertFixedItem({ item: { ...shown('2027-06'), amount: 12000 }, fromCard: 'jcb', viewYm: '2027-06', scope: 'all' })
    expect(amounts(['2026-05', '2026-06', '2027-06'])).toEqual([[1000], [12000], [12000]])
  })

  it('間隔を過去の月も直しても、前のカードで払った月が消えない', () => {
    const quarterly = { ...plan, startYm: undefined, recurrence: 'interval', intervalMonths: 3, baseYm: '2026-01' }
    saveFixed('jcb', [quarterly])
    upsertFixedItem({ item: quarterly, fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-07' })
    const item = { ...fixedForYm('smbc', '2026-10')[0], intervalMonths: 6 }
    upsertFixedItem({ item, fromCard: 'smbc', viewYm: '2026-10', scope: 'all' })
    const months = ['2026-01', '2026-04', '2026-07', '2026-10', '2027-01']
    expect(months.map((ym) => ['jcb', 'smbc'].map((c) => fixedForYm(c, ym).length)))
      .toEqual([[1, 0], [0, 0], [0, 1], [0, 0], [0, 1]])
  })
})

describe('変動費の保存', () => {
  it('日付を直すと、その日付の請求月へ移る', () => {
    saveVar('jcb', '2026-12', [buy('a', '2026-12-20'), buy('b', '2026-12-21')])
    // JCB は 15 日締め。11/20 は 11 月ぶん
    const { ym, list } = upsertVarItem({ item: buy('a', '2026-11-20'), fromCard: 'jcb', fromYm: '2026-12' })
    expect(ym).toBe('2026-11')
    expect(list.map((x) => x.id)).toEqual(['a'])
    expect(ids('jcb', '2026-12')).toEqual(['b'])
  })

  it('カードを変えると、移動先の締め日で請求月を決める', () => {
    saveVar('jcb', '2026-11', [buy('a', '2026-12-10')])
    expect(upsertVarItem({ item: buy('a', '2026-12-10'), fromCard: 'jcb', fromYm: '2026-11', toCard: 'smbc' }).ym)
      .toBe('2026-12')
    expect(ids('jcb', '2026-11')).toEqual([])
    expect(ids('smbc', '2026-12')).toEqual(['a'])
  })

  it('同じ月なら日付の順に入れる', () => {
    saveVar('jcb', '2026-12', [buy('a', '2026-12-20'), buy('b', '2026-12-25')])
    const { list } = upsertVarItem({ item: buy('c', '2026-12-22'), fromCard: 'jcb', fromYm: '2026-12' })
    expect(list.map((x) => x.id)).toEqual(['a', 'c', 'b'])
    expect(loadVar('jcb', '2026-12')).toEqual(list)
  })

  it.each([1, 2])('移動の途中（%i 回目の書き込み）で失敗しても、記録は消えも増えもしない', (n) => {
    saveVar('jcb', '2026-12', [buy('a', '2026-12-20')])
    saveVar('jcb', '2026-11', [buy('b', '2026-11-20')])
    const before = snapshot()
    failWriteNo(n)
    expect(() => upsertVarItem({ item: buy('a', '2026-11-21'), fromCard: 'jcb', fromYm: '2026-12' })).toThrow(SaveFailedError)
    expect(snapshot()).toEqual(before)
  })

  it('保存できなければ版数を上げない', () => {
    limitStorageTo(0)
    const v = getDataVersion()
    expect(() => upsertVarItem({ item: buy('a', '2026-12-20'), fromCard: 'jcb', fromYm: '2026-12' })).toThrow(SaveFailedError)
    expect(getDataVersion()).toBe(v)
  })

  it('日付の形をしていなければ、見ていた請求月に置く', () => {
    for (const date of ['', undefined, '2026/12/20', '/undefined/undefined']) {
      expect(billingYmForCard(date, 'jcb', '2026-12')).toBe('2026-12')
    }
    expect(billingYmForCard('2027-01-15', 'jcb', 'x')).toBe('2026-12')
    expect(billingYmForCard('2027-01-16', 'jcb', 'x')).toBe('2027-01')
  })

  it('消したものを、日付の順に戻せる', () => {
    saveVar('jcb', '2026-12', [buy('a', '2026-12-20'), buy('b', '2026-12-21'), buy('c', '2026-12-22')])
    const { list, undo } = removeVarItem({ id: 'b', cardId: 'jcb', ym: '2026-12' })
    expect(list.map((x) => x.id)).toEqual(['a', 'c'])
    expect(undo().map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('締め日を変えたときの置き直し', () => {
  // 15 日締めで置いた記録。月末締めにすると 1〜15 日の買い物が次の月へ移る
  const setup = () => {
    saveVar('jcb', '2026-10', [buy('a', '2026-10-20'), buy('b', '2026-11-03'), buy('c', '2026-11-10')])
    saveVar('jcb', '2026-11', [buy('d', '2026-11-20'), buy('e', '2026-12-01')])
    saveVar('jcb', '2026-12', [buy('f', '2026-12-20'), buy('g', '2027-01-05'), { ...buy('h'), date: undefined }])
  }

  it('新しい締め日の請求月へ移し、動かした件数を返す', () => {
    setup()
    expect(countRebucket('jcb', 0)).toBe(4)
    expect(countRebucket('jcb', 15)).toBe(0)
    expect(rebucketVar('jcb', 0)).toBe(4)
    expect(ids('jcb', '2026-10')).toEqual(['a'])
    expect(ids('jcb', '2026-11')).toEqual(['b', 'c', 'd'])
    expect(ids('jcb', '2026-12').sort()).toEqual(['e', 'f', 'h'])
    expect(ids('jcb', '2027-01')).toEqual(['g'])
    expect(rebucketVar('jcb', 0)).toBe(0)
  })

  it('件数を数えるだけでは何も書かない', () => {
    setup()
    const before = snapshot()
    countRebucket('jcb', 0)
    expect(snapshot()).toEqual(before)
  })

  it('空き容量がどれだけでも、全部移るか、何も変わらないかのどちらか', () => {
    setup()
    const before = snapshot()
    const base = usedChars()
    const results = new Set()
    for (let room = 0; room <= 600; room += 7) {
      vi.restoreAllMocks()
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      localStorage.clear()
      Object.entries(before).forEach(([k, v]) => localStorage.setItem(k, v))
      limitStorageTo(base + room)
      try {
        rebucketVar('jcb', 0)
        results.add('moved')
        expect(varMonths('jcb').flatMap((ym) => ids('jcb', ym)).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
      } catch (e) {
        expect(e).toBeInstanceOf(SaveFailedError)
        results.add('kept')
        expect(snapshot()).toEqual(before)
      }
    }
    expect([...results].sort()).toEqual(['kept', 'moved'])
  })

  it('id が前の部分だけ同じカードの記録に触らない', () => {
    saveVar('a', '2026-10', [buy('mine', '2026-11-03')])
    saveVar('a_b', '2026-10', [buy('other', '2026-11-03')])
    expect(varMonths('a')).toEqual(['2026-10'])
    rebucketVar('a', 0)
    expect(ids('a_b', '2026-10')).toEqual(['other'])
  })

  it('空になった月は、記録のある月に入れない', () => {
    saveVar('jcb', '2026-10', [])
    expect(varMonths('jcb')).toEqual([])
    expect(cardHasRecords('jcb')).toBe(false)
  })
})

describe('29〜31 日締めの読み替え', () => {
  const load = async () => { vi.resetModules(); return import('./ccStorage') }
  const card31 = { id: 'x', name: 'X', shortName: 'X', cutoffDay: 31, paymentDay: 27, color: '#000' }

  it('起動したとき月末締めに直し、前の月に入っていた記録を置き直す', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31]))
    // 31 日締めでは 12/20 の買い物が 11 月ぶんに入っていた
    saveVar('x', '2026-11', [buy('a', '2026-12-20')])
    const m = await load()
    expect(m.CARDS.x.cutoffDay).toBe(0)
    expect(JSON.parse(localStorage.getItem('cc_cards'))[0].cutoffDay).toBe(0)
    expect(m.loadVar('x', '2026-12').map((x) => x.id)).toEqual(['a'])
    expect(m.loadVar('x', '2026-11')).toEqual([])
  })

  it('29 日締めも月末締めに直す', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([{ ...card31, cutoffDay: 29 }]))
    expect((await load()).CARDS.x.cutoffDay).toBe(0)
  })

  it('入れてあった請求額と引き落とし済みの印も、記録と一緒に動く', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31]))
    // 11 月ぶんと 12 月ぶんの請求額。並んだ月どうしで上書きしない
    saveVar('x', '2026-10', [buy('a', '2026-11-20')])
    saveVar('x', '2026-11', [buy('b', '2026-12-20')])
    localStorage.setItem('cc_statement_x_2026-10', '1000')
    localStorage.setItem('cc_statement_x_2026-11', '2000')
    saveBilled('x', '2026-10', ['f1'])
    const m = await load()
    expect(localStorage.getItem('cc_statement_x_2026-10')).toBeNull()
    expect(localStorage.getItem('cc_statement_x_2026-11')).toBe('1000')
    expect(localStorage.getItem('cc_statement_x_2026-12')).toBe('2000')
    expect(m.loadBilled('x', '2026-10')).toEqual([])
    expect(m.loadBilled('x', '2026-11')).toEqual(['f1'])
  })

  it('固定費の年月も、記録と一緒に動く', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31, { ...card31, id: 'jcb', cutoffDay: 15 }]))
    const fixed = [
      { id: 'every', name: '毎月', amount: 100 },
      { id: 'since', name: '途中から', amount: 300, startYm: '2026-03', endYm: '2026-12',
        amountHistory: [{ until: '2026-05', amount: 200 }] },
      { id: 'yearly', name: '年払い', amount: 5000, recurrence: 'interval', intervalMonths: 12, baseYm: '2025-12' },
      { id: 'once', name: '今回だけ', amount: 6400, recurrence: 'once', targetYm: '2026-10' },
    ]
    saveFixed('x', fixed)
    saveFixed('jcb', fixed)
    saveVar('x', '2026-10', [buy('a', '2026-11-20')])
    const m = await load()
    expect(m.loadFixed('x')).toEqual([
      fixed[0],
      { ...fixed[1], startYm: '2026-04', endYm: '2027-01', amountHistory: [{ until: '2026-06', amount: 200 }] },
      { ...fixed[2], baseYm: '2026-01' },
      { ...fixed[3], targetYm: '2026-11' },
    ])
    // 11 月の買い物と「今回だけ」の固定費は、直したあとも同じ請求月に並ぶ
    expect(m.loadVar('x', '2026-11').map((x) => x.id)).toEqual(['a'])
    expect(m.fixedForYm('x', '2026-11').map((x) => x.id)).toContain('once')
    expect(m.loadFixed('jcb')).toEqual(fixed)
    expect((await load()).loadFixed('x')[3].targetYm).toBe('2026-11')
  })

  it('固定費に読めない年月があっても、ほかは動かし、読めない値はそのまま残す', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31]))
    saveFixed('x', [
      { id: 'a', name: 'A', amount: 1, recurrence: 'once', targetYm: '2026/10' },
      { id: 'b', name: 'B', amount: 1, startYm: 202610, amountHistory: {} },
      { id: 'c', name: 'C', amount: 1, startYm: '2026-03', amountHistory: [{ amount: 2 }] },
    ])
    localStorage.setItem('cc_statement_x_2026-10', '5000')
    const m = await load()
    expect(m.loadFixed('x')).toMatchObject([{ targetYm: '2026/10' }, { startYm: 202610 }, { startYm: '2026-04' }])
    expect(localStorage.getItem('cc_statement_x_2026-11')).toBe('5000')
    expect(m.CARDS.x.cutoffDay).toBe(0)
  })

  it('固定費の無いカードに、空の一覧を作らない', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31]))
    await load()
    expect(localStorage.getItem('cc_fixed_x')).toBeNull()
  })

  it('1 枚だけ直せないときも、直せたカードの請求額と固定費は起動のたびにずれない', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31, { ...card31, id: 'y' }]))
    saveVar('y', '2026-11', [buy('b', '2026-12-20')])
    saveFixed('x', [{ id: 'f', name: 'F', amount: 1, startYm: '2026-10' }])
    saveFixed('y', [{ id: 'g', name: 'G', amount: 1, startYm: '2026-10' }])
    localStorage.setItem('cc_statement_x_2026-10', '1000')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === 'cc_var_y_2026-12') throw new DOMException('full', 'QuotaExceededError')
      realSetItem.call(this, key, value)
    })
    await load()
    const m = await load()
    expect(localStorage.getItem('cc_statement_x_2026-11')).toBe('1000')
    expect(m.CARD_LIST.map((c) => c.cutoffDay)).toEqual([0, 31])
    expect(m.loadFixed('x')[0].startYm).toBe('2026-11')
    expect(m.loadFixed('y')[0].startYm).toBe('2026-10')
    vi.restoreAllMocks()
    const last = await load()
    expect(last.loadVar('y', '2026-12').map((x) => x.id)).toEqual(['b'])
    expect(last.loadFixed('y')[0].startYm).toBe('2026-11')
  })

  it('途中で書けなくてもアプリは起動し、次の起動でやり直せる', async () => {
    localStorage.setItem('cc_cards', JSON.stringify([card31]))
    saveVar('x', '2026-11', [buy('a', '2026-12-20')])
    limitStorageTo(0)
    const m = await load()
    expect(m.loadVar('x', '2026-11').map((x) => x.id)).toEqual(['a'])
    vi.restoreAllMocks()
    const again = await load()
    expect(again.loadVar('x', '2026-12').map((x) => x.id)).toEqual(['a'])
  })
})

describe('日付と請求月がずれたままの記録', () => {
  const load = async () => { vi.resetModules(); return import('./ccStorage') }

  it('最初の 1 回だけ、日付の請求月へ置き直して件数を返す', async () => {
    // 以前は日付だけ直しても請求月が変わらなかった
    saveVar('jcb', '2026-05', [buy('a', '2026-10-20'), buy('b', '2026-05-20')])
    const m = await load()
    expect(m.placedAtStartup).toBe(1)
    expect(m.loadVar('jcb', '2026-10').map((x) => x.id)).toEqual(['a'])
    expect(m.loadVar('jcb', '2026-05').map((x) => x.id)).toEqual(['b'])
    expect((await load()).placedAtStartup).toBe(0)
  })

  it('書けなければ元のまま起動し、次の起動でやり直せる', async () => {
    saveVar('jcb', '2026-05', [buy('a', '2026-10-20')])
    limitStorageTo(0)
    const m = await load()
    expect(m.placedAtStartup).toBe(0)
    expect(m.loadVar('jcb', '2026-05').map((x) => x.id)).toEqual(['a'])
    vi.restoreAllMocks()
    expect((await load()).placedAtStartup).toBe(1)
  })
})

describe('別のタブで変えたとき', () => {
  const changed = (key) => window.dispatchEvent(Object.assign(new Event('storage'), { key }))

  it('締め日の変更を取り込み、次の記録を正しい請求月に入れる', () => {
    const cards = CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, cutoffDay: 0 } : c))
    localStorage.setItem('cc_cards', JSON.stringify(cards))
    expect(billingYmForCard('2026-12-10', 'jcb')).toBe('2026-11')
    changed('cc_cards')
    expect(billingYmForCard('2026-12-10', 'jcb')).toBe('2026-12')
  })

  it('復元の途中で一覧が無くなっても、既定のカードを書き込まない', () => {
    saveCards([...DEFAULT_CARD_LIST, { id: 'mine', name: 'M', shortName: 'M', cutoffDay: 5, paymentDay: 1 }])
    localStorage.removeItem('cc_cards')
    changed('cc_cards')
    expect(localStorage.getItem('cc_cards')).toBeNull()
    expect(CARD_LIST.at(-1).id).toBe('mine')
  })

  it('記録の変更でも版数を上げる（見ている画面が読み直す）', () => {
    const before = getDataVersion()
    changed('cc_var_jcb_2026-12')
    expect(getDataVersion()).toBeGreaterThan(before)
  })
})

describe('家計の月の区切りに使う支払い元', () => {
  const card = (id, over = {}) => ({ id, name: id, shortName: id, cutoffDay: 0, paymentDay: 27, color: '#000', ...over })

  it('選んだもの → 締め日のあるカード → クレジットカード → 先頭 の順', () => {
    expect(primaryCard().id).toBe('jcb')
    saveCards([card('cash', { noBilling: true }), card('a'), card('b', { cutoffDay: 10 })])
    expect([primaryCard().id, primaryCutoffDay()]).toEqual(['b', 10])
    saveCards([card('cash', { noBilling: true }), card('a', { primary: true }), card('b', { cutoffDay: 10 })])
    expect([primaryCard().id, primaryCutoffDay()]).toEqual(['a', 0])
    saveCards([card('cash', { noBilling: true }), card('a')])
    expect(primaryCard().id).toBe('a')
    saveCards([card('cash', { noBilling: true })])
    expect(primaryCard().id).toBe('cash')
    saveCards([])
    expect([primaryCard(), primaryCutoffDay()]).toEqual([null, 0])
  })

  it('カードを保存できなければ、画面の並びも変えない', () => {
    limitStorageTo(0)
    expect(saveCards([])).toBe(false)
    expect(CARD_LIST).toHaveLength(DEFAULT_CARD_LIST.length)
  })
})

describe('生活費の手動上書き', () => {
  it('以前に入れた値を読める・0 円と未設定を区別する・外せる', () => {
    localStorage.setItem('cc_living_override_jcb_2026-11', '30000')
    expect(loadLivingOverride('2026-11')).toBe(30000)
    expect(saveLivingOverride('2026-11', 0)).toBe(true)
    expect(loadLivingOverride('2026-11')).toBe(0)
    expect(saveLivingOverride('2026-11', null)).toBe(true)
    expect(loadLivingOverride('2026-11')).toBe(null)
  })

  it('主に使うカードを変えても、また戻しても、同じ値のまま', () => {
    const pick = (id) => saveCards(DEFAULT_CARD_LIST.map((c) => ({ ...c, primary: c.id === id })))
    saveLivingOverride('2026-11', 30000)
    pick('smbc')
    expect(loadLivingOverride('2026-11')).toBe(30000)
    saveLivingOverride('2026-11', 25000)
    pick('jcb')
    expect(loadLivingOverride('2026-11')).toBe(25000)
    saveLivingOverride('2026-11', null)
    pick('smbc')
    expect(loadLivingOverride('2026-11')).toBe(null)
  })

  it('保存できなければ false で、前の値が残る', () => {
    saveLivingOverride('2026-11', 30000)
    limitStorageTo(0)
    expect(saveLivingOverride('2026-11', 1)).toBe(false)
    expect(loadLivingOverride('2026-11')).toBe(30000)
  })
})

describe('生活費の合計', () => {
  const list = [
    buy('a', '2026-12-01'),
    buy('b', '2026-12-02', { amount: 300, sign: 1 }),
    buy('c', '2026-12-03', { amount: 5000, transfer: true }),
    buy('d', '2026-12-04', { category: '遊興費' }),
    buy('e', undefined, { amount: 200, category: '日用品' }),
  ]
  it('返金は引き、チャージは数えない', () => {
    expect(sumLiving(list)).toBe(900)
    expect(sumLiving(list, '2026-12-01', '2026-12-31')).toBe(700)
    expect(sumLiving(list, '2026-12-02')).toBe(-300)
    expect(sumLivingByCategory(list)).toEqual({ 生活費: 0, 食費: 700, 日用品: 200 })
  })
})

describe('読むだけでは版数が上がらない', () => {
  it('古い形の値を引き継ぐときも上げない（開いたタブが毎回作り直しになる）', () => {
    localStorage.setItem('cc_salary_override', '250000')
    localStorage.setItem('life_weekly_budget', '8000')
    const v = getDataVersion()
    expect(loadSalaryOverride('2026-11')).toBe('250000')
    expect(loadLivingUnit()).toBe(8000)
    loadFixed('jcb')
    loadLivingOverride('2026-11')
    fixedForYm('jcb', '2026-11')
    expect(getDataVersion()).toBe(v)
  })

  it('手取りの実績は月ごとに持つ', () => {
    expect(saveSalaryOverride('271500', '2026-11')).toBe(true)
    expect(loadSalaryOverride('2026-11')).toBe('271500')
    expect(loadSalaryOverride('2026-12')).toBe('')
  })
})

describe('月の見出しを変えたことの知らせ', () => {
  const load = async () => { vi.resetModules(); return import('./ccStorage') }

  it('前の版から上げた端末にだけ、閉じるまで出す', async () => {
    saveVar('jcb', '2026-11', [buy('a', '2026-11-20')])
    // 見出しを変えたあとの版（知らせはまだ無かった）を一度開いた端末にも出す
    localStorage.setItem('cc_var_placed_v1', '1')
    expect((await load()).monthLabelNoteYm()).toBe(ymOfDate())
    const m = await load()
    expect(m.monthLabelNoteYm()).toBe(ymOfDate())
    m.dismissMonthLabelNote()
    expect(m.monthLabelNoteYm()).toBeNull()
    expect((await load()).monthLabelNoteYm()).toBeNull()
  })

  it('例に使う月は、上げた月のまま変わらない', async () => {
    localStorage.setItem('cc_month_label_note', '2026-10')
    expect((await load()).monthLabelNoteYm()).toBe('2026-10')
  })

  it.each([
    ['手取り', 'cc_salary_override_by_ym', { '2026-11': '271500' }],
    ['その他収入', 'cc_other_income_by_ym', { '2026-11': '3000' }],
    ['給与タブ', 'salary_simulation_monthly', { version: 1, months: { '2026-12': { bonusTakeHome: '300000' } } }],
  ])('カードの記録が無くても、%s を入れてあれば出す', async (_, key, value) => {
    localStorage.setItem(key, JSON.stringify(value))
    expect((await load()).monthLabelNoteYm()).toBe(ymOfDate())
  })

  it('新しく使い始めた端末には、記録が増えても出さない', async () => {
    const m = await load()
    m.saveVar('jcb', '2026-11', [buy('a', '2026-11-20')])
    expect((await load()).monthLabelNoteYm()).toBeNull()
  })
})

describe('カード以外の固定費（家賃など）', () => {
  const rent = (over = {}) => ({ id: 'r', label: '家賃', amount: 80000, ...over })
  const paidIn = (...yms) => yms.map((ym) => summaryFixedForYm(ym).reduce((s, x) => s + x.amount, 0))

  it('入れるまで空', () => {
    expect(loadSummaryFixed()).toEqual([])
    expect(summaryFixedForYm('2026-12')).toEqual([])
  })

  it('引っ越して家賃を直しても、前の月は前の家賃のまま', () => {
    upsertSummaryItem({ item: rent(), viewYm: '2026-06' })
    upsertSummaryItem({ item: rent({ amount: 95000 }), viewYm: '2026-11' })
    expect(paidIn('2026-06', '2026-10', '2026-11', '2027-01')).toEqual([80000, 80000, 95000, 95000])
    // 打ち間違いなら過去の月も直せる
    upsertSummaryItem({ item: rent({ amount: 90000 }), viewYm: '2026-11', scope: 'all' })
    expect(paidIn('2026-06', '2026-11')).toEqual([90000, 90000])
  })

  it('途中の月から始められる', () => {
    upsertSummaryItem({ item: rent({ startYm: '2026-11' }), viewYm: '2026-11' })
    expect(paidIn('2026-10', '2026-11')).toEqual([0, 80000])
  })

  it('やめた月より前は残り、元に戻せる', () => {
    saveSummaryFixed([rent(), rent({ id: 'x', amount: 1 })])
    const { undo } = removeSummaryItem({ id: 'r', lastYm: '2026-10' })
    expect(paidIn('2026-10', '2026-11')).toEqual([80001, 1])
    expect(undo()).toEqual([rent(), rent({ id: 'x', amount: 1 })])
    // 過去の月も含めて削除
    removeSummaryItem({ id: 'r' })
    expect(paidIn('2026-10')).toEqual([1])
  })

  it('保存できなければ知らせ、元のデータは変わらない', () => {
    saveSummaryFixed([rent()])
    failWriteNo(1)
    expect(() => upsertSummaryItem({ item: rent({ amount: 1 }), viewYm: '2026-11' })).toThrow(SaveFailedError)
    expect(loadSummaryFixed()).toEqual([rent()])
  })
})

describe('例の金額が消えたことの知らせ', () => {
  const load = async () => { vi.resetModules(); return import('./ccStorage') }

  it('前から使っていて内訳を入れていない人にだけ出し、入れるか断るまで続ける', async () => {
    localStorage.setItem('cc_var_jcb_2026-11', JSON.stringify([buy('a', '2026-11-20')]))
    expect((await load()).summaryFixedDropped()).toBe(true)
    const m = await load()
    expect(m.summaryFixedDropped()).toBe(true)
    m.dismissSummaryFixedDropped()
    expect(m.summaryFixedDropped()).toBe(false)
    expect((await load()).summaryFixedDropped()).toBe(false)
  })

  it('入れたら出さない', async () => {
    localStorage.setItem('cc_var_jcb_2026-11', JSON.stringify([buy('a', '2026-11-20')]))
    const m = await load()
    m.upsertSummaryItem({ item: { id: 'r', label: '家賃', amount: 1 }, viewYm: '2026-11' })
    expect(m.summaryFixedDropped()).toBe(false)
  })

  it('新しく使い始めた人には、あとで記録が増えても出さない', async () => {
    expect((await load()).summaryFixedDropped()).toBe(false)
    localStorage.setItem('cc_var_jcb_2026-11', JSON.stringify([buy('a', '2026-11-20')]))
    expect((await load()).summaryFixedDropped()).toBe(false)
  })
})
