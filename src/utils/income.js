import { getSimulatedTakeHome, loadSalaryMonth, salaryBreakdown } from './finance'
import { loadSalaryOverride } from './ccStorage'
import { actualSalaryFor } from './salaryHistory'

/**
 * その月の手取り。
 *
 * 手取りには「見込み」（給与タブのシミュレーション）と「実績」（実際に
 * 振り込まれた額）の 2 つがあり、画面ごとにどちらを読むかが分かれていた。
 * 家計タブでは収支サマリーが見込みを、2枚合計が実績を出していて、同じ画面に
 * 違う手取りが並んでいた（貯蓄率も見込みの側で計算されていた）。
 *
 * 「その月の手取り」の出どころをここ 1 つにする。実績が入っていれば実績、
 * 入っていなければ見込み。
 *
 * 実績の保存先は `cc_salary_override_by_ym`（loadSalaryOverride /
 * saveSalaryOverride）。書き込みはそのまま使う。ここに別名の保存関数を
 * 足すと、同じ値の入り口が 2 つになる。
 */
export function takeHomeFor(ym) {
  const estimate = getSimulatedTakeHome(ym)
  const raw = loadSalaryOverride(ym)
  const parsed = raw === '' ? NaN : Number(raw)
  const hasActual = Number.isFinite(parsed)

  return {
    estimate,
    actual: hasActual ? parsed : null,
    amount: hasActual ? parsed : estimate,
    isActual: hasActual,
    // 実績 − 見込み。プラスなら見込みより多く入った
    diff: hasActual ? parsed - estimate : null,
  }
}

/** 差の向きを言葉にする（画面ごとに書き分けない） */
export function incomeDiffLabel(diff) {
  if (diff === null) return ''
  if (diff === 0) return '見込みどおり'
  return diff > 0 ? '見込みより多い' : '見込みより少ない'
}

/**
 * その月の支給と控除。給与明細を取り込んでいれば明細、無ければシミュレーション。
 * 社会保険・住民税・ふるさと納税の見込みは、月の支給額をここからだけ取る。
 *
 * @returns {{
 *   source: 'actual'|'sim', totalPay: number, takeHome: number,
 *   health: number, pension: number, employment: number, resident: number,
 *   social: number, overtimeHours: number|null,
 * }}
 */
export function salaryMonthFor(ym) {
  const [year, month] = ym.split('-').map(Number)
  const slip = actualSalaryFor(year, month)
  if (slip?.totalPay) {
    const health = slip.health ?? 0
    const pension = slip.pension ?? 0
    const employment = slip.employment ?? 0
    return {
      source: 'actual',
      totalPay: slip.totalPay,
      takeHome: slip.takeHome ?? 0,
      health,
      pension,
      employment,
      resident: slip.resident ?? 0,
      social: health + pension + employment,
      overtimeHours: slip.overtimeHours ?? null,
    }
  }
  const data = loadSalaryMonth(ym)
  const b = salaryBreakdown(data, ym)
  return {
    source: 'sim',
    totalPay: b.totalPay + b.customPay,
    takeHome: b.takeHome,
    health: b.kenkouhoken,
    pension: b.kouseinenkin,
    employment: b.koyou,
    resident: b.jyuuminzei,
    social: b.social,
    overtimeHours: data.overtime,
  }
}
