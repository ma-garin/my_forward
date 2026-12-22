import { addMonth, monthsBetween } from './date'

/**
 * 固定費が「どの月に・いくらで」効いているか。
 *
 * 固定費は 1 件の定義を全部の月で使い回すので、金額を書き換えたり消したり
 * すると、確定したはずの過去の月まで変わってしまう（5,000 円を 8,000 円に
 * 直すと、去年の合計も 8,000 円で計算されていた）。
 *   endYm         … 最後に払った月。解約しても過去は残る
 *   amountHistory … 前の金額。`{ until: その金額だった最後の月, amount }` の古い順
 * 支払い元や繰り返し方は 1 件に 1 つしか持てないので、途中の月から変えるときは
 * 前の月で終わる 1 件と、その月から始まる 1 件に分ける（applyFixedEdit）。
 * 分けた 2 件は同じ契約なので、seriesId をそろえておく（やめる・過去も直すときに
 * 片方だけに効くと、やめたはずの月にも出てくる）。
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

/**
 * どの月にも出てこない固定費か（対象月や基準月が空のまま保存された昔の記録）。
 * 月の一覧にも検索にも出ないので、見せる場所を別に用意しないと直せない
 */
export function isUnscheduled(item) {
  if (isOnce(item)) return !item.targetYm
  return item.recurrence === 'interval' && !(item.baseYm && item.intervalMonths > 0)
}

/** 最初に払う月。決まっていなければ undefined（ずっと前から払っている） */
export function firstYmOf(item) {
  if (isOnce(item)) return item.targetYm
  return (item.recurrence === 'interval' ? item.baseYm : item.startYm) || undefined
}

const YM_FIELDS = ['startYm', 'endYm', 'baseYm', 'targetYm']
// 読めない値はそのまま残す（計算すると NaN になり、元の値が分からなくなる）
const shiftYm = (ym, n) => (/^\d{4}-\d{2}$/.test(ym) ? addMonth(ym, n) : ym)

/** 持っている年月（いつから・いつまで・基準月・対象月・前の金額）をまとめて n ヶ月ずらす */
export function shiftFixed(item, n) {
  const moved = YM_FIELDS.filter((k) => item[k]).map((k) => [k, shiftYm(item[k], n)])
  return {
    ...item,
    ...Object.fromEntries(moved),
    ...(Array.isArray(item.amountHistory) && {
      amountHistory: item.amountHistory.map((h) => ({ ...h, until: shiftYm(h?.until, n) })),
    }),
  }
}

/** 途中の月で分けた固定費をまとめる印。分けていなければ自分の id */
export const seriesOf = (item) => item.seriesId ?? item.id

/** ym より前に払っていた可能性があるか（開始月が無い古い項目は「ある」） */
export function startsBefore(item, ym) {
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

const recurrenceOf = (item) => item.recurrence ?? 'monthly'

/** 何ヶ月ごとに払うか（毎月・N ヶ月ごと・1 回きり）が違うか */
const changesPace = (a, b) => recurrenceOf(a) !== recurrenceOf(b)
  || (recurrenceOf(a) === 'interval' && a.intervalMonths !== b.intervalMonths)

/** いつ払うか（間隔・払う月）が変わるか。払い始めや終わりの直しは含めない */
const changesSchedule = (a, b) => changesPace(a, b)
  || (recurrenceOf(a) === 'interval' && monthsBetween(a.baseYm, b.baseYm) % a.intervalMonths !== 0)

/**
 * 画面で直した内容のうち、過去の月まで変えてしまうもの。
 * 空なら「いつから変えるか」を聞く意味が無い。
 *
 * @param {object} stored 保存済みの項目（画面の行でもよい。amount は viewYm の金額）
 * @param {object} edited 画面で直した内容（amount は viewYm の金額）
 * @param {string} viewYm 見ている請求月
 * @param {boolean} [movesCard] 支払い元も変えるか
 * @returns {('card'|'schedule'|'amount')[]}
 */
export function fixedEditChanges(stored, edited, viewYm, movesCard = false) {
  // 払ったことが無い・この月より後に始まったものには、変わる過去が無い
  if (isUnscheduled(stored) || !startsBefore(stored, viewYm)) return []
  const next = { ...stored, ...edited }
  // 前の月の 1 回だったことにする・前の月で終わっていたことにするのは、過去の訂正
  if (isOnce(next) ? next.targetYm < viewYm : next.endYm && next.endYm < viewYm) return []

  const changes = []
  if (movesCard) changes.push('card')
  if (changesSchedule(stored, next)) changes.push('schedule')
  const amountChanged = (edited.amount ?? stored.amount) !== fixedAmountFor(stored, viewYm)
  if (amountChanged && (changes.length > 0 || startsBefore(next, viewYm))) changes.push('amount')
  return changes
}

/** 払い始めを ym にする。N ヶ月ごとのものは、払う月の並びを保ち、ym 以降で最初に払う月にする */
function startingAt(item, ym) {
  if (item.recurrence !== 'interval') return { ...item, startYm: ym }
  const n = item.intervalMonths
  return { ...item, baseYm: addMonth(item.baseYm, Math.ceil(monthsBetween(item.baseYm, ym) / n) * n) }
}

/** ym より前に始まるものだけ、払い始めを ym 以降にする */
const startingFrom = (item, ym) =>
  (isOnce(item) || !startsBefore(item, ym) ? item : startingAt(item, ym))

/**
 * 画面で直した内容を保存する形にする。
 *
 * 支払い元や繰り返し方を「この月から」変えるときは 2 件に分ける。1 件のまま
 * 書き換えると、締め済みの請求や去年の合計まで新しいカードに移ってしまう。
 *
 * @returns {{ past: object|null, current: object|null }}
 *   past は前の月で終わらせて残す元の 1 件。分けなかったら null。
 *   current が null なのは、変えた月から先に払う月が残らないとき
 */
export function applyFixedEdit(stored, edited, viewYm, { scope = 'from', movesCard = false } = {}) {
  const current = mergeFixedEdit(stored, edited, viewYm, scope)
  const splits = scope === 'from'
    && fixedEditChanges(stored, edited, viewYm, movesCard).some((c) => c !== 'amount')
  if (!splits) return { past: null, current }
  const seriesId = seriesOf(stored)
  const past = isOnce(stored) ? stored : endFixedAt(stored, addMonth(viewYm, -1))
  return {
    past: { ...past, seriesId },
    current: withinEnd({ ...startingFrom(current, viewYm), seriesId }),
  }
}

/** 最初に払う月が終了月より後なら、払う月が 1 つも無い（終了月を延ばして残さない） */
const withinEnd = (item) =>
  (item.endYm && firstYmOf(item) > item.endYm ? null : tidyFixed(item))

// 開始月の無い（ずっと前から払っている）ものを N ヶ月ごとに直すとき、どこまでさかのぼるか
const LONG_AGO = 120

/**
 * 直した内容を、同じ契約のほかの期間（途中の月で分けた相手）にも効かせる。
 * 重ねるのは変えたところだけで、その期間の払い始めと終わりは変えない。
 * 払い方が違う期間には写さない（毎月 1,000 円だった頃の額が、年払いの 1 万円になる）。
 *
 * @param {object} part 同じ契約の、ほかの期間の 1 件
 * @returns {object|null} 払う月が残らなければ null
 */
export function carryFixedEdit(part, stored, edited, viewYm) {
  if (isOnce(part) || changesPace(stored, part)) return part
  const next = { ...stored, ...edited }
  const amount = edited.amount ?? fixedAmountFor(stored, viewYm)
  const priced = amount === fixedAmountFor(stored, viewYm) ? part : withHistory({ ...part, amount }, [])
  if (!changesSchedule(stored, next) || changesSchedule(stored, part)) return priced
  // 1 回きりにしたら、払うのはその 1 回だけ
  if (isOnce(next)) return null
  const { startYm: _start, ...rest } = priced
  const { recurrence, intervalMonths, baseYm } = next
  const first = firstYmOf(part) ?? (recurrence === 'interval' ? addMonth(baseYm, -LONG_AGO) : undefined)
  return withinEnd(startingAt({ ...rest, recurrence, intervalMonths, baseYm }, first))
}

/** 同じ契約のほかの期間 part が、stored より後の期間か */
export const isLaterPart = (part, stored) => !startsBefore(part, firstYmOf(stored) ?? '')

/**
 * 直した 1 件と、同じ契約のほかの期間が重ならないようにする（重なると同じ月を 2 回数える）。
 * 始まりを早めた・終わりを延ばしたときは、となりの期間を縮める。空に戻しただけのときや、
 * 払う月の並びを変えたときは、となりの期間に合わせる。終わりを早めたら、後の期間は残さない。
 *
 * @param {object} stored 直す前の 1 件
 * @param {object|null} current 直した 1 件
 * @param {{ part: object, saved: object|null }[]} others ほかの期間（part は直す前）
 * @returns {{ current: object|null, others: object[] }}
 */
export function fitPeriods(stored, current, others) {
  if (!current || isOnce(current)) return { current, others }
  let main = current
  const change = (rows, fn) => rows.map((x) => (x.saved ? { ...x, saved: fn(x.saved) } : x))
  const endBefore = (x, ym) => (isOnce(x) ? (x.targetYm < ym ? x : null) : endFixedAt(x, addMonth(ym, -1)))
  const startAfter = (x, ym) => (isOnce(x) && x.targetYm <= ym ? null : withinEnd(startingFrom(x, addMonth(ym, 1))))
  let before = others.filter((x) => !isLaterPart(x.part, stored))
  let after = others.filter((x) => isLaterPart(x.part, stored))

  const first = firstYmOf(stored)
  const start = firstYmOf(main)
  if (first && before.some((x) => x.saved)) {
    if (!start || (start < first && changesSchedule(stored, main))) main = tidyFixed(startingAt(main, first))
    else if (start < first) before = change(before, (x) => endBefore(x, start))
  }

  const nextYm = after.filter((x) => x.saved).map((x) => firstYmOf(x.saved)).sort()[0]
  const end = main.endYm
  if (nextYm && end < stored.endYm) after = change(after, () => null)
  else if (nextYm && end >= nextYm && end !== stored.endYm) after = change(after, (x) => startAfter(x, end))
  else if (nextYm && !(end < nextYm)) main = tidyFixed({ ...main, endYm: addMonth(nextYm, -1) })
  return { current: main, others: [...before, ...after] }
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
