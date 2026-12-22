import { createElement, lazy, useState } from 'react'

/** 画面の部品を読み込めなかった。読み直せば直ることが多い（ErrorBoundary が見分ける） */
export class ScreenLoadError extends Error {
  constructor(cause) {
    super('画面の読み込みに失敗しました', { cause })
    this.name = 'ScreenLoadError'
  }
}

/**
 * 画面を必要になるまで読み込まない。
 *
 * React.lazy だけだと、先読みが済んでいても最初の 1 回は必ず「読み込み中」を
 * 挟み、切り替えのたびに一瞬ちらつく。読み込み済みなら中身を直接描く。
 *
 * @param {() => Promise<{ default: React.ComponentType }>} load
 * @returns {React.ComponentType & { preload: () => Promise<void> }}
 */
export function lazyScreen(load) {
  let loaded = null
  const read = async () => {
    try {
      const mod = await load()
      loaded = mod.default
      return mod
    } catch (e) {
      throw new ScreenLoadError(e)
    }
  }
  const Lazy = lazy(read)

  function Screen(props) {
    // 描いている途中で型を差し替えると中身が作り直されるので、最初に決めたまま使う
    const [component] = useState(() => loaded ?? Lazy)
    return createElement(component, props)
  }
  // 先読みの失敗は知らせない。開いたときにもう一度読みにいく
  Screen.preload = () => (loaded ? Promise.resolve() : read().then(() => {}, () => {}))
  return Screen
}

const idle = (fn) => (typeof requestIdleCallback === 'function'
  ? requestIdleCallback(fn, { timeout: 2000 })
  : setTimeout(fn, 200))
const cancelIdle = (id) => (typeof cancelIdleCallback === 'function' ? cancelIdleCallback(id) : clearTimeout(id))

/**
 * 空き時間に 1 つずつ先読みする。まとめて読むと、その間の操作が引っかかる。
 * @returns {() => void} 取りやめる
 */
export function preloadWhenIdle(screens) {
  let cancelled = false
  let id
  const next = (i) => {
    if (cancelled || i >= screens.length) return
    id = idle(() => { screens[i].preload().then(() => next(i + 1)) })
  }
  next(0)
  return () => { cancelled = true; cancelIdle(id) }
}
