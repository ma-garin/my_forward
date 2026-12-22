import { describe, it, expect, beforeEach } from 'vitest'
import { calcShotokuzei, calcSalaryTakeHomeFromData, payYmFor, savePayMonthOffset } from './finance'
import {
  STANDARD_REWARD_GRADES, adjustmentCredit, employmentInsuranceFor, incomeTaxBasicFor, incomeTaxRateFor,
  monthlyBasicDeduction,
  monthlySalaryDeduction, monthlyWithholdingTax, pensionCapGrade, residentBasicFor, salaryDeductionFor, salaryIncomeFor,
} from './taxTables'

beforeEach(() => localStorage.clear())

describe('雇用保険', () => {
  it('年度で率が変わる（令和8年度は 5/1000、その前は 5.5/1000）', () => {
    expect(employmentInsuranceFor(300000, '2026-03')).toBe(1650)
    expect(employmentInsuranceFor(300000, '2026-04')).toBe(1500)
    expect(employmentInsuranceFor(300199, '2027-04')).toBe(1500)
  })
})

describe('給与の源泉徴収（月額・扶養 0 人）', () => {
  const tax = (afterSocial, payYm) => calcShotokuzei(afterSocial, 0, payYm)

  it('令和9年分は社保控除後 300,000 円で 7,740 円', () => {
    // 300,000 − 96,667 − 51,667 = 151,666 × 5.105% = 7,742.5
    expect(tax(300000, '2027-01')).toBe(7740)
  })

  it('令和8年分は同じ額で 7,910 円', () => {
    // 300,000 − 96,667 − 48,334 = 154,999 × 5.105% = 7,912.7
    expect(tax(300000, '2026-12')).toBe(7910)
  })

  it('表は支払う年で切り替わる', () => {
    expect(monthlyBasicDeduction(300000, '2026-12')).toBe(48334)
    expect(monthlyBasicDeduction(300000, '2027-01')).toBe(51667)
    expect(monthlySalaryDeduction(100000, '2026-12')).toBe(54167)
    expect(monthlySalaryDeduction(100000, '2027-01')).toBe(57500)
  })

  it('控除より少なければ税はかからない（マイナスにしない）', () => {
    expect(tax(80000, '2026-12')).toBe(0)
    expect(tax(0, '2027-01')).toBe(0)
  })

  it('給与所得控除は段の境目で途切れない', () => {
    for (const payYm of ['2026-12', '2027-01']) {
      const first = payYm < '2027' ? 158333 : 169444
      for (const at of [first, 299999, 549999, 708330]) {
        expect(monthlySalaryDeduction(at + 1, payYm) - monthlySalaryDeduction(at, payYm)).toBeLessThanOrEqual(1)
      }
    }
    // 1 円未満は切上げ: 299,999 × 30% + 6,667 = 96,666.7
    expect(monthlySalaryDeduction(299999, '2027-01')).toBe(96667)
    expect(monthlySalaryDeduction(708331, '2027-01')).toBe(162500)
  })

  it('税額は 10 円未満を四捨五入し、段の境目で跳ねない', () => {
    // 162,500 × 5.105% = 8,295.6 / 275,000 × 10.21% − 8,296 = 19,781.5
    expect(monthlyWithholdingTax(162500)).toBe(8300)
    expect(monthlyWithholdingTax(275000)).toBe(19780)
    for (const at of [162500, 275000, 579166, 750000, 1500000, 3333333]) {
      expect(monthlyWithholdingTax(at + 1) - monthlyWithholdingTax(at)).toBeLessThanOrEqual(10)
    }
  })

  it('12 月ぶんを 1 月に受け取る人は、12 月の欄から新しい表になる', () => {
    // 雇用保険を 0 にして、社保控除後をちょうど 300,000 円にする
    const data = { fixed: { shokunokyuu: 300000, koyouOverride: 0 }, overtime: 0 }
    expect(calcSalaryTakeHomeFromData(data, '2026-12')).toBe(300000 - 7910)
    savePayMonthOffset(1)
    expect(payYmFor('2026-12')).toBe('2027-01')
    expect(calcSalaryTakeHomeFromData(data, '2026-12')).toBe(300000 - 7740)
    expect(calcSalaryTakeHomeFromData(data, '2026-11')).toBe(300000 - 7910)
  })
})

describe('給与所得控除（年額）', () => {
  it('最低額と、そこを抜ける境目', () => {
    expect(salaryDeductionFor(2200000, 2026)).toBe(740000)
    expect(salaryDeductionFor(2200010, 2026)).toBe(740003)
    expect(salaryDeductionFor(1900000, 2025)).toBe(650000)
    expect(salaryDeductionFor(1625000, 2024)).toBe(550000)
    expect(salaryDeductionFor(1800000, 2024)).toBe(620000)
    // 表に無い先の年は、いちばん新しい年の表
    expect(salaryDeductionFor(2200000, 2030)).toBe(740000)
  })

  it('上の段はどの年も同じで、境目で途切れない', () => {
    for (const year of [2024, 2025, 2026, 2027]) {
      expect([3600000, 6600000, 8500000, 12000000].map((v) => salaryDeductionFor(v, year)))
        .toEqual([1160000, 1760000, 1950000, 1950000])
      expect(salaryDeductionFor(3600010, year)).toBe(1160002)
      expect(salaryDeductionFor(6600010, year)).toBe(1760001)
      expect(salaryDeductionFor(8500001, year)).toBe(1950000)
    }
  })

  it('収入が控除より少なければ所得は 0', () => {
    expect(salaryDeductionFor(500000, 2026)).toBe(500000)
    expect(salaryIncomeFor(500000, 2026)).toBe(0)
    expect(salaryIncomeFor(5000000, 2026)).toBe(3560000)
  })
})

describe('基礎控除（年額）', () => {
  const at = (year, incomes) => incomes.map((v) => incomeTaxBasicFor(v, year))

  it('令和8・9年分の境目', () => {
    for (const year of [2026, 2027]) {
      expect(at(year, [4890000, 4890001, 6550000, 6550001, 23500000, 23500001]))
        .toEqual([1040000, 670000, 670000, 620000, 620000, 480000])
    }
  })

  it('令和7年分の境目', () => {
    expect(at(2025, [1320000, 1320001, 3360000, 3360001, 4890001, 6550001]))
      .toEqual([950000, 880000, 880000, 680000, 630000, 580000])
  })

  it('令和10年分は上乗せが 132 万円以下だけになる・令和6年分までは 48 万円', () => {
    expect(at(2028, [1320000, 1320001])).toEqual([990000, 620000])
    expect(at(2024, [0, 24000000])).toEqual([480000, 480000])
  })

  it('所得が 2,400 万円を超えると減っていき、2,500 万円超は 0', () => {
    expect(at(2026, [24000000, 24000001, 24500001, 25000001])).toEqual([480000, 320000, 160000, 0])
  })

  it('住民税は 43 万円のまま', () => {
    expect([4890000, 24000000, 24000001, 24500001, 25000001].map(residentBasicFor))
      .toEqual([430000, 430000, 290000, 150000, 0])
  })
})

describe('所得税率と調整控除', () => {
  it('税率の境目', () => {
    expect([1949000, 1950000, 3299000, 3300000, 6950000, 9000000, 18000000, 40000000].map(incomeTaxRateFor))
      .toEqual([5, 10, 10, 20, 23, 33, 40, 45])
  })

  it('調整控除は基礎控除の差 5 万円の 5%（下限 2,500 円）', () => {
    expect([0, 30000, 2000000, 2100000].map((v) => adjustmentCredit(v))).toEqual([0, 1500, 2500, 2500])
  })
})

describe('標準報酬月額', () => {
  const row = (grade) => STANDARD_REWARD_GRADES[grade - 1]

  it('50 等級が隙間なく並ぶ', () => {
    expect(STANDARD_REWARD_GRADES).toHaveLength(50)
    expect(row(1).lower).toBe(0)
    expect(row(50).upper).toBe(Infinity)
    STANDARD_REWARD_GRADES.forEach((g, i) => {
      expect(g.grade).toBe(i + 1)
      expect(g.lower).toBeLessThan(g.upper)
      expect(g.standard).toBeGreaterThanOrEqual(g.lower)
      expect(g.standard).toBeLessThan(g.upper)
      if (i > 0) expect(g.lower).toBe(STANDARD_REWARD_GRADES[i - 1].upper)
    })
  })

  it.each([
    [5, 98, 93, 101], [10, 134, 130, 138], [11, 142, 138, 146], [17, 200, 195, 210],
    [26, 380, 370, 395], [28, 440, 425, 455], [35, 650, 635, 665], [38, 750, 730, 770], [49, 1330, 1295, 1355],
  ])('%i 等級は %i 千円', (grade, standard, lower, upper) => {
    expect(row(grade)).toEqual({ grade, standard: standard * 1000, lower: lower * 1000, upper: upper * 1000 })
  })

  it('50 等級は 1,390,000 円', () => {
    expect(row(50)).toMatchObject({ standard: 1390000, lower: 1355000 })
  })

  it('厚生年金の上限は 9 月から 1 段ずつ上がる', () => {
    const cap = (ym) => row(pensionCapGrade(ym)).standard
    expect(['2027-08', '2027-09', '2028-08', '2028-09', '2029-08', '2029-09'].map(cap))
      .toEqual([650000, 680000, 680000, 710000, 710000, 750000])
  })
})
