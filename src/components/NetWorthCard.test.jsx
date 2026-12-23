import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { loadAccounts, loadNetWorthHistory, saveAccounts } from '../utils/accounts'
import { DEFAULT_CARD_LIST, saveCards } from '../utils/ccStorage'
import { onToast } from '../utils/toast'
import NetWorthCard from './NetWorthCard'

const NOW = new Date(2026, 8, 20, 12)
const OLD = new Date(2026, 8, 10, 12)
const spend = (ym, amount) =>
  localStorage.setItem(`cc_var_jcb_${ym}`, JSON.stringify([{ id: ym, amount, date: `${ym}-20` }]))

let toasts
let offToast
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  saveCards(DEFAULT_CARD_LIST)
  toasts = []
  offToast = onToast((t) => toasts.push(t))
})
afterEach(() => { offToast(); vi.useRealTimers() })

const open = async (name) => userEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
const button = (name) => screen.getByRole('button', { name })

describe('純資産', () => {
  it('締めて引き落としを待っている分も、未払いとして引く', async () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 100000 }], NOW)
    spend('2026-08', 83200)
    spend('2026-09', 5000)
    render(<NetWorthCard />)
    expect(screen.getByTestId('net-worth')).toHaveTextContent('¥11,800')
    await waitFor(() => expect(loadNetWorthHistory()).toEqual([{ ym: '2026-09', value: 11800 }]))
  })

  it('口座が無いときは、その場から足せる', async () => {
    const onChanged = vi.fn()
    render(<NetWorthCard onChanged={onChanged} />)
    await userEvent.click(button('残高を入力'))
    await userEvent.type(screen.getByLabelText('名前'), 'ゆうちょ')
    await userEvent.click(button('保存'))
    expect(loadAccounts()).toEqual([
      expect.objectContaining({ name: 'ゆうちょ', balance: 0, updatedAt: NOW.toISOString() }),
    ])
    expect(onChanged).toHaveBeenCalledTimes(1)
  })
})

describe('いつの残高か', () => {
  it('口座ごとに日付を出し、7 日以上前なら更新を促す', async () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 100000 }], OLD)
    render(<NetWorthCard />)
    expect(screen.getByText('9/10 時点')).toBeInTheDocument()
    expect(screen.getByText(/残高の更新から日数が経過しています/)).toBeInTheDocument()

    // 額が同じでも、確かめて保存すれば今日の値になる
    await open('みずほ')
    await userEvent.click(button('保存'))
    expect(await screen.findByText('9/20 時点')).toBeInTheDocument()
    expect(screen.queryByText(/残高の更新から日数が経過しています/)).toBeNull()
  })

  it('名前だけ直したときは、今日の値にしない', async () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 100000 }], OLD)
    render(<NetWorthCard />)
    await open('みずほ')
    await userEvent.type(screen.getByLabelText('名前'), '銀行')
    await userEvent.click(button('保存'))
    expect(loadAccounts()).toEqual([{ id: 'a', name: 'みずほ銀行', balance: 100000, updatedAt: OLD.toISOString() }])
  })
})

describe('口座の削除', () => {
  it('消したあと「元に戻す」で、日付も含めて戻る', async () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 100000 }, { id: 'b', name: 'ゆうちょ', balance: 500 }], OLD)
    const before = loadAccounts()
    render(<NetWorthCard />)
    await open('みずほ')
    await userEvent.click(button('削除'))
    expect(loadAccounts().map((a) => a.id)).toEqual(['b'])
    expect(toasts.at(-1)).toMatchObject({ message: '「みずほ」を削除しました', action: { label: '元に戻す' } })

    act(() => toasts.at(-1).action.onClick())
    expect(loadAccounts()).toEqual(before)
    expect(screen.getByText('みずほ')).toBeInTheDocument()
  })
})
