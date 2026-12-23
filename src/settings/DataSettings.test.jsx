import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import DataSettings from './DataSettings'
import ToastHost from '../components/ToastHost'
import { downloadFile, saveFile, shareFile } from '../utils/saveFile'
import { createBackup } from '../utils/backup'

const device = vi.hoisted(() => ({ native: false }))
vi.mock('../utils/saveFile', () => ({ saveFile: vi.fn(), shareFile: vi.fn(), downloadFile: vi.fn() }))
vi.mock('@capacitor/core', async (original) => ({
  ...(await original()), Capacitor: { isNativePlatform: () => device.native },
}))
vi.mock('../components/AutoBackupList', () => ({ default: ({ rev }) => <p>控えの一覧 {rev} 回目の読み直し</p> }))

const show = () => render(<><DataSettings /><ToastHost /></>)
const choose = (text, name = 'backup.json') =>
  fireEvent.change(screen.getByLabelText('読み込むファイル'), { target: { files: [new File([text], name)] } })
const fixed = (n) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: `f${i}`, amount: 100 })))

beforeEach(() => {
  device.native = false
  for (const fn of [saveFile, shareFile, downloadFile]) fn.mockReset()
  saveFile.mockResolvedValue('downloaded')
  // 日付だけ止める（画面の待ちに使うタイマーは動かす）
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 5) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('書き出す', () => {
  it('端末の日付のファイル名で書き出し、書き出した日を残す', async () => {
    localStorage.setItem('cc_fixed_jcb', fixed(1))
    show()
    expect(screen.getByText(/書き出し履歴: なし/)).toBeInTheDocument()
    expect(screen.getByText(/自動バックアップがありません/)).toBeInTheDocument()
    expect(screen.getByText(/暗号化されていません/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '書き出す' }))
    expect(await screen.findByText('ダウンロードしました')).toBeInTheDocument()
    expect(saveFile.mock.calls[0][1]).toBe('myforward_backup_2026-12-22.json')
    expect(screen.getByText(/最終書き出し日: 2026\/12\/22/)).toBeInTheDocument()
    expect(screen.queryByText(/自動バックアップがありません/)).toBeNull()
  })

  it('アプリ版では、保存先を「ファイル」で選ぶことと、ほかのアプリへ送る道を出す', async () => {
    device.native = true
    saveFile.mockResolvedValue('saved')
    shareFile.mockResolvedValue('shared')
    localStorage.setItem('cc_fixed_jcb', fixed(1))
    show()
    expect(screen.getByText(/スマートフォンの「ファイル」の画面で選択します/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '書き出す' }))
    expect(await screen.findByText('保存しました')).toBeInTheDocument()
    expect(shareFile).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'ほかのアプリに送る' }))
    expect(await screen.findByText('選択したアプリに受け渡しました')).toBeInTheDocument()
    expect(shareFile.mock.calls[0][1]).toBe('myforward_backup_2026-12-22.json')
    expect(saveFile).toHaveBeenCalledTimes(1)
  })

  it('Web 版には、使えない「ほかのアプリに送る」を出さない', () => {
    show()
    expect(screen.queryByRole('button', { name: 'ほかのアプリに送る' })).toBeNull()
  })

  it('保存先を選ばずに閉じたときは書き出した日にしない', async () => {
    saveFile.mockResolvedValue('cancelled')
    show()
    fireEvent.click(screen.getByRole('button', { name: '書き出す' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '書き出す' })).toBeEnabled())
    expect(saveFile).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('cc_last_export_at')).toBeNull()
  })

  it('書き出しが終わったら、失敗しても控えの一覧を読み直す（上書きした元の中身が残ることがある）', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    saveFile.mockRejectedValue(new Error('選択した場所に書き込めませんでした'))
    show()
    expect(screen.getByText('控えの一覧 0 回目の読み直し')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '書き出す' }))
    expect(await screen.findByText('控えの一覧 1 回目の読み直し')).toBeInTheDocument()
  })

  it('一部だけの書き出しは、全部を書き出した日にしない。中身が無いものは押せない', async () => {
    localStorage.setItem('salary_base_data', '[{"year":2026}]')
    show()
    fireEvent.click(screen.getByRole('button', { name: '一部のみ書き出す' }))
    expect(screen.getByRole('button', { name: '給与シミュレーション' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '給与履歴' }))
    expect(await screen.findByText('ダウンロードしました')).toBeInTheDocument()
    expect(saveFile.mock.calls[0][1]).toBe('myforward_salary_history_2026-12-22.json')
    expect(localStorage.getItem('cc_last_export_at')).toBeNull()
  })
})

describe('読み込む', () => {
  const file = () => {
    localStorage.setItem('cc_cards', JSON.stringify([{ id: 'a' }, { id: 'b' }]))
    localStorage.setItem('cc_fixed_a', fixed(3))
    const text = JSON.stringify(createBackup({ now: new Date(2026, 11, 20, 21) }))
    localStorage.clear()
    return text
  }

  it('中身を見せて確認し、控えてから置き換えて知らせる', async () => {
    const text = file()
    localStorage.setItem('cc_fixed_now', fixed(1))
    show()
    choose(text)
    expect(await screen.findByText('2026/12/20 の書き出し')).toBeInTheDocument()
    expect(screen.getByText('記録 3 件・カード 2 枚')).toBeInTheDocument()
    expect(screen.getByText('現在のデータは置き換えられます。')).toBeInTheDocument()
    // 確認するまでは何も変えない
    expect(localStorage.getItem('cc_fixed_now')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '置き換える' }))
    expect(await screen.findByText(/データを置き換えました/)).toBeInTheDocument()
    // 置き換える前の控えは、保存先を聞かずに残す
    expect(downloadFile.mock.calls[0][1]).toMatch(/^myforward_before_2026-12-22_/)
    expect(saveFile).not.toHaveBeenCalled()
    expect(localStorage.getItem('cc_fixed_now')).toBeNull()
    expect(JSON.parse(localStorage.getItem('cc_fixed_a'))).toHaveLength(3)
  })

  it('今のデータを控えられなければ置き換えない', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const text = file()
    localStorage.setItem('cc_fixed_now', fixed(1))
    downloadFile.mockImplementation(() => { throw new Error('no space') })
    show()
    choose(text)
    fireEvent.click(await screen.findByRole('button', { name: '置き換える' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('置き換えを中止しました')
    expect(localStorage.getItem('cc_fixed_now')).not.toBeNull()
    expect(localStorage.getItem('cc_fixed_a')).toBeNull()
  })

  it('給与だけのファイルは、置き換わる範囲を見せる', async () => {
    show()
    choose(JSON.stringify({ salary_base_data: '[{"year":2026}]' }), 'myforward_salary_history_2026-09-01.json')
    expect(await screen.findByText('2026/09/01 の書き出し')).toBeInTheDocument()
    expect(screen.getByText('給与明細 1 件')).toBeInTheDocument()
    expect(screen.getByText(/現在の「給与履歴」のデータは置き換えられます/)).toBeInTheDocument()
  })

  it('別アプリのファイルは確認も出さずに断る', async () => {
    localStorage.setItem('cc_fixed_now', fixed(1))
    show()
    choose('{"items":[]}')
    expect(await screen.findByText('このアプリの書き出しファイルではありません')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem('cc_fixed_now')).not.toBeNull()
  })
})
