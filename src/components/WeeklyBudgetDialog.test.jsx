import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WeeklyBudgetDialog from './WeeklyBudgetDialog'
import { loadLivingOverride, loadLivingUnit, saveLivingOverride, saveLivingUnit } from '../utils/ccStorage'
import { livingBudgetFor } from '../utils/monthly'

// 2026-12 の請求月（12/16〜1/15）は 5 週
const YM = '2026-12'
const open = () => {
  const onClose = vi.fn()
  render(<WeeklyBudgetDialog ym={YM} onClose={onClose} />)
  return onClose
}
beforeEach(() => { saveLivingUnit(12000) })

it('案内に出した額が、保存したあとのその月の予算になる', async () => {
  open()
  expect(screen.getByText('この月は 5週 × ¥12,000 = ¥60,000 になります')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '保存' }))
  expect(livingBudgetFor(YM)).toBe(60000)
})

describe('この月だけの予算があるとき', () => {
  beforeEach(() => { saveLivingOverride(YM, 30000) })

  it('週予算を保存しても変わらないことを、変わると書かずに伝える', async () => {
    open()
    expect(screen.queryByText(/= ¥60,000 になります/)).toBeNull()
    expect(screen.getByText(/この月だけの予算 ¥30,000 のままです/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(livingBudgetFor(YM)).toBe(30000)
  })

  it('週予算に戻すのは、保存を押したとき', async () => {
    const user = userEvent.setup()
    const onClose = open()
    await user.click(screen.getByRole('button', { name: 'この月も週予算で計算する' }))
    expect(screen.getByText('この月は 5週 × ¥12,000 = ¥60,000 になります')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(loadLivingOverride(YM)).toBe(30000)

    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onClose).toHaveBeenCalled()
    expect([loadLivingOverride(YM), loadLivingUnit(), livingBudgetFor(YM)]).toEqual([null, 12000, 60000])
  })
})
