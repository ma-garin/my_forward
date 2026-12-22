import { addMonth, ymStr } from './date'
import { activeFixed, isActiveForYm } from './fixedCost'
import { readRows } from './rows'
import { readJson, writeJson } from './storage'
import {
  employmentInsuranceFor, monthlyBasicDeduction, monthlySalaryDeduction, monthlyWithholdingTax,
} from './taxTables'

// 日付と固定費の判定の持ち主は date.js / fixedCost.js。読む側は今までどおり
// ここから取れる
export { addMonth, ymStr, isActiveForYm }

// ─── 共有定数 ────────────────────────────────────────────────

export const DEFAULT_FIXED = {
  shokunokyuu:    0,
  jyuutakuteate:  0,
  tsuukinteate:   0,
  shinyateate:    0,
  tokumei:        0,
  kenkouhoken:    0,
  kouseinenkin:   0,
  jyuuminzei:     0,
  kumiaifi:       0,
  shokuhi:        0,
}

export const SALARY_MONTHLY_KEY = 'salary_simulation_monthly'
export const LEGACY_SALARY_KEY = 'salary_simulation'
export const BONUS_CYCLE_KEY = 'salary_bonus_cycle_settings'

const DEFAULT_BONUS_CYCLE_SETTINGS = {
  summer: 'previous',
  winter: 'previous',
}

export function currentBillingYm(cutoffDay, today = new Date()) {
  if (cutoffDay > 0 && today.getDate() <= cutoffDay) {
    return addMonth(ymStr(today.getFullYear(), today.getMonth() + 1), -1)
  }
  return ymStr(today.getFullYear(), today.getMonth() + 1)
}

export function isBonusMonth(ym) {
  const month = Number(ym?.slice(5, 7))
  return month === 5 || month === 6 || month === 11 || month === 12
}

export const loadBonusCycleSettings = () =>
  ({ ...DEFAULT_BONUS_CYCLE_SETTINGS, ...readJson(BONUS_CYCLE_KEY, {}) })

export const saveBonusCycleSettings = (settings) =>
  writeJson(BONUS_CYCLE_KEY, { ...DEFAULT_BONUS_CYCLE_SETTINGS, ...settings })

export function getBonusCycleInfo(ym, settings = loadBonusCycleSettings()) {
  const [year, month] = ym.split('-').map(Number)
  if (month !== 5 && month !== 6 && month !== 11 && month !== 12) return null

  const season = month === 5 || month === 6 ? 'summer' : 'winter'
  const previousMonth = season === 'summer' ? 5 : 11
  const currentMonth = season === 'summer' ? 6 : 12
  const mode = settings[season] === 'current' ? 'current' : 'previous'
  const previousYm = ymStr(year, previousMonth)
  const currentYm = ymStr(year, currentMonth)

  return {
    season,
    label: season === 'summer' ? '夏賞与' : '冬賞与',
    mode,
    previousYm,
    currentYm,
    targetYm: mode === 'current' ? currentYm : previousYm,
  }
}

// ─── 給与計算ロジック（SalarySimulationと共有）──────────────

/**
 * 給与の支給日が、給与タブの月（ym）の何ヶ月後か。
 * 源泉徴収の表は「支払う日」の年で決まるので、12 月ぶんを 1 月に受け取る人は
 * 12 月の欄から新しい年の表になる。
 */
export const PAY_MONTH_OFFSET_KEY = 'cc_salary_pay_month_offset'
export const loadPayMonthOffset = () => (readJson(PAY_MONTH_OFFSET_KEY, 0) === 1 ? 1 : 0)
export const savePayMonthOffset = (n) => writeJson(PAY_MONTH_OFFSET_KEY, n === 1 ? 1 : 0)
export const payYmFor = (ym) => addMonth(ym, loadPayMonthOffset())

/** 源泉所得税。payYm は給与を支払う月（表がその年で変わる） */
export function calcShotokuzei(taxablePayment, socialInsuranceTotal, payYm) {
  const a = taxablePayment - socialInsuranceTotal
  const b = Math.max(0, a - monthlySalaryDeduction(a, payYm) - monthlyBasicDeduction(a, payYm))
  return monthlyWithholdingTax(b)
}

export function overtimeUnitPrice(f) {
  return Math.round((f.shokunokyuu + f.jyuutakuteate + f.tokumei) / 154.8 * 1.25)
}

export function overtimeUnitPriceFloor(f) {
  return Math.floor((f.shokunokyuu + f.jyuutakuteate + f.tokumei) / 154.8 * 1.25)
}

export function calcTotalPay(f, overtime) {
  return f.shokunokyuu + f.jyuutakuteate + f.tsuukinteate
    + Math.floor(overtimeUnitPrice(f) * overtime) + f.shinyateate + f.tokumei
}

// 支給と控除の内訳（給与シミュレーション表示用）。ym は給与タブの月。
// koyouOverride / shotokuOverride が f に含まれる場合はそちらを優先する。
// taxedItems は自分で足した支給のうち税・雇用保険の対象になる額。税と保険料の
// もとにだけ足し、totalPay には入れない（足すのは salaryBreakdown）
export function deriveRowSim(f, otPay, ym, taxedItems = 0) {
  const totalPay    = calcTotalPay(f, 20) - Math.floor(overtimeUnitPrice(f) * 20) + otPay
  const koyouCalc   = employmentInsuranceFor(totalPay + taxedItems, ym)
  const koyou       = f.koyouOverride   != null ? f.koyouOverride   : koyouCalc
  const taxable     = totalPay + taxedItems - f.tsuukinteate
  const social      = f.kenkouhoken + f.kouseinenkin + koyou
  const shotokuCalc = calcShotokuzei(taxable, social, payYmFor(ym))
  const shotoku     = f.shotokuOverride != null ? f.shotokuOverride : shotokuCalc
  const totalDed    = f.kenkouhoken + f.kouseinenkin + koyou + shotoku + f.jyuuminzei + f.kumiaifi + f.shokuhi
  return { totalPay, taxable, social, koyouCalc, koyou, shotokuCalc, shotoku, totalDed, takeHome: totalPay - totalDed }
}

// ─── 月別給与シミュレーション ───────────────────────────────

export function normalizeSalaryMonth(data = {}) {
  return {
    fixed:         { ...DEFAULT_FIXED, ...(data.fixed ?? {}) },
    overtime:      data.overtime ?? 20.0,
    customUnit:    data.customUnit ?? '',
    payItems:      data.payItems ?? [],
    dedItems:      data.dedItems ?? [],
    bonusTakeHome: data.bonusTakeHome ?? '',
    ...(Array.isArray(data.own) && { own: data.own }),
  }
}

function readMonthlySalaryStore() {
  const parsed = readJson(SALARY_MONTHLY_KEY, null)
  const months = parsed?.months && typeof parsed.months === 'object' ? parsed.months : {}
  return {
    version: 1,
    migratedLegacy: parsed?.migratedLegacy ?? Object.keys(months).length > 0,
    months,
  }
}

const writeMonthlySalaryStore = (store, opts) => writeJson(SALARY_MONTHLY_KEY, {
  version: 1,
  migratedLegacy: store.migratedLegacy ?? false,
  months: store.months ?? {},
}, opts)

function loadLegacySalaryMonth() {
  const legacy = readJson(LEGACY_SALARY_KEY, null)
  return legacy ? normalizeSalaryMonth(legacy) : null
}

function ensureLegacySalaryMigrated(store, ym) {
  if (store.migratedLegacy) return store
  if (store.months[ym]) return store
  const legacy = loadLegacySalaryMonth()
  const next = legacy
    ? { ...store, migratedLegacy: true, months: { ...store.months, [ym]: legacy } }
    : { ...store, migratedLegacy: true }
  // 読むだけの処理から呼ばれる。版数を上げると開いたタブが毎回作り直しになる
  writeMonthlySalaryStore(next, { bump: false, quiet: true })
  return next
}

/**
 * その月の給与シミュレーション。
 *
 * 保存されていない月は、いちばん近い過去の保存月の内容をそのまま使う
 * （読むだけで書き込まない）。以前は初めて読んだ時点で前月の写しを
 * 保存していたため、家計タブの年間サマリーが 12 ヶ月ぶん読むだけで
 * 10 月以降が確定してしまい、その後に 9 月で直した単価や固定項目が
 * 翌月以降に届かなかった。
 */
export function loadSalaryMonth(ym) {
  const store = ensureLegacySalaryMigrated(readMonthlySalaryStore(), ym)
  return store.months[ym] ? normalizeSalaryMonth(store.months[ym]) : inheritedMonth(store.months, ym)
}

/** 保存していなければ、その月がどう読めるか（直前の保存月の内容） */
function inheritedMonth(months, ym) {
  const baseYm = Object.keys(months).filter(k => k < ym).sort().pop()
  const base = normalizeSalaryMonth(baseYm ? months[baseYm] : loadLegacySalaryMonth() ?? {})
  // 「自分で変えた」の印と賞与は、入れたその月だけのもの
  delete base.own
  return { ...base, bonusTakeHome: '' }
}

/**
 * その月の給与を、本人が入れた内容から出せるか（その月か、前の月に保存がある）。
 * 入れ始める前の月は、月別に持つより前の控えを当てはめているだけ
 */
export const hasSalarySince = (ym) => Object.keys(readMonthlySalaryStore().months).some((k) => k <= ym)

// 月をまたいで引き継ぐ項目。残業時間と賞与はその月だけのもの
const CARRY_FIELDS = ['customUnit', 'payItems', 'dedItems']

// 手で入れた額をやめた欄は null、はじめから無い欄は undefined。どちらも「自動計算」
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

const carried = (month, key) => (CARRY_FIELDS.includes(key) ? month[key] : month.fixed[key])
const setCarried = (month, key, value) => {
  if (CARRY_FIELDS.includes(key)) month[key] = value
  else month.fixed[key] = value
}
const carriedKeys = (...list) =>
  [...new Set([...list.flatMap((m) => Object.keys(m.fixed)), ...CARRY_FIELDS])]

/**
 * その月で自分で変えた項目の名前（fixed の項目名か CARRY_FIELDS）。
 *
 * 値だけを見比べると、前の月の打ち間違いとたまたま同じ額だった先の月や、
 * 消して戻すあいだだけ同じ額になった先の月を「引き継いだだけ」と取り違える。
 * 印を持つ前に保存した月は、直前の保存月と違う項目を自分で変えたものとみなす。
 */
export function ownFieldsOf(months, ym) {
  if (!months[ym]) return []
  if (Array.isArray(months[ym].own)) return months[ym].own
  const month = normalizeSalaryMonth(months[ym])
  const base = inheritedMonth(months, ym)
  return carriedKeys(month, base).filter((key) => !same(carried(month, key), carried(base, key)))
}

/** @returns {boolean} 保存できたか */
export function saveSalaryMonth(ym, data) {
  const store = readMonthlySalaryStore()
  const before = loadSalaryMonth(ym)
  const normalized = normalizeSalaryMonth(data)
  if (!isBonusMonth(ym)) normalized.bonusTakeHome = ''

  // 印の無い古い月には、書き換える前の並びから印を付ける
  const months = Object.fromEntries(Object.entries(store.months)
    .map(([k, m]) => [k, { ...m, own: ownFieldsOf(store.months, k) }]))

  const changed = carriedKeys(before, normalized)
    .filter((key) => !same(carried(before, key), carried(normalized, key)))
  const base = inheritedMonth(store.months, ym)
  const own = new Set(months[ym]?.own ?? [])
  for (const key of changed) {
    if (same(carried(normalized, key), carried(base, key))) own.delete(key)
    else own.add(key)
  }
  months[ym] = { ...normalized, own: [...own] }

  // 直した項目は後の月にも届ける。自分で変えた月があればそこで止める
  // （その先の月が引き継いでいるのは、その月の値）
  const laterYms = Object.keys(months).filter(k => k > ym).sort()
  for (const key of changed) {
    for (const later of laterYms) {
      if (months[later].own.includes(key)) break
      const month = normalizeSalaryMonth(months[later])
      setCarried(month, key, carried(normalized, key))
      months[later] = month
    }
  }

  return writeMonthlySalaryStore({ ...store, migratedLegacy: true, months })
}

/**
 * 1 ヶ月ぶんの支給と控除の内訳。
 *
 * 手取り・社会保険・課税支給額を欲しい画面がそれぞれ計算すると食い違うので、
 * 月の給与の数字はすべてここから取る。残業単価は端数切捨て（明細に近いほう）。
 *
 * @param {object} data loadSalaryMonth の戻り値
 * @param {string} ym   給与タブの月。源泉徴収の表がその年で変わる
 */
export function salaryBreakdown(data, ym) {
  const saved = normalizeSalaryMonth(data)
  const f = saved.fixed
  const customUnit = saved.customUnit ? (parseInt(saved.customUnit, 10) || null) : null
  const unit  = customUnit ?? overtimeUnitPriceFloor(f)
  // 残業は分の整数に直して掛ける。小数の時間のままだと、画面の
  // 「単価 × 時間と分」と数円合わない（20 時間 20 分が 20.33 時間になる）
  const otPay = Math.floor((unit * Math.round(saved.overtime * 60)) / 60)

  const customPay = saved.payItems.reduce((sum, x) => sum + x.amount, 0)
  const taxedItems = saved.payItems.filter((x) => x.taxable).reduce((sum, x) => sum + x.amount, 0)
  const row = deriveRowSim(f, otPay, ym, taxedItems)
  const customDed = saved.dedItems.reduce((sum, x) => sum + x.amount, 0)
  return {
    totalPay: row.totalPay,
    gross: row.totalPay + customPay,
    otPay,
    overtimeUnit: unit,
    customPay,
    // 税のかからない支給（通勤手当と、対象外と答えた項目）。以前からある項目には
    // 答えが無い。手当はほとんどが課税なので、年収から引かない
    untaxedPay: f.tsuukinteate
      + saved.payItems.filter((x) => x.taxable === false).reduce((sum, x) => sum + x.amount, 0),
    customDed,
    kenkouhoken: f.kenkouhoken,
    kouseinenkin: f.kouseinenkin,
    jyuuminzei: f.jyuuminzei,
    koyou: row.koyou,
    shotoku: row.shotoku,
    social: row.social,
    taxable: row.taxable,
    totalDed: row.totalDed + customDed,
    takeHome: row.takeHome + customPay - customDed,
  }
}

export const calcSalaryTakeHomeFromData = (data, ym) => salaryBreakdown(data, ym).takeHome

export function getSalaryBonusTakeHome(ym) {
  const info = getBonusCycleInfo(ym)
  if (!info || info.targetYm !== ym) return 0

  const otherYm = info.targetYm === info.previousYm ? info.currentYm : info.previousYm
  const primary = parseInt(String(loadSalaryMonth(info.targetYm).bonusTakeHome).replace(/,/g, ''), 10)
  if (!isNaN(primary) && primary > 0) return primary

  const fallback = parseInt(String(loadSalaryMonth(otherYm).bonusTakeHome).replace(/,/g, ''), 10)
  return isNaN(fallback) ? 0 : fallback
}

/** 入れてある賞与の手取り（収入に数える月ごと・古い順） */
export function savedBonuses() {
  const targets = Object.keys(readMonthlySalaryStore().months)
    .map((ym) => getBonusCycleInfo(ym)?.targetYm).filter(Boolean)
  return [...new Set(targets)].sort()
    .map((ym) => ({ ym, amount: getSalaryBonusTakeHome(ym) })).filter((x) => x.amount > 0)
}

// ─── クレジットカードストレージ ─────────────────────────────

/**
 * 合計に足す額。
 *
 * 返金（sign=1）はマイナス。振替（transfer）は 0 ——
 * チャージは家計の外にお金が出ていないので、支出として数えない
 * （数えるとチャージ元と使った先で 2 回数えることになる）。
 *
 * この判断はここ 1 箇所に置く。画面ごとに書くと、片方だけ直したときに
 * 同じ月なのに合計が食い違う。
 */
export function signedAmount(item) {
  if (item.transfer) return 0
  return item.sign === 1 ? -item.amount : item.amount
}

/** カテゴリ・消費分類・グラフに載せる行か（振替は家計の支出ではない） */
export const countsAsSpending = (item) => !item?.transfer

/** その請求月のカードの合計（固定費はその月の金額で数える） */
export function getCCTotal(cardId, ym) {
  const fixed = activeFixed(readRows(`cc_fixed_${cardId}`), ym)
    .reduce((s, x) => s + x.amount, 0)
  const variable = readRows(`cc_var_${cardId}_${ym}`)
    .reduce((s, x) => s + signedAmount(x), 0)
  return { fixed, variable, total: fixed + variable }
}

// ─── 給与手取り取得（シミュレーション表示値・オーバーライド反映）──
// 給与タブの「今月の手取りシミュレーション」に表示される値と同じ計算

export const getSimulatedTakeHome = (ym) =>
  calcSalaryTakeHomeFromData(loadSalaryMonth(ym), ym)

// ─── カテゴリ ───────────────────────────────────────────────

export const DEFAULT_CATEGORIES = [
  '水道光熱費', '通信費', '遊興費', '美容', '交通費',
  '食費', '日用品', '医療', '衣類', 'その他',
]

export function loadCategories() {
  const list = readJson('cc_categories', [])
  return list.length ? list : [...DEFAULT_CATEGORIES]
}

export const saveCategories = (list) => writeJson('cc_categories', list)

// 新しく支出を入れるときに最初から選んでおくカテゴリ。
// 画面ごとに決めると、同じ「新規入力」でも初期値が食い違う（通知からの登録が
// 並びの先頭、手動が食費になっていた）
export function defaultExpenseCategory(categories) {
  return categories.includes('食費') ? '食費' : categories[0] ?? 'その他'
}

// ─── ユーティリティ ──────────────────────────────────────────

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
}

export function fmt(n) {
  return Number(n).toLocaleString('ja-JP')
}
