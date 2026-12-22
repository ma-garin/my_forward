import { CARD_LIST, getDataVersion, loadVar, varMonths } from './ccStorage'
import { addMonth, ymOfDate } from './date'

/**
 * 過去に登録した支出から、支払先・項目名・分類を思い出す。
 *
 * 出どころは登録済みの変動費そのもの（cc_var_*）。以前は入力のたびに
 * cc_payee_meta へ「前回選んだ分類」を書き写していたが、同じ事実が実データと
 * 控えの2箇所にあり、片方（手動入力の画面）でしか読んでいなかった。
 * 通知から登録する画面には何も引き継がれず、毎回入れ直しになっていた。
 *
 * 突き合わせは表記を均してから行う。通知の利用先は半角カナや全角英数で
 * 届くので（ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ / ＡＭＡＺＯＮ）、手で入れた表記とそのままでは当たらない。
 */

// 見にいく範囲。年1回しか出てこない支払先まで拾える長さにする
const MONTHS = 12

/**
 * 突き合わせ用のキー。NFKC で半角カナ・全角英数を均し、大小文字と
 * 区切り記号の違いを落とす。長音（ー）は語の一部なので残す。
 */
export function payeeKey(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s/g, '')
    .replace(/[-_/\\.,'"`|+*#:;!?()[\]{}<>~^&@¥$%、。「」『』【】〔〕]/g, '')
}

let cache = null
let cacheVersion = -1

// 支払先・項目名ごとに、いちばん新しい 1 件を残す。並びは古い順
// （入れ直して後ろへ送るので、いちばん最後が最近使ったもの）。
// 同じ日の記録は後から入れたほうを新しいとみなす
function index() {
  if (cache && cacheVersion === getDataVersion()) return cache

  // 締め日はカードごとに違うので、請求月ではなく今日の年月から数える。
  // 先の月ぶんが先に貯まる月末締めのカードも落とさない
  const from = addMonth(ymOfDate(), -MONTHS)
  const rows = CARD_LIST
    .flatMap((card) => varMonths(card.id).filter((ym) => ym >= from).flatMap((ym) => loadVar(card.id, ym)))
    .map((x) => ({
      payee: x.payee ?? '',
      name: x.name ?? '',
      category: x.category ?? '',
      spendType: x.spendType ?? '',
      date: x.date ?? '',
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  const payees = new Map()
  const names = new Map()
  const put = (map, key, row) => {
    if (!key) return
    map.delete(key)
    map.set(key, row)
  }
  for (const row of rows) {
    put(payees, payeeKey(row.payee), row)
    // 項目名を省いた記録にはカテゴリ名が入っている。候補に出しても意味が無い
    if (row.name !== row.category) put(names, row.name.trim(), row)
  }

  cache = { payees, names }
  cacheVersion = getDataVersion()
  return cache
}

/** 支払先の候補。最近使った順 */
export const recentPayees = () => [...index().payees.values()].reverse().map((x) => x.payee)

/** 項目名の候補。最近使った順 */
export const recentNames = () => [...index().names.keys()].reverse()

/**
 * 支払先から、前に同じ相手で登録した内容を返す。無ければ null。
 *
 * 完全一致（表記を均したうえで）が無いときは、片方がもう片方を含む
 * いちばん長いものを採る。店舗名が付く場合に当てるため
 * （「ローソン渋谷店」→「ローソン」）。2文字以下では見にいかない
 * （短い語はどこにでも含まれてしまう）。
 */
export function suggestFromPayee(raw) {
  const key = payeeKey(raw)
  if (!key) return null

  const map = index().payees
  const hit = map.get(key)
  if (hit) return hit

  if (key.length <= 2) return null
  let best = null
  let bestLen = 0
  for (const [k, v] of map) {
    if (k.length <= 2) continue
    if (!k.includes(key) && !key.includes(k)) continue
    if (k.length >= bestLen) { best = v; bestLen = k.length }
  }
  return best
}
