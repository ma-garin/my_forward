import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Capacitor } from '@capacitor/core'
import { checkForUpdate, buildNumber, isUpdateCheckDue, lastUpdateCheckAt } from './appUpdate'
import { isBackupKey } from './backup'

const page = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', async (original) => ({ ...(await original()), CapacitorHttp: { request: page } }))

// GitHub のレスポンスを模す
const release = (tag) => ({
  ok: true,
  json: async () => ({ tag_name: tag, published_at: '2026-08-23T23:37:03Z' }),
})

beforeEach(() => {
  vi.stubEnv('VITE_BUILD_NUMBER', '10')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('buildNumber', () => {
  it('CI が入れた番号を返す', () => {
    expect(buildNumber()).toBe(10)
  })

  it('番号が無ければ null（手元ビルド）', () => {
    vi.stubEnv('VITE_BUILD_NUMBER', '')
    expect(buildNumber()).toBeNull()
  })
})

describe('checkForUpdate', () => {
  it('新しいビルドがあれば hasUpdate になる', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => release('android-12')))
    const r = await checkForUpdate()
    expect(r).toMatchObject({ current: 10, latest: 12, hasUpdate: true, unknown: false })
  })

  it('同じビルドなら更新なし', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => release('android-10')))
    const r = await checkForUpdate()
    expect(r.hasUpdate).toBe(false)
    expect(r.unknown).toBe(false)
  })

  it('古いビルドが返っても更新ありにしない', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => release('android-3')))
    const r = await checkForUpdate()
    expect(r.hasUpdate).toBe(false)
  })

  it('タグの形式が違えば unknown にして断定しない', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => release('v1.5.0')))
    const r = await checkForUpdate()
    expect(r).toMatchObject({ latest: null, hasUpdate: false, unknown: true })
  })

  it('自分のビルド番号が無ければ unknown', async () => {
    vi.stubEnv('VITE_BUILD_NUMBER', '')
    vi.stubGlobal('fetch', vi.fn(async () => release('android-12')))
    const r = await checkForUpdate()
    expect(r).toMatchObject({ current: null, hasUpdate: false, unknown: true })
  })

  it('通信できないときは案内できるメッセージにする', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(checkForUpdate()).rejects.toThrow('接続を確認してください')
  })

  it('エラー応答のときは状態コードを添えて投げる', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403 })))
    await expect(checkForUpdate()).rejects.toThrow('403')
  })

  describe('API の回数の上限に当たったとき（アプリ版）', () => {
    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403 })))
      vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    })

    it.each(['Location', 'location'])('リリースの画面の転送先（%s）から番号を読む', async (name) => {
      page.mockResolvedValue({ status: 302, headers: { [name]: 'https://github.com/ma-garin/my_forward/releases/tag/android-12' } })
      expect(await checkForUpdate()).toMatchObject({ latest: 12, hasUpdate: true, unknown: false })
      expect(page.mock.lastCall[0]).toMatchObject({
        url: 'https://github.com/ma-garin/my_forward/releases/latest', disableRedirects: true,
        connectTimeout: 10_000, readTimeout: 10_000,
      })
      expect(lastUpdateCheckAt()).not.toBeNull()
    })

    it.each([
      ['転送先が無い', async () => ({ status: 200, headers: {} })],
      ['つながらない', async () => { throw new Error('x') }],
    ])('%s ときは、元の理由で投げる', async (_, answer) => {
      page.mockImplementation(answer)
      await expect(checkForUpdate()).rejects.toThrow('403')
      expect(lastUpdateCheckAt()).toBeNull()
    })

    it('答えが来ない・つながらないときは、リリースの画面まで読みに行って待たせない', async () => {
      page.mockClear()
      vi.stubGlobal('fetch', vi.fn(async (_, { signal }) => { throw signal.reason ?? new TypeError('Failed to fetch') }))
      await expect(checkForUpdate()).rejects.toThrow('接続を確認してください')
      expect(page).not.toHaveBeenCalled()
      expect(fetch.mock.lastCall[1].signal).toBeInstanceOf(AbortSignal)
    })
  })
})

describe('前に確認した日時', () => {
  const now = new Date('2026-12-22T09:00:00+09:00')
  const checkedAt = (iso) => localStorage.setItem('app_update_checked_at', JSON.stringify(iso))

  it('答えが返ってきたときだけ残す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(checkForUpdate()).rejects.toThrow()
    expect(lastUpdateCheckAt()).toBeNull()

    vi.stubGlobal('fetch', vi.fn(async () => release('android-10')))
    await checkForUpdate()
    expect(Date.now() - lastUpdateCheckAt().getTime()).toBeLessThan(5000)
  })

  it('アプリ版は、未確認か 7 日以上たっていれば促す', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    expect(isUpdateCheckDue(now)).toBe(true)
    checkedAt('2026-12-15T09:00:00+09:00')
    expect(isUpdateCheckDue(now)).toBe(true)
    checkedAt('2026-12-15T09:01:00+09:00')
    expect(isUpdateCheckDue(now)).toBe(false)
    checkedAt('壊れた値')
    expect(isUpdateCheckDue(now)).toBe(true)
  })

  it('Web 版では促さない', () => {
    expect(isUpdateCheckDue(now)).toBe(false)
  })

  it('端末ごとの記録なのでバックアップに入れない', () => {
    expect(isBackupKey('app_update_checked_at')).toBe(false)
  })
})
