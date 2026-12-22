import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { clearStickyState, useStickyState } from './useStickyState'

beforeEach(() => {
  clearStickyState()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 22, 21, 0))
})
afterEach(() => vi.useRealTimers())

const open = (initial = '今月') => renderHook(() => useStickyState('cc.ym', initial))

describe('作り直しても残る画面の状態', () => {
  it('タブを作り直しても、見ていた月のまま', () => {
    const first = open()
    act(() => first.result.current[1]('先月'))
    first.unmount()
    expect(open().result.current[0]).toBe('先月')
  })

  it('日付が変わったら最初に戻る', () => {
    const first = open()
    act(() => first.result.current[1]('先月'))
    first.unmount()
    vi.setSystemTime(new Date(2026, 11, 23, 7, 0))
    expect(open().result.current[0]).toBe('今月')
  })

  it('開いたまま日付をまたいだあとに選び直した月は残る', () => {
    const first = open()
    vi.setSystemTime(new Date(2026, 11, 23, 0, 10))
    act(() => first.result.current[1]('先月'))
    first.unmount()
    expect(open().result.current[0]).toBe('先月')
  })
})
