import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import NotificationCaptureSettings from './NotificationCaptureSettings'

const RECORDS = [
  { packageName: 'jp.ne.paypay.android.app', postTime: 3, title: '支払い完了', text: '¥500 を支払いました' },
  // 数字の無い通知は、ネイティブ側（NotificationRetention）が本文を捨てて印だけ残す
  { packageName: 'com.example.mail', postTime: 2, redacted: true },
  { packageName: 'com.example.chat', postTime: 1, title: 'お知らせ', text: 'ポイントの期限が近づいています' },
]

const native = vi.hoisted(() => ({ records: null, recorded: null }))
vi.mock('../utils/notificationCapture', () => ({
  isCaptureAvailable: () => true,
  isPermissionGranted: async () => true,
  openPermissionSettings: async () => {},
  getRecords: async () => native.records ?? RECORDS,
  onRecorded: (fn) => { native.recorded = fn; return () => { native.recorded = null } },
  clearRecords: async () => {},
  getAllowedPackages: async () => [],
  setAllowedPackages: async () => {},
}))

describe('通知の取り込みの設定', () => {
  it('各記録に、取り込んだ結果か取り込まない理由を出す', async () => {
    render(<NotificationCaptureSettings />)
    expect(await screen.findByText(/未確定の支出に追加：PayPay ¥500/)).toBeInTheDocument()
    expect(screen.getByText('→ 取り込み対象外：数字を含まない通知のため、本文は保存していません')).toBeInTheDocument()
    expect(screen.getByText('→ 取り込み対象外：金額の記載なし')).toBeInTheDocument()
  })

  it('確かめ終わるまで「許可されていません」と出さない', async () => {
    render(<NotificationCaptureSettings />)
    expect(screen.queryByText(/許可されていません/)).toBeNull()
    expect(await screen.findByText('通知へのアクセスは許可されています。')).toBeInTheDocument()
  })

  it('1 件だけ、記録そのままの形でコピーできる', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<NotificationCaptureSettings />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'この記録をコピー' }))[0])
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(JSON.stringify(RECORDS[0], null, 2)))
  })

  it('許可したあとに受け取りがつながったら、開き直さなくても並ぶ', async () => {
    native.records = []
    const { unmount } = render(<NotificationCaptureSettings />)
    await screen.findByText('通知へのアクセスは許可されています。')
    expect(screen.queryByText(/未確定の支出に追加/)).toBeNull()
    native.records = null
    act(() => native.recorded())
    expect(await screen.findByText(/未確定の支出に追加：PayPay ¥500/)).toBeInTheDocument()
    unmount()
    expect(native.recorded).toBeNull()
  })
})
