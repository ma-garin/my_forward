import { describe, it, expect } from 'vitest'
import { parseSlipItems, slipNotes, periodLabel } from './salarySlip'

// 実際の PDF（Chromium で作った見本）を pdf.js で読んだ結果をそのまま固定してある。
// [文字, 左端, 上端からの位置, 幅, 文字の高さ]。見本であり、会社の明細の実物ではない。
const items = (rows) => rows.map(([text, x0, top, width, height]) => ({ text, x0, top, width, height }))

// 1 行に 2 項目並ぶ・時間外の時間と手当が別の欄・差引支給額が太字
const TWO_PER_ROW = [
  ['2026年10月分', 6, 17.2, 74.2, 12.4],
  ['給与明細書', 86.4, 17.2, 61.9, 12.4],
  ['支給日 2026年12月25日', 6, 36.7, 86.6, 8.2],
  ['勤務日数', 12.7, 60.7, 48, 12],
  ['20', 177.7, 60.7, 12, 12],
  ['時間外勤務', 201.7, 60.7, 60, 12],
  ['12.50', 348.7, 60.7, 30, 12],
  ['基本給', 12.7, 90, 36, 12],
  ['280,000', 147.7, 90, 42, 12],
  ['時間外手当', 201.7, 90, 60, 12],
  ['30,000', 342.7, 90, 36, 12],
  ['住宅手当', 12.7, 109.5, 48, 12],
  ['20,000', 153.7, 109.5, 36, 12],
  ['通勤手当', 201.7, 109.5, 48, 12],
  ['8,000', 348.7, 109.5, 30, 12],
  ['健康保険', 12.7, 138.7, 48, 12],
  ['14,900', 153.7, 138.7, 36, 12],
  ['厚生年金保険', 201.7, 138.7, 72, 12],
  ['27,450', 342.7, 138.7, 36, 12],
  ['雇用保険', 12.7, 158.2, 48, 12],
  ['1,800', 159.7, 158.2, 30, 12],
  ['所得税', 201.7, 158.2, 36, 12],
  ['6,750', 348.7, 158.2, 30, 12],
  ['住民税', 12.7, 177.7, 36, 12],
  ['12,300', 153.7, 177.7, 36, 12],
  ['組合費', 201.7, 177.7, 36, 12],
  ['3,000', 348.7, 177.7, 30, 12],
  ['支給額合計', 12.7, 207, 60, 12],
  ['338,000', 147.7, 207, 42, 12],
  ['控除額合計', 201.7, 207, 60, 12],
  ['66,200', 342.7, 207, 36, 12],
  ['差引支給額', 12.7, 226.5, 60, 12],
  ['271,800', 147.7, 226.5, 42, 12],
]

// 項目名の行の下に値の行。住民税だけ空欄
const NAMES_ON_TOP = [
  ['2026', 6, 16.5, 25, 11.2],
  ['年', 31, 16.5, 11.2, 11.2],
  ['11', 42.3, 16.5, 11.9, 11.2],
  ['月分', 54.2, 16.5, 22.5, 11.2],
  ['給与支給明細書', 79.8, 16.5, 78.7, 11.2],
  ['基', 17.7, 43.5, 12, 12],
  ['本', 33, 43.5, 12, 12],
  ['給', 48.3, 43.5, 12, 12],
  ['残業手当', 79.5, 43.5, 48, 12],
  ['通勤手当', 144, 43.5, 48, 12],
  ['支給合計', 208.5, 43.5, 48, 12],
  ['280,000', 25.6, 63, 43.4, 12],
  ['30,000', 96.8, 63, 36.7, 12],
  ['8,000', 168, 63, 30, 12],
  ['318,000', 219.1, 63, 43.4, 12],
  ['健康保険料', 9, 91.5, 60, 12],
  ['厚生年金', 79.5, 91.5, 48, 12],
  ['雇用保険料', 138, 91.5, 60, 12],
  ['所得税', 214.5, 91.5, 36, 12],
  ['住民税', 279, 91.5, 36, 12],
  ['控除合計', 337.5, 91.5, 48, 12],
  ['14,900', 32.3, 111, 36.7, 12],
  ['27,450', 96.8, 111, 36.7, 12],
  ['1,800', 168, 111, 30, 12],
  ['6,750', 232.5, 111, 30, 12],
  ['50,900', 354.8, 111, 36.7, 12],
  ['出勤日数', 15, 139.5, 48, 12],
  ['残業時間', 79.5, 139.5, 48, 12],
  ['深夜残業', 144, 139.5, 48, 12],
  ['差引支給額', 202.5, 139.5, 60, 12],
  ['19', 55.7, 159, 13.3, 12],
  ['15:30', 103.5, 159, 30, 12],
  ['0:00', 174.6, 159, 23.4, 12],
  ['267,100', 219.1, 159, 43.4, 12],
]

// 源泉徴収票。値は国税庁の様式と同じ高さ（187pt / 287pt）
const WITHHOLDING = [
  ['令和', 150, 38.2, 15, 7.5],
  ['7', 165, 38.2, 4.2, 7.5],
  ['年分', 169.2, 38.2, 15, 7.5],
  ['給与所得の源泉徴収票', 191.7, 38.2, 75.2, 7.5],
  ['種', 60, 163.5, 7.5, 7.5],
  ['別', 69.6, 163.5, 7.5, 7.5],
  ['支', 140, 163.5, 7.5, 7.5],
  ['払', 149.6, 163.5, 7.5, 7.5],
  ['金', 159.2, 163.5, 7.5, 7.5],
  ['額', 168.7, 163.5, 7.5, 7.5],
  ['給与所得控除後の金額', 240, 163.5, 75.2, 7.5],
  ['所得控除の額の合計額', 360, 163.5, 75.4, 7.5],
  ['源泉徴収税額', 480, 163.5, 45, 7.5],
  ['社会保険料等の金額', 60, 263.2, 67.7, 7.5],
  ['生命保険料の控除額', 180, 263.2, 67.7, 7.5],
  ['内', 125, 183.7, 7.5, 7.5],
  ['給料・賞与', 60, 184.5, 37.5, 7.5],
  ['5,123,456', 150, 184.5, 33.4, 7.5],
  ['3,650,400', 260, 184.5, 33.4, 7.5],
  ['1,280,000', 380, 184.5, 33.4, 7.5],
  ['120,300', 490, 184.5, 27.1, 7.5],
  ['765,432', 70, 285, 27.1, 7.5],
  ['40,000', 190, 285, 22.9, 7.5],
  ['発行日', 190, 58.5, 22.5, 7.5],
  ['2026', 214.6, 58.5, 16.7, 7.5],
  ['年', 231.3, 58.5, 7.5, 7.5],
  ['1', 238.8, 58.5, 4.2, 7.5],
  ['月', 242.9, 58.5, 7.5, 7.5],
  ['20', 250.4, 58.5, 8.3, 7.5],
  ['日', 258.8, 58.5, 7.5, 7.5],
]

const line = (top, ...cells) => cells.map(([text, x0]) => [text, x0, top, text.length * 5, 10])

describe('給与明細を読む', () => {
  it('1 行に 2 項目並んでいても、それぞれの金額を取る', () => {
    expect(parseSlipItems(items(TWO_PER_ROW), '2026年10月_給与明細.pdf')).toEqual({
      type: 'salary',
      data: {
        reader: 2, year: 2026, month: 10, type: 'salary',
        totalPay: 338000, totalDed: 66200, takeHome: 271800,
        basePay: 280000, overtime: 30000, overtimeHours: 12.5, workDays: 20,
        health: 14900, pension: 27450, employment: 1800, income: 6750, resident: 12300, union: 3000,
      },
    })
  })

  it('項目名の下に値がある様式は列で読み、空欄に隣の値を入れない', () => {
    expect(parseSlipItems(items(NAMES_ON_TOP), 'meisai.pdf').data).toEqual({
      reader: 2, year: 2026, month: 11, type: 'salary',
      totalPay: 318000, totalDed: 50900, takeHome: 267100,
      basePay: 280000, overtime: 30000, overtimeHours: 15.5, workDays: 19,
      health: 14900, pension: 27450, employment: 1800, income: 6750, resident: null, union: null,
    })
  })

  it('時間外の時間を手当に、手当を時間に入れない', () => {
    const only = (...cells) => parseSlipItems(items([
      ...line(100, ['差引支給額', 50], ['200,000', 150]), ...line(130, ...cells),
    ]), '2026年10月.pdf').data
    expect(only(['時間外勤務', 50], ['12.50', 150])).toMatchObject({ overtimeHours: 12.5, overtime: null })
    expect(only(['時間外', 50], ['30,000', 150])).toMatchObject({ overtimeHours: null, overtime: 30000 })
  })

  it('太字の 2 度書き・全角・還付のマイナス・0 円を読む', () => {
    const { data } = parseSlipItems(items([
      ...line(100, ['差差引引支支給給額額', 50], ['２００，０００', 150]),
      ...line(130, ['所得税', 50], ['△12,345', 150]),
      ...line(160, ['住民税', 50], ['0', 150]),
      ...line(190, ['健康保険14,900円', 50]),
    ]), '2026年12月.pdf')
    expect(data).toMatchObject({ takeHome: 200000, income: -12345, resident: 0, health: 14900 })
  })

  it('累計や課税対象額を、その月の金額として取らない', () => {
    const { data } = parseSlipItems(items([
      ...line(100, ['差引支給額', 50], ['200,000', 150]),
      ...line(130, ['課税支給合計', 50], ['900,000', 150], ['支給合計', 250], ['250,000', 350]),
      ...line(160, ['所得税累計', 50], ['99,999', 150], ['所得税', 250], ['5,000', 350]),
    ]), '2026年12月.pdf')
    expect(data).toMatchObject({ totalPay: 250000, income: 5000 })
  })

  it('年月は本文の「○年○月分」からも取り、支給日と取り違えない', () => {
    const body = [
      ...line(60, ['支給日 2026年12月25日', 50]), ...line(80, ['令和8年11月分 給与明細', 50]),
      ...line(100, ['差引支給額', 50], ['200,000', 150]),
    ]
    expect(parseSlipItems(items(body), 'a.pdf').data).toMatchObject({ year: 2026, month: 11 })
    expect(parseSlipItems(items(body), 'kyuyo_202609.pdf').data).toMatchObject({ year: 2026, month: 9 })
  })

  it('年月の無い明細・文字の無い PDF・関係ない PDF は、理由を添えて断る', () => {
    const pay = line(100, ['差引支給額', 50], ['200,000', 150])
    expect(() => parseSlipItems(items(pay), 'a.pdf')).toThrow('明細の年月')
    expect(() => parseSlipItems([], '2026年1月.pdf')).toThrow('画像のみ')
    expect(() => parseSlipItems(items(line(100, ['領収書', 50])), '2026年1月.pdf')).toThrow('見つかりません')
  })
})

// Chromium で作った見本。項目名は左寄せ・金額は右寄せ
const LEFT_NAMES_RIGHT_AMOUNTS = [
  ['2026', 6, 15, 20, 9], ['年', 26, 15, 9, 9], ['11', 35, 15, 9.3, 9], ['月分', 44.4, 15, 18, 9],
  ['給与明細書', 64.9, 15, 45, 9],
  ['基本給', 10.5, 42, 36, 12], ['住宅手当', 112.3, 42, 48, 12], ['通勤手当', 214.2, 42, 48, 12],
  ['時間外手当', 316, 42, 60, 12], ['支給合計', 417.9, 42, 48, 12],
  ['280,000', 60.7, 62.2, 43.4, 12], ['20,000', 169.2, 62.2, 36.7, 12], ['8,000', 277.8, 62.2, 30, 12],
  ['30,000', 372.9, 62.2, 36.7, 12], ['338,000', 468.1, 62.2, 43.4, 12],
  ['健康保険', 10.5, 81.7, 48, 12], ['厚生年金', 112.3, 81.7, 48, 12], ['雇用保険', 214.2, 81.7, 48, 12],
  ['所得税', 316, 81.7, 36, 12], ['住民税', 417.9, 81.7, 36, 12],
  ['14,900', 67.4, 102, 36.7, 12], ['27,450', 169.2, 102, 36.7, 12], ['1,690', 277.8, 102, 30, 12],
  ['6,750', 379.6, 102, 30, 12], ['12,300', 474.8, 102, 36.7, 12],
  ['勤務日数', 10.5, 121.5, 48, 12], ['残業時間', 112.3, 121.5, 48, 12],
  ['控除合計', 316, 121.5, 48, 12], ['差引支給額', 417.9, 121.5, 60, 12],
  ['20', 90.7, 141.7, 13.3, 12], ['12.5', 182.6, 141.7, 23.4, 12],
  ['63,090', 372.9, 141.7, 36.7, 12], ['274,910', 468.1, 141.7, 43.4, 12],
]

/** 欄の幅が pitch の表の 1 段。寄せ方は 'left' | 'center' | 'right'。空の欄は '' */
const tableRow = (top, names, values, nameAlign, valueAlign, pitch = 90) => {
  const w = (t) => [...t].reduce((s, c) => s + (c.charCodeAt(0) > 255 ? 9 : 4.5), 0)
  const put = (t, i, align, y) => {
    const [l, r] = [30 + i * pitch, 24 + (i + 1) * pitch]
    const x = align === 'left' ? l : align === 'right' ? r - w(t) : (l + r - w(t)) / 2
    return [t, x, y, w(t), 9]
  }
  return [
    ...names.map((t, i) => put(t, i, nameAlign, top)),
    ...values.map((t, i) => put(t, i, valueAlign, top + 14)),
  ].filter(([t]) => t)
}
const at = (text, x0, top) => [text, x0, top, text.length * 9, 9]
const readSlip = (rows, name = '2026年10月.pdf') => parseSlipItems(items(rows), name).data

describe('項目名の下に金額がある表', () => {
  it('項目名が左寄せ・金額が右寄せの PDF で、隣の項目の金額を入れない', () => {
    const data = readSlip(LEFT_NAMES_RIGHT_AMOUNTS, 'a.pdf')
    expect(data).toEqual({
      reader: 2, year: 2026, month: 11, type: 'salary',
      totalPay: 338000, totalDed: 63090, takeHome: 274910,
      basePay: 280000, overtime: 30000, overtimeHours: 12.5, workDays: 20,
      health: 14900, pension: 27450, employment: 1690, income: 6750, resident: 12300, union: null,
    })
    expect(slipNotes(data)).toEqual([])
  })

  it.each([
    ['left', 'left'], ['left', 'right'], ['center', 'center'], ['center', 'right'], ['right', 'right'],
  ])('項目名 %s・金額 %s の並びで、広い欄でも空欄があっても取り違えない', (nameAlign, valueAlign) => {
    for (const pitch of [70, 90, 130]) {
      const data = readSlip([
        ...tableRow(60, ['基本給', '通勤手当', '時間外手当', '支給合計'], ['280,000', '8,000', '', '288,000'], nameAlign, valueAlign, pitch),
        ...tableRow(110, ['健康保険料', '厚生年金', '雇用保険', '所得税', '住民税'], ['14,900', '27,450', '', '6,750', '12,300'], nameAlign, valueAlign, pitch),
        ...tableRow(160, ['控除合計', '差引支給額'], ['61,400', '226,600'], nameAlign, valueAlign, pitch),
      ])
      expect(data).toMatchObject({
        basePay: 280000, overtime: null, totalPay: 288000, health: 14900, pension: 27450, employment: null,
        income: 6750, resident: 12300, totalDed: 61400, takeHome: 226600,
      })
      expect(data.mismatch).toBeUndefined()
    }
  })

  it('どちらの列とも決められない金額は、近い項目に入れず読めなかったことにする', () => {
    // 中央寄せの表で、項目名と項目名の間に金額がある
    const data = readSlip([
      ...tableRow(60, ['健康保険料', '厚生年金', '雇用保険'], ['14,900', '', '1,800'], 'center', 'center'),
      ['27,450', 180, 74, 27, 9],
      ...tableRow(110, ['控除合計', '差引支給額'], ['44,150', '226,600'], 'center', 'center'),
    ])
    expect(data).toMatchObject({ health: 14900, pension: null, employment: 1800, mismatch: ['控除'] })
  })
})

describe('項目名の取り違え', () => {
  const NET = [at('差引支給額', 30, 200), at('274,910', 120, 200)]

  it('番号・記号・報酬月額を保険料に入れない', () => {
    const data = readSlip([
      at('健康保険', 30, 40), at('(番号)', 80, 40), at('123', 150, 40), at('厚生年金番号', 200, 40), at('4567', 290, 40),
      at('健康保険番号', 30, 60), at('123', 120, 60), at('雇用保険番号', 200, 60), at('8901', 290, 60),
      at('健保月額', 30, 80), at('300,000', 120, 80),
      at('健康保険料', 30, 100), at('14,900', 120, 100), at('厚生年金保険料', 200, 100), at('27,450', 290, 100),
      at('雇用保険料', 30, 120), at('1,690', 120, 120), ...NET,
    ])
    expect(data).toMatchObject({ health: 14900, pension: 27450, employment: 1690 })
  })

  it('残業代が空欄の月に、単価や深夜手当を残業代に入れない', () => {
    const data = readSlip([
      at('時間外手当単価', 30, 40), at('2,145', 120, 40), at('深夜残業手当', 200, 40), at('3,000', 290, 40),
      at('基本給', 30, 60), at('280,000', 120, 60),
      at('時間外手当', 30, 80), at('通勤手当', 200, 80), at('8,000', 290, 80), ...NET,
    ])
    expect(data).toMatchObject({ overtime: null, basePay: 280000 })
  })
})

describe('合計との検算', () => {
  const slipWith = (health, ...more) => readSlip([
    at('基本給', 30, 40), at('280,000', 120, 40), at('通勤手当', 200, 40), at('8,000', 290, 40),
    at('健康保険', 30, 60), at(health, 120, 60), at('厚生年金', 200, 60), at('27,450', 290, 60), ...more,
    at('支給合計', 30, 100), at('288,000', 120, 100), at('控除合計', 200, 100), at('44,350', 290, 100),
    at('差引支給額', 30, 120), at('243,650', 120, 120),
  ])

  it('記録しない項目（通勤手当・介護保険料）を足して合えば、何も言わない', () => {
    expect(slipWith('14,900', at('介護保険料', 30, 80), at('2,000', 120, 80)).mismatch).toBeUndefined()
  })

  it('内訳が合計と合わなければ知らせる', () => {
    const data = slipWith('14,900')
    expect(data.mismatch).toEqual(['控除'])
    expect(slipNotes(data)).toContain('控除の内訳が合計と一致しません。確認してください')
  })
})

describe('明細の年月', () => {
  const body = (...lines) => [...lines.map((t, i) => at(t, 30, 20 + i * 20)), at('差引支給額', 30, 120), at('274,910', 120, 120)]
  const ymOf = (rows, name) => {
    const { year, month } = readSlip(rows, name)
    return `${year}-${month}`
  }

  it('ファイル名の月と本文の年を組み合わせて、1 年先の明細にしない', () => {
    const paidNextYear = body('給与明細 12月分', '支給日 2027年1月25日')
    expect(() => ymOf(paidNextYear, '12月.pdf')).toThrow('明細の年月')
    expect(() => ymOf(paidNextYear, 'a.pdf')).toThrow('明細の年月')
    expect(ymOf(paidNextYear, '2026年12月.pdf')).toBe('2026-12')
  })

  it('本文だけで年月がそろい、ファイル名と食い違わなければそれを使う', () => {
    const rows = body('2026年12月分 給与明細', '支給日 2027年1月25日')
    expect(ymOf(rows, '12月.pdf')).toBe('2026-12')
    expect(ymOf(rows, 'a.pdf')).toBe('2026-12')
    expect(() => ymOf(rows, '1月.pdf')).toThrow('明細の年月')
  })
})

describe('源泉徴収票を読む', () => {
  const expected = {
    type: 'withholding',
    data: {
      reader: 2, year: 2025, totalPay: 5123456, afterDeduction: 3650400, deductionTotal: 1280000,
      incomeTax: 120300, socialInsurance: 765432,
    },
  }

  it('項目名から値を取る。発行日の年は使わない', () => {
    expect(parseSlipItems(items(WITHHOLDING), 'gensen.pdf')).toEqual(expected)
  })

  it('用紙の中で位置がずれていても読める', () => {
    const moved = items(WITHHOLDING).map((i) => ({ ...i, top: i.top + 60 }))
    expect(parseSlipItems(moved, 'gensen.pdf')).toEqual(expected)
  })

  it('項目名が読めない票は、様式の高さから拾う', () => {
    const numbers = WITHHOLDING.filter(([t]) => /^[\d,]+$|年/.test(t))
    expect(parseSlipItems(items(numbers), '令和7年分_源泉徴収票.pdf')).toEqual(expected)
  })
})

describe('読めなかった項目', () => {
  const full = {
    type: 'salary', totalPay: 300000, totalDed: 50000, takeHome: 250000, basePay: 280000,
    health: 1, pension: 1, employment: 1, income: 0, resident: 0,
  }
  it('0 円は読めている。無いものだけを名指しする', () => {
    expect(slipNotes(full)).toEqual([])
    expect(slipNotes({ ...full, resident: null })).toEqual(['住民税を読み取れませんでした'])
    expect(slipNotes({ ...full, type: 'bonus', resident: null, basePay: null })).toEqual([])
  })
  it('引き算が合わなければ知らせる', () => {
    expect(slipNotes({ ...full, takeHome: 14900 })).toEqual(['総支給から総控除を引いた額が手取りと一致しません'])
  })
})

it('取り込んだ月の言い方', () => {
  const r = (year, month) => ({ year, month })
  expect(periodLabel([r(2026, 12), r(2026, 10), r(2026, 11)])).toBe('2026年10〜12月')
  expect(periodLabel([r(2026, 1), r(2025, 12), r(2026, 3)])).toBe('2025年12月、2026年1・3月')
})
