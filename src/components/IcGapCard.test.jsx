import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import IcGapCard from './IcGapCard'
import ToastHost from './ToastHost'
import { loadVar, saveVar } from '../utils/ccStorage'
import { todayStr } from '../utils/date'
import { saveIcBalance } from '../utils/icGap'

const today = todayStr()
const ym = today.slice(0, 7)
const seed = (charged, used) => {
  saveVar('smbc', ym, [{ id: 'c', name: '', payee: 'モバイルSuica', amount: charged, category: '交通費', date: today, transfer: true }])
  if (used) saveVar('suica', ym, [{ id: 'r', name: '電車', amount: used, category: '交通費', date: today }])
}
const show = (cardId, onChanged = vi.fn()) => {
  const view = render(<><IcGapCard cardId={cardId} onChanged={onChanged} /><ToastHost /></>)
  return { ...view, onChanged }
}

describe('チャージと記録の差のカード', () => {
  it('チャージして使わない支払い元と、チャージの記録が無いときは出さない', () => {
    seed(6000, 1800)
    expect(show('smbc').container).toBeEmptyDOMElement()
    expect(show('paypay').container).toBeEmptyDOMElement()
  })

  it('残高が無いうちは差だけを出し、登録ではなく残高の入力を勧める', () => {
    seed(6000, 1800)
    show('suica')
    expect(screen.getByText('差額 ¥4,200')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /として登録/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '現在の残高を入力' }))
    expect(screen.getByText('Suica の現在の残高')).toBeInTheDocument()
  })

  it('未記録分を登録でき、知らせから元に戻せる', () => {
    seed(6000, 1800)
    saveIcBalance('suica', 1200)
    const { onChanged } = show('suica')
    expect(screen.getByText('未記録 ¥3,000')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '¥3,000 を交通費として登録' }))
    expect(screen.getByText('未記録の金額はありません')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /として登録/ })).toBeNull()
    expect(loadVar('suica', ym)).toHaveLength(2)
    expect(onChanged).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    expect(loadVar('suica', ym)).toHaveLength(1)
    expect(screen.getByText('未記録 ¥3,000')).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalledTimes(2)
  })

  it('ほかの場所で記録が増えたら、描き直しで差も変わる', () => {
    seed(6000, 1800)
    const { rerender } = render(<IcGapCard cardId="suica" />)
    act(() => { saveVar('suica', ym, [{ id: 'r', name: '電車', amount: 5000, category: '交通費', date: today }]) })
    rerender(<IcGapCard cardId="suica" />)
    expect(screen.getByText('差額 ¥1,000')).toBeInTheDocument()
  })
})
