import { addMonth, ymOfDate } from './date'
import { loadPayMonthOffset, loadSalaryMonth, salaryBreakdown } from './finance'
import { salaryMonthFor } from './income'
import {
  PENSION_GRADE_OFFSET, PENSION_RATE, STANDARD_REWARD_GRADES, pensionCapGrade,
} from './taxTables'

/**
 * 9 月からの社会保険料の見込み（定時決定）。
 *
 * 標準報酬月額は 4〜6 月に支給された額の平均で決まり、9 月分（10 月に受け取る
 * 給与）から 1 年続く。固定給が変わったときの随時改定・賞与・育休中の特例は
 * 扱わない。
 */

const FIRST_PENSION_GRADE = PENSION_GRADE_OFFSET + 1
const gradeRow = (grade) => STANDARD_REWARD_GRADES[grade - 1]

/** 健康保険の等級 */
export function gradeFor(monthlyReward) {
  const { grade, standard } = STANDARD_REWARD_GRADES.find((g) => monthlyReward < g.upper)
  return { grade, standard }
}

/** 厚生年金の等級。上限・下限を超えた分は端の等級に丸める。payYm は保険料の月 */
export function pensionGradeFor(monthlyReward, payYm) {
  const health = gradeFor(monthlyReward).grade
  const grade = Math.min(Math.max(health, FIRST_PENSION_GRADE), pensionCapGrade(payYm))
  return { grade: grade - PENSION_GRADE_OFFSET, standard: gradeRow(grade).standard }
}

/**
 * いま控除されている厚生年金から標準報酬月額を逆算する。
 * edge が付いたときは上限・下限の等級で、健康保険の等級はここからは分からない
 * （支給が 65 万円でも 100 万円でも厚生年金の控除額は同じ）。
 */
export function currentStandard(pension, payYm) {
  if (!(pension > 0)) return null
  const { grade, standard } = pensionGradeFor(pension / PENSION_RATE, payYm)
  const healthGrade = grade + PENSION_GRADE_OFFSET
  const edge = healthGrade >= pensionCapGrade(payYm) ? 'upper'
    : healthGrade === FIRST_PENSION_GRADE ? 'lower' : null
  return { grade: healthGrade, standard, edge }
}

/**
 * いまの保険料を読む月。前年 10 月から今年 9 月までに受け取る給与は同じ
 * 標準報酬月額なので、その間でいちばん新しい明細を使う。無ければ今月の見込み。
 */
function currentPremiums(year, payYm, offset) {
  const read = (pay) => ({ pay, ...salaryMonthFor(addMonth(pay, -offset)) })
  for (let pay = payYm; pay >= `${year - 1}-10`; pay = addMonth(pay, -1)) {
    const m = read(pay)
    if (m.source === 'actual' && m.pension > 0 && !m.filled.includes('pension')) return m
  }
  return read(payYm)
}

/** 6 月の残業をどこまでに抑えれば、いまの等級のままか */
function holdConditionFor(june, others, upper) {
  // 平均が upper に届いた時点で 1 つ上の等級になるので、この額「未満」が条件
  const juneLimit = upper * 3 - others
  const { otPay, overtimeUnit } = salaryBreakdown(loadSalaryMonth(june.ym), june.ym)
  const room = juneLimit - 1 - (june.totalPay - otPay)
  return {
    juneLimit,
    overtimeYm: june.ym,
    // 30 分きざみで切り捨てる。残業 0 でも超えるなら null
    maxOvertimeHours: overtimeUnit > 0 && room >= 0 ? Math.floor((room / overtimeUnit) * 2) / 2 : null,
    reachable: room >= 0,
  }
}

/**
 * 4 月 1 日〜 9 月 30 日だけ返す（それ以外は null）。
 * 差額はどれも「天引きが増える額」。プラスなら手取りがその分減る。
 *
 * @returns {null | { status: 'needsPension'|'needsPay', year: number } | {
 *   status: 'ready', year: number,
 *   months: { ym: string, payYm: string, totalPay: number, source: 'actual'|'sim' }[],
 *   average: number,
 *   current: { grade: number, standard: number, edge: 'upper'|'lower'|null },
 *   next: { grade: number, standard: number, pensionStandard: number },
 *   healthRate: number|null, healthDiff: number|null, pensionDiff: number, monthlyDiff: number,
 *   filled: ('health'|'pension')[],
 *   holdCondition: null | { juneLimit: number, overtimeYm: string, maxOvertimeHours: number|null, reachable: boolean },
 * }}
 * filled は、明細で読めず給与タブの額を使った控除。
 * healthDiff が null のときは健康保険の差を出せず、monthlyDiff は厚生年金だけの額
 */
export function regularRevision(now = new Date()) {
  const payYm = ymOfDate(now)
  const year = now.getFullYear()
  if (payYm < `${year}-04` || payYm > `${year}-09`) return null

  const offset = loadPayMonthOffset()
  const premiums = currentPremiums(year, payYm, offset)
  // 給与から引かれるのは前の月の分の保険料。上限の等級が上がる 9 月に受け取る
  // 給与でも、引かれているのは 8 月分（前の上限）
  const current = currentStandard(premiums.pension, addMonth(premiums.pay, -1))
  if (!current) return { status: 'needsPension', year }

  const months = ['04', '05', '06'].map((m) => {
    const pay = `${year}-${m}`
    const ym = addMonth(pay, -offset)
    const { totalPay, source } = salaryMonthFor(ym)
    return { ym, payYm: pay, totalPay, source }
  })
  // 1 つでも欠けていると平均が下がり、保険料が減るように見えてしまう
  if (months.some((m) => !(m.totalPay > 0))) return { status: 'needsPay', year }

  const average = Math.floor(months.reduce((sum, m) => sum + m.totalPay, 0) / 3)
  const health = gradeFor(average)
  const pensionStandard = pensionGradeFor(average, `${year}-09`).standard

  const healthRate = !current.edge && premiums.health > 0 ? premiums.health / current.standard : null
  const healthDiff = healthRate === null ? null : Math.round((health.standard - current.standard) * healthRate)
  const pensionDiff = Math.round((pensionStandard - current.standard) * PENSION_RATE)

  const [april, may, june] = months
  const juneOpen = june.source === 'sim' && payYm <= june.payYm
  return {
    status: 'ready',
    year,
    months,
    average,
    current,
    next: { ...health, pensionStandard },
    healthRate,
    healthDiff,
    pensionDiff,
    monthlyDiff: pensionDiff + (healthDiff ?? 0),
    filled: premiums.filled.filter((key) => key === 'health' || key === 'pension'),
    holdCondition: juneOpen && !current.edge && health.grade >= current.grade
      ? holdConditionFor(june, april.totalPay + may.totalPay, gradeRow(current.grade).upper)
      : null,
  }
}
