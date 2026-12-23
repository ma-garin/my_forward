import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import InboxCard from './InboxCard'
import ToastHost from './ToastHost'
import { getDataVersion, loadVar, saveVar } from '../utils/ccStorage'
import { todayStr } from '../utils/date'
import { useInbox } from '../utils/useInbox'

const CATEGORIES = ['水道光熱費', '食費', '衣類', 'その他']
const draft = (id, extra) => ({
  id, source: 'vpass', cardId: 'smbc', amount: 2990, at: new Date(2026, 7, 14, 12).getTime(),
  date: '2026-08-14', payee: `店${id}`, ...extra,
})
const put = (list) => localStorage.setItem('cc_inbox', JSON.stringify(list))
const stored = () => JSON.parse(localStorage.getItem('cc_inbox'))

function Screen() {
  const { drafts, accept, dismiss } = useInbox()
  return (
    <>
      <InboxCard drafts={drafts} onAccept={accept} onDismiss={dismiss} categories={CATEGORIES} />
      <ToastHost />
    </>
  )
}

// 確認ダイアログで項目名を入れて保存する
const saveDialog = (name = '服') => {
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByLabelText('項目名'), { target: { value: name } })
  fireEvent.click(dialog.getByRole('button', { name: '保存' }))
}

describe('未確定の支出', () => {
  it('支払い元に関係なく全部出す。6 件以上なら 5 件に畳む', () => {
    put(['1', '2', '3', '4', '5', '6', '7'].map((id, i) => draft(id, { cardId: i % 2 ? 'jcb' : 'smbc' })))
    render(<Screen />)
    expect(screen.getByText('未確定の支出 7件')).toBeInTheDocument()
    expect(screen.getByText('店5')).toBeInTheDocument()
    expect(screen.queryByText('店6')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'ほか 2 件を表示' }))
    expect(screen.getByText('店7')).toBeInTheDocument()
  })

  it('5 件なら畳まない', () => {
    put(['1', '2', '3', '4', '5'].map((id) => draft(id)))
    render(<Screen />)
    expect(screen.getByText('店5')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /件を表示/ })).toBeNull()
  })

  it('前に同じ支払先で登録した分類を行に出す', () => {
    const date = todayStr()
    saveVar('smbc', date.slice(0, 7), [{ id: 'p', name: '昼', payee: 'なか卯', amount: 500, category: '食費', spendType: '消費', date }])
    put([draft('1', { payee: 'なか卯' }), draft('2', { payee: '初めての店' }), draft('3', { payee: 'モバイルSuica' })])
    render(<Screen />)
    expect(screen.getByText('前回と同じ: 食費')).toBeInTheDocument()
    expect(screen.getByText('タップしてカテゴリを選択')).toBeInTheDocument()
    expect(screen.getByText('チャージ（支出に含めません）')).toBeInTheDocument()
  })

  it('登録は押しただけでは保存せず、保存すると請求月と支払い元を知らせる', () => {
    put([draft('1', { cardId: 'jcb' })])
    render(<Screen />)
    fireEvent.click(screen.getByRole('button', { name: '店1を登録' }))
    expect(stored()).toHaveLength(1)
    saveDialog()
    expect(screen.getByText('登録しました（2026年7月分・JCB）')).toBeInTheDocument()
    expect(loadVar('jcb', '2026-07')).toHaveLength(1)
    expect(stored()).toEqual([])
  })

  it('同じ日に同額の記録があれば、登録したうえで警告する', () => {
    saveVar('smbc', '2026-08', [{ id: 'x', name: '服', payee: 'ユニクロ', amount: 2990, category: '衣類', date: '2026-08-14' }])
    put([draft('1')])
    render(<Screen />)
    fireEvent.click(screen.getByRole('button', { name: '店1を登録' }))
    saveDialog()
    expect(screen.getByText(/登録しました（2026年8月分・VISA）。同じ日に同額の記録があります（ユニクロ ¥2,990）/)).toBeInTheDocument()
    expect(loadVar('smbc', '2026-08')).toHaveLength(2)
  })

  it('モバイルSuica の下書きは、振替が選ばれた状態で開く', () => {
    put([draft('1', { payee: 'モバイルSuica' })])
    render(<Screen />)
    fireEvent.click(screen.getByRole('button', { name: 'モバイルSuicaを登録' }))
    saveDialog('チャージ')
    expect(loadVar('smbc', '2026-08')[0].transfer).toBe(true)
  })

  it('無視は知らせから元に戻せる', () => {
    put([draft('1'), draft('2')])
    render(<Screen />)
    fireEvent.click(screen.getByRole('button', { name: '店1を無視する' }))
    expect(screen.queryByText('店1')).toBeNull()
    expect(screen.getByText('「店1」を無視しました')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    expect(stored().map((d) => d.id)).toEqual(['1', '2'])
    expect(screen.getByText('店1')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('cc_inbox_handled'))).toEqual([])
  })

  it('保存できなければ下書きは残り、登録しましたと言わない', () => {
    put([draft('1')])
    render(<Screen />)
    fireEvent.click(screen.getByRole('button', { name: '店1を登録' }))
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key.startsWith('cc_var_')) throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    saveDialog()
    vi.restoreAllMocks()
    expect(screen.queryByText(/登録しました/)).toBeNull()
    expect(stored()).toHaveLength(1)
  })

  it('開いただけでは版数が上がらない', () => {
    put([draft('1')])
    const version = getDataVersion()
    render(<Screen />)
    expect(getDataVersion()).toBe(version)
  })
})
