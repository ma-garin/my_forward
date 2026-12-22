import { CARD_LIST, loadVar } from './ccStorage'
import { addMonth, todayStr } from './date'
import {
  getSalaryBonusTakeHome, loadPayMonthOffset, loadSalaryMonth, salaryBreakdown, signedAmount,
} from './finance'
import { salaryMonthFor } from './income'
import { actualBonusesFor, withholdingFor } from './salaryHistory'
import { loadProfileAmount, saveProfileAmount } from './taxProfile'
import {
  PERSONAL_DEDUCTION_GAP, RESIDENT_TAX_PCT, SURTAX_MULTIPLIER,
  adjustmentCredit, incomeTaxBasicFor, incomeTaxRateFor, residentBasicFor, salaryIncomeFor,
} from './taxTables'

/**
 * ふるさと納税の上限の目安と、年内の残り。
 *
 * 上限を多く見せると、その分がそのまま自己負担になる。判断に迷うところは
 * すべて少なく出るほうへ寄せる。
 */

// ─── 本人の設定（扶養・iDeCo など）────────────────────────

/** 社会保険料と基礎控除のほかに、所得から引けるものの年額 */
export const loadOtherDeductions = () => loadProfileAmount('otherDeductions')

/** @returns {boolean} 保存できたか */
export const saveOtherDeductions = (amount) => saveProfileAmount('otherDeductions', amount)

// ─── 上限の計算（保存データを読まない）──────────────────────

const SELF_PAY = 2000
// 住民税から余分に引ける額は、所得割のこの割合まで
const SPECIAL_CREDIT_PCT = 20

const floorTo = (v, unit) => Math.floor(v / unit) * unit
const taxableOf = (v) => floorTo(Math.max(0, v), 1000)

/** 所得割と所得税率（百分率）から上限を出す。100 円未満は切り捨て */
export function limitFromLevy(residentLevy, ratePct) {
  if (residentLevy <= 0) return 0
  const creditPct = 100 - RESIDENT_TAX_PCT - ratePct * SURTAX_MULTIPLIER
  return floorTo((residentLevy * SPECIAL_CREDIT_PCT) / creditPct + SELF_PAY, 100)
}

/** 年収と控除から上限の目安を出す。year は控除額の年分 */
export function calcFurusatoLimit({ income, social, otherDeductions = 0, year }) {
  const salaryIncome = salaryIncomeFor(income, year)
  const beforeBasic = salaryIncome - social - otherDeductions
  const taxable = taxableOf(beforeBasic - incomeTaxBasicFor(salaryIncome, year))
  const residentTaxable = taxableOf(beforeBasic - residentBasicFor(salaryIncome))
  const residentLevy = Math.max(0,
    (residentTaxable * RESIDENT_TAX_PCT) / 100 - adjustmentCredit(residentTaxable))

  // 控除の割合を決める税率は、住民税の課税所得から人的控除差を引いた額で見るのが
  // 原則。所得税の基礎控除だけが大きく上がったので、実際に所得税で使う税率と
  // 食い違う年収がある。多く見せると自己負担になるため、両方で出して少ないほうを採る
  const residentRate = incomeTaxRateFor(Math.max(0, residentTaxable - PERSONAL_DEDUCTION_GAP))
  const [lower, higher] = [incomeTaxRateFor(taxable), residentRate]
    .map((rate) => ({ rate, limit: limitFromLevy(residentLevy, rate) }))
    .sort((a, b) => a.limit - b.limit)

  return {
    income, salaryIncome, social, taxable, residentLevy,
    rate: lower.rate, limit: lower.limit, nearBoundary: lower.rate !== higher.rate,
  }
}

// ─── 年収と社会保険料を集める ──────────────────────────────

// 賞与の手取りしか分からないときの、額面と社会保険料の見当。手取りはおよそ
// 額面の 8 割で、引かれる 2 割のうち社会保険料が約 15%（健保 5・厚年 9.15・雇用 0.5）
const BONUS_TAKE_HOME_PCT = 80
const BONUS_SOCIAL_PCT = 15

const bonusFromTakeHome = (takeHome) => {
  const pay = Math.round((takeHome * 100) / BONUS_TAKE_HOME_PCT)
  return { pay, social: Math.round((pay * BONUS_SOCIAL_PCT) / 100), estimated: true }
}

function bonusFromSlip({ totalPay, takeHome, health, pension, employment }) {
  if (!totalPay) return bonusFromTakeHome(takeHome ?? 0)
  // 1 つでも読めなければ見当で出す。賞与は給与タブに控除の欄が無く、そこからは埋められない
  if ([health, pension, employment].some((v) => v == null)) {
    return { pay: totalPay, social: Math.round((totalPay * BONUS_SOCIAL_PCT) / 100), socialEstimated: true }
  }
  return { pay: totalPay, social: health + pension + employment }
}

// 給与タブの賞与は 5・6 月か 11・12 月に入る。明細の月は 1 ヶ月ずれることがあるので、
// 同じ季節の明細があれば明細だけを使う（同じ賞与を 2 回数えない）
const BONUS_SEASONS = [
  { tabMonths: ['05', '06'], from: 5, to: 8 },
  { tabMonths: ['11', '12'], from: 10, to: 12 },
]

function collectBonuses(year) {
  const slips = actualBonusesFor(year)
  const fromTab = BONUS_SEASONS
    .filter((s) => !slips.some((x) => x.month >= s.from && x.month <= s.to))
    .flatMap((s) => s.tabMonths.map((m) => getSalaryBonusTakeHome(`${year}-${m}`)))
    .filter((takeHome) => takeHome > 0)
  return [...slips.map(bonusFromSlip), ...fromTab.map(bonusFromTakeHome)]
}

const sum = (list, key) => list.reduce((s, x) => s + x[key], 0)

/** 給与タブと明細から見た 1 年ぶん */
function collectYear(year) {
  // その年の収入になるのは「その年に支払われた」給与。翌月払いなら前年 12 月分から
  const firstYm = addMonth(`${year}-01`, -loadPayMonthOffset())
  const months = Array.from({ length: 12 }, (_, i) => {
    const ym = addMonth(firstYm, i)
    const m = salaryMonthFor(ym)
    // 通勤手当など税金のかからない支給は年収に入れない（入れると上限が多く出る）
    const pay = Math.max(0, m.totalPay - salaryBreakdown(loadSalaryMonth(ym), ym).untaxedPay)
    return {
      pay,
      social: pay > 0 ? m.social : 0,
      sim: m.source === 'sim',
      filled: m.filled.some((key) => key !== 'resident'),
    }
  })
  const paid = months.filter((m) => m.pay > 0)
  const bonuses = collectBonuses(year)
  return {
    income: sum(paid, 'pay') + sum(bonuses, 'pay'),
    social: sum(paid, 'social') + sum(bonuses, 'social'),
    simMonths: paid.filter((m) => m.sim).length,
    emptyMonths: 12 - paid.length,
    filledMonths: paid.filter((m) => m.filled).length,
    bonusEstimated: bonuses.some((b) => b.estimated),
    bonusSocialEstimated: bonuses.some((b) => b.socialEstimated),
  }
}

/** 源泉徴収票があればそれが確定した数字なので、月ごとの積み上げより優先する */
function fromWithholding(year) {
  const slip = withholdingFor(year)
  if (!slip?.totalPay) return null
  const base = {
    income: slip.totalPay, social: slip.socialInsurance,
    simMonths: 0, emptyMonths: 0, filledMonths: 0, bonusEstimated: false, bonusSocialEstimated: false,
  }
  if (slip.socialInsurance != null) return base
  const { social, filledMonths, bonusSocialEstimated } = collectYear(year)
  return { ...base, social, filledMonths, bonusSocialEstimated }
}

// 年の初めは今年の給与がほとんど見込みなので、前年の実績のほうが当てになる
const usesLastYear = (year, now) => now.getFullYear() === year && now.getMonth() < 3

function incomeFor(year, now) {
  const thisYear = fromWithholding(year)
  if (thisYear) return { ...thisYear, basis: 'thisYear', source: 'withholding' }
  const lastYear = usesLastYear(year, now) ? fromWithholding(year - 1) : null
  if (lastYear) return { ...lastYear, basis: 'lastYear', source: 'withholding' }
  return { ...collectYear(year), basis: 'thisYear', source: 'months' }
}

/**
 * @returns {{
 *   income: number, salaryIncome: number, social: number, taxable: number,
 *   rate: number, residentLevy: number, limit: number, nearBoundary: boolean,
 *   simMonths: number, emptyMonths: number, filledMonths: number,
 *   bonusEstimated: boolean, bonusSocialEstimated: boolean,
 *   basis: 'thisYear'|'lastYear', source: 'withholding'|'months',
 * }}
 * filledMonths は、明細で読めない社会保険料を給与タブの額で埋めた月の数
 */
export function furusatoLimit(year, now = new Date()) {
  const base = incomeFor(year, now)
  return { ...base, ...calcFurusatoLimit({ ...base, otherDeductions: loadOtherDeductions(), year }) }
}

// ─── 寄付の記録 ─────────────────────────────────────────

const DONATION = /ふるさと|さとふる|ふるなび/

// カードの通知は半角カナやカタカナで届く（ｻﾄﾌﾙ）。ひらがなにそろえてから見る
const toHiragana = (s) => String(s ?? '').normalize('NFKC')
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

export const isFurusatoDonation = (item) =>
  item.category === 'ふるさと納税' || DONATION.test(toHiragana(`${item.payee ?? ''} ${item.name ?? ''}`))

/** その年に寄付した額。年は請求月ではなく支払った日で決まる。返金は引く */
export function furusatoDonated(year) {
  // 締め日の関係で、1 月の支払いが前年 12 月の請求に入っている
  const months = Array.from({ length: 14 }, (_, i) => addMonth(`${year}-01`, i - 1))
  const total = CARD_LIST
    .flatMap((card) => months.flatMap((ym) => loadVar(card.id, ym).map((item) => ({ item, ym }))))
    .filter(({ item, ym }) => (item.date || ym).startsWith(`${year}-`) && isFurusatoDonation(item))
    .reduce((s, { item }) => s + signedAmount(item), 0)
  return Math.max(0, total)
}

const DAY_MS = 86400000

/** 上限・寄付済み・残り。上限の根拠（furusatoLimit の戻り値）も一緒に返す */
export function furusatoStatus(year, now = new Date()) {
  const base = furusatoLimit(year, now)
  const donated = furusatoDonated(year)
  // 日付だけの文字列は UTC で読まれるので、時差で 1 日ずれない
  const daysLeft = Math.max(0, (Date.parse(`${year}-12-31`) - Date.parse(todayStr(now))) / DAY_MS)
  return {
    ...base,
    donated,
    remaining: Math.max(0, base.limit - donated),
    over: Math.max(0, donated - base.limit),
    daysLeft,
  }
}

/**
 * その年の寄付で、翌年 6 月からの住民税が減る額（年額）。
 *
 * ワンストップ特例なら、自己負担の 2,000 円を除いた全額が住民税から引かれる
 * （https://www.soumu.go.jp/main_content/001064836.pdf 確認日 2026-12-22）。確定申告なら
 * 一部は所得税から戻るので、これより少ない。上限を超えて寄付した分は数えない。
 *
 * @param {number} residentLevy 源泉徴収票から出した所得割（調整控除のあと）。家計タブの上限は
 *   票にある扶養や保険料の控除を見ないので、それらのある人には多く出る。少ないほうを使う
 * @returns {{ donated: number, limit: number, credit: number }} 寄付が無ければ credit は 0
 */
export function donationCredit(year, residentLevy, now = new Date()) {
  const donated = furusatoDonated(year)
  if (donated <= SELF_PAY) return { donated, limit: 0, credit: 0 }
  const base = furusatoLimit(year, now)
  const limit = Math.min(base.limit, limitFromLevy(residentLevy, base.rate))
  return { donated, limit, credit: Math.max(0, Math.min(donated, limit) - SELF_PAY) }
}
