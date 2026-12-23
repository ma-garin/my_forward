import { describe, it, expect } from 'vitest'
import { saveVar } from './ccStorage'
import { saveBonusCycleSettings, savePayMonthOffset, saveSalaryMonth } from './finance'
import {
  calcFurusatoLimit, donationCredit, furusatoDonated, furusatoLimit, furusatoStatus, isFurusatoDonation,
  limitFromLevy, loadOtherDeductions, saveOtherDeductions,
} from './furusato'
import { saveExtra, saveExtraWH } from './salaryHistory'

// 月 47 万円 × 12 + 賞与 60 万円 × 2 = 684 万円。社会保険料は 7 万円 × 14 = 98 万円
const SOCIAL = { health: 23000, pension: 45000, employment: 2000 }
const salarySlip = (year, month) => ({ type: 'salary', year, month, totalPay: 470000, takeHome: 370000, ...SOCIAL })
const bonusSlip = (year, month) => ({ type: 'bonus', year, month, totalPay: 600000, takeHome: 480000, ...SOCIAL })
const months = (n) => Array.from({ length: n }, (_, i) => i + 1)
const seedSlips = (year, n = 12, bonuses = [6, 12]) => saveExtra([
  ...months(n).map((m) => salarySlip(year, m)), ...bonuses.map((m) => bonusSlip(year, m)),
])

const seedTab = (byYm) => localStorage.setItem('salary_simulation_monthly', JSON.stringify({
  version: 1, migratedLegacy: true,
  months: Object.fromEntries(Object.entries(byYm).map(([ym, { fixed, ...rest }]) => [ym, {
    fixed: { shokunokyuu: 470000, kenkouhoken: 23000, kouseinenkin: 45000, ...fixed }, overtime: 0, ...rest,
  }])),
}))

const give = (amount, date, more) => ({ id: `${date}-${amount}`, name: '', payee: 'さとふる', amount, category: 'その他', date, ...more })
const AUTUMN = new Date(2026, 8, 25)

describe('ふるさと納税の上限', () => {
  it('支給額と賞与の明細から、2026 年分の上限を出す', () => {
    seedSlips(2026)
    expect(furusatoLimit(2026, AUTUMN)).toEqual({
      income: 6840000, salaryIncome: 5056000, social: 980000,
      taxable: 3406000, rate: 20, residentLevy: 362100, limit: 106000, nearBoundary: false,
      simMonths: 0, emptyMonths: 0, filledMonths: 0, bonusEstimated: false, bonusSocialEstimated: false,
      basis: 'thisYear', source: 'months',
    })
  })

  it('2024 年分では基礎控除 48 万円で計算する', () => {
    seedSlips(2024)
    expect(furusatoLimit(2024, new Date(2024, 8, 25))).toMatchObject({
      income: 6840000, salaryIncome: 5056000, social: 980000,
      taxable: 3596000, rate: 20, residentLevy: 362100, limit: 106000,
    })
    // 調整控除 2,500 円を引く前の所得割なら 106,800 円
    expect(limitFromLevy(362100 + 2500, 20)).toBe(106800)
  })

  it.each([
    [1949000, 5], [1950000, 10], [3299000, 10], [3300000, 20], [6949000, 20], [6950000, 23],
  ])('課税所得 %i 円の税率は %i%%', (taxable, rate) => {
    // 給与収入 1,000 万円（給与所得 805 万円）から、基礎控除 48 万円と社会保険料を引く
    const r = calcFurusatoLimit({ income: 10000000, social: 8050000 - 480000 - taxable, year: 2024 })
    expect(r).toMatchObject({ taxable, rate, nearBoundary: false })
  })

  it('所得税と住民税で税率が食い違うときは、少ないほうの上限にする', () => {
    // 所得税の課税所得 177 万円は 5%、住民税の側から見ると 233 万円で 10%
    const r = calcFurusatoLimit({ income: 5000000, social: 750000, year: 2026 })
    expect(r).toMatchObject({ taxable: 1770000, residentLevy: 235500, rate: 5, nearBoundary: true })
    expect(r.limit).toBe(limitFromLevy(235500, 5))
    expect(r.limit).toBeLessThan(limitFromLevy(235500, 10))
  })

  it('所得割がかからない年収では 0 円（2,000 円の自己負担だけになる）', () => {
    expect(calcFurusatoLimit({ income: 1000000, social: 0, year: 2026 }).limit).toBe(0)
  })

  it('その他の控除を入れると上限が下がり、同じ場所のほかの設定は残る', () => {
    seedSlips(2026)
    localStorage.setItem('cc_tax_profile', JSON.stringify({ perCapitaExtra: 300 }))
    expect(saveOtherDeductions(380000)).toBe(true)
    expect(loadOtherDeductions()).toBe(380000)
    expect(furusatoLimit(2026, AUTUMN).residentLevy).toBe(362100 - 38000)
    expect(JSON.parse(localStorage.getItem('cc_tax_profile'))).toEqual({ perCapitaExtra: 300, otherDeductions: 380000 })
  })
})

describe('年収の集め方', () => {
  it('明細の無い月は給与タブの見込みで足し、何ヶ月あるかを返す', () => {
    seedSlips(2026, 9)
    seedTab({ '2026-10': {} })
    expect(furusatoLimit(2026, AUTUMN)).toMatchObject({ income: 6840000, simMonths: 3, emptyMonths: 0 })
  })

  it('給与の入っていない月は 0 のまま数え、何ヶ月あるかを返す', () => {
    seedTab({ '2026-09': {} })
    expect(furusatoLimit(2026, AUTUMN)).toMatchObject({ income: 470000 * 4, simMonths: 4, emptyMonths: 8 })
  })

  it('通勤手当は税金がかからないので年収に入れない', () => {
    seedTab({ '2026-01': { fixed: { tsuukinteate: 10000 } } })
    expect(furusatoLimit(2026, AUTUMN).income).toBe(470000 * 12)
  })

  it('自分で足した支給は、対象外と答えたものだけ年収から除く（印の無い前からの項目は入れる）', () => {
    const items = (taxable) => ({ '2026-01': { payItems: [{ id: 'a', label: '手当', amount: 10000, taxable }] } })
    seedTab(items(true))
    expect(furusatoLimit(2026, AUTUMN).income).toBe(480000 * 12)
    seedTab(items(undefined))
    expect(furusatoLimit(2026, AUTUMN).income).toBe(480000 * 12)
    seedTab(items(false))
    expect(furusatoLimit(2026, AUTUMN).income).toBe(470000 * 12)
  })

  it('明細で読めなかった社会保険料は給与タブの額で埋め、上限を多く出さない', () => {
    seedTab({ '2026-01': {} })
    seedSlips(2026)
    const full = furusatoLimit(2026, AUTUMN)
    saveExtra([
      ...months(12).map((m) => ({ ...salarySlip(2026, m), health: m <= 3 ? null : 23000 })),
      bonusSlip(2026, 6), bonusSlip(2026, 12),
    ])
    expect(furusatoLimit(2026, AUTUMN)).toEqual({ ...full, filledMonths: 3 })
  })

  it('社会保険料を読み取れない賞与は、支給額の 15% で見積もる', () => {
    saveExtra([
      ...months(12).map((m) => salarySlip(2026, m)), { ...bonusSlip(2026, 6), pension: null }, bonusSlip(2026, 12),
    ])
    expect(furusatoLimit(2026, AUTUMN)).toMatchObject({
      social: 980000 - 70000 + 90000, bonusEstimated: false, bonusSocialEstimated: true,
    })
  })

  it('翌月払いなら、前年 12 月分から数える', () => {
    savePayMonthOffset(1)
    saveExtra([{ ...salarySlip(2025, 12), totalPay: 400000 }, ...months(12).map((m) => salarySlip(2026, m))])
    expect(furusatoLimit(2026, AUTUMN).income).toBe(400000 + 470000 * 11)
  })

  it('賞与の手取りしか無ければ、8 割で割り戻して見積もる', () => {
    seedTab({ '2026-01': {}, '2026-06': {}, '2026-05': { bonusTakeHome: '480,000' } })
    const r = furusatoLimit(2026, AUTUMN)
    expect(r).toMatchObject({ income: 470000 * 12 + 600000, bonusEstimated: true })
    // 月の社会保険料は健保 23,000・厚年 45,000 と雇用保険（3 月まで 5.5/1000 で
    // 2,585、4 月から 5/1000 で 2,350）。賞与は額面の 15%
    expect(r.social).toBe(68000 * 12 + 2585 * 3 + 2350 * 9 + 90000)
  })

  it('同じ季節の賞与明細があれば、手取りからの見積もりを重ねない', () => {
    seedTab({ '2026-01': {}, '2026-05': { bonusTakeHome: '480000' }, '2026-06': {} })
    saveExtra([bonusSlip(2026, 6)])
    expect(furusatoLimit(2026, AUTUMN)).toMatchObject({ income: 470000 * 12 + 600000, bonusEstimated: false })
  })

  it('源泉徴収票があれば、その支払金額と社会保険料を使う', () => {
    seedSlips(2026)
    saveExtraWH([{ year: 2026, totalPay: 7000000, socialInsurance: 1000000 }])
    expect(furusatoLimit(2026, new Date(2026, 11, 28))).toMatchObject({
      income: 7000000, social: 1000000, basis: 'thisYear', source: 'withholding',
    })
  })

  it('1〜3 月は前年の源泉徴収票で出し、4 月からは今年の給与で出す', () => {
    seedTab({ '2027-01': {} })
    saveExtraWH([{ year: 2026, totalPay: 6840000, socialInsurance: 980000 }])
    expect(furusatoLimit(2027, new Date(2027, 2, 31))).toMatchObject({ income: 6840000, limit: 106000, basis: 'lastYear' })
    expect(furusatoLimit(2027, new Date(2027, 3, 1))).toMatchObject({ income: 470000 * 12, basis: 'thisYear' })
  })

  it('給与が何も無ければ年収 0・上限 0', () => {
    expect(furusatoLimit(2026, AUTUMN)).toMatchObject({ income: 0, social: 0, limit: 0 })
  })
})

describe('寄付の記録', () => {
  it.each([
    { category: 'ふるさと納税', payee: '北海道', name: '' },
    { category: 'その他', payee: '楽天ふるさと納税', name: '' },
    { category: 'その他', payee: 'ｻﾄﾌﾙ', name: '' },
    { category: 'その他', payee: '', name: 'フルナビ 佐賀県' },
  ])('寄付とみなす: $category / $payee / $name', (item) => {
    expect(isFurusatoDonation(item)).toBe(true)
  })

  it('ふつうの買い物は寄付とみなさない', () => {
    expect(isFurusatoDonation({ category: '食費', payee: 'セブンイレブン', name: '北海道フェア' })).toBe(false)
    expect(isFurusatoDonation({ category: '税金' })).toBe(false)
  })

  it('請求月ではなく日付の年で数え、返金は引く', () => {
    saveVar('jcb', '2025-12', [give(1000, '2025-12-31'), give(10000, '2026-01-05')])
    saveVar('jcb', '2026-12', [give(20000, '2026-12-31'), give(5000, '2027-01-04')])
    saveVar('smbc', '2026-05', [give(40000, '2026-05-10'), give(10000, '2026-05-20', { sign: 1 })])
    expect(furusatoDonated(2026)).toBe(60000)
    expect(furusatoDonated(2027)).toBe(5000)
  })
})

describe('年内の残り', () => {
  it('残りと 12/31 までの日数を出す', () => {
    seedSlips(2026)
    saveVar('smbc', '2026-05', [give(60000, '2026-05-10')])
    expect(furusatoStatus(2026, AUTUMN)).toMatchObject({
      limit: 106000, donated: 60000, remaining: 46000, over: 0, daysLeft: 97,
    })
  })

  it('上限を超えたら残りは 0 で、超えた額を返す', () => {
    seedSlips(2026)
    saveVar('smbc', '2026-05', [give(120000, '2026-05-10')])
    expect(furusatoStatus(2026, AUTUMN)).toMatchObject({ remaining: 0, over: 14000 })
  })

  it('大晦日の夜は残り 0 日', () => {
    expect(furusatoStatus(2026, new Date(2026, 11, 31, 23, 50)).daysLeft).toBe(0)
  })
})

it('12 月の賞与の明細があれば、給与タブの賞与は足さない', () => {
  // 同じ賞与が年収に 2 回入ると、上限が多く出て自己負担が増える
  const now = new Date(2026, 11, 22)
  saveBonusCycleSettings({ winter: 'current' })
  saveSalaryMonth('2026-01', { fixed: { shokunokyuu: 300000 }, overtime: 0 })
  saveExtra([{ type: 'bonus', year: 2026, month: 12, totalPay: 500000, takeHome: 400000, health: 0, pension: 0, employment: 0 }])
  saveSalaryMonth('2026-12', { fixed: { shokunokyuu: 300000 }, overtime: 0, bonusTakeHome: '400000' })
  expect(furusatoLimit(2026, now).income).toBe(300000 * 12 + 500000)
})

describe('寄付で減る住民税', () => {
  // 家計タブの上限（106,000 円）と同じ所得割
  const LEVY = 362100

  it('自己負担の 2,000 円を除いた額。寄付が無い・2,000 円以下なら 0', () => {
    seedSlips(2026)
    expect(donationCredit(2026, LEVY, AUTUMN).credit).toBe(0)
    saveVar('smbc', '2026-08', [give(2000, '2026-08-10')])
    expect(donationCredit(2026, LEVY, AUTUMN).credit).toBe(0)
    saveVar('smbc', '2026-08', [give(50000, '2026-08-10')])
    expect(donationCredit(2026, LEVY, AUTUMN)).toEqual({ donated: 50000, limit: 106000, credit: 48000 })
  })

  it('上限の目安を超えた分は数えない。給与が無ければ 0', () => {
    saveVar('smbc', '2026-08', [give(150000, '2026-08-10')])
    expect(donationCredit(2026, LEVY, AUTUMN).credit).toBe(0)
    seedSlips(2026)
    expect(donationCredit(2026, LEVY, AUTUMN)).toEqual({ donated: 150000, limit: 106000, credit: 104000 })
  })

  it('扶養や保険料の控除で所得割が少ない人には、その所得割から出した上限を使う', () => {
    // 支払 400 万円・社会保険料 60 万円・所得控除 252 万円（扶養と生命保険料を含む）
    saveExtraWH([{
      year: 2026, totalPay: 4000000, afterDeduction: 2760000, deductionTotal: 2520000, socialInsurance: 600000,
    }])
    saveVar('smbc', '2026-08', [give(40000, '2026-08-10')])
    expect(furusatoLimit(2026, AUTUMN).limit).toBe(42100)
    expect(donationCredit(2026, 85000, AUTUMN)).toEqual({ donated: 40000, limit: 22000, credit: 20000 })
  })
})
