import { describe, it, expect } from 'vitest'
import { icGap, loadIcBalance, registerUnrecorded, saveIcBalance } from './icGap'
import { getDataVersion, loadVar, saveVar } from './ccStorage'
import { writeJson } from './storage'

const NOW = new Date(2026, 8, 20, 12, 0)
const charge = (id, date, amount, payee = 'モバイルSuica') =>
  ({ id, name: 'チャージ', payee, amount, category: '交通費', spendType: '消費', date, transfer: true })
const ride = (id, date, amount, extra) =>
  ({ id, name: '電車', payee: 'JR', amount, category: '交通費', spendType: '消費', date, ...extra })

// JCB は 15 日締めなので、9/2 のチャージは 8 月請求に入っている
function seed() {
  saveVar('jcb', '2026-08', [charge('c1', '2026-09-02', 3000)])
  saveVar('jcb', '2026-09', [charge('c2', '2026-09-16', 3000)])
  saveVar('suica', '2026-09', [ride('r1', '2026-09-10', 1800)])
}

const month = (ym, charged = 0, recorded = 0) => ({ ym, charged, recorded })
const MONTHS = [
  month('2026-04'), month('2026-05'), month('2026-06'), month('2026-07'), month('2026-08'),
  month('2026-09', 6000, 1800),
]

describe('チャージと記録の差', () => {
  it('残高を入れていなければ、チャージ − 記録', () => {
    seed()
    expect(icGap('suica', NOW)).toEqual({
      charged: 6000, recorded: 1800, balance: null, balanceAt: null, gap: 4200,
      stale: false, since: '2026-09', months: MONTHS,
    })
  })

  it('残高を入れると、未記録の額になる', () => {
    seed()
    saveIcBalance('suica', 1200, NOW)
    expect(icGap('suica', NOW)).toEqual({
      charged: 6000, recorded: 1800, balance: 1200, balanceAt: NOW.toISOString(), gap: 3000,
      stale: false, since: '2026-09', months: MONTHS,
    })
  })

  it('登録すると今日の交通費が 1 件でき、差は 0 になる。取り消すと戻る', () => {
    seed()
    saveIcBalance('suica', 1200, NOW)
    const { item, undo } = registerUnrecorded('suica', 3000, NOW)
    expect(loadVar('suica', '2026-09').filter((x) => x.id !== 'r1')).toEqual([{
      id: item.id, name: '交通費（未記録分）', category: '交通費', spendType: '消費', date: '2026-09-20', amount: 3000,
    }])
    expect(icGap('suica', NOW).gap).toBe(0)
    undo()
    expect(icGap('suica', NOW).gap).toBe(3000)
  })

  it('月ごとではなく、最初の記録からの通算で数える', () => {
    seed()
    saveVar('smbc', '2025-12', [charge('old', '2025-12-28', 5000)])
    saveVar('suica', '2026-01', [ride('r0', '2026-01-05', 4000)])
    expect(icGap('suica', NOW)).toMatchObject({
      charged: 11000, recorded: 5800, gap: 5200, since: '2025-12', months: MONTHS,
    })
  })

  it('PayPay へのチャージと、相手の分からない振替は混ぜない', () => {
    seed()
    saveVar('smbc', '2026-09', [
      charge('p', '2026-09-05', 10000, 'PayPay'),
      charge('u', '2026-09-06', 2000, '口座振替'),
    ])
    expect(icGap('suica', NOW).charged).toBe(6000)
    expect(icGap('paypay', NOW).charged).toBe(10000)
  })

  it('返金は差し引き、先の日付の記録は数えない', () => {
    seed()
    saveVar('suica', '2026-09', [
      ride('r1', '2026-09-10', 1800), ride('r2', '2026-09-11', 300, { sign: 1 }), ride('r3', '2026-09-25', 999),
    ])
    expect(icGap('suica', NOW).recorded).toBe(1500)
  })

  it('残高を入れたあとにチャージがあれば、残高が古いと分かる', () => {
    seed()
    saveIcBalance('suica', 1200, new Date(2026, 8, 12))
    expect(icGap('suica', NOW).stale).toBe(true)
  })

  it('同じ日のチャージは、残高を入れたあとに記録が増えたときだけ入れ直しを促す', () => {
    seed()
    const today = [charge('c2', '2026-09-16', 3000), charge('c3', '2026-09-20', 1000)]
    saveVar('jcb', '2026-09', today)
    saveIcBalance('suica', 2200, NOW)
    expect(icGap('suica', NOW)).toMatchObject({ gap: 3000, stale: false })   // 入れた時点で記録のあった分

    // このまま登録すると、カードに残っている 2,000 円まで使ったことになる
    saveVar('jcb', '2026-09', [...today, charge('c4', '2026-09-20', 2000)])
    expect(icGap('suica', NOW)).toMatchObject({ gap: 5000, stale: true })

    saveIcBalance('suica', 4200, NOW)
    expect(icGap('suica', NOW)).toMatchObject({ gap: 3000, stale: false })
  })

  it('残高より前の日のチャージをあとから記録しても、残高には入っているので促さない', () => {
    seed()
    saveIcBalance('suica', 1200, NOW)
    saveVar('smbc', '2026-09', [charge('late', '2026-09-18', 2000)])
    expect(icGap('suica', NOW)).toMatchObject({ gap: 5000, stale: false })
  })

  it('前の版で入れた残高は、その日のチャージの控えが無い。次の日のチャージから見る', () => {
    seed()
    writeJson('cc_ic_balance_suica', { balance: 1200, at: NOW.toISOString() })
    saveVar('smbc', '2026-09', [charge('same', '2026-09-20', 2000)])
    expect(icGap('suica', NOW).stale).toBe(false)
    saveVar('smbc', '2026-09', [charge('next', '2026-09-21', 2000)])
    expect(icGap('suica', new Date(2026, 8, 21, 12)).stale).toBe(true)
  })
})

describe('残高', () => {
  it('保存すると版数が上がる。0 円と未入力を区別する', () => {
    const before = getDataVersion()
    expect(loadIcBalance('suica')).toBeNull()
    expect(saveIcBalance('suica', 0, NOW)).toBe(true)
    expect(loadIcBalance('suica')).toEqual({ balance: 0, at: NOW.toISOString(), chargedToday: 0 })
    expect(getDataVersion()).toBeGreaterThan(before)
  })
})
