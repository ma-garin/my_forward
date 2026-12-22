import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { loadInbox } from './inbox'
import { useInbox } from './useInbox'

const native = vi.hoisted(() => ({ available: true, records: [], reads: 0, changed: null }))
vi.mock('./notificationCapture', () => ({
  isCaptureAvailable: () => native.available,
  getRecords: async () => { native.reads += 1; return native.records },
  onRecordsChanged: (fn) => { native.changed = fn; return () => { native.changed = null } },
}))

const purchase = (shop, amount, postTime) => ({
  packageName: 'jp.co.jcb.my', postTime, title: 'MyJCB', text: `【カード名称】JCB【利用金額】${amount}円【利用先】${shop}`,
})
const look = (state) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)

beforeEach(() => Object.assign(native, { available: true, records: [], reads: 0, changed: null }))
afterEach(() => vi.restoreAllMocks())

describe('通知から作った下書きの読み直し', () => {
  it('開いた瞬間に間に合わなかった通知も、記録が変わった合図で出る', async () => {
    const { result } = renderHook(() => useInbox())
    await waitFor(() => expect(native.reads).toBe(1))
    expect(result.current.drafts).toEqual([])

    native.records = [purchase('テスト店', '1,840', 1000)]
    act(() => native.changed())
    await waitFor(() => expect(result.current.drafts.map((d) => [d.payee, d.amount])).toEqual([['テスト店', 1840]]))
    expect(loadInbox()).toHaveLength(1)
  })

  it('後ろに回っている間の合図では読まず、戻ったときにまとめて拾う', async () => {
    const { result } = renderHook(() => useInbox())
    await waitFor(() => expect(native.reads).toBe(1))
    look('hidden')
    native.records = [purchase('A', '100', 1000), purchase('B', '200', 2000)]
    act(() => { native.changed(); native.changed() })
    expect(native.reads).toBe(1)

    look('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(result.current.drafts).toHaveLength(2))
    expect(native.reads).toBe(2)
  })

  it('画面が閉じたら聞くのをやめる', async () => {
    const { unmount } = renderHook(() => useInbox())
    await waitFor(() => expect(native.reads).toBe(1))
    unmount()
    expect(native.changed).toBeNull()
  })
})
