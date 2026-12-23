import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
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

it('開いたらすぐ打てる。案内に出した額が、保存したあとのその月の予算になる', async () => {
  const user = userEvent.setup()
  open()
  const pad = within(screen.getByRole('dialog', { name: '週予算（円）の入力' }))
  for (const key of ['C', '8', '00', '0']) await user.click(pad.getByRole('button', { name: key }))
  await user.click(pad.getByRole('button', { name: '確認' }))

  expect(screen.getByText('この月は 5週 × ¥8,000 = ¥40,000 になります')).toBeInTheDocument()
  await user.click(await screen.findByRole('button', { name: '保存' }))
  expect([loadLivingUnit(), livingBudgetFor(YM)]).toEqual([8000, 40000])
})

describe('この月のみの予算があるとき', () => {
  beforeEach(() => { saveLivingOverride(YM, 30000) })

  it('週予算を保存しても変わらないことを、変わると書かずに伝える', async () => {
    open()
    // 電卓を出すと案内が隠れるので、このときは出さない
    expect(screen.queryByRole('dialog', { name: '週予算（円）の入力' })).toBeNull()
    expect(screen.queryByText(/= ¥60,000 になります/)).toBeNull()
    expect(screen.getByText(/個別に設定した予算 ¥30,000 を維持します/)).toBeInTheDocument()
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
