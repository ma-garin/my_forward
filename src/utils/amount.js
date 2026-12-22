/**
 * 金額の文字列と電卓。
 *
 * 電卓の途中の式（`1000+500`）は、入力中の値そのものに入れて持つ。以前は
 * 電卓の内側に「前の数と演算子」を別に持っていたので、計算し終える前に
 * 外側の「保存」を押すと、最後に打った 500 だけが保存されていた。
 * 値が 1 つなら、どのボタンから読んでも parseAmount が計算し終えた額を返す。
 *
 * 引き算の記号は U+2212（−）。数の頭に付くマイナス（-）とは別の文字。
 */

const MAX_DIGITS = 10

// 計算した結果も、打てる桁に収める。超えると指数表記（9.9e+29）の文字列になり、
// 先頭の 9 だけが金額として読まれていた
const fits = (n) => String(Math.abs(n)).length <= MAX_DIGITS

function apply(a, b, op) {
  switch (op) {
    case '+': return a + b
    case '−': return a - b
    case '×': return a * b
    default:  return b !== 0 ? Math.floor(a / b) : a
  }
}

/** 打った順に左から計算する（家の電卓と同じ）。数が無ければ null */
function evaluate(raw) {
  const s = String(raw ?? '').replace(/[,\s]/g, '')
  const head = /^-?\d+/.exec(s)
  if (!head) return null
  let value = parseInt(head[0], 10)
  // 小数は切り捨て（円未満は扱わない）。演算子のあとに数が無ければそこまで
  const term = /(?:\.\d*)?([+−×÷])(\d+)/y
  term.lastIndex = head[0].length
  for (let m = term.exec(s); m; m = term.exec(s)) value = apply(value, Number(m[2]), m[1])
  return value
}

/** 金額。途中の式は計算し終えた額になる。読めなければ 0 */
export const parseAmount = (raw) => evaluate(raw) ?? 0

/** 桁区切りを付けた金額。数が無ければ空文字 */
export function fmtInput(raw) {
  const n = evaluate(raw)
  return n === null ? '' : n.toLocaleString('ja-JP')
}

/** 途中の式を読みやすくする（`1,000 + 500`）。式でなければ空文字 */
export function fmtExpr(raw) {
  const s = String(raw ?? '')
  if (!/[+−×÷]/.test(s)) return ''
  return s
    .replace(/\d+/g, (n) => Number(n).toLocaleString('ja-JP'))
    .replace(/[+−×÷]/g, ' $& ')
    .trim()
}

/** 次の数を待っている演算子（電卓のキーを光らせる） */
export const pendingOp = (raw) => /[+−×÷]$/.exec(String(raw ?? ''))?.[0] ?? null

/**
 * 電卓のキーを 1 つ押したあとの値。
 * 「=」のあとは値の末尾に = を残す。次の数字が、続きの桁なのか新しい数なのかを
 * 値だけで見分けるため（読む側は = を無視する）。
 * 桁が収まらなくなるキーは受け付けない。
 * @param {string} raw 今の値
 * @param {string} key '0'〜'9' '00' '+' '−' '×' '÷' '=' 'C' 'back'
 */
export function pressKey(raw, key) {
  const typed = String(raw ?? '')
  const done = typed.endsWith('=')
  const cur = done ? typed.slice(0, -1) : typed
  if (key === 'C') return ''
  if (key === 'back') {
    const next = cur.slice(0, -1)
    return next === '-' ? '' : next
  }
  if (/^\d+$/.test(key)) {
    if (done) return key === '00' ? '0' : key
    const operand = /\d*$/.exec(cur)[0]
    const head = cur.slice(0, cur.length - operand.length)
    // 頭の 0 は並べない
    const number = Number(operand) === 0 ? key.replace('00', '0') : operand + key
    const next = head + number
    return number.length > MAX_DIGITS || !fits(evaluate(next)) ? cur : next
  }
  const value = evaluate(cur)
  if (value === null) return ''
  return fits(value) ? `${value}${key}` : cur
}
