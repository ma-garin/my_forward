import { readJson, writeJson } from './storage'

/**
 * 給与明細・源泉徴収票から取り込んだ実績。
 *
 * base は以前の取り込みで入った分、extra はアプリから PDF を取り込んだ分。
 * 同じ月が両方にあれば extra（あとから取り込んだほう）を使い、extra で読めなかった
 * 項目だけ base の値で埋める。形は parseSalaryPdf の戻り値そのまま。
 */

const BASE_KEY = 'salary_base_data'
const BASE_WH_KEY = 'salary_base_withholding'
const EXTRA_KEY = 'salary_extra_data'
const EXTRA_WH_KEY = 'salary_extra_withholding'

export const loadBase = () => readJson(BASE_KEY, [])
export const loadBaseWH = () => readJson(BASE_WH_KEY, [])
export const loadExtra = () => readJson(EXTRA_KEY, [])
export const loadExtraWH = () => readJson(EXTRA_WH_KEY, [])
export const saveExtra = (list) => writeJson(EXTRA_KEY, list)
export const saveExtraWH = (list) => writeJson(EXTRA_WH_KEY, list)

/** 同じ記録（同じ月の給与・同じ年の源泉徴収票など）を見分ける鍵 */
export const slipKey = (r) => `${r.type}-${r.year}-${r.month}`
export const whKey = (r) => String(r.year)

/** 同じ月・同じ年があれば後から来たほうに置き換える */
export function replaceBy(keyOf, list, incoming) {
  const map = new Map(list.map((r) => [keyOf(r), r]))
  incoming.forEach((r) => map.set(keyOf(r), r))
  return [...map.values()]
}

/**
 * base と extra を 1 つにまとめる。画面も計算もこれで読む。
 *
 * 前の版の PDF の読み取りは、項目を読み落としたまま保存することがあった。丸ごと
 * 置き換えると、base に入っている金額まで「—」になり、年の合計からも外れる。
 */
export function combine(keyOf, base, extra) {
  const older = new Map(base.map((r) => [keyOf(r), r]))
  return replaceBy(keyOf, base, extra.map((r) => ({
    ...older.get(keyOf(r)),
    ...(older.has(keyOf(r)) ? Object.fromEntries(Object.entries(r).filter(([, v]) => v != null)) : r),
  })))
}

const allSlips = () => combine(slipKey, loadBase(), loadExtra())

/** その月の給与明細。無ければ null */
export const actualSalaryFor = (year, month) =>
  allSlips().find((x) => x.type === 'salary' && x.year === year && x.month === month) ?? null

/** その年の賞与明細（月の順） */
export const actualBonusesFor = (year) =>
  allSlips().filter((x) => x.type === 'bonus' && x.year === year).sort((a, b) => (a.month ?? 0) - (b.month ?? 0))

/** その年の源泉徴収票。無ければ null */
export const withholdingFor = (year) =>
  combine(whKey, loadBaseWH(), loadExtraWH()).find((x) => x.year === year) ?? null
