import { describe, it, expect, beforeEach } from 'vitest'
import { DEFAULT_CARD_LIST, saveCards } from './ccStorage'
import { livingBudgetFor, livingSpentFor, monthlyBalance, yearlyBalance } from './monthly'

beforeEach(() => {
  localStorage.clear()
  saveCards(DEFAULT_CARD_LIST)
})

const putSalary = (map) => {
  localStorage.setItem('cc_salary_override_by_ym', JSON.stringify(map))
  localStorage.setItem('cc_salary_override_migrated_v1', '1')
}
const putOther = (map) => localStorage.setItem('cc_other_income_by_ym', JSON.stringify(map))
const putVar = (cardId, ym, list) =>
  localStorage.setItem(`cc_var_${cardId}_${ym}`, JSON.stringify(list))
const buy = (id, amount, date) =>
  ({ id, name: '買い物', amount, category: 'その他', spendType: '消費', date })

// カードを通さない固定費（家賃など）。入れていなければ 0
const putRent = (amount) =>
  localStorage.setItem('cc_summary_fixed', JSON.stringify([{ id: 's1', label: '家賃', amount }]))
const putSim = (months) =>
  localStorage.setItem('salary_simulation_monthly', JSON.stringify({ version: 1, migratedLegacy: true, months }))
// 2026 年の途中。JCB（15 日締め）の今の請求月は 2026-08
const MID_YEAR = new Date(2026, 7, 20)
// 2026-07 サイクル（7/16〜8/15）の途中
const IN_JULY = new Date(2026, 6, 25)
const YEAR_END = new Date(2027, 0, 20)

describe('生活費予算', () => {
  it('その月だけ 0 円に変えた月は 0 円（週予算に戻らない）', () => {
    localStorage.setItem('cc_living_unit', '10000')
    localStorage.setItem('cc_living_override_jcb_2026-12', '0')
    expect(livingBudgetFor('2026-12')).toBe(0)
  })

  it('週予算 × その請求月の週数', () => {
    localStorage.setItem('cc_living_unit', '10000')
    // 2026-07 サイクル = 7/16〜8/15。金曜は 7/17,24,31 と 8/7,14 の 5 回
    expect(livingBudgetFor('2026-07')).toBe(50000)
    // 2026-08 サイクル = 8/16〜9/15。金曜は 8/21,28 と 9/4,11 の 4 回
    expect(livingBudgetFor('2026-08')).toBe(40000)
  })

  it('月によって週数が変わる（今日を見ない）', () => {
    localStorage.setItem('cc_living_unit', '10000')
    const all = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']
      .map((m) => livingBudgetFor(`2026-${m}`))
    expect(new Set(all).size).toBeGreaterThan(1)
  })

  it('12月は年をまたいで数える', () => {
    localStorage.setItem('cc_living_unit', '10000')
    // 2026-12 サイクル = 12/16〜2027/1/15。金曜は 12/18,25 と 1/1,8,15 の 5 回
    expect(livingBudgetFor('2026-12')).toBe(50000)
  })

  it('手動上書きがあればそれを使う', () => {
    localStorage.setItem('cc_living_unit', '10000')
    localStorage.setItem('cc_living_override_jcb_2026-07', '30000')
    expect(livingBudgetFor('2026-07')).toBe(30000)
  })

  it('週数は主に使うカードの締め日で数える', () => {
    localStorage.setItem('cc_living_unit', '10000')
    saveCards(DEFAULT_CARD_LIST.map((c) => ({ ...c, primary: c.id === 'smbc' })))
    // 月末締めの 2026-07 = 7/1〜7/31。金曜は 7/3,10,17,24,31 の 5 回、8 月は 4 回
    expect(livingBudgetFor('2026-07')).toBe(50000)
    expect(livingBudgetFor('2026-08')).toBe(40000)
    // 2027-01 = 1/1,8,15,22,29 の 5 回。JCB なら 1/16〜2/15 で 4 回
    expect(livingBudgetFor('2027-01')).toBe(50000)
    saveCards(DEFAULT_CARD_LIST)
    expect(livingBudgetFor('2027-01')).toBe(40000)
  })

  it('支払い元が 1 つも無くても落ちない', () => {
    saveCards([])
    expect(livingBudgetFor('2026-08')).toBe(40000)
    expect(monthlyBalance('2026-08').cards).toBe(0)
  })

  it('週予算を 0 にすれば 0', () => {
    localStorage.setItem('cc_living_unit', '0')
    expect(livingBudgetFor('2026-07')).toBe(0)
  })

  it('未設定なら既定の週予算（10,000）を使う', () => {
    expect(livingBudgetFor('2026-07')).toBe(50000)
  })
})

describe('月次の収支', () => {
  it('収入 = 手取り + その他収入', () => {
    putSalary({ '2026-07': '271500' })
    putOther({ '2026-07': '50000' })
    const b = monthlyBalance('2026-07')
    expect(b.salary).toBe(271500)
    expect(b.other).toBe(50000)
    expect(b.income).toBe(321500)
  })

  it('賞与は、受け取る月の収入に 1 回だけ足す', () => {
    putSim({
      '2026-05': { fixed: { shokunokyuu: 0 }, overtime: 0, bonusTakeHome: '400000' },
    })
    putSalary({ '2026-05': '270000', '2026-06': '270000' })
    expect(monthlyBalance('2026-05')).toMatchObject({ salary: 270000, bonus: 400000, income: 670000 })
    expect(monthlyBalance('2026-06')).toMatchObject({ bonus: 0, income: 270000 })
  })

  it('固定費内訳は、入れるまで 0（他人の家賃を足さない）', () => {
    expect(monthlyBalance('2026-07').fixed).toBe(0)
  })

  it('支出 = カード + 固定費内訳 + 生活費予算の残り', () => {
    localStorage.setItem('cc_living_unit', '10000')
    putRent(80000)
    putVar('jcb', '2026-07', [buy('a', 20000, '2026-07-20')])
    putVar('smbc', '2026-07', [buy('b', 5000, '2026-07-21')])
    const b = monthlyBalance('2026-07', IN_JULY)
    expect(b.cards).toBe(25000)
    expect(b.fixed).toBe(80000)
    expect(b.living).toBe(50000)
    expect(b.expense).toBe(155000)
  })

  it('カードで払った食費は、生活費の予算と二重に数えない', () => {
    localStorage.setItem('cc_living_unit', '10000')
    putVar('jcb', '2026-07', [
      { ...buy('a', 12000, '2026-07-20'), category: '食費' },
      { ...buy('b', 2000, '2026-07-21'), category: '食費', sign: 1 },
      buy('c', 5000, '2026-07-22'),
    ])
    putVar('smbc', '2026-07', [{ ...buy('d', 3000, '2026-07-20'), category: '日用品' }])
    // 予算 50,000 − 使った 13,000（12,000 − 返金 2,000 + 3,000）= 残り 37,000
    expect(livingSpentFor('2026-07')).toBe(13000)
    expect(monthlyBalance('2026-07', IN_JULY)).toMatchObject({
      cards: 18000, livingBudget: 50000, livingSpent: 13000, living: 37000, expense: 55000,
    })
  })

  it('予算を超えて使ったら、残りは 0（マイナスにして支出を減らさない）', () => {
    localStorage.setItem('cc_living_unit', '10000')
    putVar('jcb', '2026-07', [{ ...buy('a', 60000, '2026-07-20'), category: '食費' }])
    expect(monthlyBalance('2026-07', IN_JULY)).toMatchObject({ cards: 60000, living: 0, expense: 60000 })
  })

  it('予算を決めていない月の返金は、そのまま支出から引く', () => {
    localStorage.setItem('cc_living_unit', '0')
    putVar('jcb', '2026-07', [{ ...buy('a', 3000, '2026-07-20'), category: '食費', sign: 1 }])
    expect(monthlyBalance('2026-07', IN_JULY)).toMatchObject({ living: 0, expense: -3000 })
  })

  it('締め日を過ぎた月は、使い残した予算を支出に入れない', () => {
    localStorage.setItem('cc_living_unit', '10000')
    putVar('jcb', '2026-07', [{ ...buy('a', 12000, '2026-07-20'), category: '食費' }])
    // 締め日（8/15）までは、残り 38,000 をこれから使うものとして見込む
    expect(monthlyBalance('2026-07', new Date(2026, 7, 15)))
      .toMatchObject({ closed: false, living: 38000, expense: 50000 })
    // 翌日からは記録だけ
    expect(monthlyBalance('2026-07', new Date(2026, 7, 16)))
      .toMatchObject({ closed: true, livingBudget: 50000, livingSpent: 12000, living: 0, expense: 12000 })
  })

  it('カードの固定費は、その月の金額で数える', () => {
    localStorage.setItem('cc_living_unit', '0')
    localStorage.setItem('cc_fixed_jcb', JSON.stringify([
      { id: 'f', name: 'ジム', amount: 8000, endYm: '2026-08', amountHistory: [{ until: '2026-06', amount: 5000 }] },
    ]))
    expect(['2026-06', '2026-07', '2026-08', '2026-09'].map((ym) => monthlyBalance(ym).cards))
      .toEqual([5000, 8000, 8000, 0])
  })

  it('返金はカード合計から差し引く', () => {
    putVar('jcb', '2026-07', [
      buy('a', 20000, '2026-07-20'),
      { ...buy('b', 3000, '2026-07-21'), sign: 1 },
    ])
    expect(monthlyBalance('2026-07').cards).toBe(17000)
  })

  it('差額と貯蓄率', () => {
    localStorage.setItem('cc_living_unit', '0')
    putSalary({ '2026-07': '300000' })
    putRent(80000)
    const b = monthlyBalance('2026-07')
    expect(b.balance).toBe(220000)
    expect(b.savingRate).toBe(73)
  })

  it('収入が無ければ貯蓄率は 0（マイナス無限にしない）', () => {
    expect(monthlyBalance('2026-07').savingRate).toBe(0)
  })

  it('実績か見込みかを持つ', () => {
    putSalary({ '2026-07': '271500' })
    expect(monthlyBalance('2026-07').isActual).toBe(true)
    expect(monthlyBalance('2026-08').isActual).toBe(false)
  })
})

describe('年次の収支', () => {
  it('12 ヶ月ぶん返す', () => {
    const y = yearlyBalance(2026, YEAR_END)
    expect(y.months).toHaveLength(12)
    expect(y.months[0].ym).toBe('2026-01')
    expect(y.months[11].ym).toBe('2026-12')
  })

  it('記録のある月だけ合計する', () => {
    localStorage.setItem('cc_living_unit', '0')
    putRent(80000)
    putSalary({ '2026-01': '300000', '2026-02': '300000' })
    const y = yearlyBalance(2026, YEAR_END)
    expect(y.filledCount).toBe(2)
    expect(y.income).toBe(600000)
    expect(y.expense).toBe(160000)
    expect(y.balance).toBe(440000)
  })

  it('まだ来ていない月は、給与の見込みが出ていても数えない', () => {
    localStorage.setItem('cc_living_unit', '0')
    putSim({ '2026-06': { fixed: { shokunokyuu: 100000, koyouOverride: 0, shotokuOverride: 0 }, overtime: 0 } })
    // 6・7・8 月ぶん（8/20 は JCB の 8 月サイクルに入っている）
    const y = yearlyBalance(2026, MID_YEAR)
    expect(y.months.filter((m) => !m.empty).map((m) => m.ym)).toEqual(['2026-06', '2026-07', '2026-08'])
    expect(y.income).toBe(300000)
    // 締め日までは前の月のサイクル
    expect(yearlyBalance(2026, new Date(2026, 7, 15)).filledCount).toBe(2)
    // 年が明けても、12 月ぶんの締め日（1/15）までは 12 月が今の月
    expect(yearlyBalance(2026, new Date(2027, 0, 10)).filledCount).toBe(7)
    expect(yearlyBalance(2027, new Date(2027, 0, 10)).filledCount).toBe(0)
  })

  it('給与を入れ始める前の月は、昔の形式の控えが残っていても数えない', () => {
    const sim = { fixed: { shokunokyuu: 250000 }, overtime: 0, bonusTakeHome: '400000' }
    localStorage.setItem('salary_simulation', JSON.stringify(sim))
    putSim({ '2026-11': sim })
    expect(yearlyBalance(2025, YEAR_END).filledCount).toBe(0)
    expect(yearlyBalance(2026, YEAR_END).months.filter((m) => !m.empty).map((m) => m.ym)).toEqual(['2026-11', '2026-12'])
    // 支出の記録がある月なら、控えの給与で収支を出す（賞与は入れた月だけ）
    putVar('jcb', '2026-05', [buy('a', 10000, '2026-05-20')])
    const may = yearlyBalance(2026, YEAR_END).months[4]
    expect(may).toMatchObject({ empty: false, bonus: 0 })
    expect(may.salary).toBeGreaterThan(0)
  })

  it('固定費しか無い月は、記録のある月に数えない', () => {
    putRent(80000)
    localStorage.setItem('cc_fixed_jcb', JSON.stringify([{ id: 'f', name: 'ジム', amount: 5000 }]))
    expect(yearlyBalance(2026, YEAR_END).filledCount).toBe(0)
  })

  it('記録の無い月を 0 円として貯蓄率を下げない', () => {
    localStorage.setItem('cc_living_unit', '0')
    putRent(80000)
    putSalary({ '2026-01': '300000' })
    const y = yearlyBalance(2026, YEAR_END)
    expect(y.avgIncome).toBe(300000)
    expect(y.avgExpense).toBe(80000)
    expect(y.savingRate).toBe(73)
  })

  it('過ぎた月の使い残した予算で、年の支出を膨らませない', () => {
    localStorage.setItem('cc_living_unit', '10000')
    putSalary({ '2026-06': '300000', '2026-07': '300000', '2026-08': '300000' })
    putVar('jcb', '2026-07', [{ ...buy('a', 20000, '2026-07-20'), category: '食費' }])
    // 6 月: 0、7 月: 20,000、今の 8 月: 予算の残り 40,000
    expect(yearlyBalance(2026, MID_YEAR)).toMatchObject({ filledCount: 3, expense: 60000 })
  })

  it('カードの記録だけでもその月は数える', () => {
    putVar('jcb', '2026-03', [buy('a', 10000, '2026-03-20')])
    const y = yearlyBalance(2026, YEAR_END)
    expect(y.filledCount).toBe(1)
    expect(y.months[2].empty).toBe(false)
  })

  it('何も無ければ合計は 0', () => {
    const y = yearlyBalance(2026, YEAR_END)
    expect(y.filledCount).toBe(0)
    expect(y.income).toBe(0)
    expect(y.savingRate).toBe(0)
  })
})
