import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Capacitor } from '@capacitor/core'
import SettingsMain from './SettingsMain'
import AppearanceSettings from './AppearanceSettings'
import { markExported } from '../utils/backup'
import { loadThemeMode } from '../utils/useColorMode'

const row = (name) => screen.getByText(name, { selector: '.MuiListItemText-primary' }).closest('[role="button"]')

vi.mock('../utils/autoBackup', async (original) => ({
  ...(await original()),
  listBackups: async () => [
    { name: 'myforward_kept_2026-12-22_090000.json', kind: 'kept' },
    { name: 'myforward_auto_2026-12-20.json', kind: 'auto' }, { name: 'myforward_auto_2026-12-13.json', kind: 'auto' },
  ],
}))

afterEach(() => vi.restoreAllMocks())

describe('設定の一覧', () => {
  it('暗号化していないものを「暗号化」と書かない', () => {
    const { container } = render(<SettingsMain onNavigate={() => {}} />)
    expect(container.textContent).not.toMatch(/暗号化|AES/)
  })

  it('今の状態を各行に添える', () => {
    localStorage.setItem('cc_theme_mode', 'dark')
    localStorage.setItem('cc_hidden_cards', JSON.stringify(['kk.trend', 'cc.daily']))
    localStorage.setItem('salary_extra_data', JSON.stringify([
      { type: 'salary', year: 2026, month: 9 }, { type: 'salary', year: 2026, month: 11 },
      { type: 'bonus', year: 2025, month: 12 },
    ]))
    render(<SettingsMain onNavigate={() => {}} />)
    expect(row('外観')).toHaveTextContent('ダーク')
    expect(row('データ管理')).toHaveTextContent('まだ書き出していません')
    expect(row('表示するカード')).toHaveTextContent('2件を隠しています')
    expect(row('給与履歴')).toHaveTextContent('最新 2026年11月分')
    expect(row('カード設定')).toHaveTextContent('JCB・VISA・現金 ほか2件')
  })

  it('押した項目を開く。Web 版ではアプリだけの項目を出さない', () => {
    const onNavigate = vi.fn()
    render(<SettingsMain onNavigate={onNavigate} />)
    fireEvent.click(row('データ管理'))
    expect(onNavigate).toHaveBeenCalledWith('data')
    expect(screen.queryByText('通知の取り込み')).not.toBeInTheDocument()
    expect(screen.queryByText('アイコン')).not.toBeInTheDocument()
    expect(screen.queryByText('更新を確認')).not.toBeInTheDocument()
  })

  describe('アプリ版', () => {
    beforeEach(() => { vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true) })

    it('最後に書き出した日と、端末内の控えの日を出す', async () => {
      markExported(new Date(2026, 11, 18))
      render(<SettingsMain onNavigate={() => {}} />)
      expect(await screen.findByText('最後の書き出し 12/18・端末内の控え 12/20')).toBeInTheDocument()
    })

    it('更新を 7 日以上確認していなければ印を出す', async () => {
      const at = (days) => localStorage.setItem('app_update_checked_at',
        JSON.stringify(new Date(Date.now() - days * 86400000).toISOString()))
      at(8)
      const { unmount } = render(<SettingsMain onNavigate={() => {}} />)
      expect(row('アプリ情報')).toHaveTextContent('更新を確認')
      await screen.findByText(/端末内の控え/)
      unmount()
      at(1)
      render(<SettingsMain onNavigate={() => {}} />)
      expect(row('アプリ情報')).not.toHaveTextContent('更新を確認')
      await screen.findByText(/端末内の控え/)
    })
  })
})

describe('外観', () => {
  it('選ぶと保存され、選んだものに印が付く', () => {
    render(<AppearanceSettings />)
    expect(screen.getByRole('radio', { name: /端末に合わせる/ })).toBeChecked()
    fireEvent.click(screen.getByText('ダーク'))
    expect(screen.getByRole('radio', { name: /ダーク 常に暗い/ })).toBeChecked()
    expect(loadThemeMode()).toBe('dark')
  })
})
