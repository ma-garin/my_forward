import { describe, it, expect, vi } from 'vitest'
import { SALARY_MONTHLY_KEY, loadSalaryMonth, savePayMonthOffset, saveSalaryMonth } from './finance'
import {
  applyResidentTax, estimateResidentTax, loadPerCapitaExtra, residentTaxPreview, savePerCapitaExtra,
} from './residentTax'
import { saveExtra, saveExtraWH } from './salaryHistory'

const wh = (year, more) => ({
  year, totalPay: 5200000, afterDeduction: 3760000, deductionTotal: 1810000,
  incomeTax: 100000, socialInsurance: 750000, ...more,
})
const fixed = { shokunokyuu: 300000, jyuuminzei: 19800 }
const saveMonth = (ym, more) => saveSalaryMonth(ym, { fixed: { ...fixed, ...more }, overtime: 5 })
const taxOf = (ym) => loadSalaryMonth(ym).fixed.jyuuminzei
const store = () => JSON.parse(localStorage.getItem(SALARY_MONTHLY_KEY)).months
const at = (y, m, d = 15) => residentTaxPreview(new Date(y, m - 1, d))

describe('源泉徴収票から住民税を出す', () => {
  it('2024 年の票: 基礎控除の差は 5 万円', () => {
    expect(estimateResidentTax(wh(2024, { deductionTotal: 1250000 }))).toEqual({
      salaryIncome: 3760000,
      basicGap: 50000,
      taxableIncome: 2560000,
      incomeLevy: 256000,
      adjustment: 2500,
      perCapita: 5000,
      annual: 258500,
      june: 22000,
      monthly: 21500,
      exempt: false,
    })
  })

  it('2025 年の票: 同じ所得なら差は 25 万円', () => {
    expect(estimateResidentTax(wh(2025, { deductionTotal: 1450000 })))
      .toMatchObject({ basicGap: 250000, taxableIncome: 2560000, annual: 258500 })
  })

  it('2026 年の票: 差は 61 万円。所得税の基礎控除が増えても住民税は下がらない', () => {
    expect(estimateResidentTax(wh(2026, { deductionTotal: 1810000 })))
      .toMatchObject({ basicGap: 610000, taxableIncome: 2560000, annual: 258500, june: 22000, monthly: 21500 })
    // 仕様の例の控除額のまま 2026 年の票として読むと、課税所得は 312 万円
    expect(estimateResidentTax(wh(2026, { deductionTotal: 1250000 })))
      .toMatchObject({ basicGap: 610000, taxableIncome: 3120000, annual: 314500, june: 26300, monthly: 26200 })
    // 給与所得 489 万円を超えると所得税の基礎控除が 67 万円になり、差が縮む
    expect(estimateResidentTax(wh(2026, { afterDeduction: 4900000 })).basicGap).toBe(240000)
  })

  it('月額がちょうど割り切れるときは 6 月も同じ額', () => {
    // 243,500 − 2,500 + 5,000 = 246,000 = 20,500 × 12
    expect(estimateResidentTax(wh(2024, { afterDeduction: 3635000, deductionTotal: 1250000 })))
      .toMatchObject({ taxableIncome: 2435000, annual: 246000, june: 20500, monthly: 20500 })
  })

  it('課税所得は 1,000 円未満を切り捨て、マイナスにしない', () => {
    expect(estimateResidentTax(wh(2024, { afterDeduction: 3760999, deductionTotal: 1250000 })).taxableIncome).toBe(2560000)
    expect(estimateResidentTax(wh(2024, { afterDeduction: 300000, deductionTotal: 700000 })))
      .toMatchObject({ taxableIncome: 0, incomeLevy: 0, adjustment: 0 })
  })

  it('給与所得控除後の額が読めなければ支払金額から計算し、控除の合計が無ければ出さない', () => {
    expect(estimateResidentTax(wh(2026, { afterDeduction: null })).salaryIncome).toBe(3720000)
    expect(estimateResidentTax(wh(2026, { deductionTotal: null }))).toBe(null)
    expect(estimateResidentTax(null)).toBe(null)
  })
})

describe('住民税がかからない人と、均等割の上乗せ', () => {
  const low = (income) => estimateResidentTax(wh(2026, { afterDeduction: income, deductionTotal: 1040000 }))

  it('給与所得 45 万円までは 0 円、1 円でも超えれば均等割がかかる', () => {
    expect(estimateResidentTax({ year: 2026, totalPay: 1000000, deductionTotal: 1040000 }))
      .toMatchObject({ salaryIncome: 260000, exempt: true, perCapita: 0, annual: 0, june: 0, monthly: 0 })
    expect(low(450000)).toMatchObject({ exempt: true, incomeLevy: 0, adjustment: 0, annual: 0 })
    expect(low(450001)).toMatchObject({ exempt: false, annual: 6000 })
  })

  it('上乗せ額を足し、同じ場所のほかの設定は残す', () => {
    localStorage.setItem('cc_tax_profile', JSON.stringify({ otherDeductions: 380000 }))
    expect(loadPerCapitaExtra()).toBe(0)
    expect(savePerCapitaExtra(1200)).toBe(true)
    expect(JSON.parse(localStorage.getItem('cc_tax_profile'))).toEqual({ otherDeductions: 380000, perCapitaExtra: 1200 })
    saveMonth('2026-08')
    saveExtraWH([wh(2026)])
    expect(at(2026, 12).estimate).toMatchObject({ perCapita: 6200, annual: 259700, june: 22100, monthly: 21600 })
  })

  it('かからない人には上乗せも足さない', () => {
    expect(estimateResidentTax({ year: 2026, totalPay: 1000000, deductionTotal: 1040000 }, 1200).annual).toBe(0)
  })
})

describe('6 月からの住民税の予告', () => {
  it('今 19,800 円なら、2027 年 6 月から月 21,500 円（+1,700）', () => {
    saveMonth('2026-08')
    saveExtraWH([wh(2026)])
    expect(at(2026, 12, 22)).toEqual({
      status: 'ready',
      year: 2026,
      from: '2027-06',
      juneYm: '2027-06',
      estimate: estimateResidentTax(wh(2026)),
      current: 19800,
      next: 21500,
      diff: 1700,
      actual: null,
      plan: [{ ym: '2027-06', amount: 22000 }, { ym: '2027-07', amount: 21500 }],
      applied: false,
      canApply: true,
    })
  })

  it('票が入ってから翌年 6 月末まで。票が無ければ出さない', () => {
    saveMonth('2026-08')
    expect(at(2026, 12)).toBe(null)
    saveExtraWH([wh(2026)])
    expect(at(2027, 6, 30)).toMatchObject({ status: 'ready', from: '2027-06' })
    expect(at(2027, 7, 1)).toBe(null)
  })

  it('控除の合計が読めない票は、その年だけを返す', () => {
    saveExtraWH([wh(2026, { deductionTotal: null })])
    expect(at(2026, 12)).toEqual({ status: 'unreadable', year: 2026 })
  })

  it('6 月の明細が入ったら、6 月の見込みとの差を出す', () => {
    saveMonth('2026-08')
    saveExtraWH([wh(2026)])
    saveExtra([{ type: 'salary', year: 2027, month: 6, totalPay: 300000, resident: 22100 }])
    expect(at(2027, 6, 28)).toMatchObject({ current: 19800, actual: { amount: 22100, diff: 100 } })
  })

  it('住民税が読めなかった明細は 0 円とも実際の額ともみなさない', () => {
    saveMonth('2026-08')
    saveExtraWH([wh(2026)])
    saveExtra([12, 6].map((month) => (
      { type: 'salary', year: month === 6 ? 2027 : 2026, month, totalPay: 300000, resident: null })))
    expect(at(2026, 12).current).toBe(19800)
    expect(at(2027, 6, 28).actual).toBe(null)
  })
})

describe('6 月以降に反映', () => {
  const setup = () => { saveMonth('2026-08'); saveExtraWH([wh(2026)]) }

  it('6 月に端数込み、7 月から月額を書き、先の月は引き継ぎに任せる', () => {
    setup()
    expect(applyResidentTax(at(2026, 12)).count).toBe(2)
    expect(Object.keys(store())).toEqual(['2026-08', '2027-06', '2027-07'])
    expect(['2027-05', '2027-06', '2027-07', '2028-03'].map(taxOf)).toEqual([19800, 22000, 21500, 21500])
    // 反映したあとも「今」は 5 月までの額のまま
    expect(at(2026, 12)).toMatchObject({ applied: true, current: 19800, diff: 1700 })
    expect(at(2027, 6)).toMatchObject({ applied: true, current: 19800 })
  })

  it('保存済みの 8 月以降も同じ額にする。ほかの項目と、翌々年 6 月以降は触らない', () => {
    setup()
    saveMonth('2027-09', { shokunokyuu: 310000 })
    saveMonth('2027-10', { jyuuminzei: 12345 })
    saveMonth('2028-06', { jyuuminzei: 30000 })
    expect(applyResidentTax(at(2026, 12)).count).toBe(4)
    expect(['2027-09', '2027-10', '2028-06'].map(taxOf)).toEqual([21500, 21500, 30000])
    expect(loadSalaryMonth('2027-09').fixed.shokunokyuu).toBe(310000)
  })

  it('給与設定をあとから直すと、反映した月にも届く', () => {
    setup()
    applyResidentTax(at(2026, 12))
    saveMonth('2027-04', { shokunokyuu: 320000 })
    expect(loadSalaryMonth('2027-08').fixed).toMatchObject({ shokunokyuu: 320000, jyuuminzei: 21500 })
  })

  it('元に戻すと、書き込む前と同じ保存内容になる', () => {
    setup()
    saveMonth('2027-10', { jyuuminzei: 12345 })
    const before = store()
    const { undo } = applyResidentTax(at(2026, 12))
    expect(undo()).toBe(true)
    expect(store()).toEqual(before)
  })

  it('元に戻すまでの間に直した項目は残す', () => {
    setup()
    const { undo } = applyResidentTax(at(2026, 12))
    saveSalaryMonth('2027-07', { ...loadSalaryMonth('2027-07'), overtime: 30 })
    undo()
    expect(loadSalaryMonth('2027-07')).toMatchObject({ overtime: 30, fixed: { jyuuminzei: 19800 } })
  })

  it('印の無い古い記録に反映しても、元に戻すと保存内容が元どおりになる', () => {
    setup()
    const old = { ...store(), '2027-10': { ...store()['2026-08'], fixed: { ...fixed, jyuuminzei: 12345 } } }
    for (const m of Object.values(old)) delete m.own
    localStorage.setItem(SALARY_MONTHLY_KEY, JSON.stringify({ version: 1, migratedLegacy: true, months: old }))
    const { undo } = applyResidentTax(at(2026, 12))
    expect(taxOf('2027-10')).toBe(21500)
    undo()
    expect(store()).toEqual(old)
  })

  it('途中で保存に失敗したら、書けた分も戻して null を返す', () => {
    setup()
    const before = store()
    const preview = at(2026, 12)
    const real = Storage.prototype.setItem
    let calls = 0
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (...args) {
      if (++calls === 2) throw new Error('quota')
      return real.apply(this, args)
    })
    try {
      expect(applyResidentTax(preview)).toBe(null)
    } finally {
      spy.mockRestore()
      vi.restoreAllMocks()
    }
    expect(store()).toEqual(before)
  })

  it('翌月払いなら、6 月に受け取る 5 月分から書く', () => {
    setup()
    savePayMonthOffset(1)
    const preview = at(2026, 12)
    expect(preview).toMatchObject({ from: '2027-06', juneYm: '2027-05' })
    applyResidentTax(preview)
    expect(['2027-04', '2027-05', '2027-06'].map(taxOf)).toEqual([19800, 22000, 21500])
  })

  it('給与設定が空なら反映させない（住民税だけの月を作らない）', () => {
    saveExtraWH([wh(2026)])
    expect(at(2026, 12)).toMatchObject({ canApply: false, current: 0 })
  })
})
