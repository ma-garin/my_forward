import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ExpenseDialog from './ExpenseDialog'
import { saveLimit, saveLivingUnit, saveVar } from '../utils/ccStorage'
import { addMonth, todayStr, ymOfDate } from '../utils/date'

const CATEGORIES = ['食費', '日用品', '通信費']
const YM = ymOfDate()
const FIXED = { id: 'f1', name: '回線', payee: 'NTT', amount: 5000, category: '通信費', day: 27, recurrence: 'monthly' }
const VAR = { id: 'v1', name: '昼食', payee: 'スシロー', amount: 1000, category: '食費', spendType: '消費', date: todayStr() }

function setup(props = {}) {
  const onSave = props.onSave ?? vi.fn()
  const onClose = vi.fn()
  render(
    <ExpenseDialog open title="編集" categories={CATEGORIES} cardId="cash" viewYm={YM} isFixed={false}
      {...props} onSave={onSave} onClose={onClose} />,
  )
  return { onSave, onClose }
}
const press = (...keys) => keys.forEach((k) => fireEvent.click(screen.getByRole('button', { name: k })))
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const choose = (label, option) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }))
  fireEvent.click(screen.getByRole('option', { name: option }))
}
const setAmount = (...keys) => {
  fireEvent.click(screen.getByLabelText('金額'))
  press('C', ...keys, '確認')
}
const save = () => fireEvent.click(screen.getByRole('button', { name: '保存', hidden: true }))

describe('固定費に足りないものがあるとき', () => {
  it('N ヶ月ごとは、基準月が無いと保存できない', () => {
    const { onSave, onClose } = setup({ isFixed: true, initial: FIXED })
    choose('繰り返し', 'N ヶ月ごと')
    save()
    expect(screen.getByText('支払い月を 1 つ選択してください')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    fill('基準月', '2026-04')
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ recurrence: 'interval', intervalMonths: 2, baseYm: '2026-04' })
  })

  it('特定月のみは、対象月が無いと保存できない', () => {
    const { onSave } = setup({ isFixed: true, initial: FIXED })
    choose('繰り返し', '特定月のみ')
    save()
    expect(screen.getByText('支払い月を選択してください')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()

    fill('対象月', '2026-04')
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ recurrence: 'once', targetYm: '2026-04', startYm: undefined, endYm: undefined })
  })

  it('特定月のみを毎月に変更すると、その月からになる（過去の月に入らない）', () => {
    const { onSave } = setup({ isFixed: true, initial: { ...FIXED, recurrence: 'once', startYm: undefined, targetYm: '2026-04' } })
    choose('繰り返し', '毎月')
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ recurrence: 'monthly', startYm: '2026-04', targetYm: undefined })
  })

  it('開いた直後は理由を出さない', () => {
    setup({ isFixed: true })
    expect(screen.queryByText(/入力してください|選択してください/)).toBeNull()
  })
})

describe('固定費の支払日と終了月', () => {
  it('31 日を選べる', () => {
    const { onSave } = setup({ isFixed: true, initial: FIXED })
    choose('支払日', '31日')
    save()
    expect(onSave.mock.calls[0][0].day).toBe(31)
  })

  it('終了月を保存する。開始より前にはできない', () => {
    const { onSave } = setup({ isFixed: true, initial: { ...FIXED, startYm: '2026-04' } })
    fill('終了月', '2026-03')
    save()
    expect(screen.getByText('開始年月（2026/04）より前の年月は指定できません')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()

    fill('終了月', '2026-11')
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ startYm: '2026-04', endYm: '2026-11' })
  })
})

describe('固定費の金額を変えたとき', () => {
  it('金額が同じなら聞かない', () => {
    const { onSave } = setup({ isFixed: true, initial: FIXED })
    expect(screen.queryByRole('radio')).toBeNull()
    save()
    expect(onSave.mock.calls[0][0].scope).toBe('from')
  })

  it('既定は見ている月から。過去の月も直すこともできる', () => {
    const { onSave } = setup({ isFixed: true, initial: FIXED })
    setAmount('8', '00', '0')
    expect(screen.getByLabelText(/月から変更（過去の月は変更しない）$/)).toBeChecked()
    fireEvent.click(screen.getByLabelText('過去の月もすべて変更'))
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ amount: 8000, scope: 'all' })
  })

  it('見ている月から始まる固定費には過去が無いので聞かない', () => {
    setup({ isFixed: true, initial: { ...FIXED, startYm: YM } })
    setAmount('8', '00', '0')
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('新しく足すときと複製には scope を付けない', () => {
    const { onSave } = setup({ isFixed: true })
    setAmount('8', '00')
    save()
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('scope')
  })
})

describe('固定費の支払い元・繰り返し方を変えたとき', () => {
  it('支払い元を変えたら、いつからかを聞く', () => {
    const { onSave } = setup({ isFixed: true, cardId: 'jcb', initial: FIXED })
    press('VISA')
    expect(screen.getByText('支払い元の変更をいつから適用しますか')).toBeInTheDocument()
    setAmount('8', '00', '0')
    expect(screen.getByText('支払い元と金額の変更をいつから適用しますか')).toBeInTheDocument()
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ cardId: 'smbc', amount: 8000, scope: 'from' })
  })

  it('繰り返し方を変えたら、基準月を選んだところで聞く', () => {
    const { onSave } = setup({ isFixed: true, initial: FIXED })
    choose('繰り返し', 'N ヶ月ごと')
    expect(screen.queryByRole('radio')).toBeNull()
    fill('基準月', YM)
    expect(screen.getByText('繰り返しの設定の変更をいつから適用しますか')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('過去の月もすべて変更'))
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ recurrence: 'interval', scope: 'all' })
  })

  it('見ている月から始まる固定費なら、支払い元を変えても聞かない', () => {
    setup({ isFixed: true, cardId: 'jcb', initial: { ...FIXED, startYm: YM } })
    press('VISA')
    expect(screen.queryByRole('radio')).toBeNull()
  })
})

describe('保存', () => {
  it('計算の途中で電卓を確定しても、計算し終えた額で保存する', () => {
    const { onSave } = setup({ initial: VAR })
    setAmount('1', '000'.slice(1), '0', '+', '5', '00')
    save()
    expect(onSave.mock.calls[0][0].amount).toBe(1500)
  })

  it.each([
    ['例外', () => { throw new Error('x') }],
    ['false', () => false],
  ])('%s なら閉じず、理由を出して入力を残す', (_, impl) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { onClose } = setup({ initial: VAR, onSave: vi.fn(impl) })
    fill('項目名', '夕食')
    save()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした')
    expect(screen.getByLabelText('項目名')).toHaveValue('夕食')
    quiet.mockRestore()
  })

  it('続けて 2 回押しても 1 回だけ保存する', () => {
    const { onSave, onClose } = setup({ initial: VAR })
    save(); save()
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('金額が 0・日付が空なら、欄の下に理由を出す', () => {
    const { onSave } = setup({ initial: { date: todayStr() } })
    fill('日付', '')
    save()
    expect(screen.getByText('日付を選択してください')).toBeInTheDocument()
    expect(screen.getByText('1 円以上の金額を入力してください')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('項目名を省くとカテゴリ名になる', () => {
    const { onSave } = setup({ initial: { ...VAR, name: '' } })
    save()
    expect(onSave.mock.calls[0][0].name).toBe('食費')
  })

  it('一覧から消した分類の記録は、見えているままの分類で保存する', () => {
    const { onSave } = setup({ initial: { ...VAR, category: '旅行' } })
    expect(screen.getByRole('combobox', { name: 'カテゴリ' })).toHaveTextContent('旅行')
    save()
    expect(onSave.mock.calls[0][0].category).toBe('旅行')
  })
})

describe('削除と複製のボタン', () => {
  it('保存済みのものにだけ「複製して追加」を出す', () => {
    setup({ initial: { date: todayStr() }, onDuplicate: vi.fn() })
    expect(screen.queryByRole('button', { name: '複製して追加' })).toBeNull()
    expect(screen.queryByRole('button', { name: '削除' })).toBeNull()
  })

  it('onDelete があれば削除できる', () => {
    const onDelete = vi.fn()
    const { onClose } = setup({ initial: VAR, onDelete })
    press('削除')
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalled()
  })
})

describe('通知の下書き', () => {
  it('前に同じ相手で登録した項目名と分類を思い出す', () => {
    saveVar('cash', addMonth(YM, -1), [{ ...VAR, name: '通話', payee: 'ドコモ', category: '通信費', date: `${addMonth(YM, -1)}-20` }])
    const { onSave } = setup({ initial: { id: 'd', source: 'vpass', payee: 'ﾄﾞｺﾓ', amount: 300, date: todayStr(), name: '' } })
    save()
    expect(onSave.mock.calls[0][0]).toMatchObject({ name: '通話', category: '通信費' })
  })
})

describe('登録後の残額', () => {
  it('編集では元の額との差だけ動き、振替にすると消える', () => {
    saveLivingUnit(20000)
    saveLimit('cash', 50000)
    saveVar('cash', YM, [VAR])
    setup({ initial: VAR })
    setAmount('3', '00', '0')
    expect(screen.getByText(/今週の生活費/)).toHaveTextContent('残額 ¥19,000 → ¥17,000')
    expect(screen.getByText(/今月の上限/)).toHaveTextContent('残額 ¥49,000 → ¥47,000')
    fireEvent.click(screen.getByRole('button', { name: 'チャージ・移動（支出に含めない）', hidden: true }))
    expect(screen.queryByText(/今週の生活費/)).toBeNull()
  })
})
