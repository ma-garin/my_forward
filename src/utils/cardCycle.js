import {
  cardHasRecords, fixedForYm, loadBilled, loadLimit, loadVar, sumLiving,
} from './ccStorage'
import { signedAmount } from './finance'
import { addMonth } from './date'
import { detectSubscriptions } from './subscriptions'

/**
 * クレカタブが 1 つのカード × 請求月を見せるのに要るものを、まとめて読む。
 *
 * 以前は一覧・前月ぶん・年間の合計をそれぞれ別の時点で読んでいて、支出を
 * 足しても前月比や年間サマリーだけ古いまま残っていた。読む場所を 1 つにし、
 * 保存のたびに全部読み直せば食い違わない。
 */

const sumVar = (list) => list.reduce((s, x) => s + signedAmount(x), 0)

// 着地の見込みに使う、過去のサイクルの数
const PAST_CYCLES = [1, 2, 3]

export function readCardCycle(cardId, ym) {
  const prevYm = addMonth(ym, -1)
  const fixedList = fixedForYm(cardId, ym)
  const varList = loadVar(cardId, ym)
  const prevVarList = loadVar(cardId, prevYm)

  const fixedTotal = fixedList.reduce((s, x) => s + x.amount, 0)
  const varTotal = sumVar(varList)
  const livingTotal = sumLiving(varList)
  return {
    cardId, ym,
    fixedList, varList,
    prevFixedList: fixedForYm(cardId, prevYm), prevVarList,
    billedIds: loadBilled(cardId, ym),
    limit: loadLimit(cardId),
    subscriptions: detectSubscriptions(cardId, ym),
    hasRecords: cardHasRecords(cardId),
    // 記録の無い月は「使わなかった月」ではないので、見込みの材料にしない
    pastVarTotals: PAST_CYCLES
      .map((k) => loadVar(cardId, addMonth(ym, -k)))
      .filter((list) => list.length > 0)
      .map(sumVar),
    fixedTotal, varTotal, livingTotal,
    prevVarTotal: sumVar(prevVarList),
    total: fixedTotal + varTotal,
  }
}
