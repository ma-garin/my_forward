import { describe, it, expect } from 'vitest'
import { savePayMonthOffset, saveSalaryMonth } from './finance'
import { saveExtra } from './salaryHistory'
import { currentStandard, gradeFor, pensionGradeFor, regularRevision } from './shaho'

const slip = (year, month, totalPay, more) => ({
  type: 'salary', year, month, totalPay, takeHome: 0, health: 22440, pension: 41175, ...more,
})
/** 残業なしの支給 420,000・残業単価 3,100 の人 */
const saveSim = (ym, { fixed, overtime = 0 } = {}) => saveSalaryMonth(ym, {
  fixed: { shokunokyuu: 420000, kenkouhoken: 22440, kouseinenkin: 41175, ...fixed },
  overtime,
  customUnit: '3100',
})
// 残業 22 時間 15 分（3,100 × 22.25 = 68,975）に深夜手当 25 円で、支給 489,000
const JUNE_489000 = { overtime: 22.25, fixed: { shinyateate: 25 } }

const at = (y, m, d = 15) => regularRevision(new Date(y, m - 1, d))

describe('等級の読み方', () => {
  it('報酬月額は下限以上・上限未満で等級が決まる', () => {
    expect([82999, 83000, 92999, 93000, 454999, 455000, 664999, 665000].map((v) => gradeFor(v)))
      .toEqual([
        { grade: 3, standard: 78000 }, { grade: 4, standard: 88000 },
        { grade: 4, standard: 88000 }, { grade: 5, standard: 98000 },
        { grade: 28, standard: 440000 }, { grade: 29, standard: 470000 },
        { grade: 35, standard: 650000 }, { grade: 36, standard: 680000 },
      ])
  })

  it('厚生年金は端の等級に丸め、上限は月で変わる', () => {
    expect(pensionGradeFor(0, '2026-09')).toEqual({ grade: 1, standard: 88000 })
    expect(pensionGradeFor(475333, '2026-09')).toEqual({ grade: 26, standard: 470000 })
    expect(pensionGradeFor(1000000, '2027-08')).toEqual({ grade: 32, standard: 650000 })
    expect(pensionGradeFor(1000000, '2027-09')).toEqual({ grade: 33, standard: 680000 })
  })

  it('控除額 41,175 からは 450,000 → 28 等級の 440,000', () => {
    expect(currentStandard(41175, '2027-04')).toEqual({ grade: 28, standard: 440000, edge: null })
    // 明細に載る額（標準報酬月額 × 9.15%）でも同じ等級になる
    expect(currentStandard(40260, '2027-04')).toEqual({ grade: 28, standard: 440000, edge: null })
  })

  it('上限・下限の等級は印を付ける。上限が上がる前の額かどうかは月で見る', () => {
    expect(currentStandard(59475, '2027-04')).toEqual({ grade: 35, standard: 650000, edge: 'upper' })
    expect(currentStandard(59475, '2027-10')).toEqual({ grade: 35, standard: 650000, edge: null })
    expect(currentStandard(8052, '2027-04')).toEqual({ grade: 4, standard: 88000, edge: 'lower' })
    expect(currentStandard(0, '2027-04')).toBe(null)
  })
})

describe('9 月からの社会保険料', () => {
  it('4〜6 月の平均 475,333 で 1 等級上がり、月 4,275 円増える', () => {
    saveSim('2027-01')
    saveSim('2027-06', JUNE_489000)
    saveExtra([slip(2027, 4, 471000), slip(2027, 5, 466000)])
    expect(at(2027, 6)).toEqual({
      status: 'ready',
      year: 2027,
      months: [
        { ym: '2027-04', payYm: '2027-04', totalPay: 471000, source: 'actual' },
        { ym: '2027-05', payYm: '2027-05', totalPay: 466000, source: 'actual' },
        { ym: '2027-06', payYm: '2027-06', totalPay: 489000, source: 'sim' },
      ],
      average: 475333,
      current: { grade: 28, standard: 440000, edge: null },
      next: { grade: 29, standard: 470000, pensionStandard: 470000 },
      healthRate: 0.051,
      healthDiff: 1530,
      pensionDiff: 2745,
      monthlyDiff: 4275,
      filled: [],
      holdCondition: { juneLimit: 428000, overtimeYm: '2027-06', maxOvertimeHours: 2.5, reachable: true },
    })
  })

  it('条件どおりの残業なら据え置き、30 分多いと上がる', () => {
    saveSim('2027-01')
    saveExtra([slip(2027, 4, 471000), slip(2027, 5, 466000)])
    saveSim('2027-06', { overtime: 2.5 })
    expect(at(2027, 6)).toMatchObject({ monthlyDiff: 0, next: { grade: 28 } })
    saveSim('2027-06', { overtime: 3 })
    expect(at(2027, 6)).toMatchObject({ monthlyDiff: 4275, next: { grade: 29 } })
  })

  it('ちょうど上限の額になる残業は「以内」に入れない（上限は未満）', () => {
    saveSim('2027-01')
    // 6 月の上限 429,300 = 420,000 + 3,100 × 3
    saveExtra([slip(2027, 4, 470000), slip(2027, 5, 465700)])
    expect(at(2027, 6).holdCondition).toMatchObject({ juneLimit: 429300, maxOvertimeHours: 2.5 })
  })

  it('残業が無くても上がるときは時間を出さない', () => {
    saveSim('2027-01')
    saveExtra([slip(2027, 4, 480000), slip(2027, 5, 480000)])
    expect(at(2027, 6).holdCondition).toEqual({
      juneLimit: 405000, overtimeYm: '2027-06', maxOvertimeHours: null, reachable: false,
    })
  })

  it('6 月が実績で確定したとき・6 月を過ぎたときは条件を出さない', () => {
    saveSim('2027-01')
    saveExtra([slip(2027, 4, 471000), slip(2027, 5, 466000)])
    expect(at(2027, 7).holdCondition).toBe(null)
    saveExtra([slip(2027, 4, 471000), slip(2027, 5, 466000), slip(2027, 6, 489000)])
    expect(at(2027, 6)).toMatchObject({ monthlyDiff: 4275, holdCondition: null })
  })

  it('4 月 1 日から 9 月 30 日まで出す', () => {
    saveSim('2027-01')
    expect(at(2027, 3, 31)).toBe(null)
    expect(at(2027, 4, 1)).toMatchObject({ status: 'ready' })
    expect(at(2027, 9, 30)).toMatchObject({ status: 'ready' })
    expect(at(2027, 10, 1)).toBe(null)
  })

  it('厚生年金の控除額や支給額が無ければ、足りないものだけを返す', () => {
    expect(at(2027, 5)).toEqual({ status: 'needsPension', year: 2027 })
    saveSalaryMonth('2027-01', { fixed: { kouseinenkin: 41175 }, overtime: 0 })
    expect(at(2027, 5)).toEqual({ status: 'needsPay', year: 2027 })
  })

  it('翌月払いなら、給与タブの 3〜5 月分を 4〜6 月の支給として読む', () => {
    saveSim('2027-01')
    savePayMonthOffset(1)
    saveExtra([slip(2027, 3, 471000), slip(2027, 4, 466000), slip(2027, 6, 900000)])
    const r = at(2027, 6)
    expect(r.months.map((m) => [m.ym, m.payYm, m.totalPay, m.source])).toEqual([
      ['2027-03', '2027-04', 471000, 'actual'],
      ['2027-04', '2027-05', 466000, 'actual'],
      ['2027-05', '2027-06', 420000, 'sim'],
    ])
    expect(r.holdCondition.overtimeYm).toBe('2027-05')
  })

  it('いまの保険料は、手で入れた額よりも新しい明細を優先する', () => {
    saveSim('2027-01', { fixed: { kouseinenkin: 27450, kenkouhoken: 15000 } })
    saveExtra([slip(2027, 2, 420000)])
    expect(at(2027, 5).current).toEqual({ grade: 28, standard: 440000, edge: null })
  })

  it('保存の無い月は、前の月から引き継いだ残業で見込む', () => {
    saveSim('2027-04', { overtime: 10 })
    expect(at(2027, 4).months.map((m) => m.totalPay)).toEqual([451000, 451000, 451000])
  })

  describe('厚生年金が上限のとき', () => {
    const high = { shokunokyuu: 800000, kouseinenkin: 59475, kenkouhoken: 40000 }

    it('上限が変わらない年は 0。健康保険の差は分からないと返す', () => {
      saveSim('2026-01', { fixed: high })
      expect(at(2026, 5)).toMatchObject({
        current: { standard: 650000, edge: 'upper' },
        next: { standard: 790000, pensionStandard: 650000 },
        healthRate: null, healthDiff: null, pensionDiff: 0, monthlyDiff: 0, holdCondition: null,
      })
    })

    it('2027 年 9 月は上限が 1 段上がる分だけ増える', () => {
      saveSim('2027-01', { fixed: high })
      expect(at(2027, 5)).toMatchObject({
        next: { pensionStandard: 680000 }, healthDiff: null, pensionDiff: 2745, monthlyDiff: 2745,
      })
    })
  })

  it('9 月に受け取る給与から引かれるのは 8 月分なので、上限が上がる年も 8 月と同じ答えになる', () => {
    saveSim('2027-01', { fixed: { shokunokyuu: 1000000, kouseinenkin: 59475, kenkouhoken: 49000 } })
    const september = at(2027, 9)
    expect(september).toMatchObject({ healthDiff: null, monthlyDiff: 2745, current: { edge: 'upper' } })
    expect(september).toEqual(at(2027, 8))
  })

  it('明細で読めなかった控除は給与タブの額で計算し、どれかを返す', () => {
    saveSim('2027-01')
    saveExtra([4, 5, 6].map((m) => slip(2027, m, 471000, { health: null })))
    expect(at(2027, 7)).toMatchObject({ healthDiff: 1530, filled: ['health'] })
    // 厚生年金が読めない明細より、読めた前の月の明細を使う
    saveExtra([slip(2027, 4, 471000, { health: null }), slip(2027, 6, 471000, { pension: null })])
    expect(at(2027, 6)).toMatchObject({ filled: ['health'] })
    saveExtra([4, 5, 6].map((m) => slip(2027, m, 471000, { pension: null })))
    expect(at(2027, 6)).toMatchObject({ current: { standard: 440000 }, filled: ['pension'] })
  })

  it('健康保険の控除額が無ければ、厚生年金の差だけを返す', () => {
    saveSim('2027-01', { fixed: { kenkouhoken: 0, shokunokyuu: 470000 } })
    expect(at(2027, 7)).toMatchObject({ healthRate: null, healthDiff: null, monthlyDiff: 2745 })
  })
})

it('前年 9 月までの明細は、今の等級の根拠にしない（10 月から等級が変わる）', () => {
  // 9 月までは 9.15% × 300,000 = 27,450。いまは給与タブの 40,260（440,000 の等級）
  saveSalaryMonth('2026-08', { fixed: { shokunokyuu: 420000, kenkouhoken: 22440, kouseinenkin: 40260 }, overtime: 0 })
  saveExtra([{ type: 'salary', year: 2026, month: 9, totalPay: 300000, takeHome: 0, health: 1, pension: 27450 }])
  expect(regularRevision(new Date(2027, 5, 15)).current.standard).toBe(440000)
})
