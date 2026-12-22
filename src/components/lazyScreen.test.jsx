import { describe, it, expect, vi, afterEach } from 'vitest'
import { createElement, Suspense } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ErrorBoundary from './ErrorBoundary'
import { lazyScreen, preloadWhenIdle, ScreenLoadError } from './lazyScreen'

const Page = () => <p>中身</p>
const show = (page) => render(
  <ErrorBoundary name="家計"><Suspense fallback={<p>読み込み中</p>}>{createElement(page)}</Suspense></ErrorBoundary>,
)

afterEach(() => vi.restoreAllMocks())

describe('lazyScreen', () => {
  it('開いたときに読み込む', async () => {
    show(lazyScreen(async () => ({ default: Page })))
    expect(screen.getByText('読み込み中')).toBeInTheDocument()
    expect(await screen.findByText('中身')).toBeInTheDocument()
  })

  it('先読みが済んでいれば、読み込み中を挟まずに出す', async () => {
    const Screen = lazyScreen(async () => ({ default: Page }))
    await Screen.preload()
    show(Screen)
    expect(screen.getByText('中身')).toBeInTheDocument()
  })

  it('先読みに失敗しても、開いたときにもう一度読みにいく', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ default: Page })
    const Screen = lazyScreen(load)
    await Screen.preload()
    show(Screen)
    expect(await screen.findByText('中身')).toBeInTheDocument()
  })

  it('読み込めなければ受け皿を出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    show(lazyScreen(async () => { throw new Error('404') }))
    expect(await screen.findByText('家計を表示できませんでした')).toBeInTheDocument()
    expect(screen.getByText('画面の読み込みに失敗しました')).toBeInTheDocument()
    expect(new ScreenLoadError().name).toBe('ScreenLoadError')
    // 描き直しでは直らないので読み直す（jsdom は遷移できず、その旨を出すだけ）
    fireEvent.click(screen.getByText('もう一度開く'))
    expect(screen.getByText('家計を表示できませんでした')).toBeInTheDocument()
  })
})

describe('preloadWhenIdle', () => {
  it('1 つずつ順に読み、途中の失敗で止まらない', async () => {
    const order = []
    const make = (name, ok = true) => lazyScreen(async () => {
      order.push(name)
      if (!ok) throw new Error(name)
      return { default: Page }
    })
    preloadWhenIdle([make('a'), make('b', false), make('c')])
    await waitFor(() => expect(order).toEqual(['a', 'b', 'c']), { timeout: 2000 })
  })
})
