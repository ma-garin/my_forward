import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import App from '../App'
import { saveFile } from '../utils/saveFile'

// 画面の外枠ごと落とす。知らせを出す部品（ToastHost）も一緒に外れる
vi.mock('../utils/useAutoBackup', () => ({ useAutoBackup: () => { throw new Error('外枠が落ちた') } }))
vi.mock('../utils/saveFile', () => ({ saveFile: vi.fn(), onRestoredSave: () => () => {} }))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<App />)
})
afterEach(() => vi.restoreAllMocks())

const press = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'データを書き出す' })) })

it('アプリごと落ちても、書き出せたかを知らせる', async () => {
  expect(screen.getByText('アプリを表示できませんでした')).toBeInTheDocument()
  saveFile.mockResolvedValue('saved')
  await press()
  expect(screen.getByText('保存しました')).toBeInTheDocument()
})

it('アプリごと落ちても、書き出せなかったことを知らせる', async () => {
  saveFile.mockRejectedValue(new Error('選択した場所に書き込めませんでした'))
  await press()
  expect(screen.getByText('書き出せませんでした: 選択した場所に書き込めませんでした')).toBeInTheDocument()
})
