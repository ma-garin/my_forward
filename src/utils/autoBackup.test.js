import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import {
  backupFileName, backupLabel, findRestorable, hasNoData, isDue, keepCurrentData, listBackups, pickStale, runAutoBackup,
} from './autoBackup'
import { useAutoBackup } from './useAutoBackup'
import { loadCards } from './ccStorage'

// 端末のフォルダの代わり
const files = vi.hoisted(() => new Map())
vi.mock('@capacitor/core', async (original) => ({
  ...(await original()), Capacitor: { isNativePlatform: () => true },
}))
vi.mock('@capacitor/filesystem', () => {
  const base = (path) => path.replace('backups/', '')
  return {
    Directory: { Data: 'DATA', Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' },
    Filesystem: {
      mkdir: async () => {},
      readdir: async () => ({ files: [...files].map(([name, data]) => ({ name, size: data.length })) }),
      readFile: async ({ path }) => ({ data: files.get(base(path)) }),
      writeFile: async ({ path, data }) => { files.set(base(path), data) },
      deleteFile: async ({ path }) => { files.delete(base(path)) },
    },
  }
})

const NOW = new Date(2026, 11, 20, 21, 10, 5)
const RECORD = JSON.stringify([{ id: 'a', name: 'ガス', amount: 3000 }])

beforeEach(() => files.clear())
afterEach(() => vi.restoreAllMocks())

describe('取るべきか', () => {
  const now = new Date(2026, 7, 24, 12)

  it('一度も取っていなければ取る', () => {
    expect(isDue(now, null)).toBe(true)
    expect(isDue(now, '')).toBe(true)
  })

  it('壊れた記録は取り直す', () => {
    expect(isDue(now, 'こわれている')).toBe(true)
  })

  it('7 日経っていれば取る', () => {
    expect(isDue(now, new Date(2026, 7, 17, 12).toISOString())).toBe(true)
  })

  it('7 日経っていなければ取らない', () => {
    expect(isDue(now, new Date(2026, 7, 18, 12).toISOString())).toBe(false)
    expect(isDue(now, new Date(2026, 7, 24, 11).toISOString())).toBe(false)
  })
})

describe('ファイル名', () => {
  it('並べ替えられる形にし、同じ日の控えを上書きしない', () => {
    expect(backupFileName(NOW)).toBe('myforward_auto_2026-12-20_211005.json')
  })

  it('画面には日時で出す。古い控えは日付だけ', () => {
    expect(backupLabel('myforward_auto_2026-12-20_211005.json')).toBe('12/20 21:10')
    expect(backupLabel('myforward_auto_2026-08-04.json')).toBe('8/4')
  })
})

describe('古い世代の整理', () => {
  const names = [
    'myforward_auto_2026-08-24_090000.json',
    'myforward_auto_2026-08-17.json',
    'myforward_auto_2026-08-10.json',
    'myforward_auto_2026-08-03.json',
    'myforward_auto_2026-07-27.json',
    'myforward_auto_2026-07-20.json',
    'myforward_auto_2026-07-13.json',
  ]

  it('新しい 5 件を残して古いものを返す', () => {
    expect(pickStale(names)).toEqual([
      'myforward_auto_2026-07-20.json',
      'myforward_auto_2026-07-13.json',
    ])
  })

  it('5 件以下なら消さない', () => {
    expect(pickStale(names.slice(0, 5))).toEqual([])
  })

  it('関係ないファイルには触れない', () => {
    expect(pickStale([...names, 'メモ.txt', 'myforward_backup_2026-01-01.json'])).toHaveLength(2)
  })
})

describe('データが消えたとき', () => {
  // 起動すると必ず書かれる既定の支払い元だけが残っている状態
  beforeEach(() => { loadCards() })

  it('既定の支払い元だけなら記録は無いとみなす', () => {
    expect(localStorage.getItem('cc_cards')).not.toBeNull()
    expect(hasNoData()).toBe(true)
    localStorage.setItem('cc_fixed_jcb', RECORD)
    expect(hasNoData()).toBe(false)
  })

  it('空の控えを取らず、残っている世代に触らない', async () => {
    files.set('myforward_auto_2026-12-13.json', JSON.stringify({ cc_fixed_jcb: RECORD }))
    expect(await runAutoBackup(NOW)).toBeNull()
    expect([...files.keys()]).toEqual(['myforward_auto_2026-12-13.json'])
  })

  it('起動時に復元を勧める。空の控えや壊れた控えは飛ばす', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    files.set('myforward_auto_2026-12-06.json', JSON.stringify({ cc_fixed_jcb: RECORD }))
    files.set('myforward_auto_2026-12-13.json', '{"cc_fixed_jcb":')
    files.set('myforward_auto_2026-12-20.json', JSON.stringify({ cc_cards: '[{"id":"jcb"}]', cc_cards_seeded_v2: '1' }))
    const { result } = renderHook(() => useAutoBackup())
    await waitFor(() => expect(result.current.offer?.name).toBe('myforward_auto_2026-12-06.json'))
    expect(files.size).toBe(3)
  })

  it('控えが無ければ何も勧めない', async () => {
    expect(await findRestorable()).toBeNull()
  })
})

describe('控えを取る', () => {
  beforeEach(() => localStorage.setItem('cc_fixed_jcb', RECORD))

  it('取った時刻を残し、7 日以内は取り直さない', async () => {
    expect(await runAutoBackup(NOW)).toBe('myforward_auto_2026-12-20_211005.json')
    expect(localStorage.getItem('cc_auto_backup_at')).toBe(NOW.toISOString())
    expect(await runAutoBackup(NOW)).toBeNull()
  })

  it('復元の前の控えは 2 件まで残し、自動の控えを押し出さない', async () => {
    await runAutoBackup(NOW)
    for (const day of [21, 22, 23]) await keepCurrentData(new Date(2026, 11, day))
    expect((await listBackups()).map((x) => [backupLabel(x.name), x.kind])).toEqual([
      ['12/23 00:00', 'before'], ['12/22 00:00', 'before'], ['12/20 21:10', 'auto'],
    ])
  })
})

// ネイティブ側（SaveFilePlugin）が、書けたと確かめられず、元にも戻せなかったときに残す
describe('書き出しで上書きしたファイルの、元の中身', () => {
  const kept = (day) => `myforward_kept_2026-12-${day}_090000.json`
  const body = JSON.stringify({ cc_fixed_jcb: RECORD })

  it('控えの一覧に並べる。写している途中のものは出さない', async () => {
    files.set(kept(22), body)
    files.set(`${kept(23)}.part`, body.slice(0, 5))
    files.set('myforward_auto_2026-12-20.json', body)
    expect((await listBackups()).map((x) => [x.name, x.kind])).toEqual([
      [kept(22), 'kept'], ['myforward_auto_2026-12-20.json', 'auto'],
    ])
  })

  it('復元は、もっと古くても自動の控えを先に勧める。ほかに無ければこれを勧める', async () => {
    files.set(kept(22), body)
    expect((await findRestorable()).name).toBe(kept(22))
    files.set('myforward_auto_2026-12-13.json', body)
    expect((await findRestorable()).name).toBe('myforward_auto_2026-12-13.json')
  })

  // 同じファイルへの失敗が続くと、2 件目からは書きかけの中身。数で消すと、最初の本物から消える
  it('次に控えを取るときに、数では消さず、90 日たったものだけを片付ける', async () => {
    localStorage.setItem('cc_fixed_jcb', RECORD)
    const left = ['myforward_kept_2026-09-21_220000.json', kept(17), kept(18), kept(19)]
    for (const name of ['myforward_kept_2026-09-21_210000.json', ...left]) files.set(name, body)
    await runAutoBackup(NOW)
    expect([...files.keys()].sort()).toEqual(['myforward_auto_2026-12-20_211005.json', ...left])
  })
})
