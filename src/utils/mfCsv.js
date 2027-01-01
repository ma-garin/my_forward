/**
 * マネーフォワード ME の「収入・支出詳細」CSV を読む。
 *
 * 列は見出しの名前で探す（並び順を決め打ちしない）。見出しは公式のヘルプにある
 * 計算対象 / 日付 / 内容 / 金額（円） / 保有金融機関 / 大項目 / 中項目 / メモ / 振替 / ID。
 */

const COLUMNS = {
  counted: '計算対象', date: '日付', content: '内容', amount: '金額(円)', source: '保有金融機関',
  major: '大項目', minor: '中項目', memo: 'メモ', transfer: '振替', id: 'ID',
}
const REQUIRED = ['counted', 'date', 'content', 'amount', 'source', 'major', 'transfer']

const clean = (s) => String(s ?? '').replace(/^\uFEFF/, '').trim()
const headerKey = (s) => clean(s).normalize('NFKC').replace(/\s/g, '')

/** UTF-8 として読めればそのまま、読めなければ Shift_JIS とみなす */
export function decodeCsv(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('shift_jis').decode(buffer)
  }
}

/** 引用符の中のカンマ・改行・二重の引用符に対応した、CSV の行への分解 */
export function splitCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const endCell = () => { row.push(cell); cell = '' }
  const endRow = () => { endCell(); if (row.some((c) => c !== '')) rows.push(row); row = [] }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === ',') endCell()
    else if (ch === '\n') endRow()
    else if (ch !== '\r') cell += ch
  }
  endRow()
  return rows
}

function toDate(s) {
  const m = clean(s).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/)
  if (!m) return null
  const [y, mo, d] = m.slice(1).map(Number)
  const at = new Date(y, mo - 1, d)
  if (at.getMonth() !== mo - 1 || at.getDate() !== d) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function toAmount(s) {
  const t = clean(s).normalize('NFKC').replace(/[,¥\s]/g, '')
  return /^[-+]?\d+$/.test(t) ? Number(t) : null
}

/**
 * @returns {{ rows: object[], unreadable: number }}
 *   amount は符号つき（支出がマイナス）。unreadable は日付か金額が読めなかった行数
 * @throws {Error} 収入・支出詳細の CSV ではない
 */
export function parseMfCsv(text) {
  const [head, ...body] = splitCsv(text)
  const names = (head ?? []).map(headerKey)
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, name]) => [k, names.indexOf(name)]))
  if (REQUIRED.some((k) => at[k] < 0)) {
    throw new Error('マネーフォワード ME の「収入・支出詳細」の CSV ではありません')
  }

  const seen = new Map()
  let unreadable = 0
  const rows = []
  for (const cells of body) {
    const get = (k) => (at[k] < 0 ? '' : clean(cells[at[k]]))
    const date = toDate(get('date'))
    const amount = toAmount(get('amount'))
    if (!date || amount === null) { unreadable += 1; continue }
    const row = {
      date, amount, content: get('content'), source: get('source') || 'なし',
      major: get('major') || '未分類', minor: get('minor'), memo: get('memo'),
      counted: get('counted') === '1', transfer: get('transfer') === '1',
    }
    // ID の無い行は中身で見分ける。同じ日の同じ買い物が 2 件あれば、何件目かまで入れる
    const base = [date, amount, row.content, row.source].join('|')
    const nth = (seen.get(base) ?? 0) + 1
    seen.set(base, nth)
    rows.push({ ...row, id: get('id') || `${base}|${nth}` })
  }
  return { rows, unreadable }
}

/** 何か月ぶんかの CSV をまとめる。期間の重なったファイルの同じ明細は 1 件にする */
export function mergeMfRows(files) {
  const byId = new Map()
  files.forEach(({ rows }) => rows.forEach((r) => byId.set(r.id, r)))
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date))
}
