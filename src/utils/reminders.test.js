import { describe, it, expect, beforeEach } from 'vitest'
import { saveAccounts } from './accounts'
import { DEFAULT_CARD_LIST, saveCards } from './ccStorage'
import { buildSchedule, loadRemindersEnabled, saveRemindersEnabled } from './reminders'

beforeEach(() => { localStorage.clear(); saveCards(DEFAULT_CARD_LIST) })

// 2026-08-24（月）を基準にする。この時点で
//   JCB (15日締め/翌月10日払い): 2026-08 請求 → 締め 9/15、支払 10/13
//   VISA(月末締め/翌月26日払い): 2026-08 請求 → 締め 8/31、支払 9/28
const NOW = new Date(2026, 7, 24, 12, 0, 0)

const put = (cardId, ym, list) =>
  localStorage.setItem(`cc_var_${cardId}_${ym}`, JSON.stringify(list))

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}時`

describe('予定の組み立て', () => {
  it('早い順に並ぶ', () => {
    const times = buildSchedule(NOW).map((n) => n.at.getTime())
    expect(times).toEqual([...times].sort((a, b) => a - b))
  })

  it('過去の予定は含まない', () => {
    expect(buildSchedule(NOW).every((n) => n.at > NOW)).toBe(true)
  })

  it('締め日は当日の朝、支払日は前日の夜', () => {
    put('smbc', '2026-08', [{ id: 'a', amount: 1000, date: '2026-08-20' }])
    const list = buildSchedule(NOW)
    const visaCutoff = list.find((n) => n.title.includes('VISA') && n.title.includes('締め日'))
    // 2026-08 請求ぶん: 締め 8/31 → 支払 9/28。その前日が 9/27
    const visaPay = list.find((n) => n.title.includes('VISA') && n.body.includes('9/28'))
    expect(iso(visaCutoff.at)).toBe('2026-08-31 09時')
    expect(iso(visaPay.at)).toBe('2026-09-27 20時')
  })

  it('締めが済んだ前月ぶんの支払いも残す', () => {
    // VISA の 2026-07 請求は 7/31 に締め済みだが、支払いは 8/26。
    // 8/24 の時点ではまだ先なので、その前日 8/25 に通知が要る
    put('smbc', '2026-07', [{ id: 'a', amount: 1000, date: '2026-07-20' }])
    const visaPast = buildSchedule(NOW)
      .find((n) => n.title.includes('VISA') && n.body.includes('8/26'))
    expect(iso(visaPast.at)).toBe('2026-08-25 20時')
  })

  it('金額は請求月の合計を出す', () => {
    put('jcb', '2026-08', [{ id: 'a', amount: 12000, date: '2026-08-20' }])
    const jcbCutoff = buildSchedule(NOW).find((n) => n.title.includes('JCB') && n.title.includes('締め日'))
    expect(jcbCutoff.body).toContain('¥12,000')
  })

  it('返金（sign=1）は差し引く', () => {
    put('jcb', '2026-08', [
      { id: 'a', amount: 12000, date: '2026-08-20' },
      { id: 'b', amount: 2000, date: '2026-08-21', sign: 1 },
    ])
    const jcbCutoff = buildSchedule(NOW).find((n) => n.title.includes('JCB') && n.title.includes('締め日'))
    expect(jcbCutoff.body).toContain('¥10,000')
  })

  it('引き落とす額が無い月は、引き落としの知らせを組まない（使っていないカード・返金が上回った月）', () => {
    put('jcb', '2026-08', [{ id: 'a', amount: 3000, date: '2026-08-20', sign: 1 }])
    const list = buildSchedule(NOW)
    expect(list.filter((n) => n.title.includes('引き落とし'))).toEqual([])
    expect(list.find((n) => n.title.includes('JCB')).body).toContain('現在までの利用額 −¥3,000。')
  })

  it('引き落としが祝日に当たれば、前日の知らせも 1 日ずれる', () => {
    // 1/10（日）→ 1/11 は成人の日 → 1/12（火）
    put('jcb', '2026-11', [{ id: 'a', amount: 5000, date: '2026-11-20' }])
    const eve = buildSchedule(new Date(2026, 11, 22, 12)).find((n) => n.title === 'JCB 明日が引き落とし日です')
    expect(iso(eve.at)).toBe('2027-01-11 20時')
    expect(eve.body).toBe('¥5,000（1/12）')
  })

  it('ID が重複しない（重複すると予定が上書きされて消える）', () => {
    const ids = buildSchedule(NOW).map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('同じ時刻・同じカードなら ID が変わらない（組み直しても二重にならない）', () => {
    put('jcb', '2026-08', [{ id: 'a', amount: 500, date: '2026-08-20' }])
    const before = buildSchedule(NOW).map((n) => n.id)
    put('jcb', '2026-08', [{ id: 'a', amount: 999, date: '2026-08-20' }])
    expect(buildSchedule(NOW).map((n) => n.id)).toEqual(before)
  })

  it('前月ぶんの支払いが残っていれば拾う', () => {
    // 9/16（JCB の 2026-09 請求が始まった直後）でも、2026-08 請求の
    // 支払い 10/13 はまだ先なので予定に残っている必要がある
    put('jcb', '2026-08', [{ id: 'a', amount: 1000, date: '2026-08-20' }])
    const list = buildSchedule(new Date(2026, 8, 16, 12, 0, 0))
    const pays = list.filter((n) => n.title.includes('JCB') && n.title.includes('引き落とし'))
    expect(pays.some((n) => n.body.includes('10/13'))).toBe(true)
  })
})

describe('引き落としの残高不足', () => {
  const now = new Date(2026, 8, 20, 12)
  const jcbEve = () => buildSchedule(now).find((n) => n.title.includes('JCB') && n.body.includes('10/13'))
  beforeEach(() => {
    saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, accountId: 'a' } : c)))
    put('jcb', '2026-08', [{ id: 'x', amount: 83200, date: '2026-08-20' }])
  })

  it('足りなければ、残高と不足額を本文に足す', () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 61000 }], now)
    expect(jcbEve().body).toBe('¥83,200（10/13）。口座残高 ¥61,000・不足 ¥22,200')
  })

  it('足りていれば足さない', () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 100000 }], now)
    expect(jcbEve().body).toBe('¥83,200（10/13）')
  })

  it('口座を入れていなければ足さない', () => {
    expect(jcbEve().body).toBe('¥83,200（10/13）')
  })
})

describe('支払日が締め日より後ろのカード', () => {
  it('次の締めを過ぎても、2 つ前の請求の支払いを知らせる', () => {
    // 15 日締め・翌月 28 日払い。10/16 には 9/15 締めの分（10/28 払い）がまだ残っている
    saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, paymentDay: 28 } : c)))
    put('jcb', '2026-08', [{ id: 'a', amount: 1000, date: '2026-08-20' }])
    const pays = buildSchedule(new Date(2026, 9, 16, 12)).filter((n) => n.title.includes('JCB 明日'))
    expect(pays[0].body).toContain('10/28')
  })
})

it('年末年始の休みで延びた引き落としも、次の締めのあとに前日を知らせる', () => {
  saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, cutoffDay: 1, paymentDay: 31 } : c)))
  put('jcb', '2026-10', [{ id: 'a', amount: 1000, date: '2026-10-20' }])
  const eve = buildSchedule(new Date(2027, 0, 2, 12)).find((n) => n.title.includes('JCB 明日'))
  expect([iso(eve.at), eve.body]).toEqual(['2027-01-03 20時', '¥1,000（1/4）'])
})

describe('請求サイクルを持たない支払い元', () => {
  it('現金・PayPay の締め日・支払日は予定に入れない', () => {
    const titles = buildSchedule(NOW).map((n) => n.title)
    expect(titles.some((t) => t.includes('現金'))).toBe(false)
    expect(titles.some((t) => t.includes('PayPay'))).toBe(false)
    // カードぶんはちゃんと入っている
    expect(titles.some((t) => t.includes('JCB'))).toBe(true)
  })
})

describe('有効・無効の保存', () => {
  it('既定は無効（勝手に通知しない）', () => {
    expect(loadRemindersEnabled()).toBe(false)
  })

  it('往復する', () => {
    saveRemindersEnabled(true)
    expect(loadRemindersEnabled()).toBe(true)
    saveRemindersEnabled(false)
    expect(loadRemindersEnabled()).toBe(false)
  })
})
