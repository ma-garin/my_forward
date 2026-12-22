import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createTheme } from '@mui/material'
import { toast, toastUndo } from '../utils/toast'
import { pushScreen } from '../utils/useAndroidBack'
import ToastHost from './ToastHost'

const show = (fn) => act(() => { fn() })
const undoButton = () => screen.getByRole('button', { name: '元に戻す' })
const bar = () => document.querySelector('.MuiSnackbar-root')

beforeEach(() => window.history.replaceState(null, ''))

describe('続けて消したとき', () => {
  it('1 つに束ね、押すと新しい順に全部戻す', () => {
    const undone = []
    render(<ToastHost />)
    show(() => toastUndo('「忘年会」を削除しました', () => undone.push('忘年会')))
    show(() => toastUndo('「シャツ」を削除しました', () => undone.push('シャツ')))
    expect(screen.getByText('2 件の変更をしました')).toBeInTheDocument()
    show(() => toastUndo('「本」を削除しました', () => undone.push('本')))
    expect(screen.getByText('3 件の変更をしました')).toBeInTheDocument()
    fireEvent.click(undoButton())
    expect(undone).toEqual(['本', 'シャツ', '忘年会'])
  })

  it('戻したあとの次の 1 件は、戻し終えたものと束ねない', () => {
    const undo = vi.fn()
    render(<ToastHost />)
    show(() => toastUndo('1 件目を削除しました', undo))
    fireEvent.click(undoButton())
    show(() => toastUndo('2 件目を削除しました', () => {}))
    expect(screen.getByText('2 件目を削除しました')).toBeInTheDocument()
    fireEvent.click(undoButton())
    expect(undo).toHaveBeenCalledOnce()
  })

  it('束ねたら、消えるまでの時間を数え直す', () => {
    vi.useFakeTimers()
    try {
      const undo = vi.fn()
      render(<ToastHost />)
      show(() => toastUndo('1 件目を削除しました', undo))
      act(() => vi.advanceTimersByTime(5000))
      show(() => toastUndo('2 件目を削除しました', undo))
      act(() => vi.advanceTimersByTime(5000))
      fireEvent.click(undoButton())
      expect(undo).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('「見る」とは束ねない', () => {
    render(<ToastHost />)
    show(() => toastUndo('削除しました', () => {}))
    show(() => toast('11月分に入れました', { action: { label: '見る', onClick: () => {} } }))
    expect(screen.getByText('11月分に入れました')).toBeInTheDocument()
  })
})

describe('出す場所', () => {
  it('ふだんは下に、支出の追加を開いている間は上に出す（電卓をふさがない）', () => {
    render(<ToastHost />)
    show(() => toast('記録しました'))
    expect(bar()).toHaveClass('MuiSnackbar-anchorOriginBottomCenter')
    // 右下の＋は、下から 88px のところに高さ 56px で置いてある
    const bottom = [...document.styleSheets].flatMap((s) => [...s.cssRules])
      .map((r) => r.cssText).find((t) => t.includes('152px'))
    expect(bottom).toBeTruthy()

    act(() => pushScreen({ addExpenseOpen: true }))
    expect(bar()).toHaveClass('MuiSnackbar-anchorOriginTopCenter')
    act(() => {
      window.history.replaceState(null, '')
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })
    expect(bar()).toHaveClass('MuiSnackbar-anchorOriginBottomCenter')
  })

  it('閉じるまで残る知らせは、設定より上・ダイアログより下に出す（ダイアログのボタンをふさがない）', () => {
    const { zIndex } = createTheme()
    const level = () => Number(getComputedStyle(bar()).zIndex)
    render(<ToastHost />)
    show(() => toast('書き出せませんでした', { severity: 'error', duration: null }))
    expect(level()).toBeGreaterThan(zIndex.drawer)
    expect(level()).toBeLessThan(zIndex.modal)
    show(() => toast('保存しました'))
    expect(level()).toBeGreaterThan(zIndex.modal)
  })
})
