import { CARD_LIST, loadFixed, loadVar, varMonths } from './ccStorage'
import { addMonth, ymOfDate } from './date'
import { signedAmount } from './finance'
import { activeFixed } from './fixedCost'

/**
 * 全カード・全期間を横断して支出を探す。
 *
 * これまで検索はクレカタブの変動費リストの中だけで、「あの店に去年いくら
 * 使ったか」を調べる手段がなかった。固定費も含め、期間をさかのぼって拾う。
 *
 * 月ごとの localStorage を読むのは重い（5 年ぶんで数百キー）ので、読む
 * （collectExpenses）と絞る（filterExpenses）を分けてある。画面は開いたときに
 * 一度だけ読み、入力のたびに絞るだけにする。
 */

const norm = (s) => (s ?? '').toString().normalize('NFKC').toLowerCase()

/** 品名・支払先・分類のどれかに、空白区切りの語がすべて含まれるか */
export function matches(item, terms) {
  if (!terms.length) return false
  const hay = norm(`${item.name ?? ''} ${item.payee ?? ''} ${item.category ?? ''}`)
  return terms.every((t) => hay.includes(t))
}

export function parseQuery(query) {
  return norm(query).split(/\s+/).filter(Boolean)
}

// 変動費は日付、固定費は請求月しか持たないので、日付が無ければ月の頭に置く
const sortKey = (x) => x.date || `${x._ym}-01`

/**
 * 期間内の支出を全カードぶん読む。
 *
 * @param {object} [opts]
 * @param {string} [opts.fromYm] さかのぼる起点の請求月（含む）
 * @param {string} [opts.toYm]   終点の請求月（含む）。既定は今月で、変動費だけは来月以降の
 *   日付で入れたぶんも拾う（固定費は予定にすぎないので、先の月まで並べない）
 * @param {number} [opts.months] 遡る月数（fromYm 未指定のとき使う）
 * @returns {object[]} 新しい順。_cardId / _ym / _type（'fixed' | 'var'）を付ける。
 *   固定費の金額はその月の金額（値上げ前の月は前の金額）
 */
export function collectExpenses({ toYm: givenTo, months = 24, fromYm: givenFrom } = {}) {
  const toYm = givenTo ?? ymOfDate()
  const fromYm = givenFrom ?? addMonth(toYm, -(months - 1))
  const rows = []
  for (const { id: _cardId } of CARD_LIST) {
    // 固定費はカードごとに 1 リスト。月ごとに読み直さない
    const fixed = loadFixed(_cardId)
    const addVar = (_ym) => {
      for (const item of loadVar(_cardId, _ym)) rows.push({ ...item, _cardId, _ym, _type: 'var' })
    }
    if (!givenTo) varMonths(_cardId).filter((ym) => ym > toYm).forEach(addVar)
    for (let _ym = fromYm; _ym <= toYm; _ym = addMonth(_ym, 1)) {
      addVar(_ym)
      for (const item of activeFixed(fixed, _ym)) rows.push({ ...item, _cardId, _ym, _type: 'fixed' })
    }
  }
  return rows.sort((a, b) => sortKey(b).localeCompare(sortKey(a)))
}

/**
 * @param {object[]} rows collectExpenses の結果
 * @param {string} query 検索語（空白区切りの AND）
 * @param {string|null} [cardId] 支払い元で絞る
 * @returns {{ hits: object[], total: number, count: number }}
 */
export function filterExpenses(rows, query, cardId) {
  const terms = parseQuery(query)
  const hits = rows.filter((x) => (!cardId || x._cardId === cardId) && matches(x, terms))
  return { hits, count: hits.length, total: hits.reduce((s, x) => s + signedAmount(x), 0) }
}

/** 月ごとの合計（古い順）。同じ店の使い方が増えているかを見る */
export function monthlyTotals(hits) {
  const map = new Map()
  for (const h of hits) {
    map.set(h._ym, (map.get(h._ym) ?? 0) + signedAmount(h))
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([ym, total]) => ({ ym, total }))
}
