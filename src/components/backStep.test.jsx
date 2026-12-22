import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Dialog, MenuItem, TextField } from '@mui/material'
import { ThemeProvider } from '@mui/material/styles'
import { buildTheme } from '../theme'
import { leaveScreen, pushScreen } from '../utils/useAndroidBack'
import AmountField from './AmountField'

const show = (ui) => render(<ThemeProvider theme={buildTheme('light')}>{ui}</ThemeProvider>)
const tick = (ms) => act(async () => { await new Promise((r) => { setTimeout(r, ms) }) })
// 戻るのは遅れて効く。着いたのを見てから、画面が受け取るまで少し待つ
const back = async () => {
  await act(async () => {
    const landed = new Promise((r) => { window.addEventListener('popstate', r, { once: true }) })
    window.history.back()
    await landed
  })
  await tick(20)
}
const press = (...names) => names.forEach((name) => fireEvent.click(screen.getByRole('button', { name })))
const visible = (text) => screen.queryByText(text) !== null
const state = () => window.history.state
const cleared = () => waitFor(() => expect(state()).toBeNull())

beforeEach(() => window.history.replaceState(null, ''))

/** 開閉を自分で持つダイアログ。children には閉じる関数を渡す */
function Box({ title, initial = true, onClose, children }) {
  const [open, setOpen] = useState(initial)
  const close = onClose ?? (() => setOpen(false))
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>{title}を開く</button>
      {open && <Dialog open onClose={close}>{title}{children?.(close)}</Dialog>}
    </>
  )
}

function Amount() {
  const [value, setValue] = useState('1000')
  return <AmountField label="金額" value={value} onChange={setValue} />
}

describe('戻るで閉じるもの', () => {
  it('電卓 → ダイアログの順に 1 枚ずつ。電卓に打った額は残る', async () => {
    show(<Box title="編集">{() => <Amount />}</Box>)
    fireEvent.click(screen.getByLabelText('金額'))
    press('C', '5', '00')
    await back()
    await waitFor(() => expect(screen.queryByRole('button', { name: '確認' })).toBeNull())
    expect(screen.getByLabelText('金額')).toHaveValue('500')
    expect(visible('編集')).toBe(true)
    await back()
    await waitFor(() => expect(visible('編集')).toBe(false))
    await cleared()
  })

  it('最初から電卓が開いているダイアログでも、先に閉じるのは電卓', async () => {
    show(<Box title="週予算">{() => <AmountField label="金額" value="1000" onChange={() => {}} autoFocus />}</Box>)
    expect(screen.getByRole('button', { name: '確認' })).toBeInTheDocument()
    await back()
    await waitFor(() => expect(screen.queryByRole('button', { name: '確認' })).toBeNull())
    expect(visible('週予算')).toBe(true)
  })

  it('選択欄を開いているときは、選択欄だけ。選び直して閉じても段は残らない', async () => {
    function Pick() {
      const [value, setValue] = useState('a')
      return (
        <TextField select label="分類" value={value} onChange={(e) => setValue(e.target.value)}>
          <MenuItem value="a">食費</MenuItem><MenuItem value="b">交通費</MenuItem>
        </TextField>
      )
    }
    show(<Box title="編集">{() => <Pick />}</Box>)
    const opened = state()
    expect(opened).toMatchObject({ layer: expect.any(Number) })
    const open = () => fireEvent.mouseDown(screen.getByRole('combobox', { hidden: true }))

    open()
    expect(screen.getByRole('option', { name: '交通費' })).toBeInTheDocument()
    await back()
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull())
    expect(visible('編集')).toBe(true)
    expect(state()).toEqual(opened)

    open()
    fireEvent.click(screen.getByRole('option', { name: '交通費' }))
    await waitFor(() => expect(state()).toEqual(opened))
    expect(screen.getByRole('combobox')).toHaveTextContent('交通費')
  })

  it('下の画面は残る。画面を閉じると、上に重なっているものも閉じる', async () => {
    pushScreen({ searchOpen: true })
    show(<Box title="編集">{() => <Amount />}</Box>)
    fireEvent.click(screen.getByLabelText('金額'))
    expect(state()).toMatchObject({ searchOpen: true, layers: [expect.any(Number), expect.any(Number)] })
    act(() => { expect(leaveScreen('searchOpen')).toBe(true) })
    await waitFor(() => expect(visible('編集')).toBe(false))
    await cleared()
    expect(leaveScreen('searchOpen')).toBe(false)
  })
})

describe('画面のボタンで閉じたとき', () => {
  it('積んだ段を残さない。何度開け閉めしても増えない', async () => {
    show(<Box title="編集">{(close) => <button type="button" onClick={close}>閉じる</button>}</Box>)
    press('閉じる')
    await cleared()
    const depth = window.history.length
    for (let i = 0; i < 3; i += 1) {
      press('編集を開く')
      expect(state()).not.toBeNull()
      press('閉じる')
      await cleared()
    }
    expect(window.history.length).toBe(depth)
  })

  it('閉じると同時に次のダイアログが開いても、戻るは 1 回で済む', async () => {
    function Swap() {
      const [step, setStep] = useState(1)
      return (
        <>
          {step === 1 && <Dialog open>編集<button type="button" onClick={() => setStep(2)}>やめる</button></Dialog>}
          {step === 2 && <Dialog open onClose={() => setStep(0)}>いつからやめますか</Dialog>}
        </>
      )
    }
    show(<Swap />)
    press('やめる')
    await tick(40)
    expect(visible('いつからやめますか')).toBe(true)
    await back()
    await waitFor(() => expect(visible('いつからやめますか')).toBe(false))
    await cleared()
  })

  it('閉じた直後に開いた画面を、片づけの戻るで閉じてしまわない', async () => {
    show(<Box title="編集">{(close) => <button type="button" onClick={close}>閉じる</button>}</Box>)
    press('閉じる')
    // 片づけが戻り始めてから、着くまでの間に積む
    await tick(0)
    pushScreen({ addExpenseOpen: true })
    await waitFor(() => expect(state()).toEqual({ addExpenseOpen: true }))
    await tick(40)
    expect(state()).toEqual({ addExpenseOpen: true })
    await back()
    await cleared()
  })
})

it('閉じられない間（復元の途中など）は開いたまま。段も積み直すので、次の戻るでも下の画面は閉じない', async () => {
  const onClose = vi.fn()
  pushScreen({ settings: true })
  show(<Box title="復元" onClose={onClose} />)
  for (const times of [1, 2]) {
    await back()
    expect(onClose).toHaveBeenCalledTimes(times)
    await waitFor(() => expect(state()).toMatchObject({ settings: true, layer: expect.any(Number) }))
  }
  expect(visible('復元')).toBe(true)
})

it('ダイアログの上に開いた画面を戻るで閉じても、ダイアログは残る', async () => {
  show(<Box title="編集" />)
  act(() => pushScreen({ addExpenseOpen: true }))
  await back()
  expect(visible('編集')).toBe(true)
  await back()
  await waitFor(() => expect(visible('編集')).toBe(false))
  await cleared()
})
