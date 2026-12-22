import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import ToastHost from '../components/ToastHost'
import { exportBackup, useRestoredExport } from './exportBackup'
import { onRestoredSave, saveFile } from './saveFile'

vi.mock('./saveFile', () => ({ saveFile: vi.fn(), onRestoredSave: vi.fn(() => () => {}) }))

const LAST = 'cc_last_export_at'

beforeEach(() => {
  saveFile.mockReset()
  render(<ToastHost />)
})

describe('結果の知らせと、書き出した日', () => {
  it.each([
    ['saved', '保存しました'], ['downloaded', 'ダウンロードしました'], ['shared', '選んだアプリに渡しました'],
    ['unverified', /^書き込みは終わりましたが、中身を読み返して確かめられませんでした。/],
  ])('%s なら「%s」と出し、書き出した日を残す', async (result, message) => {
    saveFile.mockResolvedValue(result)
    await act(async () => { expect(await exportBackup()).toBe(true) })
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(localStorage.getItem(LAST)).not.toBeNull()
  })

  it('失敗は理由を出し、書き出した日にしない', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    saveFile.mockRejectedValue(new Error('選んだ場所に書き込めませんでした'))
    await act(async () => { expect(await exportBackup()).toBe(false) })
    expect(screen.getByText('書き出せませんでした: 選んだ場所に書き込めませんでした')).toBeInTheDocument()
    expect(localStorage.getItem(LAST)).toBeNull()
    vi.restoreAllMocks()
  })

  it('読まないと困る知らせは、閉じるまで消さない。保存できた知らせは 3 秒で消える', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const shown = async (answer) => {
      saveFile.mockImplementation(answer)
      await act(async () => { await exportBackup() })
      // 消えはじめてから、消えきるまで
      for (const ms of [60_000, 1000]) await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      return !!screen.queryByRole('alert')
    }
    expect(await shown(async () => 'saved')).toBe(false)
    expect(await shown(async () => 'unverified')).toBe(true)
    expect(await shown(async () => { throw new Error('x') })).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.queryByRole('alert')).toBeNull()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
})

describe('書き出しの間にアプリが落とされたとき', () => {
  const restore = async (r) => {
    renderHook(() => useRestoredExport())
    await act(async () => onRestoredSave.mock.lastCall[0](r))
  }

  it('開き直したあとに知らせ、書き出した日も残す', async () => {
    await restore({ result: 'saved', fileName: 'myforward_backup_2026-12-22.json' })
    expect(screen.getByText('保存しました')).toBeInTheDocument()
    expect(localStorage.getItem(LAST)).not.toBeNull()
  })

  it('一部だけなら書き出した日にしない', async () => {
    await restore({ result: 'saved', fileName: 'myforward_card_2026-12-22.json' })
    expect(screen.getByText('保存しました')).toBeInTheDocument()
    expect(localStorage.getItem(LAST)).toBeNull()
  })

  it('書けていなければ、書けなかったと知らせる', async () => {
    await restore({ error: '保存するファイルが見つかりません' })
    expect(screen.getByText('書き出せませんでした: 保存するファイルが見つかりません')).toBeInTheDocument()
    expect(localStorage.getItem(LAST)).toBeNull()
  })
})
