import { beforeEach, describe, expect, it } from 'vitest'
import {
  CARD_LIST, DEFAULT_CARD_LIST, loadFixed, loadOtherIncome, loadSalaryOverride, loadVar, saveCards, saveFixed,
  saveOtherIncome, saveSalaryOverride, saveSummaryFixed, saveVar, varMonths,
} from './ccStorage'
import { loadCategories, signedAmount } from './finance'
import { decodeCsv, mergeMfRows, parseMfCsv, splitCsv } from './mfCsv'
import {
  NEW, SKIP, applyImport, categoryKey, classify, guessCategory, guessSource, monthsWithRecords, planIncome, summarize,
} from './mfImport'

// 仮: 見出しは公式ヘルプの項目名。値は見本（実物の CSV が取れたら差し替える）
const HEAD = '"計算対象","日付","内容","金額（円）","保有金融機関","大項目","中項目","メモ","振替","ID"'
const line = (date, content, amount, source, major, minor = '', { counted = 1, transfer = 0, memo = '', id } = {}) =>
  `"${counted}","${date}","${content}","${amount}","${source}","${major}","${minor}","${memo}","${transfer}","${id ?? `${date}${content}${amount}`}"`
const rowsOf = (...lines) => mergeMfRows([parseMfCsv([HEAD, ...lines].join('\r\n'))])

const sourcesOf = (rows) => Object.fromEntries(rows.map((r) => [r.source, guessSource(r.source)]))
const categoriesOf = (rows) => Object.fromEntries(rows.map((r) => [categoryKey(r), guessCategory(categoryKey(r))]))
const importAll = (rows, opts = {}) => {
  const sources = opts.sources ?? sourcesOf(rows)
  const classified = classify(rows, { sources })
  return applyImport({
    classified, sources, categories: categoriesOf(rows),
    months: new Set(rows.map((r) => r.date.slice(0, 7))), ...opts,
  })
}
const kinds = (rows) => classify(rows, { sources: sourcesOf(rows) }).map((r) => r.kind)

beforeEach(() => {
  localStorage.clear()
  saveCards([...DEFAULT_CARD_LIST])
  // 読むだけで付く「初期化・移行済み」の印を先に付けておく（保存内容の比較に混ざるため）
  loadFixed('jcb')
  loadSalaryOverride('2026-05')
})

describe('CSV を読む', () => {
  it('Shift_JIS と UTF-8 のどちらも読む', () => {
    // 「日付」の Shift_JIS
    expect(decodeCsv(new Uint8Array([0x93, 0xfa, 0x95, 0x74]))).toBe('日付')
    expect(decodeCsv(new TextEncoder().encode('\uFEFF日付'))).toBe('日付')
  })

  it('引用符の中のカンマ・改行・引用符を値として読む', () => {
    expect(splitCsv('"a,b","c""d","e\nf"\r\n1,2,\r\n')).toEqual([['a,b', 'c"d', 'e\nf'], ['1', '2', '']])
  })

  it('別の CSV は断り、読めない行は数える', () => {
    expect(() => parseMfCsv('"日付","合計（円）"\n"2026/01/01","1"')).toThrow('収入・支出詳細')
    const r = parseMfCsv([HEAD, line('2026/02/30', 'x', -1, 'a', '食費'), line('2026/02/28', 'x', '-1,200', 'a', '食費')].join('\n'))
    expect(r.unreadable).toBe(1)
    expect(r.rows[0]).toMatchObject({ date: '2026-02-28', amount: -1200 })
  })

  it('期間の重なったファイルの同じ明細は 1 件にし、ID の無い同じ買い物 2 件は 2 件のまま', () => {
    const same = line('2026/05/01', '自販機', -130, '現金', '食費', '', { id: '' })
    const file = parseMfCsv([HEAD, same, same].join('\n'))
    expect(mergeMfRows([file, file])).toHaveLength(2)
  })
})

describe('見分ける', () => {
  it('振替と計算対象外は取り込まず、支出と収入を分ける', () => {
    expect(kinds(rowsOf(
      line('2026/05/01', 'スーパー', -3000, 'JCBカード', '食費'),
      line('2026/05/10', 'JCB引落', -50000, '三井住友銀行', '現金・カード', '', { transfer: 1 }),
      line('2026/05/11', '立替', -900, 'JCBカード', '食費', '', { counted: 0 }),
      line('2026/05/25', '給与', 300000, '三井住友銀行', '収入', '給与'),
    ))).toEqual(['add', 'out', 'out', 'income'])
  })

  it('記録済みの支出は 1 件ずつ当てる（同じ金額が 2 件なら 1 件は取り込む）', () => {
    saveVar('jcb', '2026-04', [{ id: 'a', name: '食費', amount: 800, category: '食費', date: '2026-05-02' }])
    expect(kinds(rowsOf(
      line('2026/05/01', 'ローソン', -800, 'JCBカード', '食費'),
      line('2026/05/02', 'ローソン', -800, 'JCBカード', '食費'),
      line('2026/05/20', 'ローソン', -800, 'JCBカード', '食費'),
    )).filter((k) => k === 'dup')).toHaveLength(1)
  })

  it('固定費に登録のある支払いは取り込まない。毎月変わる額も名前で当てる', () => {
    saveFixed('jcb', [{ id: 'f', name: '東京ガス', amount: 8400, category: '水道光熱費', recurrence: 'monthly' }])
    saveSummaryFixed([{ id: 'r', label: '家賃', amount: 90000 }])
    expect(kinds(rowsOf(
      line('2026/05/20', '東京ガス', -7912, 'JCBカード', '水道・光熱費'),
      line('2026/05/21', '東京ガス', -7912, 'JCBカード', '水道・光熱費'),
      line('2026/05/27', 'カ）フドウサン', -90000, '三井住友銀行', '住宅'),
      line('2026/05/28', '家電', -90000, 'JCBカード', '特別な支出'),
    ))).toEqual(['fixed', 'add', 'fixed', 'add'])
  })

  it('月の内訳を足すとマネーフォワードの支出に一致する', () => {
    saveFixed('jcb', [{ id: 'f', name: 'Netflix', amount: 1490, category: '遊興費' }])
    saveVar('jcb', '2026-05', [{ id: 'a', name: '食費', amount: 800, category: '食費', date: '2026-05-18' }])
    const rows = rowsOf(
      line('2026/05/17', 'NETFLIX.COM', -1490, 'JCBカード', '趣味・娯楽'),
      line('2026/05/18', 'ローソン', -800, 'JCBカード', '食費'),
      line('2026/05/19', '返品', 500, 'JCBカード', '衣服・美容', '衣服'),
      line('2026/05/20', '手数料', -220, '謎の銀行', 'その他'),
      line('2026/05/20', 'スーパー', -2200, 'JCBカード', '食費'),
    )
    const c = classify(rows, { sources: { JCBカード: 'jcb', 謎の銀行: SKIP } })
    const [m] = summarize(c)
    expect(m).toMatchObject({ total: 4210, add: 1700, fixed: 1490, dup: 800, skip: 220, count: 2 })
    expect(m.add + m.fixed + m.dup + m.done + m.skip).toBe(m.total)
    const [forced] = summarize(c, new Set([rows[1].id]))
    expect(forced).toMatchObject({ total: 4210, add: 2500, dup: 0, count: 3 })
  })
})

describe('対応の推定', () => {
  it('支払い元', () => {
    expect(['JCBカード', '三井住友カード', 'PayPay', 'モバイルSuica', 'なし', 'PayPay銀行', '三井住友銀行'].map(guessSource))
      .toEqual(['jcb', 'smbc', 'paypay', 'suica', 'cash', NEW, NEW])
  })

  it('カテゴリ。無ければ大項目の名前で足す', () => {
    expect(['水道・光熱費', '健康・医療', '衣服・美容（美容）', '衣服・美容', '住宅', '未分類'].map((k) => guessCategory(k)))
      .toEqual(['水道光熱費', '医療', '美容', '衣類', '住宅', 'その他'])
  })
})

describe('取り込む', () => {
  const rows = () => rowsOf(
    line('2026/05/10', 'スーパー', -3000, 'JCBカード', '食費', '食料品'),
    line('2026/05/20', '返品', 500, 'JCBカード', '衣服・美容', '衣服'),
    line('2026/05/27', '不動産', -90000, '三井住友銀行', '住宅', '家賃・地代'),
    line('2026/05/25', '給与', 300000, '三井住友銀行', '収入', '給与'),
  )

  it('締め日で請求月に分け、返金はマイナス、銀行とカテゴリは足す', () => {
    const r = importAll(rows())
    expect(r).toMatchObject({ count: 3, amount: 92500, incomes: 1 })
    expect(loadVar('jcb', '2026-04')).toMatchObject([{ payee: 'スーパー', name: '食料品', amount: 3000, category: '食費' }])
    expect(loadVar('jcb', '2026-05').map(signedAmount)).toEqual([-500])
    const bank = CARD_LIST.find((c) => c.name === '三井住友銀行')
    expect(bank).toMatchObject({ noBilling: true, cutoffDay: 0 })
    expect(loadVar(bank.id, '2026-05')).toMatchObject([{ amount: 90000, category: '住宅' }])
    expect(loadCategories()).toContain('住宅')
    expect(loadSalaryOverride('2026-05')).toBe('300000')
    expect(monthsWithRecords().size).toBe(0)
  })

  it('二度取り込んでも増えない', () => {
    importAll(rows())
    expect(importAll(rows())).toMatchObject({ count: 0 })
    expect(loadSalaryOverride('2026-05')).toBe('300000')
  })

  it('取り消すと、取り込む前の保存内容に完全に戻る', () => {
    saveVar('jcb', '2026-05', [{ id: 'a', name: 'x', amount: 1, category: '食費', date: '2026-05-16' }])
    const before = JSON.stringify(Object.entries(localStorage).sort())
    importAll(rows()).undo()
    expect(JSON.stringify(Object.entries(localStorage).sort())).toBe(before)
    expect(CARD_LIST).toHaveLength(DEFAULT_CARD_LIST.length)
  })

  it('途中で保存できなければ、何も残さない', () => {
    const before = JSON.stringify(Object.entries(localStorage).sort())
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === 'cc_mf_income') throw new Error('QuotaExceeded')
      return real.call(this, k, v)
    }
    try { expect(() => importAll(rows())).toThrow() } finally { Storage.prototype.setItem = real }
    expect(JSON.stringify(Object.entries(localStorage).sort())).toBe(before)
  })

  it('選んだ月だけを取り込み、重複とみなした明細も選べば取り込む', () => {
    saveVar('jcb', '2026-04', [{ id: 'a', name: 'x', amount: 3000, category: '食費', date: '2026-05-10' }])
    const all = rows()
    expect(importAll(all, { months: new Set(['2026-06']) }).count).toBe(0)
    importAll(all, { forced: new Set([all[0].id]) })
    expect(loadVar('jcb', '2026-04')).toHaveLength(2)
    expect(varMonths('jcb')).toEqual(['2026-04', '2026-05'])
  })
})

describe('収入', () => {
  const pay = (date, content, amount, minor) => line(date, content, amount, '銀行', '収入', minor)

  it('手で入れた額は変えない', () => {
    saveSalaryOverride('280000', '2026-05')
    importAll(rowsOf(pay('2026/05/25', '給与', 300000, '給与')))
    expect(loadSalaryOverride('2026-05')).toBe('280000')
  })

  it('続きの月を足すと合計し直す。あとから手で直した額は変えない', () => {
    importAll(rowsOf(pay('2026/05/30', '副業', 1000, '事業・副業')))
    expect(loadOtherIncome('2026-05')).toBe('1000')
    importAll(rowsOf(pay('2026/06/10', '副業', 2000, '事業・副業')))
    expect(loadOtherIncome('2026-05')).toBe('3000')
    saveOtherIncome('9999', '2026-05')
    importAll(rowsOf(pay('2026/06/11', '副業', 4000, '事業・副業')))
    expect(loadOtherIncome('2026-05')).toBe('9999')
  })

  it('賞与は手取りに混ぜない', () => {
    const plan = planIncome(classify(rowsOf(
      pay('2026/06/25', '給与', 300000, '給与'), pay('2026/06/30', '賞与', 500000, '給与'),
    ), { sources: {} }))
    expect(plan.map((p) => [p.slot, p.amount])).toEqual([['salary', 300000], ['other', 500000]])
  })
})
