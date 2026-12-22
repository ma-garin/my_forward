import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import SalarySettings from './SalarySettings'
import { getDataVersion } from '../utils/dataVersion'
import { getSimulatedTakeHome, loadPayMonthOffset, loadSalaryMonth, saveSalaryMonth } from '../utils/finance'
import { onToast } from '../utils/toast'

const STORE = 'salary_simulation_monthly'
const FIXED = { shokunokyuu: 300000, kenkouhoken: 15000, kouseinenkin: 27450, jyuuminzei: 20000 }

async function typeAmount(label, keys, { confirm = true } = {}) {
  fireEvent.click(screen.getByLabelText(label))
  await screen.findByRole('button', { name: '完了' })
  for (const k of keys) fireEvent.click(screen.getByRole('button', { name: k }))
  if (confirm) fireEvent.click(screen.getByRole('button', { name: '確認' }))
  else fireEvent.keyDown(screen.getByRole('button', { name: '完了' }), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('button', { name: '完了' })).toBeNull())
}

let toasts
let stopToast
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 20))
  toasts = []
  stopToast = onToast((t) => toasts.push(t))
  saveSalaryMonth('2026-08', { fixed: FIXED, overtime: 0 })
})
afterEach(() => {
  stopToast()
  vi.useRealTimers()
})

describe('給与設定', () => {
  it('開いただけでは保存しない', () => {
    const before = localStorage.getItem(STORE)
    const version = getDataVersion()
    render(<SalarySettings />)
    expect(localStorage.getItem(STORE)).toBe(before)
    expect(getDataVersion()).toBe(version)
  })

  it('保存ボタンは無く、金額を確定した時点で保存される', async () => {
    render(<SalarySettings />)
    expect(screen.queryByRole('button', { name: /保存/ })).toBeNull()
    const version = getDataVersion()
    await typeAmount('住宅手当', ['1', '5', '00', '0'])
    expect(loadSalaryMonth('2026-12').fixed.jyuutakuteate).toBe(15000)
    expect(loadSalaryMonth('2027-02').fixed.jyuutakuteate).toBe(15000)
    expect(getDataVersion()).toBeGreaterThan(version)
  })

  it('消して打ち直す途中でやめても 0 円にならない', async () => {
    render(<SalarySettings />)
    await typeAmount('基本給（職能給）', ['C'], { confirm: false })
    expect(loadSalaryMonth('2026-12').fixed.shokunokyuu).toBe(300000)
  })

  it('続けて直しても、先に入れた項目を消さない', async () => {
    render(<SalarySettings />)
    await typeAmount('残業単価（1時間）', ['C', '2', '5', '00'])
    await typeAmount('組合費', ['C', '3', '00', '0'])
    expect(loadSalaryMonth('2026-12')).toMatchObject({
      customUnit: '2500', fixed: { ...FIXED, kumiaifi: 3000 },
    })
    fireEvent.click(screen.getByRole('button', { name: '自動計算に戻す' }))
    expect(loadSalaryMonth('2026-12').customUnit).toBe('')
  })

  it('項目を足せて、消しても元に戻せる', async () => {
    render(<SalarySettings />)
    fireEvent.click(screen.getByRole('button', { name: '控除の項目を追加' }))
    fireEvent.change(screen.getByLabelText('項目名'), { target: { value: '財形' } })
    await typeAmount('金額', ['5', '00', '0'])
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    expect(loadSalaryMonth('2026-12').dedItems).toMatchObject([{ label: '財形', amount: 5000 }])

    fireEvent.click(await screen.findByRole('button', { name: '財形を削除' }))
    expect(loadSalaryMonth('2026-12').dedItems).toEqual([])
    act(() => toasts[0].action.onClick())
    expect(loadSalaryMonth('2026-12').dedItems).toMatchObject([{ label: '財形', amount: 5000 }])
  })

  it('足す支給の項目は、外さないかぎり税と雇用保険の対象になる', async () => {
    render(<SalarySettings />)
    const add = async (name, { taxable }) => {
      fireEvent.click(screen.getByRole('button', { name: '支給の項目を追加' }))
      const dialog = within(await screen.findByRole('dialog'))
      fireEvent.change(dialog.getByLabelText('項目名'), { target: { value: name } })
      const check = dialog.getByRole('checkbox', { name: '所得税・雇用保険がかかる' })
      expect(check).toBeChecked()
      if (!taxable) fireEvent.click(check)
      fireEvent.click(dialog.getByLabelText('金額'))
      await screen.findByRole('button', { name: '完了' })
      for (const k of ['5', '00', '0', '確認']) fireEvent.click(screen.getByRole('button', { name: k }))
      await waitFor(() => expect(screen.queryByRole('button', { name: '完了' })).toBeNull())
      fireEvent.click(dialog.getByRole('button', { name: '追加' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    await add('資格手当', { taxable: true })
    await add('立替金', { taxable: false })
    expect(loadSalaryMonth('2026-12').payItems).toMatchObject([
      { label: '資格手当', amount: 5000, taxable: true }, { label: '立替金', amount: 5000, taxable: false },
    ])
  })

  it('翌月に受け取るを選ぶと、12 月の給与が新しい年の税額表になる', () => {
    render(<SalarySettings />)
    expect(getSimulatedTakeHome('2026-12')).toBe(229710)
    fireEvent.click(screen.getByLabelText('翌月（1 月）に受け取る'))
    expect(loadPayMonthOffset()).toBe(1)
    expect(getSimulatedTakeHome('2026-12')).toBe(229880)
  })
})
