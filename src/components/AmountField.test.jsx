import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AmountField from './AmountField'
import { requestQuickAdd } from '../utils/quickAdd'

const press = (...keys) => keys.forEach((k) => fireEvent.click(screen.getByRole('button', { name: k })))

function Field({ initial = '', onChange, ...props }) {
  const [value, setValue] = useState(initial)
  return <AmountField label="金額" value={value} onChange={(v) => { setValue(v); onChange(v) }} {...props} />
}

const setup = (props) => {
  const onChange = vi.fn()
  render(<Field onChange={onChange} {...props} />)
  return onChange
}
const open = () => fireEvent.click(screen.getByLabelText('金額'))

describe('金額の欄', () => {
  it('計算の途中で「完了」を押しても、計算し終えた額になる', () => {
    const onChange = setup()
    open()
    press('1', '00', '+', '5', '0', '完了')
    expect(onChange.mock.calls).toEqual([['150']])
  })

  it('「確認」でも同じ', () => {
    const onChange = setup()
    open()
    press('1', '00', '×', '3', '確認')
    expect(onChange.mock.calls).toEqual([['300']])
  })

  it('シートの外を押したときも、打ち直した額で確定する', () => {
    const onChange = setup({ initial: '1000' })
    open()
    press('+', '5', '00')
    fireEvent.click(document.querySelector('.MuiBackdrop-root'))
    expect(onChange.mock.calls).toEqual([['1500']])
  })

  it('何も打たずに外を押したら変えない', () => {
    const onChange = setup({ initial: '1000' })
    open()
    fireEvent.click(document.querySelector('.MuiBackdrop-root'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('マイナスになる式は確定できない（符号を落として正の額にしない）', () => {
    setup({ allowZero: true })
    open()
    press('C', '1', '00', '−', '4', '00')
    expect(screen.getByRole('button', { name: '確認' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '完了' })).toBeDisabled()
  })

  it('autoFocus なら最初から電卓が開いていて、今の額から始まる', () => {
    const onChange = setup({ initial: '8000', autoFocus: true })
    press('1文字削除', '確認')
    expect(onChange.mock.calls).toEqual([['800']])
  })

  it('外から「支出を追加」が開くときは、打った額を入れて電卓を閉じる', async () => {
    const onChange = setup()
    open()
    press('5', '00')
    act(() => requestQuickAdd())
    expect(onChange.mock.calls).toEqual([['500']])
    await waitFor(() => expect(screen.queryByRole('button', { name: '確認' })).toBeNull())
  })

  it('キーボードでも開ける', () => {
    setup()
    fireEvent.keyDown(screen.getByLabelText('金額'), { key: 'Enter' })
    expect(screen.getByRole('button', { name: '確認' })).toBeInTheDocument()
  })
})
