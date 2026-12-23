import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { loadRemindersEnabled, saveRemindersEnabled } from '../utils/reminders'
import { saveVar } from '../utils/ccStorage'
import { addMonth, ymOfDate } from '../utils/date'
import ReminderSettings from './ReminderSettings'

const device = vi.hoisted(() => ({ display: 'granted', schedule: null }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({}),
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: device.display }),
    requestPermissions: async () => ({ display: device.display }),
    getPending: async () => ({ notifications: [] }),
    cancel: async () => {},
    schedule: (options) => device.schedule(options),
  },
}))

const toggle = () => screen.getByRole('checkbox', { name: '締め日・支払日の通知' })

beforeEach(() => {
  device.display = 'granted'
  device.schedule = vi.fn(async () => ({ notifications: [] }))
})

describe('通知の許可', () => {
  it('オンなのに許可が外れていたら、開いただけで分かる', async () => {
    saveRemindersEnabled(true)
    device.display = 'denied'
    render(<ReminderSettings />)
    expect(await screen.findByText(/オンの状態でも通知は届きません/)).toBeInTheDocument()
  })

  it('端末の設定で許可して戻ると、警告が消える', async () => {
    saveRemindersEnabled(true)
    device.display = 'denied'
    render(<ReminderSettings />)
    await screen.findByText(/許可されていない/)
    device.display = 'granted'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(screen.queryByText(/許可されていない/)).toBeNull())
  })

  it('許可されていれば警告は出さず、オンにすると予定が並ぶ', async () => {
    // 引き落としの予定は、請求のあるカードだけに出る
    for (const n of [-1, 0, 1]) {
      const ym = addMonth(ymOfDate(), n)
      saveVar('smbc', ym, [{ id: ym, name: 'a', amount: 1000, category: '食費', spendType: '消費', date: `${ym}-10` }])
    }
    render(<ReminderSettings />)
    await userEvent.click(toggle())
    await waitFor(() => expect(toggle()).toBeChecked())
    expect(loadRemindersEnabled()).toBe(true)
    expect(screen.getAllByText(/明日が引き落とし/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/許可されていない/)).toBeNull()
    // 厳密な時刻を求めると、許可の無い端末では開くたびに端末の設定画面が前に出る
    const sent = device.schedule.mock.calls.at(-1)[0].notifications
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.every((n) => n.isExactNotification === false)).toBe(true)
  })

  it('許可されていなければオンにならない', async () => {
    device.display = 'denied'
    render(<ReminderSettings />)
    await userEvent.click(toggle())
    expect(await screen.findByText(/オンにできません/)).toBeInTheDocument()
    expect(toggle()).not.toBeChecked()
    expect(loadRemindersEnabled()).toBe(false)
  })
})
