import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { DEFAULT_CARD_LIST, saveCards } from './utils/ccStorage'
import { bumpDataVersion } from './utils/dataVersion'
import { takePendingQuickAdd } from './utils/quickAdd'
import { toast, toastUndo } from './utils/toast'
import { clearStickyState } from './utils/useStickyState'

/**
 * アプリの外からの呼び出し（ショートカット・共有）と、画面をまたいだ「元に戻す」。
 * クレカと支出一覧は本物を使う。どちらも、入力中の画面を失わないことが要点。
 */
const device = vi.hoisted(() => ({}))
const plugin = vi.hoisted(() => new Proxy({}, {
  get: (_, key) => {
    if (key === 'then') return undefined
    if (key !== 'addListener') return async () => ({})
    return async (name, fn) => { device[name] = fn; return { remove() {} } }
  },
}))
vi.mock('@capacitor/core', async (original) => ({
  ...(await original()),
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false, getPlatform: () => 'android' },
  registerPlugin: () => plugin,
}))
vi.mock('@capacitor/app', () => ({ App: plugin }))
vi.mock('./utils/useKeyboardInset', () => ({ useKeyboardInset() {} }))
vi.mock('./tabs/Kakeibo', () => ({
  default: () => <button onClick={bumpDataVersion}>家計で保存</button>,
}))

const buy = (id, amount, date) => ({ id, name: id, payee: '', amount, category: '食費', spendType: '消費', date })
const button = (name) => screen.getByRole('button', { name })
const goTab = (name) => fireEvent.click(
  within(screen.getByRole('navigation', { name: '画面の切り替え' })).getByRole('button', { name }))
const isTab = (name) => within(screen.getByRole('navigation', { name: '画面の切り替え', hidden: true }))
  .getByRole('button', { name, hidden: true }).getAttribute('aria-current') === 'page'
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)) })
const shortcut = async () => { await act(async () => device.appUrlOpen({ url: 'myforward://add' })); await settle() }
const share = async (text) => { await act(async () => device.sharedText({ text })); await settle() }
const back = async () => { await act(async () => window.history.back()); await settle() }
const addScreen = () => screen.queryByRole('dialog', { name: '支出を追加' })
const search = () => screen.queryByRole('dialog', { name: '支出を検索' })
const undo = () => fireEvent.click(screen.getByRole('button', { name: '元に戻す', hidden: true }))
const start = async () => { render(<App />); await settle() }

beforeEach(() => {
  clearStickyState()
  takePendingQuickAdd()
  saveCards(DEFAULT_CARD_LIST)
  window.history.replaceState(null, '')
})
afterEach(settle)

describe('ショートカット・共有', () => {
  it('ほかのタブで保存した直後でも開き、共有した内容が入っている', async () => {
    await start()
    goTab('家計')
    fireEvent.click(await screen.findByText('家計で保存'))
    await share('ユニクロ 2,990円')
    expect(isTab('クレカ')).toBe(true)
    expect(addScreen()).toBeInTheDocument()
    expect(screen.getByTestId('amount-display')).toHaveTextContent('2,990')
    expect(screen.getByLabelText('項目名')).toHaveValue('ユニクロ')
  })

  it('入力中にもう一度押しても、打った内容は残る', async () => {
    await start()
    await shortcut()
    fireEvent.change(screen.getByLabelText('支払先'), { target: { value: '入力中' } })
    await shortcut()
    expect(screen.getByLabelText('支払先')).toHaveValue('入力中')
    await share('ユニクロ 2,990円')
    expect(screen.getByLabelText('項目名')).toHaveValue('ユニクロ')
  })

  it('設定の中のページを開いていたら、設定を閉じてから開く。戻るは 1 回で終わる', async () => {
    await start()
    fireEvent.click(button('設定を開く'))
    fireEvent.click(await screen.findByText('アプリ情報'))
    await screen.findByRole('dialog', { name: 'アプリ情報' })
    await shortcut()
    await waitFor(() => expect(addScreen()).toBeInTheDocument())
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /アプリ情報|設定/ })).toBeNull())
    await back()
    expect(addScreen()).toBeNull()
    expect(window.history.state).toBeNull()
  })

  it('電卓を開いたままでも開き、打った額は残る。履歴に電卓の段を残さない', async () => {
    await start()
    goTab('給与')
    const field = await screen.findByLabelText('残業単価（1時間）')
    fireEvent.click(field)
    for (const key of ['C', '3', '00', '0']) fireEvent.click(button(key))
    await shortcut()
    expect(addScreen()).toBeInTheDocument()
    expect(field).toHaveValue('3,000')
    await waitFor(() => expect(window.history.state).toEqual({ addExpenseOpen: true }))
    await back()
    expect(addScreen()).toBeNull()
    expect(window.history.state).toBeNull()
  })

  it('設定を閉じている間に続けて届いても、共有の内容は消えない', async () => {
    await start()
    fireEvent.click(button('設定を開く'))
    await act(async () => {
      device.sharedText({ text: 'ユニクロ 2,990円' })
      device.appUrlOpen({ url: 'myforward://add' })
    })
    await waitFor(() => expect(addScreen()).toBeInTheDocument())
    expect(screen.getByLabelText('項目名')).toHaveValue('ユニクロ')
  })

  it('検索を開いていたら、検索を閉じてから開く', async () => {
    await start()
    goTab('支出一覧')
    fireEvent.click(await screen.findByRole('button', { name: '支出を検索' }))
    await shortcut()
    await waitFor(() => expect(addScreen()).toBeInTheDocument())
    expect(search()).toBeNull()
    await back()
    expect(window.history.state).toBeNull()
  })
})

describe('画面を移ってからの「元に戻す」', () => {
  it('支出を入力している途中でも、打った内容と履歴はそのまま', async () => {
    await start()
    goTab('支出一覧')
    await act(async () => { toastUndo('消しました', bumpDataVersion) })
    goTab('クレカ')
    fireEvent.click(button('支出を追加'))
    fireEvent.change(screen.getByLabelText('支払先'), { target: { value: '入力中' } })
    undo()
    expect(screen.getByLabelText('支払先')).toHaveValue('入力中')
    expect(window.history.state).toEqual({ addExpenseOpen: true })
  })

  it('別のタブで消してから検索を始めても、検索は閉じずに読み直す', async () => {
    const key = 'cc_var_smbc_2026-12'
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 10) })
    try {
      await start()
      await act(async () => {
        toastUndo('消しました', () => {
          localStorage.setItem(key, JSON.stringify([buy('昼食', 1000, '2026-12-05')]))
          bumpDataVersion()
        })
      })
      goTab('支出一覧')
      fireEvent.click(await screen.findByRole('button', { name: '支出を検索' }))
      fireEvent.change(screen.getByLabelText('検索キーワード'), { target: { value: '昼食' } })
      expect(within(search()).getByText(/見つかりませんでした/)).toBeInTheDocument()
      undo()
      expect(screen.getByLabelText('検索キーワード')).toHaveValue('昼食')
      expect(await within(search()).findByRole('button', { name: /^昼食を削除$/ })).toBeInTheDocument()
      // 下の一覧も読み直している
      expect(screen.getByText(/^月合計/).nextSibling).toHaveTextContent('¥1,000')
    } finally {
      vi.useRealTimers()
    }
  })

  it('検索を開いたまま、別のタブの「表示」を押すと、検索を閉じて行き先を開く', async () => {
    await start()
    await act(async () => { toast('11月分に登録しました', { action: { label: '表示', onClick: () => {} } }) })
    goTab('支出一覧')
    fireEvent.click(await screen.findByRole('button', { name: '支出を検索' }))
    fireEvent.click(button('表示'))
    await waitFor(() => expect(isTab('クレカ')).toBe(true))
    expect(search()).toBeNull()
    expect(window.history.state).toBeNull()
  })
})
