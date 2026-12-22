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
 * @param {string} raw 今の値
 * @param {string} key '0'〜'9' '00' '+' '−' '×' '÷' '=' 'C' 'back'
 */
export function pressKey(raw, key) {
  const cur = String(raw ?? '')
  if (key === 'C') return ''
  if (key === 'back') {
    const next = cur.slice(0, -1)
    return next === '-' ? '' : next
  }
  if (/^\d+$/.test(key)) {
    const operand = /\d*$/.exec(cur)[0]
    const head = cur.slice(0, cur.length - operand.length)
    if (Number(operand) === 0) return head + (key === '00' ? '0' : key)
    return operand.length + key.length > MAX_DIGITS ? cur : cur + key
  }
  const value = evaluate(cur)
  if (value === null) return ''
  return key === '=' ? String(value) : `${value}${key}`
}
