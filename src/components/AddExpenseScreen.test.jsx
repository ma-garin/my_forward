import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import AddExpenseScreen from './AddExpenseScreen'
import { saveLimit, saveLivingUnit, saveVar } from '../utils/ccStorage'
import { toDateStr, todayStr, ymOfDate } from '../utils/date'
import { SaveFailedError } from '../utils/storage'

const CATEGORIES = ['食費', '日用品', '医療', '衣類']
const btn = (name) => screen.getByRole('button', { name })
const press = (...keys) => keys.forEach((k) => fireEvent.click(btn(k)))
const headerSave = () => screen.getAllByRole('button', { name: '保存' })[0]
const padSave    = () => screen.getAllByRole('button', { name: '保存' })[1]
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

function setup(props = {}) {
  const onSave = props.onSave ?? vi.fn()
  const onClose = vi.fn()
  const api = {}
  function Host() {
    const [open, setOpen] = useState(true)
    const [categories, setCategories] = useState(CATEGORIES)
    const [prefill, setPrefill] = useState(props.prefill ?? null)
    Object.assign(api, { setCategories, setPrefill })
    return (
      <AddExpenseScreen defaultDate={todayStr()} currentCardId="cash" {...props} open={open}
        prefill={prefill} categories={categories}
        onEditCategories={() => setCategories((c) => [...c, 'ペット'])}
        onSave={onSave} onClose={() => { onClose(); setOpen(false) }} />
    )
  }
  render(<Host />)
  return { onSave, onClose, api }
}

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '')
})

describe('計算の途中で保存する', () => {
  it.each([['ヘッダーの保存', headerSave], ['電卓の保存', padSave]])('%s でも計算し終えた額が入る', (_, save) => {
    const { onSave } = setup()
    press('1', '00', '+', '5', '0')
    fireEvent.click(save())
    expect(onSave.mock.calls).toEqual([[{
      cardId: 'cash',
      item: { name: '食費', payee: '', amount: 150, category: '食費', date: todayStr(), spendType: '消費', sign: undefined },
    }]])
  })
})

describe('入力の途中', () => {
  it('カテゴリを足しても、打った内容が残り、履歴も積み増さない', () => {
    setup()
    press('9', '8', '0')
    fill('支払先', 'ニトリ'); fill('項目名', '棚')
    const depth = window.history.length
    press('カテゴリ設定')
    expect(screen.getByTestId('amount-display')).toHaveTextContent('¥980')
    expect(screen.getByLabelText('支払先')).toHaveValue('ニトリ')
    expect(screen.getByLabelText('項目名')).toHaveValue('棚')
    expect(window.history.length).toBe(depth)
    fireEvent.mouseDown(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: 'ペット' })).toBeInTheDocument()
  })

  it('重ねた画面が閉じただけの「戻る」では閉じない', () => {
    const { onClose } = setup()
    fireEvent.popState(window)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('共有から別の内容が届いたら、その内容で作り直す', async () => {
    const { api } = setup()
    press('5')
    await waitFor(() => { api.setPrefill({ amount: '1200', name: '本' }) })
    expect(screen.getByTestId('amount-display')).toHaveTextContent('¥1,200')
    expect(screen.getByLabelText('項目名')).toHaveValue('本')
  })
})

describe('保存できない理由', () => {
  it('金額が 0 のとき', () => {
    const { onSave } = setup()
    fireEvent.click(headerSave())
    expect(screen.getByRole('alert')).toHaveTextContent('金額を入れると保存できます')
    expect(onSave).not.toHaveBeenCalled()
    press('5')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('日付を空にしたとき（undefined と出さず、保存もしない）', () => {
    const { onSave } = setup()
    fill('日付', '')
    expect(screen.getByText('日付を選んでください')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('undefined')
    press('5')
    fireEvent.click(headerSave())
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('保存のあと', () => {
  it.each([
    ['例外を投げた', () => { throw new SaveFailedError() }],
    ['false を返した', () => false],
  ])('%s ら閉じず、入力を残す', async (_, impl) => {
    const { onClose } = setup({ onSave: vi.fn(impl) })
    press('5', '00')
    fill('項目名', '昼食')
    fireEvent.click(headerSave())
    expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした')
    await new Promise((r) => setTimeout(r, 30))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('項目名')).toHaveValue('昼食')
    expect(screen.getByTestId('amount-display')).toHaveTextContent('¥500')
  })

  it('続けて 2 回押しても 1 件だけ入り、閉じる', async () => {
    const { onSave, onClose } = setup()
    press('5', '00')
    const save = headerSave()
    fireEvent.click(save); fireEvent.click(save)
    expect(onSave).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(screen.queryByText('支出を追加')).toBeNull()
  })

  it('連続入力では閉じず、金額・支払先・項目名・返金だけを空にする', () => {
    const { onSave, onClose } = setup()
    press('連続入力', '返金', '浪費', '昨日', '5', '00')
    fill('支払先', 'ニトリ')
    const save = headerSave()
    fireEvent.click(save); fireEvent.click(save)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('支払先')).toHaveValue('')
    expect(btn('返金')).toHaveAttribute('aria-pressed', 'false')
    expect(btn('浪費')).toHaveAttribute('aria-pressed', 'true')
    expect(btn('昨日')).toHaveAttribute('aria-pressed', 'true')
    press('7')
    fireEvent.click(headerSave())
    expect(onSave.mock.calls[1][0].item).toMatchObject({ amount: 7, payee: '', sign: undefined, spendType: '浪費' })
  })
})

describe('支払先の候補', () => {
  beforeEach(() => {
    const ym = ymOfDate()
    saveVar('cash', ym, [
      { id: 'a', amount: 1, payee: 'ユニクロ', name: 'シャツ', category: '衣類', spendType: '浪費', date: `${ym}-01` },
      { id: 'b', amount: 1, payee: 'ウエルシア', name: '薬', category: '医療', spendType: '消費', date: `${ym}-02` },
    ])
  })
  const chips = () => within(screen.getByRole('group', { name: '最近の支払先' })).getAllByRole('button').map((b) => b.textContent)

  it('最近使った順に並び、押すと項目名・カテゴリ・消費分類が埋まる', () => {
    setup()
    expect(chips()).toEqual(['ウエルシア', 'ユニクロ'])
    press('ユニクロ')
    expect(screen.getByLabelText('支払先')).toHaveValue('ユニクロ')
    expect(screen.getByLabelText('項目名')).toHaveValue('シャツ')
    expect(screen.getByRole('combobox')).toHaveTextContent('衣類')
    expect(btn('浪費')).toHaveAttribute('aria-pressed', 'true')
  })

  it('選び直すと前の補完は入れ替わるが、自分で入れた項目名は残る', () => {
    setup()
    press('ユニクロ')
    fill('支払先', ''); press('ウエルシア')
    expect(screen.getByLabelText('項目名')).toHaveValue('薬')
    fill('項目名', 'かぜ薬')
    fill('支払先', ''); press('ユニクロ')
    expect(screen.getByLabelText('項目名')).toHaveValue('かぜ薬')
  })
})

describe('日付', () => {
  it('昨日・今日を 1 タップで選べ、日付欄は読み上げでも触れる', () => {
    setup()
    const d = new Date()
    const yesterday = toDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1))
    press('昨日')
    expect(screen.getByLabelText('日付')).toHaveValue(yesterday)
    press('今日')
    expect(screen.getByLabelText('日付')).toHaveValue(todayStr())
  })
})

describe('この後の残り', () => {
  it('打つたびに動き、記録を読むのは開いたときだけ', () => {
    saveLivingUnit(20000)
    saveLimit('cash', 30000)
    saveVar('cash', ymOfDate(), [{ id: 'a', amount: 12300, category: '食費', date: todayStr() }])
    setup()
    expect(screen.getByText(/今週の生活費/)).toHaveTextContent(/^今週の生活費 残り ¥7,700$/)
    const read = vi.spyOn(Storage.prototype, 'getItem')
    press('1', '9', '8', '0')
    expect(screen.getByText(/今週の生活費/)).toHaveTextContent('今週の生活費 残り ¥7,700 → ¥5,720')
    expect(screen.getByText(/今月の上限/)).toHaveTextContent('現金 今月の上限 残り ¥17,700 → ¥15,720')
    expect(read.mock.calls.filter(([k]) => /^cc_(var|living|limit|fixed)/.test(k))).toEqual([])
    read.mockRestore()
    press('C', '9', '000'.slice(1), '0')
    expect(screen.getByText(/今週の生活費/)).toHaveTextContent('→ −¥1,300')
  })
})
