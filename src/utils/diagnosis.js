import { CARD_LIST, loadFixed, loadVar } from './ccStorage'
import { getCCTotal, addMonth } from './finance'
import { spendTypeShares } from './expenseTotals'
import { monthlyBalance } from './monthly'
import { fixedInventory } from './fixedInventory'

/**
 * 家計診断。その請求月の家計を 5 つの観点で採点する。
 *
 * 数字はすべて既存の出どころから読む（monthlyBalance / getCCTotal /
 * fixedInventory）。ここで足し直すと、収支サマリーや棚卸しと違う数字で
 * 診断することになり、点数と画面が食い違う。
 *
 * 基準は一般的な家計の目安に置く:
 * - 貯蓄率は手取りの 2 割が目安（1 割を切ると貯まらない）
 * - 固定費は手取りの 45% 以下（超えると節約の余地が固定化される）
 * - 浪費は支出の 5% 程度なら健全（我慢ではなく把握が目的）
 */

// 観点ごとの配点。判定できない観点は分母から外して 100 点に換算する
const WEIGHTS = { saving: 30, fixedRatio: 25, waste: 15, streak: 15, priceUp: 15 }

const STATUS_POINT = { good: 1, ok: 0.7, warn: 0.4, bad: 0 }

const item = (key, label, status, value, advice) =>
  ({ key, label, status, value, advice })

/** 貯蓄率。手取りが無い月は判定しない */
function diagnoseSaving(b) {
  if (b.income <= 0) return item('saving', '貯蓄率', 'na', '', '収入が未記録のため判定できません')
  const v = `${b.savingRate < 0 ? '−' : ''}${Math.abs(b.savingRate)}%`
  // 率は丸めてあるので、わずかな赤字は 0% になる。赤字かどうかは額で決める
  if (b.balance < 0) return item('saving', '貯蓄率', 'bad', v, '赤字です。今月の高額な支出を確認してください')
  if (b.savingRate >= 20) return item('saving', '貯蓄率', 'good', v, '手取りの2割以上を貯蓄できています')
  if (b.savingRate >= 10) return item('saving', '貯蓄率', 'ok', v, '目安の2割に近い水準です')
  return item('saving', '貯蓄率', 'warn', v, '1割未満です。固定費から見直してください')
}

/** 固定費比率 = (固定費内訳 + カードの固定費) ÷ 手取り */
function diagnoseFixedRatio(b, ym) {
  if (b.income <= 0) return item('fixedRatio', '固定費の割合', 'na', '', '収入が未記録のため判定できません')
  const cardFixed = CARD_LIST.reduce((s, c) => s + getCCTotal(c.id, ym).fixed, 0)
  const ratio = Math.round(((b.fixed + cardFixed) / b.income) * 100)
  const v = `手取りの${ratio}%`
  if (ratio <= 40) return item('fixedRatio', '固定費の割合', 'good', v, '適正な水準です。変動費を中心に確認してください')
  if (ratio <= 50) return item('fixedRatio', '固定費の割合', 'ok', v, '目安の45%前後です')
  if (ratio <= 60) return item('fixedRatio', '固定費の割合', 'warn', v, '高めの水準です。固定費の棚卸しで、年額の大きい順に見直してください')
  return item('fixedRatio', '固定費の割合', 'bad', v, '手取りの6割を超えています。住居・通信・保険から見直してください')
}

/** 浪費の割合（変動費のみ）。案内先の消費分類グラフと同じ数え方で、返金は引く */
function diagnoseWaste(ym) {
  const rows = spendTypeShares(CARD_LIST.flatMap((c) => loadVar(c.id, ym)))
  if (rows.every((r) => r.amount <= 0)) return item('waste', '浪費の割合', 'na', '', '変動費が未記録のため判定できません')
  const ratio = rows.find((r) => r.label === '浪費').pct ?? 0
  const v = `変動費の${ratio}%`
  if (ratio <= 5)  return item('waste', '浪費の割合', 'good', v, '健全です')
  if (ratio <= 15) return item('waste', '浪費の割合', 'ok', v, '許容範囲です')
  if (ratio <= 25) return item('waste', '浪費の割合', 'warn', v, '浪費の割合が高めです。消費分類グラフで内訳を確認してください')
  return item('waste', '浪費の割合', 'bad', v, '変動費の4分の1超が浪費です')
}

/** 黒字の継続（直近3ヶ月）。収入のある月だけ数える */
function diagnoseStreak(ym) {
  const months = [ym, addMonth(ym, -1), addMonth(ym, -2)]
    .map((m) => monthlyBalance(m))
    .filter((b) => b.income > 0)
  if (months.length === 0) return item('streak', '黒字の継続', 'na', '', '収入が未記録のため判定できません')
  const black = months.filter((b) => b.balance >= 0).length
  const v = `${months.length}ヶ月中 ${black}ヶ月`
  if (black === months.length) return item('streak', '黒字の継続', 'good', v, '黒字を継続しています')
  if (black >= months.length - 1) return item('streak', '黒字の継続', 'ok', v, '赤字の月の内訳を確認してください')
  if (black > 0) return item('streak', '黒字の継続', 'warn', v, '赤字が続いています')
  return item('streak', '黒字の継続', 'bad', v, '毎月赤字です。固定費から見直してください')
}

/** 固定費の値上げ（直近3ヶ月の記録） */
function diagnosePriceUp(ym) {
  if (CARD_LIST.every((c) => loadFixed(c.id).length === 0)) {
    return item('priceUp', '固定費の値上げ', 'na', '', 'カードの固定費が未登録のため判定できません')
  }
  const names = [...new Set(fixedInventory(ym).increases.map((e) => e.name))]
  if (names.length === 0) return item('priceUp', '固定費の値上げ', 'good', 'なし', '直近3ヶ月に値上げはありません')
  const v = `${names.length}件`
  const list = names.slice(0, 3).join('・')
  if (names.length === 1) return item('priceUp', '固定費の値上げ', 'ok', v, `${list} が値上げされました。継続するか検討してください`)
  if (names.length === 2) return item('priceUp', '固定費の値上げ', 'warn', v, `${list} が値上げされました`)
  return item('priceUp', '固定費の値上げ', 'bad', v, `${list} など${names.length}件が値上げされました`)
}

/**
 * @returns {{
 *   score: number|null, grade: 'A'|'B'|'C'|'D'|null,
 *   items: { key, label, status: 'good'|'ok'|'warn'|'bad'|'na', value, advice }[],
 * }} score は判定できた観点だけで 100 点に換算。記録が足りなければ null
 */
export function diagnose(ym) {
  const b = monthlyBalance(ym)
  const items = [
    diagnoseSaving(b),
    diagnoseFixedRatio(b, ym),
    diagnoseWaste(ym),
    diagnoseStreak(ym),
    diagnosePriceUp(ym),
  ]

  const judged = items.filter((x) => x.status !== 'na')
  // 値上げが無いことだけでは家計の良し悪しを言えない（記録の無い月が 100 点になる）
  if (judged.every((x) => x.key === 'priceUp')) return { score: null, grade: null, items }

  const max = judged.reduce((s, x) => s + WEIGHTS[x.key], 0)
  const got = judged.reduce((s, x) => s + WEIGHTS[x.key] * STATUS_POINT[x.status], 0)
  const score = Math.round((got / max) * 100)
  const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D'
  return { score, grade, items }
}
