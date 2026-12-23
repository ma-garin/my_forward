import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadStatement, saveStatement, compare, isClosed, diffLabel } from './statement'

beforeEach(() => localStorage.clear())

// JCB は 15 日締め → 2026-08 請求の締めは 2026-09-15
const BEFORE_CUTOFF = new Date(2026, 8, 10)
const AFTER_CUTOFF = new Date(2026, 8, 16)

describe('請求額の保存', () => {
  it('往復する', () => {
    saveStatement('jcb', '2026-08', 52340)
    expect(loadStatement('jcb', '2026-08')).toBe(52340)
  })

  it('未入力と 0 円を区別する', () => {
    expect(loadStatement('jcb', '2026-08')).toBe(null)
    saveStatement('jcb', '2026-08', 0)
    expect(loadStatement('jcb', '2026-08')).toBe(0)
  })

  it('空を渡すと消える', () => {
    saveStatement('jcb', '2026-08', 1000)
    saveStatement('jcb', '2026-08', '')
    expect(loadStatement('jcb', '2026-08')).toBe(null)
  })
})

it('請求額を保存できなければ false で、入れていた額が残る', () => {
  expect(saveStatement('jcb', '2026-08', 1000)).toBe(true)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
  const saved = saveStatement('jcb', '2026-08', 2000)
  vi.restoreAllMocks()
  expect(saved).toBe(false)
  expect(loadStatement('jcb', '2026-08')).toBe(1000)
})

describe('締めが終わっているか', () => {
  it('締め日を過ぎていれば対象', () => {
    expect(isClosed('jcb', '2026-08', AFTER_CUTOFF)).toBe(true)
  })

  it('締め日前は対象にしない（記録が増える途中）', () => {
    expect(isClosed('jcb', '2026-08', BEFORE_CUTOFF)).toBe(false)
  })

  it('締め日当日はまだ対象にしない', () => {
    expect(isClosed('jcb', '2026-08', new Date(2026, 8, 15))).toBe(false)
  })

  it('請求サイクルを持たない支払い元は対象外', () => {
    expect(isClosed('cash', '2026-08', AFTER_CUTOFF)).toBe(false)
    expect(isClosed('paypay', '2026-08', AFTER_CUTOFF)).toBe(false)
  })
})

describe('突合', () => {
  it('請求額が未入力なら差は出さない', () => {
    expect(compare(50590, null)).toEqual({ diff: null, matched: null })
  })

  it('一致していれば matched', () => {
    expect(compare(50590, 50590)).toEqual({ diff: 0, matched: true })
  })

  it('請求のほうが多ければ記録が不足（入力漏れ）', () => {
    const r = compare(50590, 51030)
    expect(r).toEqual({ diff: 440, matched: false })
    expect(diffLabel(r.diff)).toBe('記録が不足')
  })

  it('記録のほうが多ければ記録が過多（二重計上）', () => {
    const r = compare(50590, 49590)
    expect(r.diff).toBe(-1000)
    expect(diffLabel(r.diff)).toBe('記録が超過')
  })
})
