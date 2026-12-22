import { beforeEach, describe, expect, it } from 'vitest'
import { saveAccounts } from './accounts'
import { CARDS, DEFAULT_CARD_LIST, saveCards, saveVar } from './ccStorage'
import { paymentCoverage, unpaidTotal, upcomingPayments } from './payability'

const put = (cardId, ym, amount) =>
  localStorage.setItem(`cc_var_${cardId}_${ym}`, JSON.stringify([{ id: `${cardId}-${ym}`, amount, date: `${ym}-20` }]))
const link = (accounts) =>
  saveCards(DEFAULT_CARD_LIST.map((c) => (accounts[c.id] ? { ...c, accountId: accounts[c.id] } : c)))
const day = (m, d) => new Date(2026, m - 1, d)
const account = (id, name, balance) => ({ id, name, balance })

// 9/20 の時点で、JCB は 9/15 に締めた請求（2026-08）を 10/10 に払う。
// 2026-10-10 は土曜なので、引き落としは翌営業日の 10/13（10/12 はスポーツの日）
const NOW = new Date(2026, 8, 20, 12)
const AT = NOW.toISOString()

beforeEach(() => {
  localStorage.clear()
  link({ jcb: 'a', smbc: 'a' })
  put('jcb', '2026-08', 83200)
})

describe('口座ごとの引き落とし', () => {
  it('足りるときは、引き落とし後の残高を出す', () => {
    saveAccounts([account('a', 'みずほ', 100000)], NOW)
    expect(paymentCoverage(NOW)).toEqual([{
      accountId: 'a', name: 'みずほ', balance: 100000, updatedAt: AT,
      rows: [{ card: CARDS.jcb, ym: '2026-08', payDate: day(10, 13), amount: 83200, after: 16800 }],
      short: 0,
    }])
  })

  it('足りないときは不足額を出す。締め日の翌日から支払日の当日まで続く', () => {
    saveAccounts([account('a', 'みずほ', 61000)], NOW)
    const shortOn = (now) => paymentCoverage(now).map((g) => g.short)
    expect(shortOn(new Date(2026, 8, 15, 12))).toEqual([]) // 締め日の当日はまだ動く
    expect(shortOn(new Date(2026, 8, 16, 0))).toEqual([22200])
    expect(shortOn(NOW)).toEqual([22200])
    expect(shortOn(new Date(2026, 9, 13, 23))).toEqual([22200])
    expect(shortOn(new Date(2026, 9, 14, 0))).toEqual([])
  })

  it('同じ口座の引き落としは、日付順に残高を減らしていく', () => {
    saveAccounts([account('a', 'みずほ', 100000)], NOW)
    put('smbc', '2026-09', 40000)
    // 10/5 には VISA も 9/30 に締まっていて、10/26 に引かれる
    const [group] = paymentCoverage(new Date(2026, 9, 5))
    expect(group.rows.map(({ card, payDate, amount, after }) => [card.id, payDate, amount, after])).toEqual([
      ['jcb', day(10, 13), 83200, 16800],
      ['smbc', day(10, 26), 40000, -23200],
    ])
    expect(group.short).toBe(23200)
  })

  it('口座を選んでいないカードは、全口座の合計と比べる', () => {
    link({})
    saveAccounts([account('a', 'みずほ', 50000), account('b', 'ゆうちょ', 60000)], NOW)
    expect(paymentCoverage(NOW)).toEqual([expect.objectContaining({
      accountId: null, balance: 110000, updatedAt: AT, short: 0,
      rows: [expect.objectContaining({ amount: 83200, after: 26800 })],
    })])
  })

  it('消した口座を指しているカードは、選んでいないものとして扱う', () => {
    link({ jcb: 'もう無い' })
    saveAccounts([account('a', 'みずほ', 50000)], NOW)
    expect(paymentCoverage(NOW).map((g) => g.accountId)).toEqual([null])
  })

  it('口座が 1 つも無ければ空', () => {
    expect(paymentCoverage(NOW)).toEqual([])
  })
})

describe('対象になる請求', () => {
  it('締めていない請求と、締め日を持たない支払い元は入れない', () => {
    put('jcb', '2026-09', 5000)   // 10/15 締め
    put('smbc', '2026-09', 6000)  // 9/30 締め
    put('paypay', '2026-08', 7000)
    expect(upcomingPayments(NOW)).toEqual([
      { card: CARDS.jcb, ym: '2026-08', payDate: day(10, 13), amount: 83200, accountId: 'a' },
    ])
  })

  it('支払日が締め日より後ろのカードは、締めた請求が 2 つ残る日がある', () => {
    saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, paymentDay: 28 } : c)))
    put('jcb', '2026-09', 5000)
    expect(upcomingPayments(new Date(2026, 9, 16)).map((p) => p.ym)).toEqual(['2026-08', '2026-09'])
  })

  it('年末年始の休みで延びた引き落としは、次の締めを過ぎても残る', () => {
    // 1 日締め・翌月末払い。12/31 の引き落としは、銀行が開く 1/4 になる
    saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, cutoffDay: 1, paymentDay: 31 } : c)))
    put('jcb', '2026-08', 0)
    put('jcb', '2026-10', 50000)
    const on = (d) => new Date(2027, 0, d, 12)
    expect([1, 2, 4].map((d) => upcomingPayments(on(d)).map((p) => p.payDate))).toEqual(
      [1, 2, 4].map(() => [new Date(2027, 0, 4)]))
    expect([4, 5].map((d) => unpaidTotal(on(d)))).toEqual([50000, 0])
  })

  it('未払いの合計には、締めて引き落としを待つ分と、今のサイクルの分が入る', () => {
    put('jcb', '2026-07', 99999)  // 9/10 に引き落とし済み
    put('jcb', '2026-09', 5000)
    put('smbc', '2026-09', 6000)
    put('paypay', '2026-09', 7000)
    expect(unpaidTotal(NOW)).toBe(94200)
  })
})

describe('並び順と残高の日付', () => {
  const now = new Date(2026, 11, 22)
  // カードの並びは JCB が先でも、引かれるのは VISA が先（12/28 → 1/12）
  beforeEach(() => {
    saveCards(DEFAULT_CARD_LIST)
    saveVar('jcb', '2026-11', [{ id: 'j', amount: 100, date: '2026-12-01' }])
    saveVar('smbc', '2026-11', [{ id: 'v', amount: 200, date: '2026-11-20' }])
  })

  it('支払日の早い順に並べる', () => {
    expect(upcomingPayments(now).map((p) => p.card.id)).toEqual(['smbc', 'jcb'])
  })

  it('合計の残高は、いちばん古い日付に合わせる', () => {
    saveAccounts([
      { id: 'a', name: 'A', balance: 1, updatedAt: '2026-12-20T00:00:00.000Z' },
      { id: 'b', name: 'B', balance: 1, updatedAt: '2026-10-01T00:00:00.000Z' },
    ])
    expect(paymentCoverage(now)[0].updatedAt).toBe('2026-10-01T00:00:00.000Z')
  })
})
