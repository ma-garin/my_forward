import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { saveAccounts } from '../utils/accounts'
import { DEFAULT_CARD_LIST, saveCards } from '../utils/ccStorage'
import PayabilityCard from './PayabilityCard'

const NOW = new Date(2026, 8, 20, 12)
const setup = ({ balance, accountId = 'a', updated = NOW }) => {
  saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' && accountId ? { ...c, accountId } : c)))
  localStorage.setItem('cc_var_jcb_2026-08', JSON.stringify([{ id: 'x', amount: 83200, date: '2026-08-20' }]))
  if (balance != null) saveAccounts([{ id: 'a', name: 'みずほ', balance }], updated)
  return render(<PayabilityCard />)
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }))
afterEach(() => vi.useRealTimers())

describe('引き落とし予定', () => {
  it('足りるときは、引き落とし後の残高だけを出す', () => {
    setup({ balance: 100000 })
    expect(screen.getByTestId('payment-row')).toHaveTextContent('10/13JCB¥83,200¥16,800')
    expect(screen.queryByText(/不足/)).toBeNull()
    expect(screen.queryByText(/時点/)).toBeNull()
    expect(screen.queryByText(/引き落とし口座を指定すると/)).toBeNull()
  })

  it('足りないときは不足額を見出しと行の下に出す', () => {
    setup({ balance: 61000 })
    expect(screen.getAllByText('不足 ¥22,200')).toHaveLength(2)
    expect(screen.getByTestId('payment-row')).toHaveTextContent('−¥22,200')
  })

  it('7 日以上前の残高なら、いつの値かを添える', () => {
    setup({ balance: 100000, updated: new Date(2026, 8, 13, 12) })
    expect(screen.getByText('残高は 9/13 時点')).toBeInTheDocument()
  })

  it('口座を選んでいなければ、合計と比べて選び方を案内する', () => {
    setup({ balance: 100000, accountId: null })
    expect(screen.getByText('全口座の合計')).toBeInTheDocument()
    expect(screen.getByText('カード設定で引き落とし口座を指定すると、口座ごとに表示できます')).toBeInTheDocument()
  })

  it('口座が無ければカードを出さない', () => {
    expect(setup({}).container).toBeEmptyDOMElement()
  })

  it('引き落とす請求が無ければカードを出さない', () => {
    vi.setSystemTime(new Date(2026, 9, 20))
    expect(setup({ balance: 100000 }).container).toBeEmptyDOMElement()
  })
})
