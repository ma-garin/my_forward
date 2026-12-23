import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import CombinedSummary from './CombinedSummary'
import { DEFAULT_CARD_LIST, loadSummaryFixed, saveCards, saveLimit, saveLivingUnit, saveVar, summaryFixedForYm } from '../utils/ccStorage'
import { monthlyBalance } from '../utils/monthly'
import { onToast } from '../utils/toast'

const YM = '2026-12'
const RENT = { id: 'r', label: '家賃', amount: 80000 }
const put = (k, v) => localStorage.setItem(k, JSON.stringify(v))
const press = (...names) => names.forEach((name) => fireEvent.click(screen.getByRole('button', { name })))
const setAmount = (...keys) => {
  fireEvent.click(screen.getByLabelText('1ヶ月の金額'))
  press('C', ...keys, '確認')
}
const save = () => fireEvent.click(screen.getByRole('button', { name: '保存', hidden: true }))
const fixedAt = (ym) => monthlyBalance(ym).fixed

let toasts, off
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 10) })
  localStorage.clear()
  saveCards(DEFAULT_CARD_LIST)
  saveLivingUnit(0)
  toasts = []
  off = onToast((t) => toasts.push(t))
})
afterEach(() => { off(); vi.useRealTimers() })

describe('カード以外の固定費を直す', () => {
  const open = () => {
    put('cc_summary_fixed', [RENT])
    render(<CombinedSummary ym={YM} />)
    press('家賃 ¥80,000 を編集')
  }

  it('既定では、済んだ月の金額はそのまま', () => {
    open()
    expect(screen.queryByRole('radio')).toBeNull()
    setAmount('9', '00', '00')
    expect(screen.getByLabelText('12月から変更（過去の月は変更しない）')).toBeChecked()
    save()
    expect([fixedAt('2026-11'), fixedAt(YM)]).toEqual([80000, 90000])
  })

  it('過去の月もすべて直せる', () => {
    open()
    setAmount('9', '00', '00')
    fireEvent.click(screen.getByLabelText('過去の月もすべて変更'))
    save()
    expect([fixedAt('2026-01'), fixedAt(YM)]).toEqual([90000, 90000])
  })

  it('この月以降を削除と、済んだ月は残り、元に戻せる', () => {
    open()
    press('削除')
    press('2026年12月以降を削除')
    expect([fixedAt('2026-11'), fixedAt(YM)]).toEqual([80000, 0])
    expect(toasts.at(-1).message).toBe('「家賃」の2026年12月以降を削除しました')
    act(() => toasts.at(-1).action.onClick())
    expect(loadSummaryFixed()).toEqual([RENT])
  })

  it('過去の月からも消せる', () => {
    open()
    press('削除')
    press('過去の月も含めて削除')
    expect(loadSummaryFixed()).toEqual([])
  })
})

describe('カード以外の固定費を足す', () => {
  const add = (scopeLabel) => {
    render(<CombinedSummary ym={YM} />)
    press('固定費を追加')
    fireEvent.change(screen.getByLabelText('項目名'), { target: { value: '駐車場' } })
    setAmount('5', '00', '0')
    if (scopeLabel) fireEvent.click(screen.getByLabelText(scopeLabel))
    save()
  }

  it('既定では過去の月にも入る', () => {
    add()
    expect([fixedAt('2026-01'), fixedAt(YM)]).toEqual([5000, 5000])
  })

  it('見ている月から入れられる', () => {
    add('2026年12月から反映')
    expect(summaryFixedForYm('2026-11')).toEqual([])
    expect(summaryFixedForYm(YM)).toMatchObject([{ label: '駐車場', amount: 5000, startYm: YM }])
  })
})

describe('前の版の例の金額が無くなった端末', () => {
  const NOTICE = /以前のバージョンでは、初期値の金額/

  it('入れ直すか「無い」と答えるまで知らせる', () => {
    localStorage.setItem('cc_summary_fixed_dropped', '1')
    const { unmount } = render(<CombinedSummary ym={YM} />)
    expect(screen.getByText(NOTICE)).toBeInTheDocument()
    unmount()
    render(<CombinedSummary ym={YM} />)
    press('固定費なし')
    expect(screen.queryByText(NOTICE)).toBeNull()
  })

  it('新しく使い始めた端末には出さない', () => {
    render(<CombinedSummary ym={YM} />)
    expect(screen.queryByText(NOTICE)).toBeNull()
  })
})

it('上限を決めていない支払い元は、予定にも実績の額を使う', () => {
  put('cc_salary_override_by_ym', { [YM]: '300000' })
  localStorage.setItem('cc_salary_override_migrated_v1', '1')
  saveLimit('jcb', '100000')
  const buy = (id, amount) => ({ id, name: id, amount, category: 'その他', spendType: '消費', date: '2026-12-20' })
  saveVar('jcb', YM, [buy('a', 100000)])
  saveVar('cash', YM, [buy('b', 60000)])
  render(<CombinedSummary ym={YM} />)
  expect(screen.getByText('収支').parentElement).toHaveTextContent('収支¥140,000¥140,000')
  expect(screen.getByText(/上限が未設定の支払い元は/)).toBeInTheDocument()
})
