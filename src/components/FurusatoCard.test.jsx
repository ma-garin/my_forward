import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import FurusatoCard from './FurusatoCard'
import { saveVar } from '../utils/ccStorage'
import { loadOtherDeductions } from '../utils/furusato'
import { saveExtra, saveExtraWH } from '../utils/salaryHistory'
import { clearStickyState } from '../utils/useStickyState'

const at = (y, m, d) => vi.setSystemTime(new Date(y, m - 1, d, 12))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); clearStickyState() })
afterEach(() => vi.useRealTimers())

const slip = (type, month, totalPay) => ({ type, year: 2026, month, totalPay, health: 23000, pension: 45000, employment: 2000 })
const seedYear = () => saveExtra([
  ...Array.from({ length: 12 }, (_, i) => slip('salary', i + 1, 470000)),
  slip('bonus', 6, 600000), slip('bonus', 12, 600000),
])
const give = (amount) => saveVar('smbc', '2026-05', [
  { id: 'g', name: '', payee: 'さとふる', amount, category: 'その他', date: '2026-05-10' },
])
const header = (name) => screen.findByRole('button', { name })

describe('ふるさと納税のカード', () => {
  it('9 月までは畳んで、見出しに残りだけを出す', async () => {
    at(2026, 9, 25)
    seedYear()
    give(60000)
    render(<FurusatoCard />)
    const bar = await header(/^ふるさと納税\s*残額 ¥46,000$/)
    expect(bar).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('上限の目安')).toBeNull()

    fireEvent.click(bar)
    expect(screen.getByText('¥106,000')).toBeInTheDocument()
    expect(screen.getByText('¥60,000')).toBeInTheDocument()
    expect(screen.getByText('12/31 の支払いまで（残り97日）')).toBeInTheDocument()
    expect(screen.getByText('目安・年収 ¥6,840,000・社会保険料 ¥980,000')).toBeInTheDocument()
  })

  it('10〜12 月は開いて、見出しに残り日数を出す', async () => {
    at(2026, 12, 22)
    seedYear()
    render(<FurusatoCard />)
    expect(await header(/残額 ¥106,000・残り9日/)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('上限の目安')).toBeInTheDocument()
  })

  it('大晦日は「今日まで」と出す', async () => {
    at(2026, 12, 31)
    seedYear()
    render(<FurusatoCard />)
    expect(await header(/・今日まで/)).toBeInTheDocument()
  })

  it('上限を超えたら残り 0 と、超えた額を出す', async () => {
    at(2026, 12, 22)
    seedYear()
    give(120000)
    render(<FurusatoCard />)
    expect(await header(/残額 ¥0/)).toBeInTheDocument()
    expect(screen.getByText('上限超過 ¥14,000（自己負担）')).toBeInTheDocument()
  })

  it('給与が入っていなければ、次にすることだけを出す', async () => {
    at(2026, 12, 22)
    render(<FurusatoCard />)
    expect(await screen.findByText('給与タブに給与を入力すると、目安を計算できます')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText('寄付済み')).toBeNull()
  })

  it('見込みで補ったところを添える', async () => {
    at(2026, 12, 22)
    localStorage.setItem('salary_simulation_monthly', JSON.stringify({
      version: 1, migratedLegacy: true,
      months: { '2026-05': { fixed: { shokunokyuu: 400000 }, overtime: 0, bonusTakeHome: '480000' } },
    }))
    render(<FurusatoCard />)
    expect(await screen.findByText(/^目安（見込み月 8）・年収/)).toBeInTheDocument()
    expect(screen.getByText('賞与は手取りから推定')).toBeInTheDocument()
    expect(screen.getByText(/給与が未入力の月が 4ヶ月/)).toBeInTheDocument()
  })

  it('社会保険料が読めない明細があれば、何ヶ月ぶんを何で補ったかを添える', async () => {
    at(2026, 12, 22)
    seedYear()
    saveExtra([
      { ...slip('salary', 3, 470000), health: null }, { ...slip('salary', 4, 470000), pension: null },
      { ...slip('bonus', 6, 600000), health: null },
    ])
    render(<FurusatoCard />)
    expect(await screen.findByText('社会保険料を読み取れない月が 2ヶ月あり、給与タブの金額で計算しています')).toBeInTheDocument()
    expect(screen.getByText('社会保険料を読み取れない賞与は、支給額から推定しています')).toBeInTheDocument()
  })

  it('年の初めは前年の実績で計算したことと、税率の境目の扱いを添える', async () => {
    at(2027, 1, 10)
    saveExtraWH([{ year: 2026, totalPay: 5000000, socialInsurance: 750000 }])
    render(<FurusatoCard />)
    fireEvent.click(await header(/残額/))
    expect(screen.getByText(/^前年の実績で計算・/)).toBeInTheDocument()
    expect(screen.getByText('税率の境界に近いため、低めに見積もっています')).toBeInTheDocument()
  })

  it('その他の控除を入れると、保存して残りを出し直す', async () => {
    at(2026, 12, 22)
    seedYear()
    render(<FurusatoCard />)
    await header(/残額 ¥106,000/)
    fireEvent.click(screen.getByLabelText('その他の控除（1年分）'))
    const sheet = within(screen.getByRole('dialog'))
    for (const k of ['3', '8', '00', '00']) fireEvent.click(sheet.getByRole('button', { name: k }))
    fireEvent.click(sheet.getByRole('button', { name: '完了' }))
    expect(loadOtherDeductions()).toBe(380000)
    // 課税所得が 330 万円を下回り、税率が 20% から 10% に下がる
    expect(await header(/残額 ¥83,200/)).toBeInTheDocument()
  })
})
