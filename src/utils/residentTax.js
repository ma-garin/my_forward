import { addMonth, ymOfDate } from './date'
import {
  SALARY_MONTHLY_KEY, loadPayMonthOffset, loadSalaryMonth, ownFieldsOf, salaryBreakdown, saveSalaryMonth,
} from './finance'
import { salaryMonthFor } from './income'
import { withholdingFor } from './salaryHistory'
import { readJson, writeJson } from './storage'
import { loadProfileAmount, saveProfileAmount } from './taxProfile'
import {
  FOREST_TAX, RESIDENT_TAX_EXEMPT_INCOME, RESIDENT_TAX_PCT, RESIDENT_TAX_PER_CAPITA, adjustmentCredit,
  incomeTaxBasicFor, residentBasicFor, salaryIncomeFor,
} from './taxTables'

/**
 * 6 月からの住民税の見込み（給与からの天引き）。
 *
 * 前年の所得で決まるので、源泉徴収票があれば半年前に分かる。ふるさと納税・
 * 住宅ローン控除、扶養や保険料控除の所得税との差は扱わない。
 */

/** 均等割に自治体が上乗せしている額（年額） */
export const loadPerCapitaExtra = () => loadProfileAmount('perCapitaExtra')

/** @returns {boolean} 保存できたか */
export const savePerCapitaExtra = (amount) => saveProfileAmount('perCapitaExtra', amount)

/**
 * 源泉徴収票から年額と月額を出す。途中の数字も返す（画面に根拠として出す）。
 *
 * @param {{ year: number, totalPay?: number, afterDeduction?: number, deductionTotal?: number }} w
 * @param {number} perCapitaExtra 均等割の上乗せ（年額）
 * @returns {null | {
 *   salaryIncome: number, basicGap: number, taxableIncome: number, incomeLevy: number,
 *   adjustment: number, perCapita: number, annual: number, june: number, monthly: number,
 *   exempt: boolean,
 * }} 所得控除の合計額が読めていない票では null。exempt は所得が少なく、かからない人
 */
export function estimateResidentTax(w, perCapitaExtra = 0) {
  const salaryIncome = w?.afterDeduction ?? (w?.totalPay ? salaryIncomeFor(w.totalPay, w.year) : null)
  if (salaryIncome == null || w.deductionTotal == null) return null

  // 票の「所得控除の合計額」には所得税の基礎控除が入っている。住民税の基礎控除は
  // それより少ないので、差を足し戻す。差は年分と所得で変わる
  const basicGap = incomeTaxBasicFor(salaryIncome, w.year) - residentBasicFor(salaryIncome)
  const taxable = Math.max(0, salaryIncome - (w.deductionTotal - basicGap))
  const taxableIncome = Math.floor(taxable / 1000) * 1000

  const exempt = salaryIncome <= RESIDENT_TAX_EXEMPT_INCOME
  const incomeLevy = exempt ? 0 : (taxableIncome * RESIDENT_TAX_PCT) / 100
  const adjustment = exempt ? 0 : adjustmentCredit(taxableIncome)
  const perCapita = exempt ? 0 : RESIDENT_TAX_PER_CAPITA + FOREST_TAX + perCapitaExtra
  const annual = incomeLevy - adjustment + perCapita

  // 毎月は 100 円未満を切り捨て、端数は 6 月にまとめて引かれる
  const monthly = Math.floor(annual / 12 / 100) * 100
  return {
    salaryIncome, basicGap, taxableIncome, incomeLevy, adjustment, perCapita, annual,
    june: annual - monthly * 11, monthly, exempt,
  }
}

const savedMonths = () => readJson(SALARY_MONTHLY_KEY, {}).months ?? {}

/**
 * 書き換える月と額。保存の無い月は前の月から引き継がれるので、6 月・7 月と、
 * それより後（翌年 5 月まで）で保存済みの月だけでよい。
 */
function planFor(juneYm, { june, monthly }) {
  const julyYm = addMonth(juneYm, 1)
  const later = Object.keys(savedMonths()).filter((ym) => ym > julyYm && ym <= addMonth(juneYm, 11)).sort()
  return [{ ym: juneYm, amount: june }, ...[julyYm, ...later].map((ym) => ({ ym, amount: monthly }))]
}

/**
 * 源泉徴収票が入ってから、翌年 6 月の末まで返す（それ以外は null）。
 *
 * @returns {null | { status: 'unreadable', year: number } | {
 *   status: 'ready', year: number, from: string, juneYm: string,
 *   estimate: object, current: number, next: number, diff: number,
 *   actual: null | { amount: number, diff: number },
 *   plan: { ym: string, amount: number }[], applied: boolean, canApply: boolean,
 * }}
 * year は所得の年、from は天引きが変わる支給月、juneYm はその給与タブの月
 */
export function residentTaxPreview(now = new Date()) {
  const payYm = ymOfDate(now)
  const year = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1
  const slip = withholdingFor(year)
  if (!slip) return null
  const estimate = estimateResidentTax(slip, loadPerCapitaExtra())
  if (!estimate) return { status: 'unreadable', year }

  const offset = loadPayMonthOffset()
  const from = `${year + 1}-06`
  const juneYm = addMonth(from, -offset)

  // 今の額は 5 月までの月から読む。6 月以降は、反映したあとの額になっている
  const mayPay = addMonth(from, -1)
  const current = salaryMonthFor(addMonth(payYm < mayPay ? payYm : mayPay, -offset)).resident

  const juneMonth = salaryMonthFor(juneYm)
  const actual = juneMonth.source === 'actual' && juneMonth.resident > 0 && !juneMonth.filled.includes('resident')
    ? { amount: juneMonth.resident, diff: juneMonth.resident - estimate.june }
    : null

  const plan = planFor(juneYm, estimate)
  return {
    status: 'ready',
    year,
    from,
    juneYm,
    estimate,
    current,
    next: estimate.monthly,
    diff: estimate.monthly - current,
    actual,
    plan,
    applied: plan.every(({ ym, amount }) => loadSalaryMonth(ym).fixed.jyuuminzei === amount),
    // 基本給の無い月に住民税だけ入れると、手取りがマイナスの月ができる
    canApply: salaryBreakdown(loadSalaryMonth(juneYm), juneYm).totalPay > 0,
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * 見込みの住民税を 6 月以降の月に書き込む。
 *
 * @returns {null | { count: number, undo: () => boolean }} 保存できなければ null
 */
export function applyResidentTax({ plan }) {
  const before = savedMonths()
  const yms = new Set([...Object.keys(before), ...plan.map((p) => p.ym)])
  const previous = [...yms].map((ym) => [ym, loadSalaryMonth(ym).fixed.jyuuminzei])

  const saved = plan.every(({ ym, amount }) => {
    const month = loadSalaryMonth(ym)
    return saveSalaryMonth(ym, { ...month, fixed: { ...month.fixed, jyuuminzei: amount } })
  })
  const after = savedMonths()

  // 触られていない月は丸ごと、知らせが出ている間に直した月は住民税（と、
  // 自分で変えた印）だけを戻す。ほかの項目まで巻き戻さない
  const undo = () => {
    const store = readJson(SALARY_MONTHLY_KEY, {})
    const months = { ...store.months }
    for (const [ym, amount] of previous) {
      const now = months[ym]
      if (!now) continue
      if (same(now, after[ym])) {
        if (before[ym]) months[ym] = before[ym]
        else delete months[ym]
      } else if (now.fixed?.jyuuminzei === after[ym]?.fixed?.jyuuminzei) {
        const own = ownFieldsOf(months, ym).filter((key) => key !== 'jyuuminzei')
        if (ownFieldsOf(before, ym).includes('jyuuminzei')) own.push('jyuuminzei')
        months[ym] = { ...now, fixed: { ...now.fixed, jyuuminzei: amount }, own }
      }
    }
    return writeJson(SALARY_MONTHLY_KEY, { ...store, months })
  }

  if (!saved) { undo(); return null }
  return { count: plan.length, undo }
}
