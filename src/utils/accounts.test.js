import { describe, it, expect, beforeEach } from 'vitest'
import { getDataVersion } from './ccStorage'
import {
  loadAccounts, saveAccounts, totalBalance,
  recordNetWorth, loadNetWorthHistory, netWorthChange, removeAccount, balanceDate,
} from './accounts'

beforeEach(() => localStorage.clear())

const DAY1 = new Date(2026, 8, 13, 12)
const DAY2 = new Date(2026, 8, 20, 9)

describe('口座残高', () => {
  it('往復する。いつの値かも残る', () => {
    expect(saveAccounts([{ id: 'a', name: 'ゆうちょ', balance: 250000 }], DAY1)).toBe(true)
    expect(loadAccounts()).toEqual([{ id: 'a', name: 'ゆうちょ', balance: 250000, updatedAt: DAY1.toISOString() }])
  })

  it('残高が変わった口座だけ、日付が新しくなる', () => {
    saveAccounts([{ id: 'a', name: 'A', balance: 100 }, { id: 'b', name: 'B', balance: 200 }], DAY1)
    saveAccounts(loadAccounts().map((x) => (x.id === 'a' ? { ...x, balance: 150 } : { ...x, name: '改名' })), DAY2)
    expect(loadAccounts()).toEqual([
      { id: 'a', name: 'A', balance: 150, updatedAt: DAY2.toISOString() },
      { id: 'b', name: '改名', balance: 200, updatedAt: DAY1.toISOString() },
    ])
  })

  it('日付を持たない頃の口座は、残高を直すまで日付なしのまま', () => {
    localStorage.setItem('cc_accounts', JSON.stringify([{ id: 'a', name: 'A', balance: 100 }]))
    saveAccounts(loadAccounts().map((x) => ({ ...x, name: '改名' })), DAY1)
    expect(loadAccounts()[0].updatedAt).toBeUndefined()
  })

  it('消しても、元の場所に元の日付で戻せる', () => {
    saveAccounts(['a', 'b', 'c'].map((id) => ({ id, name: id, balance: 1 })), DAY1)
    const before = loadAccounts()
    const { undo } = removeAccount('b')
    expect(loadAccounts().map((x) => x.id)).toEqual(['a', 'c'])
    undo()
    expect(loadAccounts()).toEqual(before)
  })

  it('何も無ければ空配列', () => {
    expect(loadAccounts()).toEqual([])
  })

  it('壊れた保存値でも落ちない', () => {
    localStorage.setItem('cc_accounts', '{こわれている')
    expect(loadAccounts()).toEqual([])
    localStorage.setItem('cc_accounts', '"文字列"')
    expect(loadAccounts()).toEqual([])
  })

  it('合計を出す（数値でない残高は 0 扱い）', () => {
    expect(totalBalance([
      { id: 'a', name: 'A', balance: 100000 },
      { id: 'b', name: 'B', balance: 25000 },
      { id: 'c', name: 'C', balance: 'x' },
    ])).toBe(125000)
  })
})

describe('いつの残高か', () => {
  it('7 日たったら古い値として扱う', () => {
    expect(balanceDate(DAY1.toISOString(), new Date(2026, 8, 19, 23))).toEqual({ label: '9/13', stale: false })
    expect(balanceDate(DAY1.toISOString(), DAY2)).toEqual({ label: '9/13', stale: true })
  })

  it('年をまたいだ値には年を付ける', () => {
    expect(balanceDate(DAY1.toISOString(), new Date(2027, 0, 5)).label).toBe('2026/9/13')
  })

  it('日付が無い・壊れているときは null', () => {
    expect(balanceDate(undefined)).toBe(null)
    expect(balanceDate('こわれている')).toBe(null)
  })
})

describe('純資産の推移', () => {
  it('記録しただけでは、ほかのタブを作り直させない', () => {
    const before = getDataVersion()
    recordNetWorth(1000000, '2026-08')
    expect(getDataVersion()).toBe(before)
  })

  it('月ごとに 1 点だけ残す（同じ月は上書き）', () => {
    recordNetWorth(1000000, '2026-08')
    recordNetWorth(1200000, '2026-08')
    expect(loadNetWorthHistory()).toEqual([{ ym: '2026-08', value: 1200000 }])
  })

  it('古い順に並ぶ', () => {
    recordNetWorth(3, '2026-09')
    recordNetWorth(1, '2026-07')
    recordNetWorth(2, '2026-08')
    expect(loadNetWorthHistory().map((s) => s.ym)).toEqual(['2026-07', '2026-08', '2026-09'])
  })

  it('直近の変化額を出す', () => {
    recordNetWorth(1000000, '2026-07')
    recordNetWorth(1150000, '2026-08')
    expect(netWorthChange()).toBe(150000)
  })

  it('比べる相手がなければ変化額は出さない', () => {
    recordNetWorth(1000000, '2026-08')
    expect(netWorthChange()).toBe(null)
  })

  it('端数は丸めて持つ', () => {
    recordNetWorth(1000.6, '2026-08')
    expect(loadNetWorthHistory()[0].value).toBe(1001)
  })
})
