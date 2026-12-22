import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { getDataVersion } from './dataVersion'
import { onSaveFailed, readJson, removeItem, writeItem, writeJson } from './storage'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

const diskFull = () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
}

describe('書き込み', () => {
  it('書けたら true を返し、版数を 1 つ上げる', () => {
    const v = getDataVersion()
    expect(writeJson('k', { a: 1 })).toBe(true)
    expect(localStorage.getItem('k')).toBe('{"a":1}')
    expect(getDataVersion()).toBe(v + 1)
  })

  it('表示の好みは版数を上げない', () => {
    const v = getDataVersion()
    writeItem('k', '1', { bump: false })
    removeItem('k', { bump: false })
    expect(getDataVersion()).toBe(v)
  })

  it('書けなければ false を返し、版数を上げず、購読者に知らせる', () => {
    const failed = vi.fn()
    const off = onSaveFailed(failed)
    const v = getDataVersion()
    diskFull()
    expect(writeItem('k', '1')).toBe(false)
    expect(getDataVersion()).toBe(v)
    expect(failed).toHaveBeenCalledTimes(1)
    expect(failed.mock.calls[0][0]).toBe('k')

    writeItem('k', '1', { quiet: true })
    off()
    writeItem('k', '1')
    expect(failed).toHaveBeenCalledTimes(1)
  })
})

describe('読み込み', () => {
  it('無い・壊れている・種類が違うときは fallback', () => {
    expect(readJson('none', [])).toEqual([])
    localStorage.setItem('broken', '{ではない')
    expect(readJson('broken', [])).toEqual([])
    localStorage.setItem('nul', 'null')
    expect(readJson('nul', {})).toEqual({})
    localStorage.setItem('obj', '{"a":1}')
    expect(readJson('obj', [])).toEqual([])
    localStorage.setItem('arr', '[1]')
    expect(readJson('arr', {})).toEqual({})
    localStorage.setItem('num', '5')
    expect(readJson('num', {})).toEqual({})
  })

  it('0 や false は値として返す', () => {
    localStorage.setItem('zero', '0')
    expect(readJson('zero', 7)).toBe(0)
    localStorage.setItem('no', 'false')
    expect(readJson('no', true)).toBe(false)
  })

  it('読むだけでは版数が上がらない', () => {
    const v = getDataVersion()
    readJson('k', [])
    expect(getDataVersion()).toBe(v)
  })
})
