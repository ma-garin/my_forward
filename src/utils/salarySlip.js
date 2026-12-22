/**
 * 給与明細・賞与明細・源泉徴収票の読み方（文字と座標 → 値）。
 *
 * PDF を開く側（parseSalaryPdf.js）と分けてある。pdf.js は重いので取り込む
 * ときだけ読み、ここは画面（読めなかった項目の表示）とテストからも使う。
 *
 * 値の探し方は「項目名のすぐ右、無ければすぐ下」の 2 つだけ。以前は
 * 「項目名を含む行の最初の数字」を採っていたため、1 行に 2 項目並ぶ明細で
 * 隣の項目の金額が入っていた。読めないときは null にして利用者に知らせる
 * （違う金額を黙って入れるより良い）。
 */

// ─── 文字 → セル ─────────────────────────────────────────

// 12:30 / 12時間30分 / 12,345 / 1.5 / △1,234
const NUM = '[-△▲]?(?:\\d+:\\d{2}|\\d+時間\\d{1,2}分|\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)'
const NUM_WORD = new RegExp(`^¥?(${NUM})(?:円|日|時間|h|H)?$`)
// 「健康保険14,900」のように間が空いていない場合。3 桁以上かカンマ付きだけを
// 金額とみなす（「手当1」「45時間超」の数字を拾わない）
const LABEL_AND_NUM = /^(\D*[^\d\s,.¥△▲:-]):?¥?([-△▲]?(?:\d{1,3}(?:,\d{3})+|\d{3,}))円?$/
// 値と項目名の間に入ってよい飾り
const ORNAMENT = /^(?:[¥円千内:・]+|\(.*\)|[一ー-])$/

function toNumber(s) {
  const minus = /^[-△▲]/.test(s)
  const body = s.replace(/^[-△▲]/, '')
  const time = body.match(/^(\d+)(?::|時間)(\d{1,2})分?$/)
  const v = time ? Number(time[1]) + Number(time[2]) / 60 : Number(body.replace(/,/g, ''))
  return minus ? -v : v
}

// 太字を 2 度書きで表す PDF は「差差引引支支給給額額」と読める
function undouble(text) {
  if (text.length < 4 || text.length % 2) return text
  let out = ''
  for (let i = 0; i < text.length; i += 2) {
    if (text[i] !== text[i + 1]) return text
    out += text[i]
  }
  return out
}

/** 1 つの文字列を、語の位置つきの部品に分ける */
function toTokens(item) {
  // 半角カナ・全角数字・全角空白・全角マイナスをそろえる
  const str = item.text.normalize('NFKC').replace(/[−‐–—―]/g, '-').replace(/￥/g, '¥')
  const height = item.height || 10
  const width = item.width || str.length * height * 0.6
  const at = (i) => item.x0 + (width * i) / str.length
  const tokens = []
  const push = (text, from, to) =>
    tokens.push({ text, x0: at(from), x1: at(to), top: item.top, height })

  for (const m of str.matchAll(/\S+/g)) {
    const word = m[0]
    const from = m.index
    const split = NUM_WORD.test(word) ? null : word.match(LABEL_AND_NUM)
    if (split) {
      const cut = word.lastIndexOf(split[2])
      push(split[1], from, from + split[1].length)
      push(split[2], from + cut, from + word.length)
    } else {
      push(word, from, from + word.length)
    }
  }
  return tokens
}

const isDigitish = (t) => /^[\d,.:¥△▲-]+$/.test(t)

/** 座標つきの文字 → 行ごとのセル。セルは項目名（text）か値（value あり）のどちらか */
export function buildRows(items) {
  const tokens = []
  for (const t of items.flatMap(toTokens)) {
    // 太字の 2 度書き（同じ文字がほぼ同じ場所にもう 1 つ）
    const dup = tokens.some((o) => o.text === t.text
      && Math.abs(o.x0 - t.x0) < 1.5 && Math.abs(o.top - t.top) < 1.5)
    if (!dup) tokens.push(t)
  }
  tokens.sort((a, b) => a.top - b.top)

  const rows = []
  for (const t of tokens) {
    const row = rows.at(-1)
    if (row && t.top - row.top < Math.min(6, Math.max(3, t.height * 0.6))) row.tokens.push(t)
    else rows.push({ top: t.top, tokens: [t] })
  }

  return rows.map(({ top, tokens: ts }) => {
    const cells = []
    for (const t of ts.sort((a, b) => a.x0 - b.x0)) {
      const prev = cells.at(-1)
      const gap = prev ? t.x0 - prev.x1 : Infinity
      const bothNum = prev && isDigitish(prev.text) && isDigitish(t.text)
      const bothText = prev && !isDigitish(prev.text) && !isDigitish(t.text)
      // 1 文字ずつ離して組んだ項目名（「基 本 給」）は広めに、語どうしは狭くつなぐ
      const reach = bothNum ? 0.2 : bothText ? (prev.text.length === 1 || t.text.length === 1 ? 1.6 : 0.3) : -1
      if (reach > 0 && gap < t.height * reach && !ORNAMENT.test(t.text) && !ORNAMENT.test(prev.text)) {
        prev.text += t.text
        prev.x1 = Math.max(prev.x1, t.x1)
      } else {
        cells.push({ ...t })
      }
    }
    for (const c of cells) {
      c.text = undouble(c.text)
      const m = c.text.match(NUM_WORD)
      if (m) c.value = toNumber(m[1])
    }
    return { top, cells }
  })
}

// ─── 項目名 → 値 ─────────────────────────────────────────

const center = (c) => (c.x0 + c.x1) / 2
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1

function rightOf(row, label) {
  const rest = row.cells.slice(row.cells.indexOf(label) + 1)
  const next = rest.find((c) => !ORNAMENT.test(c.text))
  return next?.value ?? null
}

/** 項目名の行の下に値の行が来る表。列の位置がいちばん近い項目名のものだけ採る */
function below(rows, row, label, reach) {
  const labels = row.cells.filter((c) => c.value == null && !ORNAMENT.test(c.text))
  for (const r of rows.slice(rows.indexOf(row) + 1)) {
    if (r.top - row.top > reach) return null
    const texts = r.cells.filter((c) => c.value == null && !ORNAMENT.test(c.text))
    if (texts.some((c) => overlaps(c, label))) return null
    const mine = r.cells.find((c) => c.value != null
      && labels.reduce((a, b) => Math.abs(center(b) - center(c)) < Math.abs(center(a) - center(c)) ? b : a) === label
      && Math.abs(center(c) - center(label)) < 70)
    if (mine) return mine.value
    // 値の行に来たのに自分の列が空なら、その項目は空欄
    if (r.cells.some((c) => c.value != null)) return null
  }
  return null
}

// 項目名に似ているが、その月の金額ではないもの
const NOT_THE_AMOUNT = /累計|標準|料率|等級|対象|事業主|会社負担|基金/

/**
 * @param {string[]} names 項目名の候補（先のものを優先）
 * @param {{ not?: RegExp, ok?: (v: number) => boolean, exact?: boolean, reach?: number }} [opts]
 */
function findValue(rows, names, { not, ok = () => true, exact = false, reach } = {}) {
  for (const name of names) {
    // 名前そのもの → 名前を含むもの の順に見る
    for (const same of exact ? [true] : [true, false]) {
      for (const row of rows) {
        for (const c of row.cells) {
          if (c.value != null || (same ? c.text !== name : !c.text.includes(name))) continue
          if (NOT_THE_AMOUNT.test(c.text) || not?.test(c.text)) continue
          const v = rightOf(row, c) ?? below(rows, row, c, reach ?? c.height * 3)
          if (v != null && ok(v)) return v
        }
      }
    }
  }
  return null
}

// ─── 年月 ────────────────────────────────────────────────

const wareki = (s) => (s === '元' ? 2019 : 2018 + Number(s))

function yearIn(s) {
  const m = s.match(/(20\d{2})年/) ?? s.match(/(20\d{2})[-_/.]?(?:0[1-9]|1[0-2])(?!\d)/)
  if (m) return Number(m[1])
  const r = s.match(/(?:令和|R)(元|\d{1,2})年/)
  return r ? wareki(r[1]) : null
}

function monthIn(s) {
  const m = s.match(/(\d{1,2})月/) ?? s.match(/20\d{2}[-_/.]?(0[1-9]|1[0-2])(?!\d)/)
  const v = m ? Number(m[1]) : null
  return v >= 1 && v <= 12 ? v : null
}

function slipYm(name, text) {
  const byName = { year: yearIn(name), month: monthIn(name) }
  if (byName.year && byName.month) return byName
  // 本文には支給日や入社日も載るので、「○年○月分」を先に見る
  const pair = text.match(/(20\d{2}|(?:令和|R)(?:元|\d{1,2}))年(\d{1,2})月(?:分|度)/)
    ?? text.match(/(20\d{2}|(?:令和|R)(?:元|\d{1,2}))年(\d{1,2})月/)
  return {
    year: byName.year ?? (pair ? yearIn(pair[0]) : null),
    month: byName.month ?? (pair ? monthIn(pair[0]) : null),
  }
}

// ─── 明細・源泉徴収票 ────────────────────────────────────

// 残業が月 300 時間を超えることは無く、残業代が 300 円未満のことも無い。
// 「時間外勤務」が時間の欄にも金額の欄にもある明細で、取り違えないための境目
const HOURS_MAX = 300
const isHours = (v) => v >= 0 && v < HOURS_MAX
const isPay = (v) => v === 0 || v >= HOURS_MAX

function parseSlip(rows, name, text) {
  const get = (names, opts) => findValue(rows, names, opts)
  return {
    ...slipYm(name, text),
    type: /賞与|ボーナス/.test(name) || /賞与(?:支給)?明細/.test(text) ? 'bonus' : 'salary',
    takeHome: get(['差引支給額', '差引支給', '差引支払額', '差引額', '手取額', '手取り額'])
      ?? get(['差引'], { exact: true }),
    totalPay: get(['支給額合計', '支給合計', '総支給額', '支給総額', '総支給', '支給計'], { not: /差引|課税/ }),
    totalDed: get(['控除額合計', '控除合計', '総控除額', '控除総額', '総控除', '控除計'], { not: /社会保険|社保/ }),
    overtime: get(['時間外手当', '時間外勤務手当', '時間外労働手当', '残業手当', '超過勤務手当'])
      ?? get(['時間外', '残業'], { not: /時間$|時間数|時間外勤務$|時間外労働$/, ok: isPay })
      ?? get(['時間外勤務', '時間外労働'], { ok: isPay }),
    overtimeHours: get(
      ['時間外勤務時間', '時間外労働時間', '時間外時間', '残業時間', '時間外勤務', '時間外労働', '時間外', '普通残業', '残業'],
      { not: /手当|単価|深夜|休日/, ok: isHours },
    ),
    basePay: get(['基本給', '職能給', '本給']) ?? get(['基本'], { exact: true }),
    health: get(['健康保険', '健保']),
    pension: get(['厚生年金保険', '厚生年金']),
    employment: get(['雇用保険']),
    income: get(['所得税', '源泉税'], { not: /課税/ }),
    resident: get(['住民税', '市町村民税', '市民税', '地方税']),
    union: get(['組合費']),
    workDays: get(['勤務日数', '出勤日数']),
  }
}

function parseWithholding(rows, items, name, text) {
  // 票の欄は背が高く、項目名と値の間が空く
  const opts = { reach: 45 }
  const byLabel = {
    totalPay: findValue(rows, ['支払金額'], opts),
    afterDeduction: findValue(rows, ['給与所得控除後の金額', '給与所得控除後'], opts),
    deductionTotal: findValue(rows, ['所得控除の額の合計額', '所得控除の合計額', '所得控除の額'], opts),
    incomeTax: findValue(rows, ['源泉徴収税額'], opts),
    socialInsurance: findValue(rows, ['社会保険料等の金額', '社会保険料等'], opts),
  }

  // 項目名が画像や別々の文字で組まれていて読めない票のための控え。
  // 国税庁の様式（A4 上半分）で値の行が来る高さから拾う。
  const numbersBetween = (min, max) => buildRows(items.filter((i) => i.top >= min && i.top <= max))
    .flatMap((r) => r.cells).filter((c) => c.value != null)
    .sort((a, b) => a.x0 - b.x0).map((c) => c.value)
  const keys = ['totalPay', 'afterDeduction', 'deductionTotal', 'incomeTax']
  const byPlace = numbersBetween(180, 200)
  const useLabel = keys.every((k) => byLabel[k] != null) || byPlace.length !== keys.length
  const main = Object.fromEntries(keys.map((k, i) => [k, useLabel ? byLabel[k] : byPlace[i]]))

  // 「令和8年分」。発行日や生年月日の年と取り違えないよう、「年分」を先に見る
  const y = text.match(/(20\d{2}|令和(?:元|\d{1,2}))年分/)
  return {
    year: (y ? yearIn(y[0]) : null) ?? yearIn(name) ?? yearIn(text),
    ...main,
    socialInsurance: byLabel.socialInsurance ?? numbersBetween(278, 300)[0] ?? null,
  }
}

/**
 * @param {{ text: string, x0: number, top: number, width?: number, height?: number }[]} items
 * @param {string} fileName
 * @returns {{ type: 'salary'|'withholding', data: object }}
 */
export function parseSlipItems(items, fileName) {
  if (!items.length) throw new Error('文字の入っていないPDFです（画像だけのPDFは読めません）')
  const rows = buildRows(items)
  const name = fileName.normalize('NFKC').replace(/\s+/g, '')
  const text = rows.map((r) => r.cells.map((c) => c.text).join('')).join('\n')

  if (name.includes('源泉徴収票') || text.includes('給与所得の源泉徴収票')) {
    const data = parseWithholding(rows, items, name, text)
    if (!data.year) throw new Error('何年分の源泉徴収票か読めませんでした')
    if (data.totalPay == null) throw new Error('支払金額が読めませんでした')
    return { type: 'withholding', data }
  }

  const data = parseSlip(rows, name, text)
  if (data.takeHome == null && data.totalPay == null) {
    throw new Error('給与明細の項目が見つかりませんでした')
  }
  // 年月の無い記録は、どの月にも出ないまま残り続ける
  if (!data.year || !data.month) {
    throw new Error('何年何月の明細か読めませんでした（ファイル名を「2026年10月.pdf」のようにすると読めます）')
  }
  return { type: 'salary', data }
}

// ─── 読めなかった項目 ────────────────────────────────────

const REQUIRED = {
  totalPay: '総支給', totalDed: '総控除', takeHome: '手取り',
  health: '健康保険', pension: '厚生年金', employment: '雇用保険', income: '所得税',
}
// 賞与の明細には載らない項目
const REQUIRED_SALARY = { ...REQUIRED, basePay: '基本給', resident: '住民税' }

/** 明細 1 枚で確かめてほしいこと。記録そのものから求める（控えを持たない） */
export function slipNotes(rec) {
  const fields = rec.type === 'bonus' ? REQUIRED : REQUIRED_SALARY
  const missing = Object.entries(fields).filter(([k]) => rec[k] == null).map(([, label]) => label)
  const notes = []
  if (missing.length) notes.push(`${missing.join('・')}が読めませんでした`)
  const { totalPay, totalDed, takeHome } = rec
  if (totalPay != null && totalDed != null && takeHome != null && totalPay - totalDed !== takeHome) {
    notes.push('総支給から総控除を引いた額が手取りと合いません')
  }
  return notes
}

/** 取り込んだ月の言い方。「2026年10〜12月」「2025年12月、2026年1・3月」 */
export function periodLabel(recs) {
  const byYear = new Map()
  for (const r of recs) byYear.set(r.year, (byYear.get(r.year) ?? new Set()).add(r.month))
  return [...byYear].sort(([a], [b]) => a - b).map(([year, set]) => {
    const runs = []
    for (const m of [...set].sort((a, b) => a - b)) {
      if (runs.at(-1)?.[1] === m - 1) runs.at(-1)[1] = m
      else runs.push([m, m])
    }
    return `${year}年${runs.map(([a, b]) => (a === b ? a : `${a}〜${b}`)).join('・')}月`
  }).join('、')
}
