import { currentBillingYm, newId, signedAmount } from './finance'
import { addMonth, toDateStr, ymOfDate } from './date'
import {
  activeFixed, applyFixedEdit, carryFixedEdit, endFixedAt, firstYmOf, fitPeriods, isLaterPart, isUnscheduled,
  mergeFixedEdit, shiftFixed, startsBefore, tidyFixed,
} from './fixedCost'
import { readRows } from './rows'
import { SaveFailedError, readJson, removeItem, writeItem, writeJson } from './storage'

import { bumpDataVersion } from './dataVersion'

// 版数の持ち主は dataVersion.js。読む側は今までどおりここから取れる
export { getDataVersion, bumpDataVersion } from './dataVersion'

// ─── カード定義 ────────────────────────────────────────────

/**
 * 支払い元（カード・電子マネー・現金）。
 *
 * 出どころは localStorage の `cc_cards` 1 つ。以前はここに定数で持ちながら
 * 設定画面だけが `cc_cards` を読んでいて、設定は「カードがありません」と
 * 言い、そこで足したカードはどの画面にも出てこなかった（実測）。
 *
 * `CARDS` / `CARD_LIST` は中身を入れ替えて使う。参照を配り直さないので、
 * 読む側（49 箇所）は今までどおり import するだけでよい。
 */

// 初回に入れる支払い元。以後の正は `cc_cards`
export const DEFAULT_CARD_LIST = [
  { id: 'jcb',  name: 'JCBゴールド',                   shortName: 'JCB',  cutoffDay: 15, paymentDay: 10, color: '#37474f' },
  { id: 'smbc', name: '三井住友VISAナンバーレスゴールド', shortName: 'VISA', cutoffDay:  0, paymentDay: 26, color: '#1b5e20' },
  // 現金・電子マネー。締め日は月末（＝暦月でそのまま集計）。請求サイクルを
  // 持たないので noBilling を立て、締め日・支払日の表示やリマインダーの
  // 対象から外す。PayPay は残高払いの扱い（あと払いはクレカ側で管理する）
  { id: 'cash', name: '現金',                          shortName: '現金', cutoffDay:  0, paymentDay:  0, color: '#616161', noBilling: true },
  // 赤はブランド色そのままだと明るすぎて目に刺さる（合計カードの全面に敷かれる）
  // ので、他カードと同じ暗めトーンに落としたワインレッドにする。
  //
  // androidPackage は通知の送り主。PayPay の支払い通知は文面に「PayPay」を
  // 書かないことがあり、文面だけ見ていると支払い元が決まらず捨てていた
  { id: 'paypay', name: 'PayPay',   shortName: 'PayPay', cutoffDay: 0, paymentDay: 0, color: '#7b3b41', noBilling: true, androidPackage: 'jp.ne.paypay.android.app' },
  // 交通系 IC。チャージした時点で家計から出ていくので、乗車ごとではなく
  // チャージを 1 件の支出として記録する（自動で取り込む方法が無い）
  { id: 'suica',  name: 'モバイルSuica', shortName: 'Suica', cutoffDay: 0, paymentDay: 0, color: '#1b4d3e', noBilling: true },
]

const CARDS_KEY = 'cc_cards'
// 既定を入れ直した記録。付け替えのたびに全部戻すと、消したカードが復活する
const CARDS_SEEDED_KEY = 'cc_cards_seeded_v2'

export const CARDS = {}
// カード一覧（Object.values(CARDS) を各所で作り直さない）
export const CARD_LIST = []

/** CARDS / CARD_LIST の中身を入れ替える（参照は変えない） */
function applyCards(list) {
  for (const k of Object.keys(CARDS)) delete CARDS[k]
  CARD_LIST.length = 0
  for (const c of list) {
    CARDS[c.id] = c
    CARD_LIST.push(c)
  }
}

function readCards() {
  try {
    const raw = JSON.parse(localStorage.getItem(CARDS_KEY) ?? 'null')
    return Array.isArray(raw) ? raw.filter((c) => c && c.id) : null
  } catch {
    return null
  }
}

/**
 * 並び順をそろえる。既定の支払い元は DEFAULT_CARD_LIST の順
 * （JCB → VISA → 現金 → PayPay → Suica）、自分で足したものはその後ろ。
 *
 * 並びは保存の順に引きずられる。設定画面が壊れていた頃の保存や、古い
 * バックアップを戻したときに順番が入れ替わるので、読むたびにそろえる。
 */
function inDefaultOrder(list) {
  const order = DEFAULT_CARD_LIST.map((c) => c.id)
  const rank = (c) => {
    const i = order.indexOf(c.id)
    return i < 0 ? order.length : i
  }
  // sort は安定なので、自分で足したカード同士の順は保存のまま
  return [...list].sort((a, b) => rank(a) - rank(b))
}

/**
 * 保存された支払い元を読む。
 *
 * 一度だけ既定を入れる。設定画面が壊れていた頃に保存されたリスト
 * （既定のカードが入っていない）を読むと JCB や VISA が消えるので、
 * 足りない既定は補って書き戻す。二度目からは `cc_cards` をそのまま使う
 * （消したカードを毎回復活させない）。
 */
export function loadCards() {
  const stored = readCards()
  const seeded = (() => {
    try { return localStorage.getItem(CARDS_SEEDED_KEY) === '1' } catch { return false }
  })()

  if (seeded && stored) return inDefaultOrder(stored)

  const known = new Set((stored ?? []).map((c) => c.id))
  const merged = inDefaultOrder([
    ...DEFAULT_CARD_LIST.filter((c) => !known.has(c.id)),
    ...(stored ?? []),
  ])
  // 読んだだけなので版数は上げない（上げると開いた瞬間に全タブが作り直しになる）
  const opts = { bump: false, quiet: true }
  if (writeJson(CARDS_KEY, merged, opts)) writeItem(CARDS_SEEDED_KEY, '1', opts)
  return merged
}

/** @returns {boolean} 保存できたか。できなければ画面の並びも変えない */
export function saveCards(list) {
  if (!writeJson(CARDS_KEY, list)) return false
  writeItem(CARDS_SEEDED_KEY, '1', { bump: false, quiet: true })
  applyCards(list)
  return true
}

/**
 * 家計の月の区切りに使う支払い元（生活費の週数・家計タブの請求月・
 * ウィジェットの「今月」）。カード設定で選べる。
 *
 * 以前は 'jcb' を直書きしていたので、JCB を消したり締め日の違うカードを
 * 主に使ったりすると、週数も月の区切りも合わなかった。選んでいなければ
 * 締め日のあるカード → クレジットカード → 先頭 の順で決める。
 */
export function primaryCard() {
  return CARD_LIST.find((c) => c.primary)
    ?? CARD_LIST.find((c) => !c.noBilling && c.cutoffDay > 0)
    ?? CARD_LIST.find((c) => !c.noBilling)
    ?? CARD_LIST[0]
    ?? null
}

/** 家計の月の締め日（0 = 月末） */
export const primaryCutoffDay = () => primaryCard()?.cutoffDay ?? 0

/**
 * その支払い元に記録があるか。
 * 消すと固定費・変動費・上限が読めなくなるので、消す前に確かめる
 */
export function cardHasRecords(cardId) {
  try {
    const fixed = JSON.parse(localStorage.getItem(`cc_fixed_${cardId}`) ?? '[]')
    if (Array.isArray(fixed) && fixed.length > 0) return true
    const prefix = `cc_var_${cardId}_`
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(prefix)) continue
      const list = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (Array.isArray(list) && list.length > 0) return true
    }
    return false
  } catch {
    // 読めないときは「ある」とみなす（消して失うより安全）
    return true
  }
}

// 起動時に保存から作る。以降は saveCards が入れ替える
applyCards(loadCards())

// ─── 共有スタイル定数 ────────────────────────────────────────

export const BORDER_LIGHT = '1px solid var(--surface-line)'

// ─── 表示用定数 ──────────────────────────────────────────────

export const CATEGORY_COLORS = {
  '水道光熱費': '#e3f2fd',
  '通信費':     '#f3e5f5',
  '遊興費':     '#fce4ec',
  '美容':       '#fdf5e6',
  '交通費':     '#e8f5e9',
  '食費':       '#fff8e1',
  '日用品':     '#e0f2f1',
  '医療':       '#fbe9e7',
  '衣類':       '#f9fbe7',
  'その他':     '#eceff1',
}

export const CHART_COLORS = [
  '#e53935', '#f4511e', '#fb8c00', '#fdd835', '#43a047',
  '#00897b', '#1e88e5', '#8e24aa', '#d81b60', '#6d4c41', '#757575',
]

export const SPEND_TYPES = ['消費', '投資', '浪費']
export const SPEND_TYPE_COLORS = { 消費: '#546e7a', 投資: '#2e7d32', 浪費: '#c62828' }

export const LIVING_CATEGORIES = ['生活費', '食費', '日用品']

// ─── 日付ユーティリティ ──────────────────────────────────────

export function countFridaysUntil(from, to) {
  let count = 0
  const d = new Date(from)
  d.setDate(d.getDate() + 1)
  while (d <= to) {
    if (d.getDay() === 5) count++
    d.setDate(d.getDate() + 1)
  }
  return count
}

export function getThisWeekRange(now = new Date()) {
  const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
  const saturday = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + 6)
  return {
    weekStartStr: toDateStr(sunday),
    weekEndStr:   toDateStr(saturday),
    label: `${sunday.getMonth() + 1}/${sunday.getDate()} 〜 ${saturday.getMonth() + 1}/${saturday.getDate()}`,
  }
}

export function getRecentWeeks(n = 4, now = new Date()) {
  const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
  return Array.from({ length: n }, (_, i) => {
    const sun = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() - 7 * i)
    const sat = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + 6)
    return {
      from:  toDateStr(sun),
      to:    toDateStr(sat),
      label: `${sun.getMonth() + 1}/${sun.getDate()}〜${sat.getMonth() + 1}/${sat.getDate()}`,
    }
  })
}

// 生活費に数える行か。期間を指定したときは日付の無い行を入れない
const isLiving = (x, fromStr, toStr) => {
  if (!LIVING_CATEGORIES.includes(x.category)) return false
  if (!fromStr && !toStr) return true
  if (!x.date) return false
  return (!fromStr || x.date >= fromStr) && (!toStr || x.date <= toStr)
}

/**
 * 生活費の合計。返金は引き、振替は数えない（signedAmount に任せる）。
 * 以前は返金を無視して振替を足していたので、返金のある週は使いすぎに見えた。
 */
export function sumLiving(list, fromStr, toStr) {
  return list
    .filter((x) => isLiving(x, fromStr, toStr))
    .reduce((s, x) => s + signedAmount(x), 0)
}

export function sumLivingByCategory(list, fromStr, toStr) {
  const result = Object.fromEntries(LIVING_CATEGORIES.map((c) => [c, 0]))
  list
    .filter((x) => isLiving(x, fromStr, toStr))
    .forEach((x) => { result[x.category] += signedAmount(x) })
  return result
}

// 日付文字列(YYYY-MM-DD)とカードの締め日から請求月(YYYY-MM)を返す
export function getBillingYmForDate(dateStr, cutoffDay) {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (cutoffDay > 0 && d <= cutoffDay) {
    return m === 1
      ? `${y - 1}-12`
      : `${y}-${String(m - 1).padStart(2, '0')}`
  }
  return `${y}-${String(m).padStart(2, '0')}`
}

// 週の期間[fromStr, toStr]で各カードの請求月セットを返す
export function getBillingMonthsForRange(fromStr, toStr, cutoffDay) {
  return [...new Set([
    getBillingYmForDate(fromStr, cutoffDay),
    getBillingYmForDate(toStr, cutoffDay),
  ])]
}

// ─── ストレージ ─────────────────────────────────────────────

const INIT_FLAG = 'cc_init_v4'

function cleanupLegacyKeys() {
  const toRemove = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k) continue
    if (k.startsWith('bank_') || k.startsWith('asset_')) toRemove.push(k)
  }
  toRemove.forEach((k) => localStorage.removeItem(k))
}

const fixedKey = (cardId) => `cc_fixed_${cardId}`
const varKey   = (cardId, ym) => `cc_var_${cardId}_${ym}`

export function loadFixed(cardId) {
  if (!readJson(INIT_FLAG, null)) {
    cleanupLegacyKeys()
    writeItem(INIT_FLAG, '1', { bump: false, quiet: true })
  }
  return readRows(fixedKey(cardId))
}

/** @returns {boolean} 保存できたか */
export const saveFixed = (cardId, list) => writeJson(fixedKey(cardId), list)

/**
 * その月に効いている固定費を、その月の金額で返す。
 * 月を見せる画面は loadFixed ではなくこれを使う（loadFixed の amount は
 * 「今の金額」なので、過去の月に使うと値上げ後の金額で計算してしまう）。
 */
export const fixedForYm = (cardId, ym) => activeFixed(loadFixed(cardId), ym)

/** どの月にも出てこない固定費。月の一覧とは別に見せて、直すか消すかしてもらう */
export const unscheduledFixed = (cardId) => loadFixed(cardId).filter(isUnscheduled)

export const loadVar = (cardId, ym) => readRows(varKey(cardId, ym))

// 変動費の並び順（日付昇順）。散らばったインライン比較をここに一本化する。
// 同じ日付は 0 を返す（入れた順を保つ。1 を返すと並べ替えのたびに入れ替わる）
export const byDate = (a, b) => {
  const x = a.date ?? ''
  const y = b.date ?? ''
  return x < y ? -1 : x > y ? 1 : 0
}

// 保存は必ず日付の古い順にそろえる。呼ぶ側に並べ替えを任せていたため、
// 受信箱からの登録（acceptDraft）が末尾に足すだけになり、一覧の日付がばらけた
/** @returns {boolean} 保存できたか */
export const saveVar = (cardId, ym, list) =>
  writeJson(varKey(cardId, ym), [...list].sort(byDate))

// 日付の形をしていない値から請求月を求めると「NaN-NaN」や「2026-13」に保存され、
// どの月を開いても出てこなくなる
const isDateStr = (s) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s ?? '')

// 日付とカードから請求月を返す。カードごとに締め日が違うため、
// 「どのカードの何月分か」を求めるときは必ずこれを通す。
export function billingYmForCard(dateStr, cardId, fallbackYm) {
  if (!isDateStr(dateStr)) return fallbackYm
  return getBillingYmForDate(dateStr, CARDS[cardId]?.cutoffDay ?? 0)
}

const orThrow = (saved) => { if (!saved) throw new SaveFailedError() }

/**
 * そのカードで今どの請求月か。締め日はカードごとに違うので、1 枚の締め日を
 * 全カードに使わない（11/3 に月末締めのカードを開くと 10 月が出ていた）
 */
export const billingYmNow = (cardId) => currentBillingYm(CARDS[cardId]?.cutoffDay ?? 0)

/**
 * 固定費を保存する。toCard が fromCard と違えば保存先ごと移し替える。
 * 画面ごとに移動手順を書き分けると挙動が食い違うため、ここに集約する。
 *
 * item.amount は「viewYm の金額」。金額・支払い元・繰り返し方を変えたときは、
 * その月から先だけを変える（前の月は前のまま残る）。過去も直すなら scope: 'all'。
 *
 * 途中の月で分けた固定費（同じ契約の続き）があれば、そこにも同じ変更を効かせる。
 *
 * @throws {SaveFailedError} 保存できなかった。元のデータは変わっていない
 * @returns {object[]} 移動先カードの更新後リスト
 */
export function upsertFixedItem({
  item, fromCard, toCard = fromCard, viewYm = billingYmNow(fromCard), scope = 'from',
}) {
  const stored = loadFixed(fromCard).find((x) => x.id === item.id)
  if (!stored) {
    const next = [...loadFixed(toCard), tidyFixed(item)]
    orThrow(saveFixed(toCard, next))
    return next
  }
  const movesCard = toCard !== fromCard
  const { past, current } = applyFixedEdit(stored, item, viewYm, { scope, movesCard })

  // 同じ契約のほかの期間。後の期間には必ず、前の期間には「過去の月も」のときだけ効かせる
  const fitted = fitPeriods(stored, current, otherParts(stored).map(({ cardId, part }) => {
    const row = { from: cardId, id: part.id, part }
    if (scope !== 'all' && !isLaterPart(part, stored)) return { ...row, to: cardId, saved: part }
    return { ...row, to: movesCard ? toCard : cardId, saved: carryFixedEdit(part, stored, item, viewYm) }
  }))
  const others = fitted.others
  // 分けたときは新しいほうに別の id を付ける。過去の月の引き落とし済みの印は
  // 元の id で入っているので、元の 1 件はそのまま残す
  const saved = fitted.current && past ? { ...fitted.current, id: newId() } : fitted.current

  const moves = [{ from: fromCard, id: item.id, stays: past, to: toCard, saved }, ...others]
  const lists = new Map()
  const listOf = (cardId) => lists.get(cardId) ?? loadFixed(cardId)
  for (const m of moves) {
    const here = [m.stays, m.from === m.to && m.saved].filter(Boolean)
    lists.set(m.from, listOf(m.from).flatMap((x) => (x.id === m.id ? here : [x])))
    if (m.saved && m.from !== m.to) lists.set(m.to, [...listOf(m.to).filter((x) => x.id !== m.saved.id), m.saved])
  }
  saveFixedLists(lists)
  for (const m of moves) {
    if (!m.saved || (m.from === m.to && m.saved.id === m.id)) continue
    moveBilledFlags(m.id, m.from, m.to, m.stays ? { toId: m.saved.id, sinceYm: viewYm } : {})
  }
  return loadFixed(toCard)
}

/** 途中の月で分けた固定費の、同じ契約のほかの期間 */
function otherParts(item) {
  if (!item.seriesId) return []
  return CARD_LIST.flatMap(({ id: cardId }) => loadFixed(cardId)
    .filter((x) => x.seriesId === item.seriesId && x.id !== item.id)
    .map((part) => ({ cardId, part })))
}

/** その契約で、ym より前に払った月があるか（途中の月で分けた前の期間も見る） */
export const fixedPaidBefore = (item, ym) =>
  endFixedAt(item, addMonth(ym, -1)) !== null || otherParts(item).some(({ part }) => startsBefore(part, ym))

/**
 * 何枚かのカードの固定費をまとめて書く。増えるカードから書き、書けなければ全部
 * 元に戻す。減らすほうを先に書くと、続きが書けなかったときに項目が消える。
 */
function saveFixedLists(lists) {
  const before = new Map([...lists.keys()].map((cardId) => [cardId, loadFixed(cardId)]))
  const growth = (cardId) => lists.get(cardId).length - before.get(cardId).length
  const done = []
  for (const cardId of [...lists.keys()].sort((a, b) => growth(b) - growth(a))) {
    if (!saveFixed(cardId, lists.get(cardId))) {
      done.reverse().forEach((x) => saveFixed(x, before.get(x)))
      throw new SaveFailedError()
    }
    done.push(cardId)
  }
}

/**
 * 固定費をやめる。カードの固定費と、カードを通さない固定費（家賃など）で同じ手順。
 * @param {string} [lastYm] 最後に払う請求月。過去の月は残る。省くと丸ごと消す
 * @returns {{ list: object[], undo: () => object[] }} undo は元に戻して更新後リストを返す
 */
function endOrRemove({ id, lastYm, load, save }) {
  const list = load()
  const index = list.findIndex((x) => x.id === id)
  if (index < 0) return { list, undo: load }

  const before = list[index]
  const ended = lastYm ? endFixedAt(before, lastYm) : null
  const next = ended ? list.map((x) => (x.id === id ? ended : x)) : list.filter((x) => x.id !== id)
  orThrow(save(next))
  return {
    list: next,
    undo: () => {
      const rest = load().filter((x) => x.id !== id)
      const restored = [...rest.slice(0, index), before, ...rest.slice(index)]
      orThrow(save(restored))
      return restored
    },
  }
}

/**
 * カードの固定費をやめる。引数と戻り値は endOrRemove を参照。
 * 途中の月で分けた固定費は、続きの期間も一緒にやめる（残すと、やめた月にも出る）
 */
export function removeFixedItem({ id, cardId, lastYm }) {
  const drop = (card, partId, until) => endOrRemove({
    id: partId, lastYm: until, load: () => loadFixed(card), save: (list) => saveFixed(card, list),
  })
  const target = loadFixed(cardId).find((x) => x.id === id)
  const parts = target
    ? otherParts(target).filter(({ part }) => !lastYm || firstYmOf(part) > lastYm)
    : []
  // 終わらせる 1 件は終了月のぶん増える。書けないのはここだけなので、先に済ませる
  const { undo } = drop(cardId, id, lastYm)
  const undoParts = parts.map((x) => drop(x.cardId, x.part.id).undo)
  return {
    list: loadFixed(cardId),
    undo: () => {
      undoParts.reverse().forEach((restore) => restore())
      return undo()
    },
  }
}

/**
 * 引き落とし済みチェックは `cc_billed_{cardId}_{ym}` に項目 ID で入っている。
 * 固定費を別のカードへ移したり、途中の月で 2 件に分けたりしたときに移し替えないと、
 * 元の ID が残り続け、移した先ではチェックが外れて見える。
 *
 * @param {{ toId?: string, sinceYm?: string }} [opts]
 *   toId: 移した先での ID / sinceYm: この請求月から先だけ移す
 */
function moveBilledFlags(itemId, fromCard, toCard, { toId = itemId, sinceYm = '' } = {}) {
  storedMonths(`cc_billed_${fromCard}_`).filter((ym) => ym >= sinceYm).forEach((ym) => {
    const ids = loadBilled(fromCard, ym)
    if (!ids.includes(itemId)) return
    const rest = ids.filter((id) => id !== itemId)
    if (toCard === fromCard) { saveBilled(fromCard, ym, [...rest, toId]); return }
    const toIds = loadBilled(toCard, ym)
    // 移動先に書けなければ元に残す（どちらからもチェックが消えないように）
    if (!toIds.includes(toId) && !saveBilled(toCard, ym, [...toIds, toId])) return
    saveBilled(fromCard, ym, rest)
  })
}

/**
 * 変動費を保存する。保存先（カード × 請求月）は日付とカードの締め日から
 * 決め直し、変わっていれば移す。
 *
 * 以前はカードを変えたときしか決め直さず、日付だけ直すと元の請求月に残って
 * いた（12/20 を 11/20 に直しても 12 月ぶんのまま）。
 *
 * @throws {SaveFailedError} 保存できなかった。元のデータは変わっていない
 * @returns {{ ym: string, list: object[] }} 保存先の請求月と更新後リスト
 */
export function upsertVarItem({ item, fromCard, fromYm, toCard = fromCard }) {
  const toYm = billingYmForCard(item.date, toCard, fromYm)
  const source = loadVar(fromCard, fromYm)

  if (toCard === fromCard && toYm === fromYm) {
    const next = (source.some((x) => x.id === item.id)
      ? source.map((x) => (x.id === item.id ? item : x))
      : [...source, item]).sort(byDate)
    orThrow(saveVar(fromCard, fromYm, next))
    return { ym: fromYm, list: next }
  }
  const target = loadVar(toCard, toYm)
  const next = [...target.filter((x) => x.id !== item.id), item].sort(byDate)
  orThrow(saveVar(toCard, toYm, next))
  if (source.some((x) => x.id === item.id)
    && !saveVar(fromCard, fromYm, source.filter((x) => x.id !== item.id))) {
    saveVar(toCard, toYm, target)
    throw new SaveFailedError()
  }
  return { ym: toYm, list: next }
}

/**
 * 変動費を消す。
 * @returns {{ list: object[], undo: () => object[] }} undo は元に戻して更新後リストを返す
 */
export function removeVarItem({ id, cardId, ym }) {
  const list = loadVar(cardId, ym)
  const before = list.find((x) => x.id === id)
  if (!before) return { list, undo: () => loadVar(cardId, ym) }
  const next = list.filter((x) => x.id !== id)
  orThrow(saveVar(cardId, ym, next))
  return {
    list: next,
    undo: () => {
      const restored = [...loadVar(cardId, ym).filter((x) => x.id !== id), before].sort(byDate)
      orThrow(saveVar(cardId, ym, restored))
      return restored
    },
  }
}

// prefix + YYYY-MM のキーの年月（古い順）。後ろの形まで見ないと、id が
// 別のカードの id で始まるカード（a と a_b）の記録まで拾う
const storedMonths = (prefix) =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length))
    .filter((ym) => /^\d{4}-\d{2}$/.test(ym))
    .sort()

/** そのカードに記録のある請求月（古い順）。消して空になった月は入れない */
export const varMonths = (cardId) =>
  storedMonths(`cc_var_${cardId}_`).filter((ym) => loadVar(cardId, ym).length > 0)

// 締め日を変えたあとの置き場所を組み立てる（書き込みはしない）
function planRebucket(cardId, cutoffDay) {
  const before = new Map(varMonths(cardId).map((ym) => [ym, loadVar(cardId, ym)]))
  const after = new Map([...before.keys()].map((ym) => [ym, []]))
  const arriving = new Map() // 月ごとの、よその月から移ってくる記録
  let moved = 0
  for (const [ym, list] of before) {
    for (const item of list) {
      const toYm = isDateStr(item.date) ? getBillingYmForDate(item.date, cutoffDay) : ym
      after.set(toYm, [...(after.get(toYm) ?? []), item])
      if (toYm === ym) continue
      moved += 1
      arriving.set(toYm, [...(arriving.get(toYm) ?? []), item])
    }
  }
  return { before, after, arriving, moved }
}

/** 締め日を cutoffDay に変えると請求月が変わる記録の件数 */
export const countRebucket = (cardId, cutoffDay) => planRebucket(cardId, cutoffDay).moved

/**
 * 締め日を変えたカードの記録を、新しい締め日での請求月に置き直す。
 * 置き直さないと、同じ日の買い物が変更の前後で別の月に入る。
 *
 * 移動先へ足し終えてから、元の月を減らす。1 つの月ずつ置き換えていくと、
 * 容量不足で止まったときに元へ戻す書き込みも入りきらず、記録が消える。
 *
 * @throws {SaveFailedError} 書けなかった。元のデータは変わっていない
 * @returns {number} 動かした件数
 */
export function rebucketVar(cardId, cutoffDay) {
  const { before, after, arriving, moved } = planRebucket(cardId, cutoffDay)
  if (moved === 0) return 0
  const undo = () => {
    for (const ym of arriving.keys()) {
      if (before.has(ym)) saveVar(cardId, ym, before.get(ym))
      else removeItem(varKey(cardId, ym))
    }
    throw new SaveFailedError()
  }
  for (const [ym, items] of arriving) {
    if (!saveVar(cardId, ym, [...(before.get(ym) ?? []), ...items])) undo()
  }
  for (const [ym, list] of after) {
    if (list.length === (before.get(ym)?.length ?? 0) + (arriving.get(ym)?.length ?? 0)) continue
    // ここからは減らすだけなので容量不足では止まらない。止まっても、記録は
    // 移動先にも入っているので失われない
    if (!saveVar(cardId, ym, list)) throw new SaveFailedError()
  }
  return moved
}

export function loadLimit(cardId) {
  const v = parseFloat(localStorage.getItem(`cc_limit_${cardId}`) || '')
  return isNaN(v) ? '' : String(v)
}
export const saveLimit = (cardId, v) => writeItem(`cc_limit_${cardId}`, String(v))

export const loadBilled = (cardId, ym) => readJson(`cc_billed_${cardId}_${ym}`, [])
export const saveBilled = (cardId, ym, ids) => writeJson(`cc_billed_${cardId}_${ym}`, ids)

const salaryOverrideMonthlyKey = 'cc_salary_override_by_ym'
const salaryOverrideMigratedKey = 'cc_salary_override_migrated_v1'

const loadSalaryOverrideMap = () => readJson(salaryOverrideMonthlyKey, {})
const saveSalaryOverrideMap = (map, opts) => writeJson(salaryOverrideMonthlyKey, map, opts)

// 読むだけの処理から呼ばれる。版数を上げると、開いたタブが毎回作り直しになる
const READ_ONLY = { bump: false, quiet: true }
const markOverrideMigrated = () => writeItem(salaryOverrideMigratedKey, '1', READ_ONLY)

function migrateLegacySalaryOverride(ym) {
  const map = loadSalaryOverrideMap()
  if (localStorage.getItem(salaryOverrideMigratedKey)) return map
  if (map[ym] != null) return map
  const legacy = localStorage.getItem('cc_salary_override')
  if (legacy == null || legacy === '') {
    markOverrideMigrated()
    return map
  }
  const next = { ...map, [ym]: legacy }
  if (saveSalaryOverrideMap(next, READ_ONLY)) markOverrideMigrated()
  return next
}

export function loadSalaryOverride(ym) {
  const map = migrateLegacySalaryOverride(ym)
  const v = parseFloat(map[ym] ?? '')
  return isNaN(v) ? '' : String(v)
}
export function saveSalaryOverride(v, ym) {
  const saved = saveSalaryOverrideMap({ ...loadSalaryOverrideMap(), [ym]: v })
  if (saved) markOverrideMigrated()
  return saved
}

const SUMMARY_FIXED_KEY = 'cc_summary_fixed'

/**
 * カードを通さない固定費（家賃・保険・奨学金など）。
 * 入れていなければ空。以前は開発者の家賃などが既定値として入っていて、
 * 自分の内訳を入れるまで他人の金額で収支が計算されていた。
 */
export const loadSummaryFixed = () => readRows(SUMMARY_FIXED_KEY)
export const saveSummaryFixed = (list) => writeJson(SUMMARY_FIXED_KEY, list)

/** その月に効いているものだけを、その月の金額で返す。月を見せる画面はこれで読む */
export const summaryFixedForYm = (ym) => activeFixed(loadSummaryFixed(), ym)

/**
 * カードを通さない固定費を保存する。item.amount は「viewYm の金額」。
 * 家賃を直しても、前の月の収支は前の家賃のまま残す（過去も直すなら scope: 'all'）。
 *
 * @throws {SaveFailedError} 保存できなかった。元のデータは変わっていない
 * @returns {object[]} 更新後リスト
 */
export function upsertSummaryItem({ item, viewYm, scope = 'from' }) {
  const list = loadSummaryFixed()
  const stored = list.find((x) => x.id === item.id)
  const saved = stored ? mergeFixedEdit(stored, item, viewYm, scope) : tidyFixed(item)
  const next = stored ? list.map((x) => (x.id === item.id ? saved : x)) : [...list, saved]
  orThrow(saveSummaryFixed(next))
  return next
}

/** カードを通さない固定費をやめる。引数と戻り値は endOrRemove を参照 */
export const removeSummaryItem = ({ id, lastYm }) =>
  endOrRemove({ id, lastYm, load: loadSummaryFixed, save: saveSummaryFixed })

/**
 * 前の版では、内訳を一度も入れていないと例の金額が支出に入っていた。空にした
 * だけだと、前から使っている人の支出が黙って減って見える。入れ直してもらうか
 * 「無い」と答えてもらうまで知らせる。
 *
 * 前から使っているかは、起動した時点で記録があるかで決める。あとから見ると、
 * 新しく使い始めた人との区別がつかない。
 */
const SUMMARY_DROPPED_KEY = 'cc_summary_fixed_dropped'

function noteDroppedSummaryFixed() {
  if (localStorage.getItem(SUMMARY_DROPPED_KEY) !== null) return
  const dropped = localStorage.getItem(SUMMARY_FIXED_KEY) === null && CARD_LIST.some((c) => cardHasRecords(c.id))
  writeItem(SUMMARY_DROPPED_KEY, dropped ? '1' : '0', READ_ONLY)
}

export const summaryFixedDropped = () =>
  localStorage.getItem(SUMMARY_DROPPED_KEY) === '1' && localStorage.getItem(SUMMARY_FIXED_KEY) === null

export const dismissSummaryFixedDropped = () => writeItem(SUMMARY_DROPPED_KEY, '0')

/**
 * 週予算（週にいくら使えるか）。
 *
 * 以前は cc_living_unit と life_weekly_budget の 2 キーに分かれていて、
 * 生活費カードと 2 枚合計で別々に編集でき、互いに反映されなかった。
 * 持ち主は 1 つにする。古いキーは初回だけ読んで引き継ぐ。
 */
const LIVING_UNIT_KEY = 'cc_living_unit'
const LEGACY_LIVING_UNIT_KEY = 'life_weekly_budget'

export const DEFAULT_LIVING_UNIT = 10000

export function loadLivingUnit() {
  const read = (k) => parseInt(localStorage.getItem(k) || '', 10)
  const v = read(LIVING_UNIT_KEY)
  if (!isNaN(v)) return v

  // 旧キーしか無い端末を引き継ぐ（一度だけ新しいキーへ写す）
  const legacy = read(LEGACY_LIVING_UNIT_KEY)
  if (!isNaN(legacy)) {
    writeItem(LIVING_UNIT_KEY, String(legacy), { bump: false, quiet: true })
    return legacy
  }
  return DEFAULT_LIVING_UNIT
}

export function saveLivingUnit(v) {
  if (!writeItem(LIVING_UNIT_KEY, String(v))) return false
  // 旧キーを残すと、次の起動で古い値に戻ったように見える端末が出る
  removeItem(LEGACY_LIVING_UNIT_KEY, { bump: false })
  return true
}

// 上書きは家計全体で 1 つ。キーの 'jcb' は昔の名残で、カードの意味は無い。
// 主に使うカードの id をキーに入れると、カードを選び直すたびに前の上書きが
// 読めなくなる（JCB に戻しても戻らない）ので、固定の名前のまま使う
const livingOverrideKey = (ym) => `cc_living_override_jcb_${ym}`

/** その月の生活費予算の手動上書き。無ければ null */
export function loadLivingOverride(ym) {
  const v = parseInt(localStorage.getItem(livingOverrideKey(ym)) || '', 10)
  return isNaN(v) ? null : v
}

/**
 * @param {number|null} v null なら上書きをやめる
 * @returns {boolean} 保存できたか
 */
export function saveLivingOverride(ym, v) {
  if (v != null) return writeItem(livingOverrideKey(ym), String(v))
  removeItem(livingOverrideKey(ym))
  return true
}

const otherIncomeKey = 'cc_other_income_by_ym'
export function loadOtherIncome(ym) {
  const v = parseFloat(readJson(otherIncomeKey, {})[ym] ?? '')
  return isNaN(v) ? '' : String(v)
}
export const saveOtherIncome = (v, ym) =>
  writeJson(otherIncomeKey, { ...readJson(otherIncomeKey, {}), [ym]: v })

export const loadCategoryBudgets = () => readJson('cc_category_budgets', {})
export const saveCategoryBudgets = (map) => writeJson('cc_category_budgets', map)

// ─── 起動時の手当て ─────────────────────────────────────────
// 上の関数を使うので、モジュールの最後に置く

/** 月ごとの控え（請求額・引き落とし済み）を 1 ヶ月先の請求月へずらす */
function shiftOneMonth(prefix) {
  // 新しい月から動かす。古い月からだと、まだ動かしていない次の月に上書きする
  for (const ym of storedMonths(prefix).reverse()) {
    const value = localStorage.getItem(prefix + ym)
    const copy = () => writeItem(prefix + addMonth(ym, 1), value, READ_ONLY)
    const copied = copy()
    removeItem(prefix + ym)
    // 空きが無くて写せなくても、同じ大きさの元を消したあとなら書ける
    if (!copied) copy()
  }
}

/** 固定費の年月（この月だけ・◯月から・前の金額など）を 1 ヶ月先へずらす */
function shiftFixedMonths(cardId) {
  const list = loadFixed(cardId)
  if (list.length && !saveFixed(cardId, list.map((x) => shiftFixed(x, 1)))) throw new SaveFailedError()
}

/**
 * 29〜31 日締めは月によって存在しない日になり、31 日締めはどの日付も前の
 * 請求月に入ってしまう（以前の設定画面で選べた）。月末締めとして扱い直す。
 * 記録が 1 ヶ月先の請求月へ移るので、入れてある請求額と引き落とし済みの印、
 * 固定費の年月（この月だけ・◯月から など）も一緒に動かす（残すと、突合の差が
 * まるごと出る）。
 *
 * 1 枚ずつ、締め日の保存まで済ませる。まとめて最後に保存すると、2 枚目で
 * 止まったときに 1 枚目の控えが起動のたびに 1 ヶ月ずつずれていく。
 */
function normalizeCutoffs() {
  for (const { id } of CARD_LIST.filter((c) => c.cutoffDay >= 29)) {
    try {
      rebucketVar(id, 0)
      shiftFixedMonths(id)
      shiftOneMonth(`cc_statement_${id}_`)
      shiftOneMonth(`cc_billed_${id}_`)
      saveCards(CARD_LIST.map((c) => (c.id === id ? { ...c, cutoffDay: 0 } : c)))
    } catch (e) {
      console.warn('締め日の読み替えに失敗しました', e)
    }
  }
}

/**
 * 家計タブの見出しを請求月に合わせたことの知らせ。前の版では「12月」の画面に 1 つ前の
 * 請求月（11 月）の中身が出ていた。値は動かしていないので、前に入れた手取りは 1 つ前の
 * 月に出る。知らせないと、消えたと思って入れ直してしまう。
 *
 * 印が無いのに入力があれば、前の版から上げた端末（新しく使い始めた端末は、何も入れない
 * うちに '0' が付く）。上げた月を持つのは、いつ開いても、最後に見ていた月で説明するため。
 */
const MONTH_LABEL_NOTE_KEY = 'cc_month_label_note'
const MONTHLY_INPUT_KEYS = [salaryOverrideMonthlyKey, otherIncomeKey, 'salary_simulation_monthly']

function noteMonthLabelChange() {
  if (localStorage.getItem(MONTH_LABEL_NOTE_KEY) !== null) return
  const used = MONTHLY_INPUT_KEYS.some((k) => localStorage.getItem(k)) || CARD_LIST.some((c) => cardHasRecords(c.id))
  writeItem(MONTH_LABEL_NOTE_KEY, used ? ymOfDate() : '0', READ_ONLY)
}

/** 前の版から上げた月（YYYY-MM）。知らせるものが無ければ null */
export function monthLabelNoteYm() {
  const v = localStorage.getItem(MONTH_LABEL_NOTE_KEY)
  return !v || v === '0' ? null : v
}
export const dismissMonthLabelNote = () => writeItem(MONTH_LABEL_NOTE_KEY, '0')

/**
 * 日付と請求月がずれたままの記録を、正しい請求月へ置き直す（最初の 1 回だけ）。
 *
 * 以前は日付だけを直しても請求月が変わらず、2 ヶ月以上ずれた記録は支出一覧の
 * どの月を開いても出てこなかった。
 */
const VAR_PLACED_KEY = 'cc_var_placed_v1'

function placeVarByDate() {
  if (localStorage.getItem(VAR_PLACED_KEY) !== null) return 0
  try {
    const moved = CARD_LIST.reduce((n, c) => n + rebucketVar(c.id, c.cutoffDay), 0)
    writeItem(VAR_PLACED_KEY, '1', READ_ONLY)
    return moved
  } catch (e) {
    console.warn('記録の置き直しに失敗しました', e)
    return 0
  }
}

noteDroppedSummaryFixed()
noteMonthLabelChange()
normalizeCutoffs()

/** この起動で請求月を直した記録の件数。黙って合計が変わらないよう、画面で知らせる */
export const placedAtStartup = placeVarByDate()

// 別のタブで支払い元や記録を変えたら、このタブの読み込み済みの値も合わせる。
// 締め日が古いままだと、入れた支出が違う請求月に入る
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    // ここでは保存しない（loadCards は、一覧が無ければ既定を書き込む）。復元の途中は
    // 一瞬だけ一覧が無くなるので、書くと復元した一覧を既定で上書きしてしまう
    const cards = e.key === null || e.key === CARDS_KEY ? readCards() : null
    if (cards) applyCards(inDefaultOrder(cards))
    bumpDataVersion()
  })
}
