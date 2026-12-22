import { readJson, writeJson } from './storage'

/**
 * 給与明細・源泉徴収票から取り込んだ実績。
 *
 * base は以前の取り込みで入った分、extra はアプリから PDF を取り込んだ分。
 * 同じ月が両方にあれば extra（あとから取り込んだほう）を使う。
 * 形は parseSalaryPdf の戻り値そのまま。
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

// extra を先に見る（同じ月なら extra が勝つ）
const allSlips = () => [...loadExtra(), ...loadBase()]

/** その月の給与明細。無ければ null */
export const actualSalaryFor = (year, month) =>
  allSlips().find((x) => x.type === 'salary' && x.year === year && x.month === month) ?? null

/** その年の賞与明細（月の順） */
export function actualBonusesFor(year) {
  const byMonth = new Map()
  for (const x of allSlips()) {
    if (x.type !== 'bonus' || x.year !== year) continue
    if (!byMonth.has(x.month)) byMonth.set(x.month, x)
  }
  return [...byMonth.values()].sort((a, b) => (a.month ?? 0) - (b.month ?? 0))
}

/** その年の源泉徴収票。無ければ null */
export const withholdingFor = (year) =>
  [...loadExtraWH(), ...loadBaseWH()].find((x) => x.year === year) ?? null
