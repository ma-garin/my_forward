import { describe, it, expect, beforeEach } from 'vitest'
import { salaryMonthFor } from './income'
import {
  actualBonusesFor, actualSalaryFor, loadExtra, saveExtra, saveExtraWH, withholdingFor,
} from './salaryHistory'

beforeEach(() => localStorage.clear())

const putBase = (list) => localStorage.setItem('salary_base_data', JSON.stringify(list))
// いまの読み方で取り込んだ記録には reader が付く
const read = (rec) => ({ ...rec, reader: 2 })
const slip = (over = {}) => ({
  type: 'salary', year: 2026, month: 11, totalPay: 350000, takeHome: 270000,
  health: 15000, pension: 27000, employment: 1750, resident: 12000, overtimeHours: 12.5, ...over,
})

describe('取り込んだ給与明細', () => {
  it('同じ月が両方にあれば、あとから取り込んだほうを使う', () => {
    putBase([slip({ totalPay: 300000 })])
    expect(actualSalaryFor(2026, 11).totalPay).toBe(300000)
    expect(saveExtra([read(slip())])).toBe(true)
    expect(actualSalaryFor(2026, 11).totalPay).toBe(350000)
    expect(loadExtra()).toHaveLength(1)
  })

  it('あとから取り込んだほうで読めなかった項目は、前からある金額で埋める', () => {
    putBase([slip({ totalPay: 300000 }), slip({ type: 'bonus', month: 12, takeHome: 480000 })])
    saveExtra([slip({ totalPay: 350000, takeHome: null }), slip({ type: 'bonus', month: 12, takeHome: null, totalPay: 600000 })].map(read))
    expect(actualSalaryFor(2026, 11)).toMatchObject({ totalPay: 350000, takeHome: 270000 })
    expect(actualBonusesFor(2026)).toMatchObject([{ totalPay: 600000, takeHome: 480000 }])
    localStorage.setItem('salary_base_withholding', JSON.stringify([{ year: 2025, totalPay: 5000000, incomeTax: 90000 }]))
    saveExtraWH([read({ year: 2025, totalPay: 5100000, incomeTax: null })])
    expect(withholdingFor(2025)).toMatchObject({ totalPay: 5100000, incomeTax: 90000 })
  })

  // 前の版は「項目名のある行の最初の数字」を採り、支給と控除が左右に並ぶ明細で隣の欄を拾っていた
  it('前の版で取り込んだ明細より、以前の取り込み分を使う。無い項目だけ埋める', () => {
    putBase([slip({ totalDed: 60000, health: 14000, overtimeHours: null })])
    saveExtra([slip({ totalDed: 350000, health: 250000, overtimeHours: 8 })])
    expect(actualSalaryFor(2026, 11)).toMatchObject({ totalDed: 60000, health: 14000, overtimeHours: 8 })
  })

  it('年だけ読めた賞与は、取り込み直したものと 2 回数えないよう、年の計算に入れない', () => {
    saveExtra([slip({ type: 'bonus', month: null, totalPay: 600000 })])
    expect(actualBonusesFor(2026)).toEqual([])
  })

  it('同じ月の賞与明細を給与と取り違えない', () => {
    putBase([slip({ type: 'bonus', month: 12, totalPay: 600000 })])
    expect(actualSalaryFor(2026, 12)).toBe(null)
  })

  it('賞与は月の順・同じ月は 1 件', () => {
    putBase([slip({ type: 'bonus', month: 12, totalPay: 1 }), slip({ type: 'bonus', month: 6, totalPay: 2 })])
    saveExtra([slip({ type: 'bonus', month: 12, totalPay: 3 }), slip({ type: 'bonus', year: 2025, month: 12, totalPay: 4 })].map(read))
    expect(actualBonusesFor(2026).map((x) => x.totalPay)).toEqual([2, 3])
  })

  it('源泉徴収票は年で引く', () => {
    saveExtraWH([{ year: 2025, income: 5000000 }])
    expect(withholdingFor(2025).income).toBe(5000000)
    expect(withholdingFor(2026)).toBe(null)
  })
})

describe('その月の支給と控除', () => {
  it('明細があれば明細の数字を使う', () => {
    putBase([slip()])
    expect(salaryMonthFor('2026-11')).toEqual({
      source: 'actual', totalPay: 350000, takeHome: 270000,
      health: 15000, pension: 27000, employment: 1750, resident: 12000,
      social: 43750, overtimeHours: 12.5, filled: [],
    })
  })

  it('明細が無ければシミュレーションの数字を使う', () => {
    localStorage.setItem('salary_simulation_monthly', JSON.stringify({
      version: 1, migratedLegacy: true,
      months: { '2026-11': {
        fixed: { shokunokyuu: 300000, kenkouhoken: 15000, kouseinenkin: 27000, jyuuminzei: 12000 },
        overtime: 0, payItems: [{ id: 'p', label: '手当', amount: 5000 }],
      } },
    }))
    // 雇用保険 300,000 × 0.5% = 1,500 / 社保控除後 256,500
    // 給与所得控除 256,500 × 30% + 6,667 = 83,617 / 基礎控除 48,334
    // 124,549 × 5.105% = 6,358.2 → 6,360
    // 手取り 300,000 − (15,000 + 27,000 + 1,500 + 6,360 + 12,000) + 5,000
    expect(salaryMonthFor('2026-11')).toEqual({
      source: 'sim', totalPay: 305000, takeHome: 243140,
      health: 15000, pension: 27000, employment: 1500, resident: 12000,
      social: 43500, overtimeHours: 0, filled: [],
    })
  })
})
