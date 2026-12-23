import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import AutoBackupList from './AutoBackupList'
import RestoreOffer from './RestoreOffer'
import ToastHost from './ToastHost'
import { createBackup, parseBackup } from '../utils/backup'
import { saveFile } from '../utils/saveFile'

const BODY = JSON.stringify({ cc_cards: '[{"id":"jcb"}]', cc_fixed_jcb: '[{"id":"a","amount":100}]' })
const NAME = 'myforward_auto_2026-12-20_211005.json'
const KEPT = { name: 'myforward_kept_2026-12-22_174000.json', size: 3072, kind: 'kept' }
const device = vi.hoisted(() => ({ native: true, list: [], body: '' }))

vi.mock('../utils/saveFile', () => ({ saveFile: vi.fn(async () => 'saved'), downloadFile: vi.fn(), onRestoredSave: vi.fn() }))
vi.mock('../utils/autoBackup', async (original) => ({
  ...(await original()),
  isAutoBackupAvailable: () => device.native,
  listBackups: async () => device.list,
  readBackup: async () => device.body,
}))

beforeEach(() => {
  Object.assign(device, {
    native: true, body: BODY,
    list: [
      { name: 'myforward_before_2026-12-21_080000.json', size: 2048, kind: 'before' },
      { name: NAME, size: 2048, kind: 'auto' },
    ],
  })
})

describe('自動バックアップの一覧', () => {
  it('最後に取った日時と件数を見出しに出す', async () => {
    render(<AutoBackupList />)
    expect(await screen.findByText('自動バックアップ（最新: 12/20 21:10・全 2 件）')).toBeInTheDocument()
    expect(screen.getByText(/置き換える前の控え/)).toBeInTheDocument()
  })

  it('中身を確認してから復元する', async () => {
    render(<><AutoBackupList /><ToastHost /></>)
    fireEvent.click(await screen.findByRole('button', { name: '12/20 21:10 の控えから復元' }))
    expect(await screen.findByText('記録 1 件・カード 1 枚')).toBeInTheDocument()
    expect(localStorage.getItem('cc_fixed_jcb')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '置き換える' }))
    expect(await screen.findByText(/データを置き換えました/)).toBeInTheDocument()
    expect(localStorage.getItem('cc_fixed_jcb')).toBe('[{"id":"a","amount":100}]')
  })

  it('控えも、保存先を選んで書き出せる。全部を書き出した日には数えない', async () => {
    render(<><AutoBackupList /><ToastHost /></>)
    fireEvent.click(await screen.findByRole('button', { name: '12/20 21:10 の控えを書き出す' }))
    expect(await screen.findByText('保存しました')).toBeInTheDocument()
    expect(saveFile.mock.calls[0][1]).toBe(NAME)
    expect(saveFile.mock.calls[0][0].size).toBe(new Blob([BODY]).size)
    expect(localStorage.getItem('cc_last_export_at')).toBeNull()
  })

  it('書き出しが元の中身を残したら、読み直して並べる。最後に取った日時には数えない', async () => {
    const { rerender } = render(<AutoBackupList rev={0} />)
    await screen.findByText(/全 2 件/)
    device.list = [KEPT, ...device.list]
    rerender(<AutoBackupList rev={1} />)
    expect(await screen.findByText('この日時に上書きしたファイルの、元の内容・3 KB')).toBeInTheDocument()
    expect(screen.getByText('自動バックアップ（最新: 12/20 21:10・全 3 件）')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '12/22 17:40 の控えから復元' })).toBeInTheDocument()
  })

  it('この一覧からの書き出しが失敗しても、残った中身を並べる', async () => {
    render(<><AutoBackupList /><ToastHost /></>)
    saveFile.mockImplementationOnce(async () => {
      device.list = [KEPT, ...device.list]
      throw new Error('選択した場所に書き込めませんでした')
    })
    fireEvent.click(await screen.findByRole('button', { name: '12/20 21:10 の控えを書き出す' }))
    expect(await screen.findByText('書き出せませんでした: 選択した場所に書き込めませんでした')).toBeInTheDocument()
    expect(await screen.findByText(/元の内容/)).toBeInTheDocument()
  })

  it('上書きしたファイルの元の中身には、書き出した日を添える（上書きした日のデータだと取り違えない）', async () => {
    localStorage.setItem('cc_fixed_jcb', '[{"id":"a","amount":100}]')
    device.body = JSON.stringify(createBackup({ now: new Date(2026, 9, 1, 12) }))
    device.list = [KEPT]
    const title = '12/22 17:40 に上書きしたファイルの、元の内容（2026/10/01 に書き出したもの）'
    const { unmount } = render(<AutoBackupList />)
    fireEvent.click(await screen.findByRole('button', { name: '12/22 17:40 の控えから復元' }))
    expect(await screen.findByText(title)).toBeInTheDocument()
    unmount()
    render(<RestoreOffer backup={{ name: KEPT.name, parsed: parseBackup(device.body) }} onDismiss={() => {}} />)
    expect(screen.getByText(title)).toBeInTheDocument()
  })

  it('壊れた控えは理由を出して開かない', async () => {
    device.body = '{"cc_'
    render(<><AutoBackupList /><ToastHost /></>)
    fireEvent.click(await screen.findByRole('button', { name: '12/20 21:10 の控えから復元' }))
    expect(await screen.findByText(/控えを読み取れませんでした/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Web 版では自動の控えが無いことを伝える', () => {
    device.native = false
    render(<AutoBackupList />)
    expect(screen.getByText(/Android アプリ版のみの機能です/)).toBeInTheDocument()
  })
})

describe('起動時の復元の提案', () => {
  it('控えの日時と中身を見せて、1 タップで戻す', async () => {
    render(<><RestoreOffer backup={{ name: NAME, parsed: parseBackup(BODY) }} onDismiss={() => {}} /><ToastHost /></>)
    expect(screen.getByText('12/20 21:10 の控え')).toBeInTheDocument()
    expect(screen.getByText('記録 1 件・カード 1 枚')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '復元する' }))
    expect(await screen.findByText(/データを置き換えました/)).toBeInTheDocument()
    expect(localStorage.getItem('cc_fixed_jcb')).not.toBeNull()
  })

  it('あとで を選ぶと閉じる', () => {
    const onDismiss = vi.fn()
    render(<RestoreOffer backup={{ name: NAME, parsed: parseBackup(BODY) }} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: '後で' }))
    expect(onDismiss).toHaveBeenCalled()
  })
})
