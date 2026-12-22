import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  CARD_LIST, DEFAULT_CARD_LIST, billingYmForCard, cardHasRecords, countRebucket, fixedForYm, loadBilled, loadFixed,
  loadLivingOverride, loadLivingUnit, loadSalaryOverride, loadSummaryFixed, loadVar, primaryCard, primaryCutoffDay,
  rebucketVar, removeFixedItem, removeVarItem, saveBilled, saveCards, saveFixed, saveLivingOverride, saveSalaryOverride,
  saveVar, sumLiving, sumLivingByCategory, upsertFixedItem, upsertVarItem, varMonths,
} from './ccStorage'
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

  it('カードを移すと、金額の履歴と引き落とし済みのチェックも一緒に移る', () => {
    saveFixed('jcb', [gym(), gym({ id: 'f2' })])
    saveFixed('smbc', [gym({ id: 'f3' })])
    saveBilled('jcb', '2026-10', ['f1', 'f2'])
    const list = upsertFixedItem({ item: gym({ amount: 8000 }), fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-11' })
    expect(list.map((x) => x.id)).toEqual(['f3', 'f1'])
    expect(loadFixed('jcb').map((x) => x.id)).toEqual(['f2'])
    expect(fixedForYm('smbc', '2026-10').find((x) => x.id === 'f1').amount).toBe(5000)
    expect(loadBilled('jcb', '2026-10')).toEqual(['f2'])
    expect(loadBilled('smbc', '2026-10')).toEqual(['f1'])
  })

  it.each([1, 2])('移動の途中（%i 回目の書き込み）で失敗しても、項目は消えも増えもしない', (n) => {
    saveFixed('jcb', [gym()])
    saveFixed('smbc', [])
    const before = snapshot()
    failWriteNo(n)
    expect(() => upsertFixedItem({ item: gym({ name: '新' }), fromCard: 'jcb', toCard: 'smbc' })).toThrow(SaveFailedError)
    expect(snapshot()).toEqual(before)
  })

  it('チェックの移し替えだけ失敗したら、チェックは元のカードに残る', () => {
    saveFixed('jcb', [gym()])
    saveBilled('jcb', '2026-10', ['f1'])
    failWriteNo(3)
    upsertFixedItem({ item: gym(), fromCard: 'jcb', toCard: 'smbc' })
    expect(loadBilled('jcb', '2026-10')).toEqual(['f1'])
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

it('カードを通さない固定費は、入れるまで空', () => {
  expect(loadSummaryFixed()).toEqual([])
})
