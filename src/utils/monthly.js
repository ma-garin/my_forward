import {
  CARD_LIST, countFridaysUntil, primaryCutoffDay, sumLiving,
  loadLivingUnit, loadLivingOverride, loadOtherIncome, loadVar, summaryFixedForYm,
} from './ccStorage'
import { currentBillingYm, getCCTotal, getSalaryBonusTakeHome, hasSalarySince } from './finance'
import { takeHomeFor } from './income'

/**
 * その請求月の収支。
 *
 * 「その月いくら入って、いくら出たか」は収支サマリー・2枚合計・年次の
 * 振り返りが同じ数字を出さないといけない。画面ごとに足し方を書くと
 * 食い違う（実際にそうなっていた）。
 */

/**
 * その請求月の生活費予算（週予算 × その月の週数）。
 *
 * 週数は請求サイクル（16日〜翌月15日）に入る金曜の数。これまで家計タブは
 * 「今日から次の支払日まで」で数えていたので、どの月を開いても同じ週数に
 * なっていた（過去の月を見ても今月の週数が出る）。
 *
 * 手動上書きがあればそれを使う（生活費カードで直せる）。
 */
export function livingBudgetFor(ym) {
  const override = loadLivingOverride(ym)
  if (override != null) return override

  const unit = loadLivingUnit()
  return unit > 0 ? livingWeeksFor(ym) * unit : 0
}

/**
 * その請求月に入る週の数（＝サイクル内の金曜の数）。
 * 生活費カード・予算内訳・家計タブがそれぞれ数えていたので 1 つにした。
 */
export function livingWeeksFor(ym) {
  const cutoff = primaryCutoffDay()
  const [y, m] = ym.split('-').map(Number)
  // ym の締め日の翌日から、翌月の締め日まで
  return countFridaysUntil(new Date(y, m - 1, cutoff), new Date(y, m, cutoff))
}

/** その請求月に、生活費の分類で実際に使った額（全部の支払い元の合計） */
export const livingSpentFor = (ym) =>
  CARD_LIST.reduce((s, c) => s + sumLiving(loadVar(c.id, ym)), 0)

/**
 * その請求月の収支。
 *
 * 生活費は「これから出ていくぶん」だけを足す。食費や日用品をカードで払うと
 * カードの合計に入るので、予算をまるごと足すと同じお金を 2 回数えてしまう
 * （使うほど支出が膨らんでいた）。締め日を過ぎた月にはもう出ていくお金が
 * 無いので、使い残した予算は足さない（貯まったお金を使ったことにしない）。
 * 予算を決めていなければ見込みも無い（返金だけの月に、返ってきた額を
 * これから使うことにしない）。
 *
 * @param {string} ym
 * @param {Date} [now]
 * @returns {{
 *   salary: number, isActual: boolean, bonus: number, other: number, income: number,
 *   cards: number, fixed: number,
 *   living: number, livingBudget: number, livingSpent: number,
 *   expense: number, balance: number, savingRate: number, closed: boolean,
 * }}
 *   salary は月の手取り（賞与を含まない）。living は支出に見込む生活費予算の残り。
 *   closed はその月の締め日を過ぎたか
 */
export function monthlyBalance(ym, now = new Date()) {
  const takeHome = takeHomeFor(ym)
  const bonus  = getSalaryBonusTakeHome(ym)
  const other  = parseFloat(loadOtherIncome(ym)) || 0
  const income = takeHome.amount + bonus + other

  const cards  = CARD_LIST.reduce((s, c) => s + getCCTotal(c.id, ym).total, 0)
  const fixed  = summaryFixedForYm(ym).reduce((s, x) => s + x.amount, 0)
  const livingBudget = livingBudgetFor(ym)
  const livingSpent  = livingSpentFor(ym)
  const closed  = ym < currentBillingYm(primaryCutoffDay(), now)
  const living  = closed || livingBudget <= 0 ? 0 : Math.max(0, livingBudget - livingSpent)
  const expense = cards + fixed + living

  const balance = income - expense
  return {
    salary: takeHome.amount, isActual: takeHome.isActual, bonus, other, income,
    cards, fixed, living, livingBudget, livingSpent, expense, balance,
    savingRate: income > 0 ? Math.round((balance / income) * 100) : 0,
    closed,
  }
}

/**
 * 収入か変動費の記録があるか。固定費は全部の月に出るので、記録とは数えない。
 * 給与の見込みも、入れ始める前の月のものは数えない（使っていなかった年まで
 * 「12 ヶ月ぶんの記録」になり、支出 0 円の架空の貯蓄率が出ていた）
 */
const hasRecords = (ym, b) =>
  b.isActual || b.other !== 0 || b.bonus !== 0
  || (b.salary !== 0 && hasSalarySince(ym))
  || CARD_LIST.some((c) => loadVar(c.id, ym).length > 0)

/**
 * 1 年ぶんの収支。ym は請求月。
 *
 * まだ来ていない月と、記録の無い月は合計から外す。給与の見込みと固定費は
 * 先の月にも値が出るので、外さないと年の途中でも 12 ヶ月ぶん埋まり、
 * 「今年いくら残ったか」が予測の数字になる。
 *
 * @param {number} year
 * @param {Date} [now]
 */
export function yearlyBalance(year, now = new Date()) {
  const latestYm = currentBillingYm(primaryCutoffDay(), now)
  const months = []
  for (let m = 1; m <= 12; m++) {
    const ym = `${year}-${String(m).padStart(2, '0')}`
    const b = monthlyBalance(ym, now)
    months.push({ ym, month: m, ...b, empty: ym > latestYm || !hasRecords(ym, b) })
  }

  const filled = months.filter((x) => !x.empty)
  const sum = (k) => filled.reduce((s, x) => s + x[k], 0)
  const income = sum('income')
  const expense = sum('expense')
  const balance = income - expense

  return {
    year, months, filledCount: filled.length,
    income, expense, balance,
    savingRate: income > 0 ? Math.round((balance / income) * 100) : 0,
    // 月あたりの平均。月数が違う年どうしを比べられるようにする
    avgIncome:  filled.length ? Math.round(income / filled.length) : 0,
    avgExpense: filled.length ? Math.round(expense / filled.length) : 0,
  }
}
