import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import MonthNav from './MonthNav'

const button = (name) => screen.getByRole('button', { name })
const show = (props) => {
  const onJump = vi.fn()
  const onStep = vi.fn()
  render(<MonthNav year={2026} month={6} onStep={onStep} onJump={onJump} {...props} />)
  return { onJump, onStep }
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 8, 10) }))
afterEach(() => vi.useRealTimers())

describe('月ナビ', () => {
  it('「今月へ」は暦の今月ではなく、その画面の今へ戻る', () => {
    // 9/10 は 15 日締めだとまだ 8 月請求ぶん
    const { onJump } = show({ currentYm: '2026-08' })
    fireEvent.click(button('今月へ'))
    expect(onJump).toHaveBeenCalledWith(2026, 8)
  })

  it('年月を選ぶ画面の「今月」と目印も、その画面の今に合わせる', () => {
    const { onJump } = show({ currentYm: '2026-08' })
    fireEvent.click(button(/年月を選ぶ/))
    expect(button('8月')).toHaveAttribute('aria-current', 'date')
    expect(button('9月')).not.toHaveAttribute('aria-current')
    fireEvent.click(button('今月'))
    expect(onJump).toHaveBeenCalledWith(2026, 8)
  })

  it('今を見ているときは「今月へ」を出さない', () => {
    show({ month: 8, currentYm: '2026-08' })
    expect(screen.queryByRole('button', { name: '今月へ' })).toBeNull()
  })

  it('currentYm が無ければ暦の今月を使う', () => {
    const { onJump } = show()
    fireEvent.click(button(/年月を選ぶ/))
    fireEvent.click(button('今月'))
    expect(onJump).toHaveBeenCalledWith(2026, 9)
  })

  it('期間の説明を月の下に出す', () => {
    show({ caption: '6/16〜7/15 の利用分' })
    expect(screen.getByText('6/16〜7/15 の利用分')).toBeInTheDocument()
  })
})
