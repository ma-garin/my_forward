import { CARD_LIST, billingYmForCard, loadVar, removeVarItem, upsertVarItem } from './ccStorage'
import { findDuplicate } from './duplicates'
import { defaultExpenseCategory, loadCategories, newId } from './finance'
import { parseCardNotification } from './parseCardNotification'
import { suggestFromPayee } from './payeeMemory'
import { SaveFailedError, readJson, writeJson } from './storage'
import { looksLikeTransfer } from './transfer'

/**
 * カード利用通知から作った「未確定の支出」の置き場。
 *
 * 通知は勝手に届くので、そのまま家計に入れると身に覚えのない行が増える。
 * いったんここに溜めて、承認したものだけ変動費へ移す。
 *
 * 同じ買い物で複数のアプリが通知する（Vpass と Google ウォレットが両方鳴る、
 * タッチ決済で二重に来る）ため、取り込みでは必ず重複を潰す。
 */

const KEY_PENDING = 'cc_inbox'
const KEY_HANDLED = 'cc_inbox_handled'

// 同じ支払い元・同じ金額で、この時間内に届いたものは同じ買い物とみなす。
// 通知アプリごとに数分ずれるので、分単位ではなく余裕を持たせる。
const NEAR_MS = 15 * 60 * 1000

// 承認・無視の記録。増え続けると重複判定が重くなるので上限を切る
const MAX_HANDLED = 400

/** 同じ買い物か（支払い元・金額が同じで、時刻が近い） */
export const isSamePurchase = (a, b) =>
  a.cardId === b.cardId && a.amount === b.amount && Math.abs(a.at - b.at) <= NEAR_MS

/**
 * 元の通知の鍵。端末側も送り主と投稿時刻で同じ通知かを見分けている。
 * 支払い元は設定しだいで読み方が変わるが、鍵は変わらない。
 */
const noticeKey = (r) => (r.packageName && r.postTime ? `${r.packageName}|${r.postTime}` : null)

const hasKey = (x, key) => key !== null && !!x.keys?.includes(key)

/** まとめた通知の鍵を足す。足したら true（鍵を持たない頃の記録にもここで付く） */
function addKey(x, key) {
  if (key === null || hasKey(x, key)) return false
  x.keys = [...(x.keys ?? []), key]
  return true
}

export const loadInbox = () => readJson(KEY_PENDING, [])
const loadHandled = () => readJson(KEY_HANDLED, [])

const saveInbox = (list) => writeJson(KEY_PENDING, list)
// 画面には出ない控え。版数を上げるのは受信箱の側だけでよい
const saveHandled = (list) => writeJson(KEY_HANDLED, list.slice(0, MAX_HANDLED), { bump: false })

// 記録は最大 300 件あり、アプリに戻るたびに同じものを読み直す。中身が同じ記録は
// 前回の結果を使う。支払い元の設定を変えると読み取り結果も変わるので作り直す
let parsed = new Map()
let parsedWith = ''

function parseAll(records) {
  const cards = JSON.stringify(CARD_LIST)
  const known = cards === parsedWith ? parsed : new Map()
  const next = new Map()
  const drafts = records.map((r) => {
    const json = JSON.stringify(r)
    const draft = known.has(json) ? known.get(json) : parseCardNotification(r)
    next.set(json, draft)
    return draft && { draft, key: noticeKey(r) }
  })
  parsed = next // 記録から消えたぶんは一緒に捨てる
  parsedWith = cards
  return drafts.filter(Boolean)
}

/**
 * 通知の記録から下書きを作って受信箱に足す。
 * すでに受信箱にあるもの・一度さばいたものは足さない（開くたびに増えない）。
 *
 * 何も変わらなければ保存しない。保存すると版数が上がり、アプリに戻るたびに
 * 全部のタブが作り直される。
 *
 * @param {object[]} records ネイティブから読んだ通知（新しい順）
 * @returns {{ added: number, changed: boolean, inbox: object[] }}
 */
export function ingestNotifications(records) {
  const inbox = loadInbox()
  const handled = loadHandled()
  const added = []
  let filled = false
  let handledKeyed = false

  // 古い順に見る。同じ買い物なら先に届いた通知（＝情報が多い Vpass）を残したいが、
  // 順序に依存しないよう、後から来た店名付きで補完する
  for (const { draft: d, key } of parseAll(records).reverse()) {
    let dup = [...inbox, ...added].find((x) => hasKey(x, key))
    if (!dup) {
      const done = handled.find((h) => hasKey(h, key)) ?? handled.find((h) => isSamePurchase(h, d))
      if (done) {
        // 鍵も控える。控えないと、支払い元の読み方が変わったときにこの通知だけ復活する
        if (addKey(done, key)) handledKeyed = true
        continue
      }
      dup = [...inbox, ...added].find((x) => isSamePurchase(x, d))
    }
    if (!dup) {
      const draft = { id: newId(), ...d }
      addKey(draft, key)
      added.push(draft)
      continue
    }
    if (addKey(dup, key)) filled = true
    // カードの設定を変えて読み方が変わった。まとめた通知どうしで食い違うと
    // 読むたびに入れ替わるので、最初の通知だけに従う
    if (dup.cardId !== d.cardId && key !== null && dup.keys[0] === key) {
      dup.cardId = d.cardId
      filled = true
    }
    // 片方にしか無い情報で埋める。
    // ・店名 … Google ウォレットは利用先を持たない
    // ・日時 … 文面から読めたほうが取引の時刻。読めなかった側は通知が届いた
    //          時刻なので、日をまたぐと日付（＝請求月）までずれる
    if (!dup.payee && d.payee) {
      dup.payee = d.payee
      filled = true
    }
    if (!dup.atFromText && d.atFromText) {
      Object.assign(dup, { at: d.at, date: d.date, atFromText: true })
      filled = true
    }
  }

  const changed = added.length > 0 || filled
  if (changed) saveInbox([...added, ...inbox])
  if (handledKeyed) saveHandled(handled)
  return { added: added.length, changed, inbox: changed ? loadInbox() : inbox }
}

/**
 * 下書きを受信箱から外し、さばいた記録を残す（承認・無視の共通処理）。
 * 両方書けたときだけ成立させる。片方だけだと、外したのに次の取り込みで復活する。
 * @throws {SaveFailedError}
 */
function settle(draft) {
  const inbox = loadInbox()
  if (!saveInbox(inbox.filter((x) => x.id !== draft.id))) throw new SaveFailedError()
  const { cardId, amount, at, keys } = draft
  if (!saveHandled([{ cardId, amount, at, keys }, ...loadHandled()])) {
    saveInbox(inbox)
    throw new SaveFailedError()
  }
}

/**
 * 無視する。同じ通知が再び届いても復活しない。
 * @throws {SaveFailedError}
 * @returns {{ undo: () => void }} undo は下書きを元の位置に戻し、さばいた記録も消す
 */
export function dismissDraft(id) {
  const index = loadInbox().findIndex((x) => x.id === id)
  if (index < 0) return { undo: () => {} }
  const draft = loadInbox()[index]
  settle(draft)
  return {
    undo: () => {
      const rest = loadInbox().filter((x) => x.id !== id)
      if (!saveInbox([...rest.slice(0, index), draft, ...rest.slice(index)])) throw new SaveFailedError()
      const handled = loadHandled()
      const at = handled.findIndex((h) =>
        h.cardId === draft.cardId && h.amount === draft.amount && h.at === draft.at)
      if (at >= 0) saveHandled(handled.filter((_, i) => i !== at))
    },
  }
}

/**
 * 下書きの初期値。前に同じ支払先で登録した内容があればそれ、無ければ既定。
 * 確認ダイアログと acceptDraft が別々に決めると、同じ通知でも開き方で分類が変わる。
 *
 * @returns {{ name: string, category: string, spendType: string, transfer: boolean, recalled: boolean }}
 */
export function draftDefaults(draft, categories = loadCategories()) {
  const past = suggestFromPayee(draft.payee)
  const recalled = categories.includes(past?.category)
  return {
    // 項目名を省いた記録にはカテゴリ名が入っている。引き継ぐと、分類を変えても名前が残る
    name: past && past.name !== past.category ? past.name : '',
    category: recalled ? past.category : defaultExpenseCategory(categories),
    spendType: past?.spendType || '消費',
    transfer: looksLikeTransfer(draft.payee),
    recalled,
  }
}

/**
 * 下書きを変動費として登録する。
 *
 * 変動費に書けてから下書きを消す。先に消すと、容量不足で書けなかったときに
 * 支出がどこにも残らない。
 *
 * @param {string} id 受信箱の下書き ID
 * @param {object} overrides 画面で直した内容（カテゴリ・品名など）
 * @throws {SaveFailedError} 保存できなかった。下書きは残っている
 * @returns {{ item: object, cardId: string, ym: string, duplicate: object|null }|null}
 *   duplicate は同じ日・同じ金額・同じ支払い元の既存の記録（登録は止めない）
 */
export function acceptDraft(id, overrides = {}) {
  const draft = loadInbox().find((x) => x.id === id)
  if (!draft) return null

  const defaults = draftDefaults(draft)
  const payee = overrides.payee ?? draft.payee ?? ''
  const name  = overrides.name  ?? (defaults.name || payee)
  // Suica などへのチャージは家計の外に出ていない。支出として数えると、
  // チャージ元と使った先で 2 回数えることになる。画面で決めたならそれに従う
  const transfer = 'transfer' in overrides ? overrides.transfer : looksLikeTransfer(payee, name)
  const item = {
    id: newId(),
    name,
    payee,
    amount: overrides.amount ?? draft.amount,
    category: overrides.category ?? defaults.category,
    spendType: overrides.spendType ?? defaults.spendType,
    date: overrides.date || draft.date,
    ...(overrides.sign === 1 ? { sign: 1 } : {}),
    ...(transfer ? { transfer: true } : {}),
  }
  const cardId = overrides.cardId ?? draft.cardId
  const fromYm = billingYmForCard(item.date, cardId)
  const duplicate = findDuplicate(item, loadVar(cardId, fromYm))

  const { ym } = upsertVarItem({ item, fromCard: cardId, fromYm })
  try {
    settle(draft)
  } catch (e) {
    // 下書きが残ったまま支出だけ増えると、もう一度登録して二重になる
    removeVarItem({ id: item.id, cardId, ym })
    throw e
  }
  return { item, cardId, ym, duplicate }
}
