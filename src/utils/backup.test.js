import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  createBackup, createExportData, exportStatus, getAllKeys, hasRecords,
  isBackupKey, markExported, parseBackup, restoreBackup,
} from './backup'
import { getDataVersion } from './dataVersion'

const store = (obj) => Object.entries(obj).forEach(([k, v]) =>
  localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)))
const snapshot = () => createExportData(getAllKeys().sort())
const roundTrip = (options) => parseBackup(JSON.stringify(createBackup(options)))

afterEach(() => vi.restoreAllMocks())

describe('バックアップに入れるキー', () => {
  it('家計・給与・設定のキーを含む', () => {
    expect([
      'cc_var_jcb_2026-08', 'cc_var_sort', 'salary_simulation', 'life_weekly_budget',
      'salary_bonus_cycle_settings', 'cc_salary_pay_month_offset', 'cc_tax_profile', 'cc_ic_balance_suica',
    ].filter((k) => !isBackupKey(k))).toEqual([])
  })

  it('無関係なキーと、この端末の控えの記録は含まない', () => {
    expect(['some_other_app', 'cc_auto_backup_at', 'cc_last_export_at'].filter(isBackupKey)).toEqual([])
  })

  // 保存の呼び出しをソースから拾う。キーを足した人がバックアップを忘れても、ここで落ちる
  it('アプリが読み書きするキーが漏れなく入る', () => {
    const sources = Object.entries(import.meta.glob('../**/*.{js,jsx}', { query: '?raw', import: 'default', eager: true }))
      .filter(([path]) => !path.includes('.test.') && !path.includes('/test/'))
      .map(([, src]) => src)
    // const KEY = 'x' と const key = (id) => `x_${id}` の両方を名前から引けるようにする
    const definition = /const (\w+)\s*=\s*(?:\([^)]*\)\s*=>\s*)?(?:'([^'\n]+)'|`([^`\n]+)`)/g
    const call = /(?:localStorage\.(?:get|set|remove)Item|\b(?:readJson|writeJson|writeItem|removeItem))\(\s*(?:'([^'\n]+)'|`([^`\n]+)`|(\w+))/g
    const exported = {}
    const perFile = sources.map((src) => {
      const names = Object.fromEntries([...src.matchAll(definition)].map((m) => [m[1], m[2] ?? m[3]]))
      Object.entries(names).forEach(([name, key]) => {
        if (src.includes(`export const ${name} `)) exported[name] = key
      })
      return { src, names }
    })
    const keys = new Set()
    for (const { src, names } of perFile) {
      for (const m of src.matchAll(call)) {
        const key = m[1] ?? m[2] ?? names[m[3]] ?? exported[m[3]]
        if (key) keys.add(key.replace(/\$\{.*$/, 'x'))
      }
    }
    // 拾い方が壊れて 0 件で通ってしまわないように、代表のキーで確かめる
    expect([...keys]).toEqual(expect.arrayContaining([
      'cc_cards', 'cc_fixed_x', 'cc_var_x', 'cc_accounts', 'cc_ic_balance_x', 'cc_tax_profile',
      'salary_bonus_cycle_settings', 'cc_salary_pay_month_offset', 'salary_extra_data',
    ]))
    // 入れないのは「この端末で最後にいつやったか」の記録だけ
    expect([...keys].filter((k) => !isBackupKey(k)).sort())
      .toEqual(['app_update_checked_at', 'cc_auto_backup_at', 'cc_last_export_at'])
  })
})

describe('記録があるか', () => {
  it('起動しただけで書かれるものしか無ければ「無い」', () => {
    store({
      cc_cards: [{ id: 'jcb', cutoffDay: 15 }], cc_cards_seeded_v2: '1', cc_init_v4: '1', cc_theme_bg: '#eceff1',
      cc_fixed_jcb: [], cc_accounts: 'null', cc_salary_override_by_ym: { '2026-12': '' },
      cc_var_sort: 'date_desc', cc_fixed_price_log: [{ id: 'a', from: 1, to: 2 }],
      salary_simulation_monthly: { version: 1, migratedLegacy: true, months: {} },
    })
    expect(hasRecords()).toBe(false)
  })

  it.each([
    ['cc_fixed_jcb', [{ id: 'a', name: 'ガス', amount: 1 }]],
    ['cc_var_suica_2026-12', [{ id: 'a', name: '改札', amount: 210 }]],
    ['salary_base_data', [{ year: 2026, month: 4 }]],
    ['salary_extra_data', [{ year: 2026, month: 5 }]],
    ['salary_simulation', { fixed: { shokunokyuu: 200000 } }],
    ['salary_simulation_monthly', { version: 1, months: { '2026-12': { fixed: { shokunokyuu: 200000 } } } }],
    ['cc_summary_fixed', [{ id: 'a', label: '家賃', amount: 1 }]],
    ['cc_accounts', [{ id: 'a', name: '銀行', balance: 0 }]],
    ['cc_salary_override_by_ym', { '2026-12': '0' }],
  ])('%s に中身があれば「ある」', (key, value) => {
    store({ [key]: value })
    expect(hasRecords()).toBe(true)
  })
})

describe('往復（書き出して読み戻す）', () => {
  it('素の文字列も JSON もそのまま戻る', () => {
    store({ cc_var_sort: 'date_desc', cc_var_placed_v1: '1', 'cc_var_jcb_2026-08': [{ id: 'a1', amount: 2039 }], cc_limit_jcb: '200000' })
    const before = snapshot()
    const parsed = roundTrip()
    localStorage.clear()
    expect(parsed.unreadable).toEqual([])
    expect(restoreBackup(parsed)).toBe(4)
    expect(snapshot()).toEqual(before)
  })

  it('ファイルに形式の版・書き出した時刻・アプリの版が入る', () => {
    store({ cc_limit_jcb: '1', cc_auto_backup_at: 'x' })
    expect(createBackup({ now: new Date('2026-12-20T12:10:00Z') })).toEqual({
      app: 'my_forward', version: 2, exportedAt: '2026-12-20T12:10:00.000Z', appVersion: __APP_VERSION__,
      groups: ['card', 'history', 'salary'], data: { cc_limit_jcb: '1' },
    })
  })

  it('確認に出す件数を数える（古い値上げの記録は数えない）', () => {
    store({
      cc_cards: [{ id: 'jcb' }, { id: 'smbc' }],
      cc_fixed_jcb: [{ id: 'a' }], 'cc_var_jcb_2026-08': [{ id: 'b' }, { id: 'c' }],
      cc_fixed_price_log: [{ id: 'z' }], salary_base_data: [{ year: 2026 }], salary_base_withholding: [{ year: 2025 }],
    })
    expect(roundTrip().summary).toEqual({ records: 3, slips: 1, cards: 2 })
  })
})

describe('復元は置き換え', () => {
  it('書き出しに無いキーは消し、ほかのアプリと端末の記録は残す', () => {
    store({ cc_fixed_jcb: [{ id: 'a' }] })
    const parsed = roundTrip()
    store({ 'cc_var_jcb_2026-12': [{ id: 'new' }], salary_bonus_cycle_settings: {}, other_app: '1', cc_auto_backup_at: 't' })
    const version = getDataVersion()
    restoreBackup(parsed)
    expect(snapshot()).toEqual({ cc_auto_backup_at: 't', cc_fixed_jcb: '[{"id":"a"}]', other_app: '1' })
    expect(getDataVersion()).toBeGreaterThan(version)
  })

  it('一部だけの書き出しは、その範囲だけを置き換える', () => {
    store({ cc_fixed_jcb: [{ id: 'a' }], salary_simulation: { fixed: {} } })
    const parsed = roundTrip({ groups: ['salary'] })
    store({ salary_simulation_monthly: { months: {} } })
    restoreBackup(parsed)
    expect(Object.keys(snapshot())).toEqual(['cc_fixed_jcb', 'salary_simulation'])
  })

  it.each([1, 2, 3])('%i 件目が書けなければ元に戻る', (failAt) => {
    const parsed = parseBackup(JSON.stringify({ cc_cards: [{ id: 'jcb' }], cc_fixed_jcb: [{ id: 'x' }], cc_limit_jcb: 5 }))
    store({ cc_cards: [{ id: 'smbc' }], 'cc_var_smbc_2026-12': [{ id: 'keep' }] })
    const before = snapshot()
    const original = Storage.prototype.setItem
    let calls = 0
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (k, v) {
      calls += 1
      if (calls === failAt) throw new DOMException('full', 'QuotaExceededError')
      return original.call(this, k, v)
    })
    expect(() => restoreBackup(parsed)).toThrow('元のデータに戻しました')
    expect(snapshot()).toEqual(before)
  })
})

describe('旧形式のファイル', () => {
  it('値が JSON.parse 済みでも読み戻せる', () => {
    const parsed = parseBackup(JSON.stringify({
      cc_cards: [{ id: 'jcb', cutoffDay: 15 }], cc_limit_jcb: 200000, life_weekly_budget: 10000,
    }))
    expect(parsed.exportedAt).toBeNull()
    restoreBackup(parsed)
    expect(snapshot()).toEqual({
      cc_cards: '[{"id":"jcb","cutoffDay":15}]', cc_limit_jcb: '200000', life_weekly_budget: '10000',
    })
  })

  it('給与だけのファイルで家計の記録を消さない', () => {
    store({ cc_fixed_jcb: [{ id: 'a' }] })
    const parsed = parseBackup(JSON.stringify({ salary_base_data: '[{"year":2026}]' }))
    expect(parsed.groups).toEqual(['history'])
    restoreBackup(parsed)
    expect(Object.keys(snapshot())).toEqual(['cc_fixed_jcb', 'salary_base_data'])
  })
})

describe('旧形式に入っていないキー', () => {
  const file = () => parseBackup(JSON.stringify({ cc_limit_jcb: 5, salary_simulation_monthly: { months: {} } }))

  it('賞与の入る月の設定は、消さずに今の値を残す', () => {
    const cycle = '{"summer":"current","winter":"current"}'
    store({ salary_bonus_cycle_settings: cycle })
    expect(file().kept).toEqual(['salary_bonus_cycle_settings'])
    restoreBackup(file())
    expect(snapshot().salary_bonus_cycle_settings).toBe(cycle)
  })

  it('今の形式に無ければ、書き出した時点で無かったので消す', () => {
    store({ salary_simulation: { fixed: {} } })
    const parsed = roundTrip()
    expect(parsed.kept).toEqual([])
    store({ salary_bonus_cycle_settings: '{"summer":"current"}' })
    restoreBackup(parsed)
    expect(snapshot()).not.toHaveProperty('salary_bonus_cycle_settings')
  })
})

describe('一覧の中の壊れた行', () => {
  it('その行だけを落として、残りの記録は書き出して戻せる', () => {
    store({ 'cc_var_jcb_2026-12': [null, { id: 'a', amount: 1000 }, 'x'], cc_fixed_jcb: [{ id: 'f' }] })
    const parsed = roundTrip()
    expect(parsed).toMatchObject({ unreadable: [], droppedRows: 2, summary: { records: 2 } })
    restoreBackup(parsed)
    expect(snapshot()).toEqual({ 'cc_var_jcb_2026-12': '[{"id":"a","amount":1000}]', cc_fixed_jcb: '[{"id":"f"}]' })
  })

  it('読める行が 1 つも無ければ、今のデータを残す', () => {
    store({ cc_fixed_jcb: [null], cc_limit_jcb: '1' })
    expect(roundTrip()).toMatchObject({ unreadable: ['cc_fixed_jcb'], droppedRows: 0 })
  })
})

describe('受け付けないファイル', () => {
  it.each([
    ['途中で切れた JSON', '{"cc_cards":[{"id"', 'ファイルが壊れている'],
    ['空のファイル', '', 'ファイルが壊れている'],
    ['配列', '[1,2]', 'このアプリの書き出しファイルではありません'],
    ['null', 'null', 'このアプリの書き出しファイルではありません'],
    ['別アプリ', '{"name":"other","items":[]}', 'このアプリの書き出しファイルではありません'],
    ['別アプリ（接頭辞だけ同じ）', '{"cc_number":"1"}', 'このアプリの書き出しファイルではありません'],
    ['別アプリ（data を持つ）', '{"app":"other","data":{"cc_cards":"[]"}}', 'このアプリの書き出しファイルではありません'],
    ['新しい版の形式', '{"app":"my_forward","version":99,"data":{"cc_cards":"[]"}}', 'アプリを更新してから'],
    ['記録が全部読めない', '{"cc_fixed_jcb":"こわれている"}', 'ファイルが壊れている'],
  ])('%s', (_, text, message) => {
    expect(() => parseBackup(text)).toThrow(message)
  })

  it('一部だけ読めないときは、その分を今のまま残す', () => {
    store({ cc_fixed_jcb: [{ id: 'now' }], cc_limit_jcb: '1' })
    const parsed = parseBackup(JSON.stringify({ cc_cards: [{ id: 'jcb' }], cc_fixed_jcb: '[{"id":' }))
    expect(parsed.unreadable).toEqual(['cc_fixed_jcb'])
    restoreBackup(parsed)
    expect(snapshot()).toEqual({ cc_cards: '[{"id":"jcb"}]', cc_fixed_jcb: '[{"id":"now"}]' })
  })
})

describe('最後に書き出した日', () => {
  it('30 日で促す', () => {
    const at = new Date(2026, 10, 20, 9)
    expect(exportStatus(at)).toEqual({ lastAt: null, days: null, stale: true })
    markExported(at)
    expect(exportStatus(new Date(2026, 11, 20, 8))).toEqual({ lastAt: at, days: 29, stale: false })
    expect(exportStatus(new Date(2026, 11, 20, 9))).toEqual({ lastAt: at, days: 30, stale: true })
  })
})
