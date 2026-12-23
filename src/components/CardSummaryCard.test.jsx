import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CARDS, DEFAULT_CARD_LIST, saveCards, saveLivingUnit, saveVar } from '../utils/ccStorage'
import { readCardCycle } from '../utils/cardCycle'
import CardSummaryCard from './CardSummaryCard'

beforeEach(() => {
  localStorage.clear()
  // JCB（15 日締め・家計の区切り）の今は 2026-11、VISA（月末締め）の今は 2026-12
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 10, 10) })
  saveCards(DEFAULT_CARD_LIST)
  saveLivingUnit(10000)
})
afterEach(() => vi.useRealTimers())

const show = (id, ym) =>
  render(<CardSummaryCard card={CARDS[id]} ym={ym} cycle={readCardCycle(id, ym)} onLimitChange={() => {}} />)

describe('1日あたりの生活費の目安', () => {
  it('家計と締め日の違うカードでは、そのカードの今の請求月に、家計の月の予算で出す', () => {
    saveVar('jcb', '2026-11', [{ id: 'a', name: 'a', amount: 5000, category: '食費', spendType: '消費', date: '2026-11-20' }])
    show('smbc', '2026-12')
    // 11/16〜12/15 の金曜は 4 回。40,000 − 5,000 を 12/15 までの 5 日で
    expect(screen.getByText('1日あたりの生活費の目安').nextSibling).toHaveTextContent('¥7,000')
    expect(screen.getByText(/家計の締め日まで残り5日/)).toHaveTextContent('¥35,000')
  })

  it('締め終わった月には出さない', () => {
    show('smbc', '2026-11')
    expect(screen.queryByText(/1日あたり/)).toBeNull()
  })

  it('家計の区切りのカードでは、今までどおり締め日とだけ書く', () => {
    show('jcb', '2026-11')
    expect(screen.getByText(/÷ 締め日まで残り5日/)).toBeInTheDocument()
  })
})
