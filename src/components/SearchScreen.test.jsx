import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material/styles'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { buildTheme } from '../theme'
import { loadVar } from '../utils/ccStorage'
import { onToast } from '../utils/toast'
import { pushScreen } from '../utils/useAndroidBack'
import SearchScreen from './SearchScreen'

const put = (key, v) => localStorage.setItem(key, JSON.stringify(v))
const buy = (id, name, amount, date, extra) =>
  ({ id, name, amount, category: '衣類', spendType: '消費', date, ...extra })
const button = (name) => screen.getByRole('button', { name })
// 戻るで手前だけ閉じるのは、テーマが渡す部品の働き
const renderInApp = (ui) => render(<ThemeProvider theme={buildTheme('light')}>{ui}</ThemeProvider>)
const type = (value) => fireEvent.change(screen.getByLabelText('検索キーワード'), { target: { value } })

let toasts, off
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 10) })
  window.history.replaceState(null, '')
  put('cc_var_smbc_2026-12', [buy('a', 'ユニクロ', 5000, '2026-12-03')])
  put('cc_var_jcb_2026-11', [buy('b', 'ユニクロ 返品', 2000, '2026-11-20', { sign: 1 })])
  put('cc_var_jcb_2025-06', [buy('c', 'ユニクロ', 700, '2025-06-20')])
  toasts = []
  off = onToast((t) => toasts.push(t))
})
afterEach(() => { off(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('検索', () => {
  it('入れる前は何ができるかを、見つからなければ次の手を出す', () => {
    render(<SearchScreen onClose={() => {}} />)
    expect(screen.getByText('店名・品名・カテゴリを入力すると、過去1年の記録を検索します')).toBeInTheDocument()
    type('しまむら')
    expect(screen.getByText('「しまむら」は過去1年の記録に見つかりませんでした')).toBeInTheDocument()
    fireEvent.click(button('過去5年に広げる'))
    expect(button('5年')).toHaveAttribute('aria-pressed', 'true')
  })

  it('期間と支払い元で絞れ、合計は返金を引く', () => {
    render(<SearchScreen onClose={() => {}} />)
    type('ユニクロ')
    expect(screen.getByText('¥3,000')).toBeInTheDocument()
    fireEvent.click(button('2年'))
    expect(screen.getByText('3件の合計（返金は差し引き）').nextSibling).toHaveTextContent('¥3,700')
    fireEvent.click(button('VISA'))
    expect(screen.getByText('1件の合計（返金は差し引き）').nextSibling).toHaveTextContent('¥5,000')
  })

  it('文字を打つたびに記録を読み直さない', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem')
    render(<SearchScreen onClose={() => {}} />)
    const readsOnOpen = read.mock.calls.filter(([k]) => k.startsWith('cc_var_')).length
    ;['ユ', 'ユニ', 'ユニクロ'].forEach(type)
    expect(read.mock.calls.filter(([k]) => k.startsWith('cc_var_'))).toHaveLength(readsOnOpen)
  })

  it('見つけた行を開いて直せる', () => {
    render(<SearchScreen onClose={() => {}} />)
    type('ユニクロ')
    fireEvent.click(button(/2026\/12\/03/))
    fireEvent.change(screen.getByLabelText('項目名'), { target: { value: 'ユニクロ 上着' } })
    fireEvent.click(button('保存'))
    expect(loadVar('smbc', '2026-12')[0].name).toBe('ユニクロ 上着')
    expect(screen.getByText(/ユニクロ 上着/)).toBeInTheDocument()
    expect(toasts.map((t) => t.message)).toEqual(['支出を更新しました'])
  })

  it('当たりが多いときは少しずつ出す', () => {
    put('cc_var_jcb_2026-10', Array.from({ length: 60 }, (_, i) => buy(`n${i}`, 'コーヒー', 100, '2026-10-20')))
    render(<SearchScreen onClose={() => {}} />)
    type('コーヒー')
    expect(screen.getAllByText(/コーヒー · JCB/)).toHaveLength(50)
    fireEvent.click(button('続きを表示（残り10件）'))
    expect(screen.getAllByText(/コーヒー · JCB/)).toHaveLength(60)
  })

  it('端末の戻るボタンでも、画面の戻るでも閉じる', async () => {
    const onClose = vi.fn()
    render(<SearchScreen onClose={onClose} />)
    expect(window.history.state).toEqual({ searchOpen: true })
    fireEvent.click(button('戻る'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('上に重ねた画面が戻るで閉じても、検索は閉じない', async () => {
    const onClose = vi.fn()
    render(<SearchScreen onClose={onClose} />)
    act(() => pushScreen({ addExpenseOpen: true }))
    await act(async () => { window.history.back() })
    await waitFor(() => expect(window.history.state).toEqual({ searchOpen: true }))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('編集を開いているときの戻るは、編集だけを閉じる', async () => {
    const onClose = vi.fn()
    renderInApp(<SearchScreen onClose={onClose} />)
    type('ユニクロ')
    fireEvent.click(button(/2026\/12\/03/))
    expect(screen.getByLabelText('項目名')).toBeInTheDocument()
    await act(async () => { window.history.back() })
    await waitFor(() => expect(screen.queryByLabelText('項目名')).toBeNull())
    expect(onClose).not.toHaveBeenCalled()
    expect(window.history.state).toEqual({ searchOpen: true })
  })

  it('編集を画面のボタンで閉じたら、積んだ履歴も残さない', async () => {
    renderInApp(<SearchScreen onClose={() => {}} />)
    type('ユニクロ')
    fireEvent.click(button(/2026\/12\/03/))
    expect(window.history.state).toEqual({ searchOpen: true, layer: expect.any(Number), layers: [expect.any(Number)] })
    fireEvent.click(button('キャンセル'))
    await waitFor(() => expect(window.history.state).toEqual({ searchOpen: true }))
  })

  it('期間を変えてから元に戻しても、選んでいる期間で読み直す', async () => {
    render(<SearchScreen onClose={() => {}} />)
    type('ユニクロ')
    fireEvent.click(button(/2026\/12\/03/))
    fireEvent.click(button('削除'))
    fireEvent.click(button('5年'))
    expect(screen.getByText(/^2件の合計/)).toBeInTheDocument()
    act(() => toasts.at(-1).action.onClick())
    expect(await screen.findByText(/^3件の合計/)).toBeInTheDocument()
  })
})
