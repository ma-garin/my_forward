import { describe, it, expect } from 'vitest'
import { forecastCycle, cycleRange, dailyAllowance } from './forecast'
import { CARDS } from './ccStorage'

const JCB = CARDS.jcb      // 15日締め
const VISA = CARDS.smbc    // 月末締め
const CASH = CARDS.cash    // 締め日なし（暦月）

const d = (y, m, day) => new Date(y, m - 1, day)

describe('請求サイクルの期間', () => {
  it('15日締めは翌月15日までが 1 サイクル', () => {
    const { start, end } = cycleRange(JCB, '2026-08')
    expect(start).toEqual(d(2026, 8, 16))
    expect(end).toEqual(d(2026, 9, 15))
  })

  it('月末締めは暦月と同じ', () => {
    const { start, end } = cycleRange(VISA, '2026-08')
    expect(start).toEqual(d(2026, 8, 1))
    expect(end).toEqual(d(2026, 8, 31))
  })

  it('締め日を持たない支払い元も暦月', () => {
    const { start, end } = cycleRange(CASH, '2026-02')
    expect(start).toEqual(d(2026, 2, 1))
    expect(end).toEqual(d(2026, 2, 28))
  })
})

describe('着地の見込み', () => {
  it('変動費は過去 3 サイクルの中央値を使う（今月のペースで延ばさない）', () => {
    // 8/10 時点で 20,000 円。ペースで延ばせば 62,000 円だが、過去は 30,000 前後
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 20000, pastVarTotals: [28000, 30000, 45000], now: d(2026, 8, 10),
    })
    expect(f.elapsedDays).toBe(10)
    expect(f.totalDays).toBe(31)
    expect(f.typicalVar).toBe(30000)
    expect(f.forecast).toBe(30000)
  })

  it('今月が既に過去の中央値を超えていれば今月の実績を使う', () => {
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 40000, pastVarTotals: [28000, 30000], now: d(2026, 8, 10),
    })
    expect(f.typicalVar).toBe(29000)
    expect(f.forecast).toBe(40000)
  })

  it('過去の記録が無ければ今までの分だけ（延ばさない）', () => {
    const f = forecastCycle({ card: VISA, ym: '2026-08', varTotal: 20000, now: d(2026, 8, 10) })
    expect(f.typicalVar).toBe(null)
    expect(f.forecast).toBe(20000)
  })

  it('固定費は日割りせず、そのまま足す', () => {
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 20000, fixedTotal: 5000, pastVarTotals: [30000], now: d(2026, 8, 10),
    })
    expect(f.forecast).toBe(35000)
  })

  it('上限を超えそうなら超過額を出す', () => {
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 20000, pastVarTotals: [62000], limit: 50000, now: d(2026, 8, 10),
    })
    expect(f.overBy).toBe(12000)
  })

  it('上限に収まる見込みなら超過は 0', () => {
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 20000, pastVarTotals: [62000], limit: 80000, now: d(2026, 8, 10),
    })
    expect(f.overBy).toBe(0)
  })

  it('残り日数で上限に収めるための 1 日あたりを出す', () => {
    // 上限 50,000 − 実績 20,000 = 30,000 を残り 21 日で
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 20000, limit: 50000, now: d(2026, 8, 10),
    })
    expect(f.remainingDays).toBe(21)
    expect(f.safePerDay).toBe(1429)
  })

  it('上限を使い切っていれば 1 日あたりは 0', () => {
    const f = forecastCycle({
      card: VISA, ym: '2026-08', varTotal: 60000, limit: 50000, now: d(2026, 8, 10),
    })
    expect(f.safePerDay).toBe(0)
  })

  it('15日締めのカードは締め日基準で数える', () => {
    // 8/16 開始。8/25 は 10 日経過、サイクルは 31 日（8/16〜9/15）
    const f = forecastCycle({ card: JCB, ym: '2026-08', varTotal: 10000, now: d(2026, 8, 25) })
    expect(f.elapsedDays).toBe(10)
    expect(f.totalDays).toBe(31)
  })
})

describe('予測を出さない場合', () => {
  it('まだ数日ぶんしか実績がないときは出さない', () => {
    expect(forecastCycle({ card: VISA, ym: '2026-08', varTotal: 5000, now: d(2026, 8, 2) })).toBe(null)
  })

  it('終わったサイクルには出さない（実績が確定している）', () => {
    expect(forecastCycle({ card: VISA, ym: '2026-07', varTotal: 5000, now: d(2026, 8, 10) })).toBe(null)
  })

  it('まだ始まっていないサイクルには出さない', () => {
    expect(forecastCycle({ card: VISA, ym: '2026-09', varTotal: 0, now: d(2026, 8, 10) })).toBe(null)
  })

  it('締め日当日でも出す（最終日まで見込みは要る）', () => {
    const f = forecastCycle({ card: VISA, ym: '2026-08', varTotal: 31000, now: d(2026, 8, 31) })
    expect(f.elapsedDays).toBe(31)
    expect(f.remainingDays).toBe(0)
    expect(f.forecast).toBe(31000)
  })
})

describe('1 日あたり使える額', () => {
  it('上限の残りを、締め日までの残り日数で割る', () => {
    // 上限 50,000 − 実績 20,000 = 30,000 を 8/10 時点の残り 21 日で
    expect(dailyAllowance({ card: VISA, ym: '2026-08', varTotal: 20000, limit: 50000, now: d(2026, 8, 10) }))
      .toEqual({ basis: 'limit', remaining: 30000, remainingDays: 21, perDay: 1429, over: false })
  })

  it('固定費を先に引く・15日締めは締め日まで数える', () => {
    // 9/16〜10/15。上限 100,000 − 35,631 − 22,569 = 41,800 ÷ 24 日
    const a = dailyAllowance({
      card: JCB, ym: '2026-09', fixedTotal: 35631, varTotal: 22569, limit: 100000, now: d(2026, 9, 21),
    })
    expect(a).toMatchObject({ remainingDays: 24, perDay: 1742 })
  })

  it('見込みを出せないサイクルの初日でも出る', () => {
    const p = { card: VISA, ym: '2026-08', limit: 62000, now: d(2026, 8, 1) }
    expect(forecastCycle(p)).toBe(null)
    expect(dailyAllowance(p)).toMatchObject({ remainingDays: 30, perDay: 2067 })
  })

  it('使い切っていれば 0 で、超えた額が分かる', () => {
    expect(dailyAllowance({ card: VISA, ym: '2026-08', varTotal: 60000, limit: 50000, now: d(2026, 8, 10) }))
      .toMatchObject({ perDay: 0, over: true, remaining: -10000 })
  })

  it('締め日当日は割る日数が無い', () => {
    expect(dailyAllowance({ card: VISA, ym: '2026-08', varTotal: 40000, limit: 50000, now: d(2026, 8, 31) }))
      .toMatchObject({ remainingDays: 0, perDay: 0, remaining: 10000 })
  })

  it('見込みの safePerDay と同じ額になる', () => {
    const p = { card: JCB, ym: '2026-08', varTotal: 12345, fixedTotal: 6789, limit: 77777, now: d(2026, 8, 28) }
    expect(forecastCycle(p).safePerDay).toBe(dailyAllowance(p).perDay)
    expect(forecastCycle(p).remainingDays).toBe(dailyAllowance(p).remainingDays)
  })

  it('上限が無ければ生活費予算で出す（期間は主に使うカードの締め日）', () => {
    // 予算 40,000 − 使った 16,000 = 24,000。8/25 から JCB の締め日 9/15 まで 21 日
    const living = { card: JCB, budget: 40000, spent: 16000 }
    expect(dailyAllowance({ card: VISA, ym: '2026-08', varTotal: 99999, living, now: d(2026, 8, 25) }))
      .toEqual({ basis: 'living', remaining: 24000, remainingDays: 21, perDay: 1143, over: false })
    // 上限があれば上限が先
    expect(dailyAllowance({ card: VISA, ym: '2026-08', limit: 50000, living, now: d(2026, 8, 25) }).basis).toBe('limit')
  })

  it('根拠になる額が無ければ出さない', () => {
    const p = { card: VISA, ym: '2026-08', varTotal: 20000, now: d(2026, 8, 10) }
    expect(dailyAllowance(p)).toBe(null)
    expect(dailyAllowance({ ...p, living: { card: JCB, budget: 0, spent: 0 } })).toBe(null)
    expect(dailyAllowance({ ...p, living: { card: null, budget: 40000, spent: 0 } })).toBe(null)
  })

  it('今のサイクルでなければ出さない', () => {
    expect(dailyAllowance({ card: VISA, ym: '2026-07', limit: 50000, now: d(2026, 8, 10) })).toBe(null)
    expect(dailyAllowance({ card: VISA, ym: '2026-09', limit: 50000, now: d(2026, 8, 10) })).toBe(null)
  })
})
