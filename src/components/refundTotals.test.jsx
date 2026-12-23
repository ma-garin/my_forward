import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_CARD_LIST, saveCards, saveLivingUnit, saveVar } from '../utils/ccStorage'
import { clearStickyState } from '../utils/useStickyState'
import DiagnosisCard from './DiagnosisCard'
import IncomeSummaryCard from './IncomeSummaryCard'
import LivingExpenseCard from './LivingExpenseCard'
import StatementReconcile from './StatementReconcile'
import YearlyReviewCard from './YearlyReviewCard'
import YearlySummary from './YearlySummary'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  clearStickyState()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 10) })
  saveCards(DEFAULT_CARD_LIST)
  saveLivingUnit(0)
})
afterEach(() => vi.useRealTimers())

const refund = (category) => saveVar('jcb', '2026-12', [
  { id: 'a', name: 'a', amount: 3000, category, spendType: '消費', date: '2026-12-21', sign: 1 },
])

it('返金が上回った月の額は、どの画面でも −¥3,000 と書く', async () => {
  refund('その他')
  const { container } = render(
    <>
      <IncomeSummaryCard ym="2026-12" />
      <StatementReconcile cardId="jcb" ym="2026-10" recorded={-3000} />
      <YearlySummary year={2026} cardId="jcb" version={0} />
      <YearlyReviewCard year={2026} rev={0} />
    </>,
  )
  await waitFor(() => expect(screen.queryByText(/集計中/)).toBeNull())
  expect(container.textContent).not.toContain('¥-')
  expect(container).toHaveTextContent('支出−¥3,000カード・現金−¥3,000')
  expect(container).toHaveTextContent('記録−¥3,000')
  expect(container).toHaveTextContent('合計 −¥3,000')
})

it('生活費の返金が上回った週も同じ書き方', () => {
  refund('食費')
  const { container } = render(<LivingExpenseCard ym="2026-12" />)
  expect(container).toHaveTextContent('使用額−¥3,000')
  expect(container.textContent).not.toContain('¥-')
})

it('記録が無ければ、家計診断は点数の代わりに「記録が不足しています」と出す', async () => {
  render(<DiagnosisCard ym="2026-12" rev={0} />)
  expect(await screen.findByText('記録が不足しています')).toBeInTheDocument()
})
