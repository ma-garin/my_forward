import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render } from '@testing-library/react'
import { takePendingQuickAdd } from './quickAdd'
import { useLaunchIntent } from './useLaunchIntent'

/**
 * アプリの外からの起動。ネイティブ側は、受け手が居ない間に届いた通知を取っておき、
 * 最初の受け手に 1 回だけ渡す。起動 URL（getLaunchUrl）のほうは、アプリが
 * 生きている間ずっと同じ答えを返し続ける。
 */
const device = vi.hoisted(() => ({ launchUrl: null, retained: {}, listeners: {} }))

const plugin = vi.hoisted(() => ({
  getLaunchUrl: async () => ({ url: device.launchUrl }),
  consume: async () => ({ text: null }),
  addListener: async (name, fn) => {
    device.listeners[name] = fn
    if (device.retained[name]) {
      fn(device.retained[name])
      delete device.retained[name]
    }
    return { remove() {} }
  },
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => plugin,
}))
vi.mock('@capacitor/app', () => ({ App: plugin }))

const Host = ({ onOpen }) => { useLaunchIntent(onOpen); return null }
const start = async () => {
  const opened = vi.fn((open) => open())
  const view = render(<Host onOpen={opened} />)
  await act(async () => {})
  return { opened, unmount: view.unmount }
}

beforeEach(() => {
  device.launchUrl = null
  device.retained = {}
  device.listeners = {}
  takePendingQuickAdd()
})

describe('外からの起動', () => {
  it('止まっていたアプリをショートカットで開いたら 1 回だけ開き、画面が作り直されても開き直さない', async () => {
    device.launchUrl = 'myforward://add'
    device.retained.appUrlOpen = { url: 'myforward://add' }
    const first = await start()
    expect(first.opened).toHaveBeenCalledTimes(1)
    expect(takePendingQuickAdd()).toEqual({})

    first.unmount()
    const second = await start()
    expect(second.opened).not.toHaveBeenCalled()
    expect(takePendingQuickAdd()).toBeNull()
  })

  it('動いている間のショートカットは、押すたびに開く', async () => {
    const { opened } = await start()
    device.listeners.appUrlOpen({ url: 'myforward://add' })
    device.listeners.appUrlOpen({ url: 'myforward://add' })
    expect(opened).toHaveBeenCalledTimes(2)
  })

  it('関係のない URL では開かない', async () => {
    const { opened } = await start()
    device.listeners.appUrlOpen({ url: 'https://example.com' })
    expect(opened).not.toHaveBeenCalled()
  })

  it('共有の文面は、止まっていたときも金額を拾って届く', async () => {
    device.retained.sharedText = { text: 'ユニクロ 2,990円' }
    const { opened } = await start()
    expect(opened).toHaveBeenCalledTimes(1)
    expect(takePendingQuickAdd()).toMatchObject({ amount: '2990' })
  })
})

describe('Web 版のショートカット', () => {
  it('?add=1 で開き、読み込み直しても開き直さない', async () => {
    window.history.replaceState(null, '', '/?add=1')
    expect((await start()).opened).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe('')
    expect((await start()).opened).not.toHaveBeenCalled()
  })
})
