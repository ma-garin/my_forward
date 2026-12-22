import { CARDS, CARD_LIST } from './ccStorage'
import { normalizeText } from './parseCardNotification'

/**
 * 振替（お金の置き換え）かどうか。
 *
 * 交通系 IC や電子マネーへのチャージは、家計の外にお金が出ていない。
 * 財布からカードへ移しただけで、使われるのはその後。
 *
 * チャージをカードで払うと、カード側に支出として記録される。そこへ Suica の
 * 利用履歴も取り込むと、同じお金を 2 回数える。だからチャージ側を振替として
 * 合計から外す。
 *
 * 現金でチャージした場合はどこにも記録が無いので、Suica の利用がそのまま
 * 家計の支出になる（こちらは二重にならない）。
 */

// 「チャージ」のうち、お金を移すことではない語を除く（燃油サーチャージ・
// 席料のテーブルチャージ・EV やスマホの充電などは、ふつうの支出）
const NOT_MONEY = [
  'サー', 'テーブル', 'カバー', 'サービス', 'シート', 'ミュージック', 'ノー',
  '(?<![a-z])ev', '電気自動車', '充電', '急速', 'クイック', 'ワイヤレス', 'バッテリー', 'スマホ',
  'エネルギー', 'エナジー', 'ビタミン', '水分',
].join('|')
const ANY_CHARGE = 'チャージ(?!ャ|スポット)'
const CHARGE = new RegExp(`(?<!(?:${NOT_MONEY})[\\s・-]*)${ANY_CHARGE}`, 'i')

// サービスの名前に添えられるだけで、買ったものを表さない語（「/NFC」「/iD」は
// カード会社の通知が利用先の後ろに付ける、払い方の印）
const PLAIN = /モバイル|mobile|apple ?pay|google ?pay|jr ?(?:東日本|east)|東日本旅客鉄道|携帯決済|カード|クレジット|アプリ|入金|利用|\/(?:nfc|id)\b|[\s\d()・:/.,-]+/gi

/**
 * 振替と見る文面と、そのチャージ先。判定はすべてこの配列から行う
 * （振替かどうかと、どこへ移したかを別の表で持つと片方だけ直る）。
 *
 *   target   チャージ先の支払い元の id（CARDS に無ければ名前で探す）
 *   transit  交通系。使った分は交通費になる
 *   payment  その名前で払う買い物もある。名前だけでは振替と言えない
 */
const TRANSFER_PATTERNS = [
  { re: /suica|スイカチャージ/i, target: 'suica',  transit: true },
  { re: /pasmo|パスモ/i,         target: 'pasmo',  transit: true },
  { re: /icoca|イコカ/i,         target: 'icoca',  transit: true },
  { re: /楽天edy/i,              target: 'edy' },
  { re: /nanaco/i,               target: 'nanaco' },
  { re: /waon/i,                 target: 'waon' },
  { re: /paypay|ペイペイ/i,      target: 'paypay', payment: true },
  // 相手の書かれていないチャージ。振替だが、どこへ移したかは分からない
  { re: CHARGE,                  target: null },
]

const joined = (texts) => normalizeText(texts.filter(Boolean).join(' '))

/**
 * 支払先・品名から振替らしさを見る。
 * 「チャージ」と書いてあるか、チャージ先の名前だけのとき（「モバイルSuica」）に
 * 振替と見る。名前のほかに何か書いてあれば（「Suicaのペンギングッズ」）買い物。
 * チャージ先の名前と並んでいれば、何のチャージかで迷わない（「Suica クイックチャージ」）。
 * 外したときは画面で直せる。
 */
export function looksLikeTransfer(...texts) {
  return CHARGE.test(joined(texts)) || texts.some((t) => {
    const text = joined([t])
    return TRANSFER_PATTERNS.some(({ re, target, payment }) => target && !payment && re.test(text)
      && (new RegExp(ANY_CHARGE).test(text) || text.replace(re, '').replace(PLAIN, '') === ''))
  })
}

// 自分で足した支払い元は id が決まっていないので、名前でも探す
const cardOf = ({ re, target }) => {
  if (!target) return null
  if (CARDS[target]) return target
  return CARD_LIST.find((c) => c.noBilling && re.test(joined([c.shortName, c.name])))?.id ?? null
}

/** 振替の支払先・品名から、チャージ先の支払い元を決める。分からなければ null */
export function transferTargetCard(...texts) {
  const text = joined(texts)
  const hit = TRANSFER_PATTERNS.find(({ re, target }) => target && re.test(text))
  return hit ? cardOf(hit) : null
}

const patternFor = (cardId) =>
  TRANSFER_PATTERNS.find((p) => p.target && cardOf(p) === cardId)

/** チャージして使う支払い元か（クレジットカードと現金は対象外） */
export const isChargeTarget = (cardId) =>
  Boolean(CARDS[cardId]?.noBilling && patternFor(cardId))

/** 交通系 IC か */
export const isTransitCard = (cardId) => Boolean(patternFor(cardId)?.transit)
