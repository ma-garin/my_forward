import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const device = vi.hoisted(() => ({ native: true, cache: {}, save: null, tidy: null, share: null, heard: {}, removed: 0 }))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => device.native },
  registerPlugin: () => ({ save: (opts) => device.save(opts), tidy: () => device.tidy() }),
}))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: {
    writeFile: async ({ path, data, directory }) => {
      device.cache[path] = atob(data)
      return { uri: `file:///${directory}/${path}` }
    },
  },
}))
vi.mock('@capacitor/share', () => ({ Share: { share: (opts) => device.share(opts) } }))
vi.mock('@capacitor/app', () => ({
  App: { addListener: async (name, fn) => { device.heard[name] = fn; return { remove: () => { device.removed += 1 } } } },
}))

const { onRestoredSave, saveFile, shareFile } = await import('./saveFile')

const NAME = 'myforward_backup_2026-12-22.json'
const blob = () => new Blob(['{"a":1}'], { type: 'application/json' })
const failWith = (name, props) => Object.assign(new Error(name), { name, ...props })
const SAVED = { saved: true, verified: true }

beforeEach(() => {
  Object.assign(device, {
    native: true, cache: {}, heard: {}, removed: 0,
    save: vi.fn(async () => SAVED), tidy: vi.fn(async () => ({})), share: vi.fn(async () => ({})),
  })
})

describe('アプリ版', () => {
  it('保存先を選ぶ画面に渡し、共有シートは開かない', async () => {
    expect(await saveFile(blob(), NAME)).toBe('saved')
    expect(device.cache[NAME]).toBe('{"a":1}')
    // 中身は渡さない（選んでいる間に落とされたときの控えに載りきらない）
    expect(device.save).toHaveBeenCalledWith({ name: NAME })
    expect(device.share).not.toHaveBeenCalled()
  })

  it('選ばずに閉じたら cancelled', async () => {
    device.save.mockResolvedValue({ saved: false })
    expect(await saveFile(blob(), NAME)).toBe('cancelled')
  })

  it('読み返して確かめられなかったら unverified', async () => {
    device.save.mockResolvedValue({ saved: true, verified: false })
    expect(await saveFile(blob(), NAME)).toBe('unverified')
  })

  it('続けて 2 回押しても、選ぶ画面は 1 枚だけ。閉じたあとは、また開ける', async () => {
    let choose
    device.save.mockImplementation(() => new Promise((resolve) => { choose = resolve }))
    const first = saveFile(blob(), NAME)
    expect(await saveFile(blob(), NAME)).toBe('cancelled')
    await vi.waitFor(() => expect(device.save).toHaveBeenCalledTimes(1))
    choose(SAVED)
    expect(await first).toBe('saved')

    device.save.mockRejectedValueOnce(new Error('選択した場所に書き込めませんでした'))
    await expect(saveFile(blob(), NAME)).rejects.toThrow()
    device.save.mockResolvedValueOnce(SAVED)
    expect(await saveFile(blob(), NAME)).toBe('saved')
  })

  it('選ぶ画面の無い端末では、共有シートに切り替える', async () => {
    device.save.mockRejectedValue(failWith('x', { code: 'NO_PICKER' }))
    expect(await saveFile(blob(), NAME)).toBe('shared')
    expect(device.share).toHaveBeenCalledWith({ title: NAME, url: `file:///CACHE/${NAME}` })
  })

  it('書き込めなかったら投げる。黙って共有に切り替えない', async () => {
    device.save.mockRejectedValue(new Error('選択した場所に書き込めませんでした'))
    await expect(saveFile(blob(), NAME)).rejects.toThrow('選択した場所に書き込めませんでした')
    expect(device.share).not.toHaveBeenCalled()
  })

  it('ほかのアプリに送るときは共有シートを開く。閉じただけなら cancelled', async () => {
    expect(await shareFile(blob(), NAME)).toBe('shared')
    device.share.mockRejectedValue(new Error('Share canceled'))
    expect(await shareFile(blob(), NAME)).toBe('cancelled')
    expect(device.save).not.toHaveBeenCalled()
  })
})

describe('書き出しの間にアプリが落とされたときの続き', () => {
  it('保存できたか・選ばなかったか・失敗したかを受け取る。ほかの部品の結果は無視する', async () => {
    const got = []
    const stop = onRestoredSave((r) => got.push(r))
    const tell = device.heard.appRestoredResult
    tell({ pluginId: 'SaveFile', success: true, data: { ...SAVED, name: NAME } })
    tell({ pluginId: 'SaveFile', success: true, data: { saved: false, name: NAME } })
    tell({ pluginId: 'SaveFile', success: false, error: { message: '書けない' } })
    tell({ pluginId: 'Share', success: true, data: {} })
    expect(got).toEqual([
      { result: 'saved', fileName: NAME }, { result: 'cancelled', fileName: NAME }, { error: '書けない' },
    ])
    stop()
    await vi.waitFor(() => expect(device.removed).toBe(1))
  })

  it('書いている途中で止まっていたら、開いたときに理由を受け取る', async () => {
    const got = []
    device.tidy.mockResolvedValue({ error: '前回の書き出しは中断されました' })
    onRestoredSave((r) => got.push(r))
    await vi.waitFor(() => expect(got).toEqual([{ error: '前回の書き出しは中断されました' }]))
  })

  it('止まっていなければ何も知らせない。後片付けに失敗しても落ちない', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fn = vi.fn()
    onRestoredSave(fn)
    device.tidy.mockRejectedValue(new Error('x'))
    onRestoredSave(fn)
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
    expect(device.tidy).toHaveBeenCalledTimes(2)
    expect(fn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('Web 版では聞かない', () => {
    device.native = false
    onRestoredSave(() => {})()
    expect(device.heard).toEqual({})
    expect(device.tidy).not.toHaveBeenCalled()
  })
})

describe('Web 版', () => {
  const clicked = []
  beforeEach(() => {
    device.native = false
    clicked.length = 0
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicked.push(this.download) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    delete window.showSaveFilePicker
    vi.restoreAllMocks()
  })

  it('選ぶ画面を出せないブラウザでは、これまでどおりダウンロードする', async () => {
    expect(await saveFile(blob(), NAME)).toBe('downloaded')
    expect(clicked).toEqual([NAME])
  })

  it('選んだファイルに書く。ダウンロードはしない', async () => {
    const written = []
    window.showSaveFilePicker = vi.fn(async () => ({
      createWritable: async () => ({ write: async (b) => written.push(b.size), close: async () => written.push('閉じた') }),
    }))
    expect(await saveFile(blob(), NAME)).toBe('saved')
    expect(window.showSaveFilePicker.mock.calls[0][0].suggestedName).toBe(NAME)
    expect(written).toEqual([7, '閉じた'])
    expect(clicked).toEqual([])
  })

  it('選ばずに閉じたら cancelled。ダウンロードもしない', async () => {
    window.showSaveFilePicker = async () => { throw failWith('AbortError') }
    expect(await saveFile(blob(), NAME)).toBe('cancelled')
    expect(clicked).toEqual([])
  })

  it.each([
    ['選ぶ画面を開けない', async () => { throw failWith('SecurityError') }],
    ['選んだあとに書けない', async () => ({ createWritable: async () => { throw failWith('AbortError') } })],
  ])('%s ときも、ダウンロードで残す', async (_, picker) => {
    window.showSaveFilePicker = picker
    expect(await saveFile(blob(), NAME)).toBe('downloaded')
    expect(clicked).toEqual([NAME])
  })
})
