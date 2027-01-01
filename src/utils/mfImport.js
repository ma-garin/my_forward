import {
  CARD_LIST, billingYmForCard, fixedForYm, getBillingYmForDate, loadOtherIncome, loadSalaryOverride, loadVar,
  primaryCutoffDay, saveCards, saveOtherIncome, saveSalaryOverride, saveVar, summaryFixedForYm, varMonths,
} from './ccStorage'
import { getSalaryBonusTakeHome, loadCategories, newId, saveCategories } from './finance'
import { payeeKey } from './payeeMemory'
import { SaveFailedError, readJson, removeItem, writeItem, writeJson } from './storage'

/**
 * マネーフォワード ME の明細を、このアプリの記録に移す。
 *
 * いちばん避けたいのは同じお金を 2 回数えること。次の 4 つは取り込まない。
 *   ・マネーフォワードで計算対象外・振替の明細（カードの引き落としなど）
 *   ・取り込み済みの明細（変動費の mfId で見分ける）
 *   ・このアプリに同じ支払い元・同じ金額・前後 3 日以内の記録がある明細
 *   ・このアプリに固定費として登録がある明細（固定費は登録だけで毎月の合計に入る）
 */

export const SKIP = 'skip'
export const NEW = 'new'

const INCOME_KEY = 'cc_mf_income'
const NEAR_DAYS = 3
const NEW_SOURCE_COLOR = '#455a64'

// ─── 初期値の推定 ───────────────────────────────────────

const SOURCE_HINTS = [
  [/PAYPAY(?!銀行|カード|証券)/, 'paypay'],
  [/SUICA/, 'suica'],
  [/^(なし|現金|財布)/, 'cash'],
  [/JCB/, 'jcb'],
  [/三井住友カード|VPASS|VISA/, 'smbc'],
]

/** 保有金融機関から支払い元を推定する。銀行口座など、当たらないものは新しく作る */
export function guessSource(source) {
  const key = source.normalize('NFKC').toUpperCase().replace(/\s/g, '')
  const exact = CARD_LIST.find((c) => payeeKey(c.name) === payeeKey(source))
  if (exact) return exact.id
  const id = SOURCE_HINTS.find(([re]) => re.test(key))?.[1]
  return CARD_LIST.some((c) => c.id === id) ? id : NEW
}

// 大項目 → このアプリのカテゴリ。先に書いたものから、登録のあるものを使う
const CATEGORY_HINTS = {
  食費: ['食費'], 日用品: ['日用品'], 交通費: ['交通費'], 通信費: ['通信費'],
  '水道・光熱費': ['水道光熱費'], '健康・医療': ['医療', '医療費'], 交際費: ['交際費'],
  '趣味・娯楽': ['遊興費'], '教養・教育': ['学習'], '衣服・美容': ['衣類'],
  その他: ['その他'], 未分類: ['その他'],
}

/** カテゴリの対応を決める単位。衣服・美容だけは美容院などを分ける */
export const categoryKey = (r) =>
  (r.major === '衣服・美容' && /美容|化粧/.test(r.minor) ? '衣服・美容（美容）' : r.major)

/** 対応するカテゴリが無ければ、大項目の名前のまま足す */
export function guessCategory(key, categories = loadCategories()) {
  const hints = key === '衣服・美容（美容）' ? ['美容'] : CATEGORY_HINTS[key] ?? []
  return [key, ...hints].find((c) => categories.includes(c)) ?? hints[0] ?? key
}

// ─── 見分け ─────────────────────────────────────────────

const isIncome = (r) => r.major === '収入' || (r.major === '未分類' && r.amount > 0)
const isCounted = (r) => r.counted && !r.transfer
const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
const houseYm = (date) => getBillingYmForDate(date, primaryCutoffDay())

const sameName = (a, b) => {
  const [x, y] = [payeeKey(a), payeeKey(b)]
  return Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x))
}
const namesMatch = (fixed, r) =>
  [fixed.name, fixed.payee, fixed.label].some((n) => n && [r.content, r.memo].some((c) => c && sameName(n, c)))

/** その明細の月に効いている固定費。同じ月の 1 件は 1 回しか当てない */
function fixedCandidates(r) {
  const cards = CARD_LIST.flatMap((c) => {
    const ym = billingYmForCard(r.date, c.id)
    return fixedForYm(c.id, ym).map((item) => ({ item, cardId: c.id, slot: `${c.id}|${ym}|${item.id}` }))
  })
  const ym = houseYm(r.date)
  return [...cards, ...summaryFixedForYm(ym).map((item) => ({ item, cardId: null, slot: `house|${ym}|${item.id}` }))]
}

function matchFixed(r, cardId, used, exact) {
  const spend = -r.amount
  return fixedCandidates(r).find(({ item, cardId: on, slot }) => {
    if (used.has(slot) || !(item.amount > 0)) return false
    if (exact) {
      if (item.amount !== spend) return false
      if (namesMatch(item, r)) return true
      // 名前が違っても、同じ支払い元の同じ金額なら固定費とみなす。カードを通さない固定費
      // （家賃など）は、カードの明細には当てない
      const card = CARD_LIST.find((c) => c.id === cardId)
      return on === null ? !card || card.noBilling === true : on === cardId
    }
    // 電気代のように毎月変わるものは、名前が合えば金額の差を 5 割まで見込む
    return namesMatch(item, r) && spend >= item.amount * 0.5 && spend <= item.amount * 1.5
  })
}

/**
 * 明細を 1 件ずつ見分ける。書き込みはしない。
 * @param {object[]} rows mergeMfRows の結果
 * @param {{ sources: Record<string, string> }} opts 保有金融機関 → 支払い元の id / NEW / SKIP
 * @returns {object[]} kind を足した明細。kind は
 *   'out'（対象外・振替）| 'income' | 'skip' | 'done' | 'dup' | 'fixed' | 'add'
 */
export function classify(rows, { sources }) {
  const stored = CARD_LIST.flatMap((c) =>
    varMonths(c.id).flatMap((ym) => loadVar(c.id, ym).map((item) => ({ cardId: c.id, item }))))
  const doneIds = new Set(stored.map((x) => x.item.mfId).filter(Boolean))
  const free = new Set(stored.filter((x) => !x.item.mfId && !x.item.transfer))

  const out = rows.map((r) => {
    if (!isCounted(r)) return { ...r, kind: 'out' }
    if (isIncome(r)) return { ...r, kind: 'income' }
    if (doneIds.has(r.id)) return { ...r, kind: 'done' }
    const cardId = sources[r.source]
    if (!cardId || cardId === SKIP) return { ...r, kind: 'skip' }
    const hit = [...free].filter((x) => x.cardId === cardId
      && (x.item.sign === 1 ? x.item.amount : -x.item.amount) === r.amount
      && x.item.date && dayGap(x.item.date, r.date) <= NEAR_DAYS)
      .sort((a, b) => dayGap(a.item.date, r.date) - dayGap(b.item.date, r.date))[0]
    if (hit) { free.delete(hit); return { ...r, kind: 'dup', match: hit.item.payee || hit.item.name } }
    return { ...r, kind: 'add' }
  })

  // 金額まで同じものを先に当てる。名前だけの一致に先に使うと、本来の明細が残って二重になる
  const used = new Set()
  for (const exact of [true, false]) {
    out.forEach((r) => {
      if (r.kind !== 'add' || r.amount >= 0) return
      const hit = matchFixed(r, sources[r.source], used, exact)
      if (!hit) return
      used.add(hit.slot)
      r.kind = 'fixed'
      r.match = hit.item.name || hit.item.label
    })
  }
  return out
}

/** このアプリで付けた記録（取り込んだもの以外）がある暦月 */
export function monthsWithRecords() {
  return new Set(CARD_LIST.flatMap((c) =>
    varMonths(c.id).flatMap((ym) => loadVar(c.id, ym).filter((x) => !x.mfId && x.date).map((x) => x.date.slice(0, 7)))))
}

const KINDS = ['add', 'fixed', 'dup', 'done', 'skip']

/**
 * 暦月ごとの集計。total はマネーフォワードの支出の合計で、
 * 必ず add + fixed + dup + done + skip に等しい（forced は add に数える）
 */
export function summarize(classified, forced = new Set()) {
  const months = new Map()
  for (const r of classified) {
    const ym = r.date.slice(0, 7)
    const m = months.get(ym) ?? {
      ym, total: 0, count: 0, income: 0, out: 0, ...Object.fromEntries(KINDS.map((k) => [k, 0])),
    }
    months.set(ym, m)
    if (r.kind === 'out') m.out += 1
    else if (r.kind === 'income') m.income += r.amount
    else {
      const kind = forced.has(r.id) ? 'add' : r.kind
      m[kind] -= r.amount
      m.total -= r.amount
      if (kind === 'add') m.count += 1
    }
  }
  return [...months.values()].sort((a, b) => b.ym.localeCompare(a.ym))
}

// ─── 収入 ───────────────────────────────────────────────

const isBonus = (r) => /賞与|ボーナス/.test(`${r.content}${r.minor}${r.memo}`)
const slotOf = (r) => (r.minor === '給与' && !isBonus(r) ? 'salary' : 'other')
const INCOME = {
  salary: { load: loadSalaryOverride, save: saveSalaryOverride },
  other: { load: loadOtherIncome, save: saveOtherIncome },
}
const sum = (ids) => Object.values(ids).reduce((s, n) => s + n, 0)

/**
 * 収入を家計の月（主に使うカードの請求月）ごとにまとめる。
 *
 * 前に取り込んだ明細は cc_mf_income に持ち、続きの月を足したときは合計し直す。
 * 利用者が自分で入れた額は書き換えない（kept: true で知らせるだけ）。
 */
export function planIncome(classified) {
  const stored = readJson(INCOME_KEY, {})
  const plan = new Map()
  for (const r of classified.filter((x) => x.kind === 'income')) {
    const ym = houseYm(r.date)
    const slot = slotOf(r)
    const key = `${ym}|${slot}`
    const before = stored[ym]?.[slot] ?? {}
    const p = plan.get(key) ?? { ym, slot, before, ids: { ...before }, bonusKnown: false }
    plan.set(key, p)
    // 給与タブに賞与の手取りがある月は、そちらが収入に入っている
    if (isBonus(r) && getSalaryBonusTakeHome(ym) > 0) p.bonusKnown = true
    else p.ids[r.id] = r.amount
  }
  return [...plan.values()].map((p) => {
    const now = INCOME[p.slot].load(p.ym)
    const ours = Object.keys(p.before).length > 0 && Number(now) === sum(p.before)
    return { ...p, amount: sum(p.ids), current: now, kept: now !== '' && !ours }
  }).sort((a, b) => b.ym.localeCompare(a.ym) || b.slot.localeCompare(a.slot))
}

// ─── 取り込み ───────────────────────────────────────────

/**
 * 取り込む。途中で書けなければ全部元に戻す。
 * @param {{ classified: object[], months: Set<string>, sources: object, categories: object, forced?: Set<string> }} plan
 *   months は取り込む暦月、forced は重複とみなしたが取り込む明細の id
 * @returns {{ count: number, amount: number, incomes: number, undo: () => void }}
 * @throws {SaveFailedError}
 */
export function applyImport({ classified, months, sources, categories, forced = new Set() }) {
  const before = new Map()
  const cardsBefore = [...CARD_LIST]
  const keep = (k) => { if (!before.has(k)) before.set(k, localStorage.getItem(k)) }
  const undo = () => {
    // 消すほうを先にする（容量が足りなくて止まったときでも、元の値を書き戻せる）
    for (const [k, value] of before) if (value === null) removeItem(k)
    for (const [k, value] of before) if (value !== null) writeItem(k, value)
    if (cardsBefore.length !== CARD_LIST.length) saveCards(cardsBefore)
  }
  const must = (ok) => { if (!ok) throw new SaveFailedError() }

  const picked = classified.filter((r) => months.has(r.date.slice(0, 7)))
  const adds = picked.filter((r) => r.kind === 'add' || forced.has(r.id))
  const incomes = planIncome(picked).filter((p) => !p.kept && Object.keys(p.ids).length > 0)

  try {
    const cardOf = { ...sources }
    const fresh = [...new Set(adds.map((r) => r.source))].filter((s) => sources[s] === NEW).map((source) => {
      const card = {
        id: newId() + Object.keys(cardOf).indexOf(source), name: source, shortName: source.slice(0, 8),
        cutoffDay: 0, paymentDay: 0, color: NEW_SOURCE_COLOR, noBilling: true,
      }
      cardOf[source] = card.id
      return card
    })
    if (fresh.length) must(saveCards([...CARD_LIST, ...fresh]))

    const known = loadCategories()
    const added = [...new Set(adds.map((r) => categories[categoryKey(r)]))].filter((c) => !known.includes(c))
    if (added.length) {
      keep('cc_categories')
      const at = known.includes('その他') ? known.indexOf('その他') : known.length
      must(saveCategories([...known.slice(0, at), ...added, ...known.slice(at)]))
    }

    const lists = new Map()
    adds.forEach((r, i) => {
      const cardId = cardOf[r.source]
      const ym = billingYmForCard(r.date, cardId)
      const key = `${cardId}|${ym}`
      const list = lists.get(key) ?? { cardId, ym, items: [] }
      lists.set(key, list)
      list.items.push({
        id: `${newId()}${i}`,
        name: r.memo || (r.minor && r.minor !== '未分類' ? r.minor : r.content),
        payee: r.content,
        amount: Math.abs(r.amount),
        category: categories[categoryKey(r)],
        spendType: '消費',
        date: r.date,
        ...(r.amount > 0 && { sign: 1 }),
        mfId: r.id,
      })
    })
    for (const { cardId, ym, items } of lists.values()) {
      keep(`cc_var_${cardId}_${ym}`)
      must(saveVar(cardId, ym, [...loadVar(cardId, ym), ...items]))
    }

    if (incomes.length) {
      ['cc_salary_override_by_ym', 'cc_salary_override_migrated_v1', 'cc_other_income_by_ym', INCOME_KEY].forEach(keep)
      const stored = { ...readJson(INCOME_KEY, {}) }
      for (const p of incomes) {
        must(INCOME[p.slot].save(String(p.amount), p.ym))
        stored[p.ym] = { ...stored[p.ym], [p.slot]: p.ids }
      }
      must(writeJson(INCOME_KEY, stored))
    }
  } catch (e) {
    undo()
    throw e
  }
  return { count: adds.length, amount: -adds.reduce((s, r) => s + r.amount, 0), incomes: incomes.length, undo }
}
