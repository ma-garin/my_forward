import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { bumpDataVersion } from './utils/dataVersion'
import { writeItem } from './utils/storage'
import { toast, toastUndo } from './utils/toast'
import { clearStickyState } from './utils/useStickyState'

/**
 * アプリの外枠。タブと設定の行き来で、見ていたものが失われないことと、
 * 1 か所の失敗が他へ広がらないことを見る。
 *
 * クレカ・家計・設定は本物。支出一覧と給与は、作り直されたかどうかを数えられる
 * 小さな画面に差し替える（作り直されると入力欄の中身が消える）。
 */
const broken = vi.hoisted(() => ({ kakeibo: false, appearance: false }))

vi.mock('./tabs/Kakeibo', async (original) => {
  const { default: Real } = await original()
  return {
    default: function Kakeibo() {
      if (broken.kakeibo) throw new Error('家計の表示で例外')
      return <Real />
    },
  }
})

vi.mock('./settings/AppearanceSettings', async (original) => {
  const { default: Real } = await original()
  return {
    default: function Appearance() {
      if (broken.appearance) throw new Error('外観の表示で例外')
      return <Real />
    },
  }
})

const probe = (name) => function Probe() {
  const [text, setText] = useState('')
  return (
    <>
      <input aria-label={name} value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={bumpDataVersion}>{name}で保存</button>
    </>
  )
}
vi.mock('./tabs/Cashflow', () => ({ default: probe('一覧の状態') }))
vi.mock('./tabs/SalarySimulation', () => ({ default: probe('給与の状態') }))

const nav = () => screen.getByRole('navigation', { name: '画面の切り替え' })
const goTab = (name) => fireEvent.click(within(nav()).getByRole('button', { name }))
const openSettings = () => fireEvent.click(screen.getByRole('button', { name: '設定を開く' }))
const dialog = () => screen.findByRole('dialog')
// 何も積んでいない段まで戻ったところ
const pop = () => act(() => {
  window.history.replaceState(null, '')
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
})

beforeEach(() => {
  clearStickyState()
  broken.kakeibo = false
  broken.appearance = false
  window.history.replaceState(null, '')
})
afterEach(() => vi.restoreAllMocks())

describe('タブの行き来', () => {
  it('タブの中で保存しても、離れて戻ったときに作り直さない', async () => {
    render(<App />)
    goTab('支出一覧')
    fireEvent.change(await screen.findByLabelText('一覧の状態'), { target: { value: '入力中' } })
    fireEvent.click(screen.getByText('一覧の状態で保存'))

    goTab('クレカ')
    goTab('支出一覧')
    expect(screen.getByLabelText('一覧の状態')).toHaveValue('入力中')
  })

  it('他のタブで変わったときは作り直して反映する', async () => {
    render(<App />)
    goTab('支出一覧')
    fireEvent.change(await screen.findByLabelText('一覧の状態'), { target: { value: '古い' } })
    goTab('給与')
    fireEvent.click(await screen.findByText('給与の状態で保存'))

    goTab('支出一覧')
    expect(screen.getByLabelText('一覧の状態')).toHaveValue('')
  })

  it('クレカタブで見ていた月は、他のタブで保存して戻っても残る', async () => {
    render(<App />)
    const monthOf = () => within(screen.getByRole('main')).getAllByText(/^\d{4}年\d{1,2}月$/)[0].textContent
    const before = monthOf()
    fireEvent.click(screen.getAllByRole('button', { name: '前の月' })[0])
    const moved = monthOf()
    expect(moved).not.toBe(before)

    goTab('給与')
    fireEvent.click(await screen.findByText('給与の状態で保存'))
    goTab('クレカ')
    expect(monthOf()).toBe(moved)
  })

  it('支出の追加や検索を戻るで閉じても、下のタブを作り直さない', async () => {
    render(<App />)
    goTab('支出一覧')
    fireEvent.change(await screen.findByLabelText('一覧の状態'), { target: { value: '入力中' } })
    fireEvent.click(screen.getByText('一覧の状態で保存'))
    pop()
    expect(screen.getByLabelText('一覧の状態')).toHaveValue('入力中')
  })

  it('離れたときの位置に戻る。もう一度押すと先頭へ', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    render(<App />)
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(320)
    goTab('支出一覧')
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0)
    goTab('クレカ')
    expect(scrollTo).toHaveBeenLastCalledWith(0, 320)
    goTab('クレカ')
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' })
    await screen.findByLabelText('一覧の状態')
  })

  it('今どのタブにいるかを読み上げに伝える', async () => {
    render(<App />)
    const tab = (name) => within(nav()).getByRole('button', { name })
    expect(tab('クレカ')).toHaveAttribute('aria-current', 'page')
    goTab('支出一覧')
    expect(tab('支出一覧')).toHaveAttribute('aria-current', 'page')
    expect(tab('クレカ')).not.toHaveAttribute('aria-current')
    await screen.findByLabelText('一覧の状態')
  })
})

describe('知らせのボタン', () => {
  const typeInList = async (value) =>
    fireEvent.change(await screen.findByLabelText('一覧の状態'), { target: { value } })
  const undo = () => fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))

  it('別のタブへ移ってから元に戻しても、今見えているタブに反映される', async () => {
    render(<App />)
    act(() => { toastUndo('消しました', bumpDataVersion) })
    goTab('支出一覧')
    await typeInList('戻す前')
    undo()
    expect(screen.getByLabelText('一覧の状態')).toHaveValue('')
  })

  it('出した画面にいるまま元に戻したときは、作り直さない', async () => {
    render(<App />)
    goTab('支出一覧')
    await typeInList('入力中')
    act(() => { toastUndo('消しました', bumpDataVersion) })
    undo()
    expect(screen.getByLabelText('一覧の状態')).toHaveValue('入力中')
  })

  it('設定を閉じてから元に戻しても、出ているタブに反映される', async () => {
    render(<App />)
    goTab('支出一覧')
    await screen.findByLabelText('一覧の状態')
    openSettings()
    await dialog()
    act(() => { toastUndo('カードを消しました', bumpDataVersion) })
    pop()
    await typeInList('戻す前')
    undo()
    expect(screen.getByLabelText('一覧の状態')).toHaveValue('')
  })

  it('別のタブへ移ってから「見る」を押すと、知らせを出したタブが開く', async () => {
    const show = vi.fn()
    render(<App />)
    act(() => { toast('11月分に入れました', { action: { label: '見る', onClick: show } }) })
    goTab('支出一覧')
    await screen.findByLabelText('一覧の状態')
    fireEvent.click(screen.getByRole('button', { name: '見る' }))
    expect(show).toHaveBeenCalledOnce()
    expect(within(nav()).getByRole('button', { name: 'クレカ' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('1 か所が落ちても他は使える', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('家計タブが落ちても、他のタブと設定が開け、直れば開き直せる', async () => {
    broken.kakeibo = true
    render(<App />)
    goTab('家計')
    expect(await screen.findByText('家計を表示できませんでした')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'データを書き出す' })).toBeInTheDocument()

    goTab('支出一覧')
    expect(await screen.findByLabelText('一覧の状態')).toBeInTheDocument()
    openSettings()
    expect(await within(await dialog()).findByText('データ管理')).toBeInTheDocument()
    pop()

    broken.kakeibo = false
    goTab('家計')
    fireEvent.click(screen.getByText('もう一度開く'))
    expect(screen.queryByText('家計を表示できませんでした')).not.toBeInTheDocument()
  })

  it('設定の 1 ページが落ちても、一覧に戻って別のページを開ける', async () => {
    broken.appearance = true
    render(<App />)
    openSettings()
    fireEvent.click(await within(await dialog()).findByText('外観'))
    expect(await screen.findByText('外観を表示できませんでした')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '設定の一覧へ戻る' }))
    fireEvent.click(await within(await dialog()).findByText('アプリ情報'))
    expect(await screen.findByText('データの扱い')).toBeInTheDocument()
  })
})

describe('設定の開閉', () => {
  it('ページ → 一覧 → 閉じる の順に戻る', async () => {
    render(<App />)
    openSettings()
    fireEvent.click(await within(await dialog()).findByText('アプリ情報'))
    expect(await screen.findByRole('dialog', { name: 'アプリ情報' })).toBeInTheDocument()

    act(() => window.history.back())
    expect(await screen.findByRole('dialog', { name: '設定' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '設定を閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('何も変えずに閉じたら、下のタブはそのまま。変えて閉じたら反映する', async () => {
    render(<App />)
    goTab('支出一覧')
    const field = () => screen.getByLabelText('一覧の状態')
    fireEvent.change(await screen.findByLabelText('一覧の状態'), { target: { value: '入力中' } })
    fireEvent.click(screen.getByText('一覧の状態で保存'))

    openSettings()
    await dialog()
    pop()
    expect(field()).toHaveValue('入力中')

    openSettings()
    act(() => bumpDataVersion())
    pop()
    expect(field()).toHaveValue('')
  })

  it('開いたまま読み直されても、履歴と画面が食い違わない', async () => {
    window.history.replaceState({ settings: true, page: 'appInfo' }, '')
    render(<App />)
    expect(await screen.findByRole('dialog', { name: 'アプリ情報' })).toBeInTheDocument()
  })

  it.each([
    ['支出の追加', [{ addExpenseOpen: true }], null],
    ['検索とその中の編集', [{ searchOpen: true }, { searchOpen: true, layer: 1, layers: [1] }], null],
    ['設定の中のダイアログ', [{ settings: true, page: 'appInfo' }, { settings: true, page: 'appInfo', layer: 1, layers: [1] }],
      { settings: true, page: 'appInfo' }],
  ])('%sを開いたまま読み直されても、空振りする「戻る」を残さない', async (_, steps, rest) => {
    steps.forEach((step) => window.history.pushState(step, ''))
    render(<App />)
    await waitFor(() => expect(window.history.state).toEqual(rest))
    expect(screen.queryByRole('dialog', { name: 'アプリ情報' }) !== null).toBe(rest !== null)
  })
})

describe('知らせ', () => {
  it('保存に失敗したら、どの画面にいても知らせる', async () => {
    render(<App />)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    act(() => { writeItem('cc_limit_jcb', '1') })
    expect(await screen.findByText(/保存できませんでした。/)).toBeInTheDocument()
    setItem.mockRestore()
  })
})
