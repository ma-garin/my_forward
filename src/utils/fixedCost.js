import { addMonth } from './date'

/**
 * 固定費が「どの月に・いくらで」効いているか。
 *
 * 固定費は 1 件の定義を全部の月で使い回すので、金額を書き換えたり消したり
 * すると、確定したはずの過去の月まで変わってしまう（5,000 円を 8,000 円に
 * 直すと、去年の合計も 8,000 円で計算されていた）。
 *   endYm         … 最後に払った月。解約しても過去は残る
 *   amountHistory … 前の金額。`{ until: その金額だった最後の月, amount }` の古い順
 * 月を指定して読むときは必ず activeFixed / fixedAmountFor を通す。
 */

/** 固定費が指定の請求月に有効か */
export function isActiveForYm(item, ym) {
  if (item.endYm && ym > item.endYm) return false
  const rec = item.recurrence ?? 'monthly'
  if (rec === 'once') return item.targetYm === ym
  if (rec === 'interval') {
    if (!item.baseYm || !item.intervalMonths) return false
    if (item.baseYm > ym) return false
    const [by, bm] = item.baseYm.split('-').map(Number)
    const [vy, vm] = ym.split('-').map(Number)
    return ((vy - by) * 12 + (vm - bm)) % item.intervalMonths === 0
  }
  return !item.startYm || item.startYm <= ym
}

const sortedHistory = (item) =>
  [...(item.amountHistory ?? [])].sort((a, b) => (a.until < b.until ? -1 : 1))

/** その月の金額。前の金額だった月なら前の金額 */
export function fixedAmountFor(item, ym) {
  const past = sortedHistory(item).find((h) => ym <= h.until)
  return past ? past.amount : item.amount
}

/** ym に効いている固定費だけを、その月の金額にして返す */
export function activeFixed(list, ym) {
  return list
    .filter((x) => isActiveForYm(x, ym))
    .map((x) => {
      const amount = fixedAmountFor(x, ym)
      return amount === x.amount ? x : { ...x, amount }
    })
}

const isOnce = (item) => item.recurrence === 'once'

/** 最初に払う月。決まっていなければ undefined（ずっと前から払っている） */
export function firstYmOf(item) {
  if (isOnce(item)) return item.targetYm
  return (item.recurrence === 'interval' ? item.baseYm : item.startYm) || undefined
}

/** ym より前に払っていた可能性があるか（開始月が無い古い項目は「ある」） */
function startsBefore(item, ym) {
  const first = firstYmOf(item)
  return !first || first < ym
}

/**
 * 期間のつじつまを合わせる。保存する前に必ず通す。
 *
 * どの月にも効かない固定費は、どの画面にも出ないので直すことも消すことも
 * できなくなる（合計からは消える）。開始月より前の終了月は開始月に寄せ、
 * 1 回きりのものは対象月だけで決まるので、終了月と前の金額を持たせない。
 */
export function tidyFixed(item) {
  const { endYm, amountHistory, ...rest } = item
  if (isOnce(item)) return rest
  const first = firstYmOf(item)
  const history = first ? amountHistory?.filter((h) => h.until >= first) : amountHistory
  return {
    ...rest,
    ...(endYm && { endYm: first && endYm < first ? first : endYm }),
    ...(history?.length && { amountHistory: history }),
  }
}

/** 続けて同じ金額の控えは 1 つにまとめ、今と同じ金額の控えは捨てる */
function withHistory(item, history) {
  const out = []
  for (const h of history) {
    const last = out[out.length - 1]
    if (last && last.amount === h.amount) last.until = h.until
    else out.push({ ...h })
  }
  while (out.length && out[out.length - 1].amount === item.amount) out.pop()
  const { amountHistory: _drop, ...rest } = item
  return out.length ? { ...rest, amountHistory: out } : rest
}

/**
 * fromYm から先の金額を変える。それより前の月は前の金額のまま。
 * もっと後の月で変えた記録があっても、fromYm から先はすべて新しい金額になる
 */
export function changeAmountFrom(item, amount, fromYm) {
  if (isOnce(item) || !startsBefore(item, fromYm)) {
    return withHistory({ ...item, amount }, [])
  }
  const lastYm = addMonth(fromYm, -1)
  const kept = sortedHistory(item).filter((h) => h.until < lastYm)
  return withHistory(
    { ...item, amount },
    [...kept, { until: lastYm, amount: fixedAmountFor(item, lastYm) }],
  )
}

/**
 * 画面で直した内容を、保存済みの項目に重ねる。
 *
 * 画面に出ている金額は「見ている月の金額」なので、そのまま書くと別の月の
 * 金額で上書きしてしまう。金額を変えたときだけ、どの月から変えるかを決める。
 *
 * @param {object} stored 保存済みの項目
 * @param {object} edited 画面で直した内容（amount は viewYm の金額）
 * @param {string} viewYm 見ていた請求月
 * @param {'from'|'all'} scope from: その月から先（既定） / all: 過去の月も直す
 */
export function mergeFixedEdit(stored, edited, viewYm, scope = 'from') {
  const { amountHistory: _drop, ...fields } = edited
  const base = { ...stored, ...fields, amount: stored.amount }
  const amount = edited.amount ?? fixedAmountFor(stored, viewYm)
  // 1 回きりに変えたときは、画面に出ていた金額がその 1 回の金額になる
  if (scope === 'all' || isOnce(base)) {
    const changed = isOnce(base) || amount !== fixedAmountFor(stored, viewYm)
    return tidyFixed(changed ? withHistory({ ...base, amount }, []) : base)
  }
  if (amount === fixedAmountFor(stored, viewYm)) return tidyFixed(base)
  return tidyFixed(changeAmountFrom(base, amount, viewYm))
}

/**
 * lastYm を最後の支払いにする（過去の月は残す）。
 * 一度も払わずに終わるものは残す意味が無いので null（＝消してよい）。
 * もう終わっているものの終了月は延ばさない（払っていない月が復活する）
 */
export function endFixedAt(item, lastYm) {
  if (isOnce(item)) return null
  if (!startsBefore(item, addMonth(lastYm, 1))) return null
  return { ...item, endYm: item.endYm && item.endYm < lastYm ? item.endYm : lastYm }
}

/** 金額が変わった月の一覧（古い順）。解約した後の月は数えない。`{ ym, from, to }` */
export function amountChanges(item) {
  const h = sortedHistory(item)
  return h.map((x, i) => ({
    ym: addMonth(x.until, 1),
    from: x.amount,
    to: h[i + 1]?.amount ?? item.amount,
  })).filter((c) => !item.endYm || c.ym <= item.endYm)
}
