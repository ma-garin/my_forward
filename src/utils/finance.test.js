import { describe, it, expect, beforeEach } from 'vitest'
import {
  signedAmount, countsAsSpending, getCCTotal, loadSalaryMonth, salaryBreakdown, saveSalaryMonth,
} from './finance'

describe('振替は支出に数えない', () => {
  beforeEach(() => localStorage.clear())

  const put = (list) => localStorage.setItem('cc_var_jcb_2026-08', JSON.stringify(list))
  const row = (id, amount, extra = {}) =>
    ({ id, name: '買い物', amount, category: 'その他', spendType: '消費', date: '2026-08-20', ...extra })

  it('signedAmount は振替を 0 にする', () => {
    expect(signedAmount(row('a', 3000, { transfer: true }))).toBe(0)
    expect(signedAmount(row('b', 3000))).toBe(3000)
    expect(signedAmount(row('c', 3000, { sign: 1 }))).toBe(-3000)
  })

  it('返金と振替が同時なら振替が勝つ（どちらも支出ではない）', () => {
    expect(signedAmount(row('a', 3000, { transfer: true, sign: 1 }))).toBe(0)
  })

  it('カード合計から外れる', () => {
    put([row('a', 2990), row('b', 3000, { transfer: true })])
    expect(getCCTotal('jcb', '2026-08').total).toBe(2990)
  })

  it('固定費は振替を持たない（合計はそのまま）', () => {
    localStorage.setItem('cc_fixed_jcb', JSON.stringify([{ id: 'f1', name: 'Netflix', amount: 1590 }]))
    put([row('a', 3000, { transfer: true })])
    expect(getCCTotal('jcb', '2026-08')).toMatchObject({ fixed: 1590, variable: 0, total: 1590 })
  })

  it('countsAsSpending で分析からも外れる', () => {
    expect(countsAsSpending(row('a', 100))).toBe(true)
    expect(countsAsSpending(row('b', 100, { transfer: true }))).toBe(false)
  })
})

describe('給与シミュレーションの月またぎ', () => {
  beforeEach(() => localStorage.clear())

  it('保存していない月は、いちばん近い過去の保存月を読むだけで書き込まない', async () => {
    const { loadSalaryMonth, saveSalaryMonth, SALARY_MONTHLY_KEY } = await import('./finance')
    saveSalaryMonth('2026-09', { fixed: { shokunokyuu: 300000 }, customUnit: '2500', overtime: 10 })
    const nov = loadSalaryMonth('2026-11')
    expect(nov.customUnit).toBe('2500')
    expect(nov.fixed.shokunokyuu).toBe(300000)
    expect(Object.keys(JSON.parse(localStorage.getItem(SALARY_MONTHLY_KEY)).months)).toEqual(['2026-09'])
  })

  it('9 月で直した単価・固定項目は、同じ値のままの後の月にも届く', async () => {
    const { loadSalaryMonth, saveSalaryMonth } = await import('./finance')
    saveSalaryMonth('2026-09', { fixed: { shokunokyuu: 300000 }, customUnit: '2500', overtime: 10 })
    // 10 月は残業時間だけ変えて保存（単価・固定項目は 9 月と同じ）
    saveSalaryMonth('2026-10', { ...loadSalaryMonth('2026-10'), overtime: 30 })
    // 11 月は基本給を自分で変えている
    saveSalaryMonth('2026-11', { ...loadSalaryMonth('2026-11'), fixed: { shokunokyuu: 320000 } })

    saveSalaryMonth('2026-09', { fixed: { shokunokyuu: 310000 }, customUnit: '2600', overtime: 10 })

    const oct = loadSalaryMonth('2026-10')
    expect(oct.fixed.shokunokyuu).toBe(310000)
    expect(oct.customUnit).toBe('2600')
    expect(oct.overtime).toBe(30)
    const nov = loadSalaryMonth('2026-11')
    expect(nov.fixed.shokunokyuu).toBe(320000)   // 自分で変えた月は触らない
    expect(nov.customUnit).toBe('2600')
  })
})

describe('その月で自分で変えた項目', () => {
  const KEY = 'salary_simulation_monthly'
  const put = (months) => localStorage.setItem(KEY, JSON.stringify({ version: 1, migratedLegacy: true, months }))
  const stored = () => JSON.parse(localStorage.getItem(KEY)).months
  const month = (fixed, rest) => ({ fixed: { shokunokyuu: 300000, ...fixed }, overtime: 0, ...rest })
  const edit = (ym, fixed, rest) => {
    const cur = loadSalaryMonth(ym)
    return saveSalaryMonth(ym, { ...cur, ...rest, fixed: { ...cur.fixed, ...fixed } })
  }
  const basePay = (ym) => loadSalaryMonth(ym).fixed.shokunokyuu

  beforeEach(() => localStorage.clear())

  it('前の月の打ち間違いが先の月の昇給と同じ額でも、直したときに昇給を消さない', () => {
    saveSalaryMonth('2026-09', month())
    edit('2026-10', { shokunokyuu: 310000 })
    edit('2026-09', { shokunokyuu: 310000 })
    edit('2026-09', { shokunokyuu: 300000 })
    expect([basePay('2026-09'), basePay('2026-10')]).toEqual([300000, 310000])
  })

  it('印の無い古い記録でも、前の月と違う額を自分で変えたものとして守る', () => {
    put({
      '2026-09': month(), '2026-10': month({ shokunokyuu: 310000 }), '2026-11': month({ shokunokyuu: 310000 }),
    })
    edit('2026-09', { shokunokyuu: 310000 })
    edit('2026-09', { shokunokyuu: 290000, tokumei: 5000 })
    expect(['2026-09', '2026-10', '2026-11'].map(basePay)).toEqual([290000, 310000, 310000])
    // 自分で変えていない項目は、今までどおり先の月にも届く
    expect(loadSalaryMonth('2026-11').fixed.tokumei).toBe(5000)
  })

  it('自分で変えた月の先は、その月の値を引き継いでいるので触らない', () => {
    saveSalaryMonth('2026-09', month())
    edit('2026-10', { shokunokyuu: 310000 })
    edit('2026-11', {}, { overtime: 5 })
    edit('2026-09', { shokunokyuu: 310000 })
    edit('2026-09', { shokunokyuu: 320000 })
    expect(basePay('2026-11')).toBe(310000)
    edit('2026-10', { shokunokyuu: 330000 })
    expect(basePay('2026-11')).toBe(330000)
  })

  it('前の月と同じ額に自分で戻した項目は、また前の月に付いていく', () => {
    saveSalaryMonth('2026-09', month())
    edit('2026-10', { shokunokyuu: 310000 })
    expect(stored()['2026-10'].own).toEqual(['shokunokyuu'])
    edit('2026-10', { shokunokyuu: 300000 })
    expect(stored()['2026-10'].own).toEqual([])
    edit('2026-09', { shokunokyuu: 305000 })
    expect(basePay('2026-10')).toBe(305000)
  })

  it('手で入れた税額をやめて自動計算に戻すのも、先の月に届く', () => {
    saveSalaryMonth('2026-09', month())
    edit('2026-10', {}, { overtime: 5 })
    edit('2026-09', { shotokuOverride: 6000 })
    expect(loadSalaryMonth('2026-10').fixed.shotokuOverride).toBe(6000)
    edit('2026-09', { shotokuOverride: null })
    expect(loadSalaryMonth('2026-10').fixed.shotokuOverride).toBe(null)
    expect(stored()['2026-09'].own).not.toContain('shotokuOverride')
  })

  it('保存していない月は、前の月の印まで引き継がない', () => {
    saveSalaryMonth('2026-09', month())
    expect(loadSalaryMonth('2026-09').own).toContain('shokunokyuu')
    expect(loadSalaryMonth('2026-10').own).toBeUndefined()
  })
})

describe('自分で足した支給と残業代', () => {
  const sal = (fixed, rest) => ({
    fixed: { shokunokyuu: 300000, kenkouhoken: 15000, kouseinenkin: 27450, jyuuminzei: 12000, ...fixed },
    overtime: 0, ...rest,
  })
  const pick = ({ gross, koyou, shotoku, takeHome }) => ({ gross, koyou, shotoku, takeHome })
  const item = (more) => ({ payItems: [{ id: 'a', label: '資格手当', amount: 30000, ...more }] })

  it('税の対象にした項目は、同じ額の手当と同じ税・雇用保険・手取りになる', () => {
    const viaItem = pick(salaryBreakdown(sal({}, item({ taxable: true })), '2026-10'))
    expect(viaItem).toEqual(pick(salaryBreakdown(sal({ tokumei: 30000 }), '2026-10')))
    expect(viaItem).toEqual({ gross: 330000, koyou: 1650, shotoku: 7410, takeHome: 266490 })
  })

  it('印の無い前からの項目は、今までどおりかけない', () => {
    expect(pick(salaryBreakdown(sal({}, item()), '2026-10')))
      .toEqual({ gross: 330000, koyou: 1500, shotoku: 6340, takeHome: 267710 })
  })

  it('残業代は、画面に出す時間と分で掛けた額になる（前に丸めて保存した月も）', () => {
    const otPay = (overtime) => salaryBreakdown(sal({}, { customUnit: '2000', overtime }), '2026-10').otPay
    expect([20 + 20 / 60, 20.33, 20.5, 20].map(otPay)).toEqual([40666, 40666, 41000, 40000])
  })
})

describe('賞与の手取りを持てる月', () => {
  beforeEach(() => localStorage.clear())

  // ここが欠けると、その月の入力欄が消え、保存した額も空に戻る
  it('5・6・11・12 月だけ。ほかの月に入れた額は残さない', () => {
    const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
    for (const ym of months) saveSalaryMonth(ym, { ...loadSalaryMonth(ym), bonusTakeHome: '500000' })

    expect(months.filter((ym) => loadSalaryMonth(ym).bonusTakeHome !== ''))
      .toEqual(['2026-05', '2026-06', '2026-11', '2026-12'])
  })
})
