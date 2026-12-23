import { describe, it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Capacitor } from '@capacitor/core'

const load = async (native) => {
  vi.resetModules()
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(native)
  vi.doMock('@capacitor/core', async (original) => ({ ...(await original()), Capacitor }))
  return (await import('./AppInfo')).default
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.doUnmock('@capacitor/core')
})

describe('アプリ情報', () => {
  it('実装の無い暗号化をうたわず、書き出したファイルが読めることを書く', async () => {
    const AppInfo = await load(false)
    const { container } = render(<AppInfo />)
    expect(screen.getByText('書き出したファイルは暗号化されていません')).toBeInTheDocument()
    expect(screen.getByText('記録は端末内にのみ保存')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/AES-256|WebCrypto|暗号化バックアップ対応/)
    expect(screen.queryByText('Android のクラウドバックアップ')).not.toBeInTheDocument()
  })

  it('アプリ版は開いただけでは通信せず、押したら確認して日時を残す', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ tag_name: 'android-12' }) }))
    vi.stubGlobal('fetch', fetch)
    vi.stubEnv('VITE_BUILD_NUMBER', '10')
    const AppInfo = await load(true)
    render(<AppInfo />)
    expect(screen.getByText('Android のクラウドバックアップ')).toBeInTheDocument()
    expect(screen.getByText('前回の確認: なし')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '更新を確認' }))
    expect(await screen.findByText(/ビルド 12 が公開されています/)).toBeInTheDocument()
    const now = new Date()
    expect(screen.getByText(`前回の確認: ${now.getMonth() + 1}/${now.getDate()}`)).toBeInTheDocument()
  })
})
